# Cloudflare Tunnel (`cloudflared`) Egress Perimeter

Restricts outbound network access from `cloudflared` pods in the `cloudflared` namespace so the Cloudflare Tunnel cannot proxy traffic to bare-metal Proxmox VE hypervisors or other private LAN/Tailscale management endpoints.

## What Is Blocked

- **Proxmox VE Hosts**: `192.168.0.200` (`node3`), `192.168.0.201` (`node2`), `192.168.0.202` (`node4`), and `192.168.0.203` (`node1` / `proxmox.internal`) on all ports (including `:8006` web UI/API and `:22` SSH).
- **Kubernetes Control Plane**: `192.168.0.211` (`kube-vip` `:6443`) and `10.43.0.1` (`kubernetes` ClusterIP).
- **Nexus Homelab Dashboard**: `192.168.0.218` (strictly LAN/Tailscale-only).
- **Tailscale Mesh & Other LAN Hosts**: All `100.64.0.0/10` addresses and any `192.168.0.0/16` IP outside the MetalLB pool.

## What Remains Allowed

- **Cloudflare Edge**: Public internet `TCP/UDP 7844` and `TCP 443`.
- **Cluster DNS**: `UDP/TCP 53` to K3s CoreDNS.
- **Kubernetes Workloads**: Cluster pod/service CIDRs (`10.42.0.0/16`, `10.43.0.0/16` except `10.43.0.1/32`) and MetalLB LoadBalancer IPs (`192.168.0.212`–`192.168.0.253`, excluding `192.168.0.218`).
- **Proxmox Monitoring (`pve-exporter`)**: Unaffected, because this policy only targets `app: cloudflared` in the `cloudflared` namespace.

## Applying to an Existing Cluster

```bash
kubectl apply -k kubernetes/core/cloudflared
```

## Cloudflare Zero Trust Cleanup

Because `cloudflared` runs as a remotely-managed tunnel (`--token`), also delete the Proxmox Public Hostname route in **Cloudflare Zero Trust → Networks → Tunnels → `<your-tunnel>` → Public Hostname** and remove its corresponding DNS `CNAME` record in **Cloudflare DNS** so the public subdomain no longer resolves.
