#!/bin/bash
set -euo pipefail

# Creates an SSD-backed NFS export on node1 (192.168.0.203) for staging
# qBittorrent downloads before media-mover transfers completed releases to the
# node4 HDD pool (/srv/nfs/jellyfin-media) when Jellyfin is idle.
#
# Usage (run as root on node1):
#   sudo SSD_POOL=pve/data SIZE=100G ./nfs-ssd-media-staging-export.sh

SSD_POOL="${SSD_POOL:-pve/data}"
SIZE="${SIZE:-100G}"
VOLUME_NAME="${VOLUME_NAME:-media-staging}"
EXPORT_PATH="${EXPORT_PATH:-/srv/nfs/media-staging}"
# K3s control-plane (.204-.206) and worker (.207-.210) VMs only.
NFS_CLIENTS="${NFS_CLIENTS:-192.168.0.204 192.168.0.205 192.168.0.206 192.168.0.207 192.168.0.208 192.168.0.209 192.168.0.210}"

assert_ssd() {
  local dev="$1" rota
  for rota in $(lsblk -s -n -o ROTA "$dev"); do
    if [ "$rota" = "1" ]; then
      echo "ERROR: $dev is backed by a rotational disk - refusing to use it for SSD media staging." >&2
      lsblk -s -o NAME,ROTA,SIZE,MODEL "$dev" >&2
      exit 1
    fi
  done
}

if ! command -v exportfs >/dev/null 2>&1; then
  echo "----Installing NFS server----"
  apt-get update
  DEBIAN_FRONTEND=noninteractive apt-get install -y nfs-kernel-server
fi

if zpool list -H "${SSD_POOL%%/*}" >/dev/null 2>&1; then
  echo "----Detected ZFS pool ${SSD_POOL}----"
  for vdev in $(zpool list -H -v -P "${SSD_POOL%%/*}" | awk '$1 ~ /^\/dev\// {print $1}'); do
    assert_ssd "$vdev"
  done
  DATASET="${SSD_POOL}/${VOLUME_NAME}"
  if ! zfs list -H "$DATASET" >/dev/null 2>&1; then
    zfs create \
      -o mountpoint="$EXPORT_PATH" \
      -o quota="$SIZE" \
      -o compression=off \
      -o atime=off \
      -o xattr=sa \
      -o recordsize=1M \
      "$DATASET"
  else
    echo "Dataset $DATASET already exists - leaving it as is."
  fi
elif lvs "${SSD_POOL}" >/dev/null 2>&1; then
  echo "----Detected LVM-thin pool ${SSD_POOL}----"
  VG="${SSD_POOL%%/*}"
  for pv in $(pvs --noheadings -o pv_name -S vg_name="$VG"); do
    assert_ssd "$pv"
  done
  LV_DEV="/dev/${VG}/${VOLUME_NAME}"
  if ! lvs "${VG}/${VOLUME_NAME}" >/dev/null 2>&1; then
    lvcreate -V "$SIZE" -T "$SSD_POOL" -n "$VOLUME_NAME"
    mkfs.ext4 -L "$VOLUME_NAME" -E discard "$LV_DEV"
    tune2fs -m 0 "$LV_DEV"
  else
    echo "LV ${VG}/${VOLUME_NAME} already exists - leaving it as is."
  fi
  mkdir -p "$EXPORT_PATH"
  if ! grep -qs " ${EXPORT_PATH} " /etc/fstab; then
    echo "${LV_DEV} ${EXPORT_PATH} ext4 defaults,noatime,nofail 0 2" >> /etc/fstab
  fi
  systemctl daemon-reload
  mountpoint -q "$EXPORT_PATH" || mount "$EXPORT_PATH"
else
  echo "ERROR: ${SSD_POOL} is neither a ZFS pool/dataset nor an LVM-thin pool (VG/THINPOOL)." >&2
  exit 1
fi

mountpoint -q "$EXPORT_PATH" || { echo "ERROR: $EXPORT_PATH is not mounted" >&2; exit 1; }

# Pre-create qBittorrent / media-mover staging directories owned by uid/gid 1000.
mkdir -p \
  "${EXPORT_PATH}/incomplete" \
  "${EXPORT_PATH}/complete/movies" \
  "${EXPORT_PATH}/complete/tv"
chown -R 1000:1000 "$EXPORT_PATH"
chmod 0775 \
  "$EXPORT_PATH" \
  "${EXPORT_PATH}/incomplete" \
  "${EXPORT_PATH}/complete" \
  "${EXPORT_PATH}/complete/movies" \
  "${EXPORT_PATH}/complete/tv"

echo "----Exporting ${EXPORT_PATH} to K3s nodes----"
EXPORT_LINE="${EXPORT_PATH}"
for client in $NFS_CLIENTS; do
  # All media workloads (qbittorrent, media-mover, sonarr, radarr) run as UID 1000; enforce root_squash
  EXPORT_LINE+=" ${client}(rw,async,no_subtree_check,root_squash)"
done
mkdir -p /etc/exports.d
echo "$EXPORT_LINE" > /etc/exports.d/media-staging.exports

mkdir -p /etc/systemd/system/fstrim.timer.d
cat <<'EOF' > /etc/systemd/system/fstrim.timer.d/override.conf
[Timer]
OnCalendar=
OnCalendar=*-*-* 00/4:00:00
RandomizedDelaySec=15m
EOF
systemctl daemon-reload
systemctl enable --now fstrim.timer

cat <<'EOF' > /etc/sysctl.d/99-homelab-io.conf
# Keep async NFS writeback bursts small so shared SATA SSD doesn't stall k3s-cp-1 etcd fdatasync
vm.dirty_background_bytes = 67108864
vm.dirty_bytes = 268435456

# Reduce unnecessary swapping onto pve-swap (same SATA SSD as k3s-cp-1)
vm.swappiness = 10
EOF
sysctl -p /etc/sysctl.d/99-homelab-io.conf

systemctl enable --now nfs-server
exportfs -ra
exportfs -v | grep -F "$EXPORT_PATH"

echo "--- SSD media staging export ready: 192.168.0.203:${EXPORT_PATH} ---"
