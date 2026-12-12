# Homelab Dashboard (`Nexus Control Plane`)

Modern, stylized service portal and live Kubernetes service directory running on the K3s cluster at **`http://192.168.0.218`**.

## Network Perimeter (LAN & Tailscale Only)

Access is restricted strictly to the local network (`192.168.0.0/16`) and Tailscale mesh (`100.64.0.0/10`, `fd7a:115c:a1e0::/48`, and Tailscale subnet routing via `node1`):

1. **Dedicated MetalLB LoadBalancer (`service.yml`)**: Uses `192.168.0.218` with `externalTrafficPolicy: Local` so pods see the real client IP without `kube-proxy` SNAT. No public `Ingress` or Cloudflare Tunnel hostname is attached.
2. **Kubernetes `NetworkPolicy` (`networkpolicy.yml`)**: Drops all pod-to-pod ingress (including `cloudflared` and `traefik` pods) and restricts TCP `8080` ingress exclusively to `192.168.0.0/16` and `100.64.0.0/10`. Outbound internet egress (`0.0.0.0/0`) is also blocked.
3. **Application Source-IP & Anti-Tunnel Guard (`configmap-backend.yml`)**: Rejects (`403 Forbidden`) any request carrying external tunnel/proxy headers (`CF-Connecting-IP`, `CF-Ray`, `CF-Visitor`, `True-Client-IP`, or non-private `X-Forwarded-For` hops) or originating outside LAN/Tailscale CIDRs.

## Automatic Service Discovery & Annotations

The backend queries the Kubernetes API (`Services`, `Endpoints`, `Ingresses`, `Nodes`, `Pods`) via a read-only `ServiceAccount` (`rbac.yml`) and probes live TCP latency. Any new `LoadBalancer`, `NodePort`, or `Ingress` service deployed to the cluster appears automatically.

You can customize any `Service` declaratively using optional annotations:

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
    homelab.io/hidden: "false"          # Set "true" to hide a service from the portal
```

## Deploying

```bash
kubectl apply -k kubernetes/app/homelab-dashboard
```
