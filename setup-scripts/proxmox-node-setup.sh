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

echo "----Installing Tailscale----"
curl -fsSL https://tailscale.com/install.sh | sh

echo "--- Setup Complete ---"
echo "Next steps (auth key intentionally not automated here - keep it out of scripts):"
echo "  On node1 & node2 (HA Tailscale homelab subnet routers for AdGuard Split DNS):"
echo "    tailscale up --authkey=<your-key> --ssh --advertise-routes=192.168.0.192/26"
echo "  On node3 / node4:"
echo "    tailscale up --authkey=<your-key> --ssh"
