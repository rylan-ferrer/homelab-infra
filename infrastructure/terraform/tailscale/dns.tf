# Enable MagicDNS tailnet-wide
resource "tailscale_dns_preferences" "magic_dns" {
  magic_dns = true
}

# Route all *.internal and *.lan queries across the tailnet to AdGuard Home (192.168.0.213)
resource "tailscale_dns_split_nameservers" "adguard_homelab" {
  for_each = var.split_dns_domains

  lifecycle {
    create_before_destroy = true
  }

  domain      = each.value
  nameservers = [var.adguard_dns_ip]
}

# Look up the Proxmox subnet router node (node1) and approve its 192.168.0.0/24 LAN route
data "tailscale_device" "subnet_router" {
  hostname = var.subnet_router_hostname
  wait_for = "60s"
}

resource "tailscale_device_subnet_routes" "homelab_lan" {
  device_id = data.tailscale_device.subnet_router.node_id
  routes    = var.lan_subnet_cidrs
}
