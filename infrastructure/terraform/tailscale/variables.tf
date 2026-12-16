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

variable "subnet_router_hostnames" {
  description = "Tailscale hostnames of the HA Proxmox subnet routers advertising the homelab subnet"
  type        = set(string)
  default     = ["node1", "node2"]
}

variable "lan_subnet_cidrs" {
  description = "Homelab subnet CIDRs approved on the Tailscale HA subnet routers (192.168.0.192/26 covers .200-.253 and avoids /24 Wi-Fi conflicts)"
  type        = list(string)
  default     = ["192.168.0.192/26"]
}
