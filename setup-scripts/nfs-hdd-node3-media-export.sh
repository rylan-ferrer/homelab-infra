#!/bin/bash
set -euo pipefail

# Pools the two 1 TB Seagate BarraCuda HDDs on node3 (192.168.0.200) into a
# linear LVM + ext4 volume (~1.82 TiB usable) and exports it over NFSv4.2 as
# /srv/nfs/jellyfin-media-2 for Jellyfin, Radarr, Sonarr, Bazarr, media-mover,
# and read-only homelab-dashboard inspection.
#
# Usage (run as root on node3):
#   bash /path/to/nfs-hdd-node3-media-export.sh

EXPECTED_HOST="node3"
DISK1="${DISK1:-/dev/disk/by-id/ata-ST1000DM010-2EP102_Z9AFMGBQ}"
DISK2="${DISK2:-/dev/disk/by-id/ata-ST1000DM010-2EP102_Z9AMM11F}"
VG_NAME="${VG_NAME:-media-vg}"
LV_NAME="${LV_NAME:-jellyfin-media-2}"
LV_DEV="/dev/${VG_NAME}/${LV_NAME}"
EXPORT_PATH="${EXPORT_PATH:-/srv/nfs/jellyfin-media-2}"
# K3s control-plane (.204-.206) and worker (.207-.210) VMs only.
NFS_CLIENTS="${NFS_CLIENTS:-192.168.0.204 192.168.0.205 192.168.0.206 192.168.0.207 192.168.0.208 192.168.0.209 192.168.0.210}"

CURRENT_HOST="$(hostname -s)"
if [ "$CURRENT_HOST" != "$EXPECTED_HOST" ]; then
  echo "ERROR: Expected hostname '$EXPECTED_HOST', got '$CURRENT_HOST'." >&2
  exit 1
fi

assert_safe_disk() {
  local disk_id="$1"
  if [ ! -b "$disk_id" ]; then
    echo "ERROR: Target disk does not exist or is not a block device: $disk_id" >&2
    exit 1
  fi
  local real_dev
  real_dev="$(readlink -f "$disk_id")"
  if [ "$real_dev" = "/dev/sda" ]; then
    echo "ERROR: Refusing to touch OS disk /dev/sda ($disk_id)." >&2
    exit 1
  fi
  local pve_pvs
  pve_pvs="$(pvs --noheadings -o pv_name -S vg_name=pve 2>/dev/null | xargs -r -n1 readlink -f || true)"
  if echo "$pve_pvs" | grep -qE "^${real_dev}([0-9]*|p[0-9]+)?$"; then
    echo "ERROR: $real_dev ($disk_id) belongs to Proxmox VG 'pve' - refusing to wipe." >&2
    exit 1
  fi
  local mounts
  mounts="$(lsblk -rn -o MOUNTPOINT "$real_dev" | awk 'NF')"
  if [ -n "$mounts" ]; then
    echo "ERROR: $real_dev ($disk_id) has active mountpoint(s):" >&2
    echo "$mounts" >&2
    exit 1
  fi
}

if ! lvs "${VG_NAME}/${LV_NAME}" >/dev/null 2>&1; then
  echo "----Validating target disks----"
  assert_safe_disk "$DISK1"
  assert_safe_disk "$DISK2"

  echo "----Wiping and partitioning disks with GPT Linux LVM (8e00)----"
  for d in "$DISK1" "$DISK2"; do
    echo "Preparing $d ($(readlink -f "$d"))"
    wipefs -a "$d"
    sgdisk --zap-all "$d"
    sgdisk -n 1:0:0 -t 1:8e00 -c 1:media-lvm "$d"
  done

  if command -v partprobe >/dev/null 2>&1; then
    partprobe "$(readlink -f "$DISK1")" "$(readlink -f "$DISK2")"
  fi
  udevadm settle

  PART1="${DISK1}-part1"
  PART2="${DISK2}-part1"
  if [ ! -b "$PART1" ] || [ ! -b "$PART2" ]; then
    echo "ERROR: Expected partitions $PART1 and $PART2 not found after partitioning." >&2
    exit 1
  fi

  echo "----Clearing stale partition signatures and creating LVM PV/VG/LV----"
  wipefs -a "$PART1" "$PART2"
  pvcreate -y "$PART1" "$PART2"
  vgcreate "$VG_NAME" "$PART1" "$PART2"
  lvcreate -l 100%FREE -n "$LV_NAME" "$VG_NAME"

  echo "----Formatting ${LV_DEV} as ext4 (-T largefile -m 0)----"
  mkfs.ext4 -L "$LV_NAME" -T largefile -m 0 "$LV_DEV"
else
  echo "LV ${VG_NAME}/${LV_NAME} already exists - skipping wipe/LVM/mkfs."
fi

echo "----Mounting ${EXPORT_PATH} persistently via UUID----"
mkdir -p "$EXPORT_PATH"
FS_UUID="$(blkid -s UUID -o value "$LV_DEV")"
if [ -z "$FS_UUID" ]; then
  echo "ERROR: Could not determine UUID for $LV_DEV" >&2
  exit 1
fi

if ! grep -qs " ${EXPORT_PATH} " /etc/fstab; then
  echo "UUID=${FS_UUID} ${EXPORT_PATH} ext4 defaults,noatime,nofail 0 2" >> /etc/fstab
fi
systemctl daemon-reload
mountpoint -q "$EXPORT_PATH" || mount "$EXPORT_PATH"
mountpoint -q "$EXPORT_PATH" || { echo "ERROR: $EXPORT_PATH is not mounted" >&2; exit 1; }

echo "----Creating media directories and setting ownership (1000:1000, 0775)----"
mkdir -p \
  "${EXPORT_PATH}/movies" \
  "${EXPORT_PATH}/tv" \
  "${EXPORT_PATH}/torrents/complete/movies" \
  "${EXPORT_PATH}/torrents/complete/tv" \
  "${EXPORT_PATH}/torrents/.mover-tmp"
chown -R 1000:1000 "$EXPORT_PATH"
chmod 0775 \
  "$EXPORT_PATH" \
  "${EXPORT_PATH}/movies" \
  "${EXPORT_PATH}/tv" \
  "${EXPORT_PATH}/torrents" \
  "${EXPORT_PATH}/torrents/complete" \
  "${EXPORT_PATH}/torrents/complete/movies" \
  "${EXPORT_PATH}/torrents/complete/tv" \
  "${EXPORT_PATH}/torrents/.mover-tmp"

if ! command -v exportfs >/dev/null 2>&1; then
  echo "----Installing nfs-kernel-server----"
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y nfs-kernel-server
fi

echo "----Configuring nfsd threads=32----"
mkdir -p /etc/nfs.conf.d
cat > /etc/nfs.conf.d/homelab.conf <<'EOF'
[nfsd]
threads=32
EOF

echo "----Exporting ${EXPORT_PATH} to K3s nodes----"
EXPORT_LINE="${EXPORT_PATH}"
for client in $NFS_CLIENTS; do
  EXPORT_LINE+=" ${client}(rw,async,no_subtree_check)"
done
mkdir -p /etc/exports.d
echo "$EXPORT_LINE" > /etc/exports.d/jellyfin-media-2.exports

systemctl enable --now nfs-server
systemctl restart nfs-server
exportfs -ra

echo "----Verification----"
exportfs -v | grep -F "$EXPORT_PATH"
echo "nfsd threads: $(cat /proc/fs/nfsd/threads)"
df -hT "$EXPORT_PATH"
echo "--- node3 HDD media export ready: 192.168.0.200:${EXPORT_PATH} ---"
