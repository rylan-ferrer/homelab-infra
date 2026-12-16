# Tailscale Networking & Split DNS (Terraform)

Declaratively manages Tailscale control-plane networking for homelab rebuilds so AdGuard Home DNS rewrites (`*.internal` and `*.lan`) work seamlessly over Tailscale from any tailnet device:

- Enables **MagicDNS** (`tailscale_dns_preferences`).
- Configures **Split DNS** (`tailscale_dns_split_nameservers`) routing `internal` and `lan` to AdGuard Home (`192.168.0.213`).
- Approves the `192.168.0.192/26` homelab subnet route (covering `.200`–`.253` and avoiding external `192.168.0.0/24` Wi-Fi conflicts) on HA Proxmox subnet routers `node1` and `node2` (`tailscale_device_subnet_routes`).

Kept as an independent stack from `infrastructure/terraform/` so Proxmox VM plans in HCP Terraform Cloud do not require Tailscale API credentials.

## Usage

```bash
export TAILSCALE_API_KEY="tskey-api-..."
cd infrastructure/terraform/tailscale
terraform init
terraform plan
terraform apply
```

> **Note:** On `node1` and `node2`, ensure `setup-scripts/proxmox-node-setup.sh` has enabled IP forwarding and Tailscale is advertising the subnet (`tailscale up --ssh --advertise-routes=192.168.0.192/26`) before applying.
