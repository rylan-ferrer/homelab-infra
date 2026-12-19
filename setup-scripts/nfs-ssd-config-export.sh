#!/bin/bash
set -euo pipefail

# Creates an SSD-backed NFS export on node1 (192.168.0.203) for Kubernetes
# application config volumes (StorageClass "nfs-ssd").
#
# The bulk media NFS pools stay on node4 (192.168.0.202). This export is only
# meant for small, latency-sensitive app state (SQLite DBs, config dirs).
#
# The volume is carved out of an existing SSD-backed Proxmox storage pool.
# ZFS and LVM-thin are both supported; the pool type is auto-detected.
#
# Usage (run as root on node1):
#   # ZFS pool on the SSD:
#   sudo SSD_POOL=rpool ./nfs-ssd-config-export.sh
#   # LVM-thin pool on the SSD (VG/THINPOOL):
#   sudo SSD_POOL=pve/data SIZE=40G ./nfs-ssd-config-export.sh
#
# Tip: `pvesm status` and `cat /etc/pve/storage.cfg` show the pool behind each
# Proxmox storage ID.

SSD_POOL="${SSD_POOL:?Set SSD_POOL to the SSD-backed ZFS pool (e.g. rpool) or LVM-thin pool (e.g. pve/data)}"
SIZE="${SIZE:-40G}"                 # LVM-thin only (ZFS dataset gets a quota of the same size)
VOLUME_NAME="${VOLUME_NAME:-k8s-config}"
EXPORT_PATH="${EXPORT_PATH:-/srv/nfs/k8s-config}"
# K3s control-plane (.204-.206) and worker (.207-.210) VMs only.
NFS_CLIENTS="${NFS_CLIENTS:-192.168.0.204 192.168.0.205 192.168.0.206 192.168.0.207 192.168.0.208 192.168.0.209 192.168.0.210}"

assert_ssd() {
  # $1 = block device or partition; fails if any backing disk is rotational.
  local dev="$1" rota
  # -s walks from the device up to its parent disk(s).
  for rota in $(lsblk -s -n -o ROTA "$dev"); do
    if [ "$rota" = "1" ]; then
      echo "ERROR: $dev is backed by a rotational disk - refusing to use it for the SSD config volume." >&2
      lsblk -s -o NAME,ROTA,SIZE,MODEL "$dev" >&2
      exit 1
    fi
  done
}

echo "----Installing NFS server----"
apt-get update
DEBIAN_FRONTEND=noninteractive apt-get install -y nfs-kernel-server

if zpool list -H "${SSD_POOL%%/*}" >/dev/null 2>&1; then
  echo "----Detected ZFS pool ${SSD_POOL}----"
  for vdev in $(zpool list -H -v -P "${SSD_POOL%%/*}" | awk '$1 ~ /^\/dev\// {print $1}'); do
    assert_ssd "$vdev"
  done
  DATASET="${SSD_POOL}/${VOLUME_NAME}"
  if ! zfs list -H "$DATASET" >/dev/null 2>&1; then
    # Small-file / SQLite friendly settings.
    zfs create \
      -o mountpoint="$EXPORT_PATH" \
      -o quota="$SIZE" \
      -o compression=lz4 \
      -o atime=off \
      -o xattr=sa \
      -o recordsize=16K \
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

# The provisioner pod runs as uid/gid 1000 (non-root) and must be able to
# create per-PVC directories at the export root.
chown 1000:1000 "$EXPORT_PATH"
chmod 0755 "$EXPORT_PATH"

echo "----Exporting ${EXPORT_PATH} to K3s nodes----"
# no_root_squash: nfs-subdir-external-provisioner and the linuxserver.io
# images create/chown per-PVC directories as root.
EXPORT_LINE="${EXPORT_PATH}"
for client in $NFS_CLIENTS; do
  EXPORT_LINE+=" ${client}(rw,sync,no_subtree_check,no_root_squash)"
done
mkdir -p /etc/exports.d
echo "$EXPORT_LINE" > /etc/exports.d/k8s-config.exports

systemctl enable --now fstrim.timer
systemctl enable --now nfs-server
exportfs -ra
exportfs -v | grep -F "$EXPORT_PATH"

echo "--- SSD config export ready: 192.168.0.203:${EXPORT_PATH} ---"
echo "Next: apply kubernetes/core/nfs-ssd-provisioner/nfs-ssd-provisioner.yml"
echo "      and follow kubernetes/migrations/config-to-ssd/README.md"
