#!/bin/bash
set -euxo pipefail

# Run this once on every new Proxmox physical host, right after the initial
# Proxmox install and before joining it to the cluster.
# Usage: sudo ./proxmox-node-setup.sh

echo "----Disabling Proxmox enterprise repos (require paid subscription)----"
for repo_file in /etc/apt/sources.list.d/pve-enterprise.sources /etc/apt/sources.list.d/ceph.sources; do
  if [ -f "$repo_file" ] && ! grep -q "^Enabled: false" "$repo_file"; then
    echo "Enabled: false" >> "$repo_file"
    echo "Disabled: $repo_file"
  fi
done

echo "----Adding free no-subscription repo----"
echo "deb http://download.proxmox.com/debian/pve trixie pve-no-subscription" \
  > /etc/apt/sources.list.d/pve-no-subscription.list

apt-get update

echo "----Ensuring Proxmox is NOT exposed via a host Cloudflare Tunnel----"
if systemctl list-unit-files cloudflared.service >/dev/null 2>&1; then
  systemctl disable --now cloudflared.service || true
fi

echo "----Enabling IP forwarding for Tailscale subnet routing----"
cat <<'EOF' > /etc/sysctl.d/99-tailscale.conf
net.ipv4.ip_forward = 1
net.ipv6.conf.all.forwarding = 1
EOF
sysctl -p /etc/sysctl.d/99-tailscale.conf

echo "----Tuning host VM swap & dirty writeback across all Proxmox nodes----"
cat <<'EOF' > /etc/sysctl.d/99-homelab-vm-memory.conf
# Prevent Linux page cache (NFS) from pushing QEMU VM memory into swap (fixes 2-4 GiB swap on node3/node4)
vm.swappiness = 10
vm.dirty_background_bytes = 67108864
vm.dirty_bytes = 268435456
EOF
sysctl -p /etc/sysctl.d/99-homelab-vm-memory.conf

echo "----Enabling KSM (Kernel Samepage Merging) for Ubuntu k3s VMs----"
systemctl enable --now ksmtuned || true
echo 1 > /sys/kernel/mm/ksm/run || true

echo "----Installing Tailscale----"
curl -fsSL https://tailscale.com/install.sh | sh

echo "--- Setup Complete ---"
echo "Next steps (auth key intentionally not automated here - keep it out of scripts):"
echo "  On node1 & node2 (HA Tailscale homelab subnet routers for AdGuard Split DNS):"
echo "    tailscale up --authkey=<your-key> --ssh --advertise-routes=192.168.0.192/26"
echo "  On node3 / node4:"
echo "    tailscale up --authkey=<your-key> --ssh"
