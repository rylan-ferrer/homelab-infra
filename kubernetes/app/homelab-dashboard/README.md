# Homelab Dashboard (`Nexus Control Plane`)

Modern, stylized service portal, live Kubernetes service directory, node telemetry monitor, and per-application storage inspector running on the K3s cluster at **`http://nexus.internal`** (`http://192.168.0.218`).

## Highlights

- **Local DNS (`nexus.internal`)**: Resolved via AdGuard Home (`192.168.0.213`) to `192.168.0.218` (`nexus.lan` kept as a backwards-compatible alias).
- **Dynamic Rotating WAN IP & Cloudflare DDNS**: Automatically queries Cloudflare's HTTPS trace endpoint (`1.1.1.1/32` & `1.0.0.1/32`) every 5 minutes (and on manual sync) so public-facing game servers like **Minecraft (`mc.outrunjanko.com` / `<WAN_IP>:25565`)** always display and copy both the Cloudflare DDNS hostname and your current public IP even after ISP rotation.
- **Live K3s Node Telemetry**: Queries Prometheus (`kube-prometheus-stack-prometheus`) for real-time per-node **CPU %**, **RAM used/total**, **Root disk used/total**, **uptime**, **load average**, and **scheduled pod counts** across all 7 nodes.
- **Per-Application Storage & Persistent Volumes**: Inspects Kubernetes `PersistentVolumeClaim`s / `PersistentVolume`s alongside a strictly `ReadOnlyMany` NFS mount (`storage.yml`) to display **real disk space consumed** vs. **provisioned capacity** per application, plus overall NAS pool utilization.

## Network Perimeter (LAN & Tailscale Only)

Access is restricted strictly to the local network (`192.168.0.0/16`) and Tailscale mesh (`100.64.0.0/10`, `fd7a:115c:a1e0::/48`, and Tailscale subnet routing via `node1`):

1. **Dedicated MetalLB LoadBalancer (`service.yml`)**: Uses `192.168.0.218` with `externalTrafficPolicy: Local` so pods see the real client IP without `kube-proxy` SNAT. No public `Ingress` or Cloudflare Tunnel hostname is attached.
2. **Kubernetes `NetworkPolicy` (`networkpolicy.yml`)**: Drops all pod-to-pod ingress (including `cloudflared` and `traefik` pods) and restricts TCP `8080` ingress exclusively to `192.168.0.0/16` and `100.64.0.0/10`. Outbound egress is restricted to internal cluster/LAN subnets plus `1.1.1.1/32` and `1.0.0.1/32` (`443/TCP`) for rotating WAN IP checks.
3. **Application Source-IP & Anti-Tunnel Guard (`configmap-backend.yml`)**: Rejects (`403 Forbidden`) any request carrying external tunnel/proxy headers (`CF-Connecting-IP`, `CF-Ray`, `CF-Visitor`, `True-Client-IP`, or non-private `X-Forwarded-For` hops) or originating outside LAN/Tailscale CIDRs.

## Automatic Service Discovery & Annotations

Any new `LoadBalancer`, `NodePort`, or `Ingress` service deployed to the cluster appears automatically. You can customize any `Service` declaratively using optional annotations:

```yaml
metadata:
  annotations:
    homelab.io/name: "My New App"
    homelab.io/subtitle: "Self-Hosted Service"
    homelab.io/description: "Short description displayed on the portal card."
    homelab.io/category: "media"        # network | media | printing | monitoring | platform
    homelab.io/icon: "cube"             # adguard | grafana | bambu | jellyfin | homeassistant | minecraft | traefik | prometheus | alertmanager | slicer | proxmox | kubernetes | cube
    homelab.io/accent: "#6366f1"        # Hex accent color
    homelab.io/url: "http://192.168.0.225:8080"
    homelab.io/use-wan-ip: "false"      # Set "true" to display/copy live rotating public WAN IP
    homelab.io/hidden: "false"          # Set "true" to hide a service from the portal
```

## Deploying

```bash
kubectl apply -k kubernetes/app/homelab-dashboard
```
