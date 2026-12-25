#!/bin/bash
set -euo pipefail
# Declaratively tightens legacy /24 NFS exports on node4 (192.168.0.202) to explicit host allowlists.
# Run as root on node4.

PVE_NODES="192.168.0.200 192.168.0.201 192.168.0.202 192.168.0.203"
K3S_NODES="192.168.0.204 192.168.0.205 192.168.0.206 192.168.0.207 192.168.0.208 192.168.0.209 192.168.0.210"

build_line() {
  local path="$1" opts="$2" clients="$3" line="$1"
  for c in $clients; do line+=" ${c}(${opts})"; done
  echo "$line"
}

cp -a /etc/exports "/etc/exports.bak.$(date +%Y%m%d-%H%M%S)"
cat <<EOF > /etc/exports
# Managed by homelab-infra/setup-scripts/nfs-hdd-node4-exports.sh
# Proxmox cluster storage: restricted to PVE hypervisors only
$(build_line "/srv/nfs/proxmox-storage" "rw,sync,no_subtree_check,no_root_squash" "$PVE_NODES")
# Media & K8s app storage: restricted to k3s VMs with root_squash
$(build_line "/srv/nfs/jellyfin-media" "rw,async,no_subtree_check,root_squash" "$K3S_NODES")
$(build_line "/srv/nfs/k8s-apps" "rw,sync,no_subtree_check,root_squash" "$K3S_NODES")
EOF

exportfs -ra
exportfs -v
