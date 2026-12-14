variable "tailscale_api_key" {
  description = "Tailscale API key (optional if TAILSCALE_API_KEY or OAuth env vars are set)"
  type        = string
  sensitive   = true
  default     = null
}

variable "tailscale_tailnet" {
  description = "Tailscale tailnet name or '-' for the default tailnet"
  type        = string
  default     = "-"
}

variable "adguard_dns_ip" {
  description = "MetalLB IP address of AdGuard Home serving local *.internal and *.lan DNS rewrites"
  type        = string
  default     = "192.168.0.213"
}

variable "split_dns_domains" {
  description = "Private homelab domains routed to AdGuard Home via Tailscale Split DNS"
  type        = set(string)
  default     = ["internal", "lan"]
}

variable "subnet_router_hostname" {
  description = "Tailscale hostname of the Proxmox subnet router advertising the LAN subnet"
  type        = string
  default     = "node1"
}

variable "lan_subnet_cidrs" {
  description = "LAN subnet CIDRs approved on the Tailscale subnet router"
  type        = list(string)
  default     = ["192.168.0.0/24"]
}
