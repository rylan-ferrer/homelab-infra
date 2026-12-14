variable "proxmox_node_name" {
  description = "The name of your Proxmox node, as shown in the Proxmox web UI sidebar"
  type        = string
  default     = "node3"
}

variable "image_datastore_id" {
  description = "Where cloud images get stored - check Datacenter > Storage in the web UI"
  type        = string
  default     = "local"
}

variable "template_datastore_id" {
  description = "Where template base disks live - stays local per-node, not moved to shared storage"
  type        = string
  default     = "local-lvm"
}

variable "vm_datastore_id" {
  description = "Datastore where cloned VM disks are placed"
  type        = string
  default     = "local-lvm"
}

variable "ssh_public_key_path" {
  description = "Path to the SSH public key injected into cloud-init templates"
  type        = string
  default     = "~/.ssh/id_ed25519.pub"
}

variable "proxmox_api_token" {
    description = "Proxmox API Token"
    type = string
    sensitive = true
}

variable "proxmox_ssh_password" {
  description = "Root password for SSH access to the Proxmox node (used for disk import operations)"
  type        = string
  sensitive   = true
}

variable "proxmox_endpoint" {
  description = "Local LAN or Tailscale Proxmox VE API URL for node3 (e.g. https://192.168.0.200:8006 — never a public Cloudflare domain)"
  type        = string
}

variable "gateway_ip" {
  description = "Router gatway IP" 
  type        = string
  sensitive   = true      
}

variable "dns_ip" {
  description = "IP(s) for DNS resolution (e.g. AdGuard Home at 192.168.0.213)"
  type        = list(string)
  sensitive   = true
}


variable "control_plane_ips" {
  description = "IPs for control plane VMs"
  type        = list(string)
  sensitive   = true      
}


variable "worker_ips" {
  description = "IPs for worker VMs"
  type        = list(string)
  sensitive   = true      
}
