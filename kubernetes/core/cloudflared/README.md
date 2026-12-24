# Cloudflare Tunnel (`cloudflared`) Hardened Deployment & Egress Perimeter

Deploys `cloudflared` under Pod Security Admission `restricted` (non-root UID `65532`, read-only root filesystem, dropped capabilities, `automountServiceAccountToken: false`, pinned image digest) and restricts outbound network access to a **strict explicit allowlist** of externally exposed workloads.

## What Is Allowed

- **Cloudflare Edge**: Public internet `TCP/UDP 7844` and `TCP 443` (excluding RFC1918, Tailscale CGNAT `100.64.0.0/10`, and link-local `169.254.0.0/16`).
- **Cluster DNS**: `UDP/TCP 53` strictly to K3s CoreDNS (`kube-system`, `k8s-app: kube-dns`).
- **Explicitly Exposed Apps Only**:
  - `opengym` (`namespace: opengym`, `app: opengym`) on `TCP 8080`
  - `donetick` (`namespace: donetick`, `app: donetick`) on `TCP 2021`

## What Is Blocked

- All other in-cluster pods and Services (Prometheus, Alertmanager, Loki, Grafana, Traefik dashboard, AdGuard Home, Home Assistant, `*arr` stack, `pve-exporter`, Minecraft RCON, K3s API `10.43.0.1`).
- All Proxmox VE hosts (`192.168.0.200`–`192.168.0.203`), `kube-vip` (`192.168.0.211`), LAN hosts, and Tailscale mesh (`100.64.0.0/10`).
- All inbound traffic to `cloudflared` pods.

## Exposing a New App

To expose a new app via Cloudflare Tunnel, add a corresponding `namespaceSelector` + `podSelector` + target `port` egress rule to `networkpolicy.yml`, then apply:

```bash
kubectl apply -k kubernetes/core/cloudflared
```

## Cloudflare Zero Trust Cleanup

Because `cloudflared` runs as a remotely-managed tunnel (`--token`), keep only intended Public Hostname routes (`gym.outrunjanko.com`, `donetick.outrunjanko.com`) in **Cloudflare Zero Trust → Networks → Tunnels → `<your-tunnel>` → Public Hostname**.
