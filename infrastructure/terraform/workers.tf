resource "proxmox_virtual_environment_vm" "worker" {
  count     = 4
  name      = "k3s-worker-${count.index + 1}"
  node_name = local.worker_nodes[count.index]

clone {
    vm_id        = proxmox_virtual_environment_vm.ubuntu_template[local.worker_nodes[count.index]].vm_id
    node_name    = local.worker_nodes[count.index]
    datastore_id = var.vm_datastore_id
  }

  agent {
    enabled = true
  }

  operating_system {
    type = "l26"
  }

  cpu {
    cores = [4, 8, 4, 4][count.index]
    type  = "host"
  }

  memory {
    dedicated = [10240, 10240, 10240, 14336][count.index]
    floating  = 0
  }

  scsi_hardware = "virtio-scsi-single"

initialization {
    ip_config {
      ipv4 {
        address = "${local.worker_ips[count.index]}/24"
        gateway = local.gateway
      }
    }
    dns {
      servers = local.dns_servers
    }
    vendor_data_file_id = proxmox_virtual_environment_file.qemu_agent_config[local.worker_nodes[count.index]].id
  }

  lifecycle {
    ignore_changes = [clone]
  }
}