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

# Look up the HA Proxmox subnet router nodes (node1 & node2) and approve the homelab route on each
data "tailscale_device" "subnet_router" {
  for_each = var.subnet_router_hostnames
  hostname = each.value
  wait_for = "60s"
}

resource "tailscale_device_subnet_routes" "homelab_lan" {
  for_each  = data.tailscale_device.subnet_router
  device_id = each.value.node_id
  routes    = var.lan_subnet_cidrs
}
