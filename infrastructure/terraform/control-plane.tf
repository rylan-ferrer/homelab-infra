resource "proxmox_virtual_environment_vm" "control_plane" {
  count     = 3
  name      = "k3s-cp-${count.index + 1}"
  node_name = local.control_plane_nodes[count.index]

  clone {
    vm_id        = proxmox_virtual_environment_vm.ubuntu_template[local.control_plane_nodes[count.index]].vm_id
    node_name    = local.control_plane_nodes[count.index]
    datastore_id = var.vm_datastore_id
  }

  lifecycle {
    ignore_changes = [clone]
  }

  agent {
    enabled = true
  }

  operating_system {
    type = "l26"
  }

  cpu {
    cores = 2
    type  = "host"
  }

  scsi_hardware = "virtio-scsi-single"

  memory {
    dedicated = 2048
    floating  = 0
  }

  disk {
    datastore_id = var.vm_datastore_id
    interface    = "scsi0"
    size         = 20
    iothread     = true
    ssd          = true
    discard      = "on"
  }

  initialization {
    ip_config {
      ipv4 {
        address = "${local.control_plane_ips[count.index]}/24"
        gateway = local.gateway

      }
    }
    dns {
      servers = local.dns_servers
    }
    vendor_data_file_id = proxmox_virtual_environment_file.qemu_agent_config[local.control_plane_nodes[count.index]].id
  }
}