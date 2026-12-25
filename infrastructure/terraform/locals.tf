locals {
  # Move k3s-cp-2 off node2 (93.3% RAM due to VFIO-pinned worker-2) onto node4 (7.1 GiB free).
  # IMPORTANT: Migrate VM 106 in Proxmox first (qm migrate 106 node4 --with-local-disks) before terraform apply.
  control_plane_nodes = ["node1", "node4", "node3"]
  worker_nodes        = ["node1", "node2", "node3", "node4"]

  control_plane_ips = var.control_plane_ips
  worker_ips        = var.worker_ips

  gateway     = var.gateway_ip
  dns_servers = var.dns_ip
}