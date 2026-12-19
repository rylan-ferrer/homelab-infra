resource "proxmox_virtual_environment_vm" "ubuntu_template" {
  for_each = toset(concat(local.control_plane_nodes, local.worker_nodes))

  name      = "ubuntu-2404-template-${each.value}"
  node_name = each.value
  template  = true
  started   = false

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

  memory {
    dedicated = 2048
  }

  scsi_hardware = "virtio-scsi-single"

  disk {
    datastore_id = var.template_datastore_id
    file_id      = proxmox_download_file.ubuntu_cloud_image[each.value].id
    interface    = "scsi0"
    size         = 20
    iothread     = true
    ssd          = each.value != "node4"
    discard      = each.value != "node4" ? "on" : "ignore"
  }

  network_device {
    bridge = "vmbr0"
  }

  initialization {
    vendor_data_file_id = proxmox_virtual_environment_file.qemu_agent_config[each.value].id

    user_account {
      username = "ubuntu"
      keys     = [trimspace(file(pathexpand(var.ssh_public_key_path)))]
    }
  }
}