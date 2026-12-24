# homelab-infra

Infrastructure-as-Code repository for my 4-node Proxmox VE and 7-node HA K3s homelab cluster.

## Architecture

### System Architecture Overview

```mermaid
flowchart TD
    %% Custom Styling
    classDef hypervisor fill:#2d3748,stroke:#4a5568,stroke-width:2px,color:#fff;
    classDef infra fill:#2b6cb0,stroke:#2c5282,stroke-width:2px,color:#fff;
    classDef platform fill:#2f855a,stroke:#276749,stroke-width:2px,color:#fff;
    classDef app fill:#4a5568,stroke:#718096,stroke-width:1px,color:#fff;

    subgraph Layer1 ["1. Bare Metal & Hypervisor (LAN / Tailscale Only)"]
        PVE["Proxmox VE Cluster (node1–node4)<br><small>setup-scripts/ · HA Tailscale Subnet Routers (node1 &amp; node2) · NFS NAS (node4) · SSD config NFS (node1)</small>"]:::hypervisor
    end

    subgraph Layer2 ["2. Provisioning & Configuration (IaC)"]
        TF["Terraform<br><small>Proxmox VMs (infrastructure/terraform/) &amp; Tailscale Split DNS (tailscale/)</small>"]:::infra
        ANS["Ansible Playbooks<br><small>k3s-install.yml · monitoring.yml · apps-and-dns.yml</small>"]:::infra
    end

    subgraph Layer3 ["3. K3s Kubernetes Platform"]
        VIP["kube-vip<br><small>Control-Plane HA VIP (.211)</small>"]:::platform
        MLB["MetalLB<br><small>LoadBalancer Pool (.212–.253)</small>"]:::platform
        CERT["cert-manager<br><small>Let's Encrypt DNS-01</small>"]:::platform
        CF["cloudflared + NetworkPolicy<br><small>Public Tunnel (Proxmox &amp; LAN Blocked)</small>"]:::platform
        NFS["nfs-provisioner + nfs-ssd-provisioner<br><small>Dynamic PVC Storage (media on node4 · app config on node1 SSD)</small>"]:::platform
        MON["Monitoring Stack<br><small>Prometheus · Grafana · PVE Exporter · Discord Alerts</small>"]:::platform
    end

    subgraph Layer4 ["4. Application Workloads"]
        direction LR
        APP_PORTAL["Homelab Portal<br>• Nexus Dashboard (nexus.internal)"]:::app
        APP_NET["Network &amp; Smart Home<br>• AdGuard Home (adguard.internal)<br>• Home Assistant (homeassist.internal)<br>• Donetick (donetick.internal / donetick.outrunjanko.com)<br>• openGym (gym.outrunjanko.com)"]:::app
        APP_MEDIA["Media &amp; Games<br>• Jellyfin (jellyfin.internal) &amp; Arr Stack (media ns)<br>• Seerr · Radarr · Sonarr · Prowlarr · qBittorrent (ProtonVPN) · Bazarr<br>• Minecraft Server (minecraft.internal)"]:::app
        APP_PRINT["3D Printing Tools<br>• BambuBuddy (bambuddy.internal)<br>• Bambu Studio Slicer API"]:::app
    end

    %% Flow Connections
    PVE --> TF
    TF --> ANS
    ANS --> Layer3
    Layer3 --> Layer4
```

---

### Network Flow Architecture

```mermaid
flowchart TD
    %% Custom Styling
    classDef client fill:#1e293b,stroke:#475569,stroke-width:2px,color:#fff;
    classDef edge fill:#0f766e,stroke:#14b8a6,stroke-width:2px,color:#fff;
    classDef lb fill:#1d4ed8,stroke:#3b82f6,stroke-width:2px,color:#fff;
    classDef k8s fill:#334155,stroke:#64748b,stroke-width:2px,color:#fff;
    classDef storage fill:#b45309,stroke:#f59e0b,stroke-width:2px,color:#fff;

    subgraph CLIENTS ["Client Layer"]
        LAN_CLIENTS["Local LAN Devices (192.168.0.0/24)"]:::client
        TS_CLIENTS["Remote Tailscale Devices (Split DNS: internal &amp; lan)"]:::client
        PUB_CLIENTS["Public Internet (Minecraft WAN :25565 only)"]:::client
    end

    subgraph INGRESS_LAYER ["Network Ingress, DNS &amp; Perimeter"]
        TS_ROUTER["node1 &amp; node2 HA Tailscale Subnet Routers<br><small>Advertises 192.168.0.192/26 (.200–.253)</small>"]:::edge
        DNS["AdGuard Home (192.168.0.213)<br><small>LAN &amp; Tailscale Split DNS (*.internal / *.lan)</small>"]:::edge
        CF_TUNNEL["Cloudflare Tunnel (cloudflared)<br><small>Egress NetworkPolicy blocks Proxmox &amp; LAN</small>"]:::edge
        VIP["kube-vip (192.168.0.211)<br><small>K3s HA API Virtual IP</small>"]:::lb
        MLB["MetalLB (192.168.0.212–.253)<br><small>L2 LoadBalancer IP Pool</small>"]:::lb
    end

    subgraph CLUSTER_VMS ["K3s Cluster &amp; Proxmox Hosts"]
        direction TB
        CP_NODES["K3s Control-Plane (k3s-cp-1..3)"]:::k8s
        WORKER_NODES["K3s Workers (k3s-worker-1..4)"]:::k8s
        PVE_HOSTS["Proxmox VE Hosts (.200–.203)<br><small>Strictly LAN / Tailscale Only</small>"]:::k8s
    end

    subgraph STORAGE_NET ["Storage Layer"]
        NFS_SERVER["NFS Server / NAS (node4 · 192.168.0.202)<br><small>Media libraries</small>"]:::storage
        NFS_PROV["nfs-provisioner<br><small>StorageClass nfs-client</small>"]:::storage
        SSD_SERVER["SSD NFS Server (node1 · 192.168.0.203)<br><small>/srv/nfs/k8s-config · app config &amp; state</small>"]:::storage
        SSD_PROV["nfs-ssd-provisioner<br><small>StorageClass nfs-ssd</small>"]:::storage
    end

    subgraph K8S_SERVICES ["Exposed Applications"]
        direction LR
        SVC_PORTAL["Nexus Dashboard · Grafana<br><small>LAN &amp; Tailscale Only</small>"]:::k8s
        SVC_HOME["Home Assistant · AdGuard<br><small>LAN &amp; Tailscale</small>"]:::k8s
        SVC_MEDIA["Jellyfin · Minecraft<br><small>LAN / Tailscale / Public</small>"]:::k8s
        SVC_PRINT["BambuBuddy · Slicer API<br><small>LAN &amp; Tailscale</small>"]:::k8s
    end

    %% Networking Flow
    TS_CLIENTS -->|Split DNS &amp; 192.168.0.192/26| TS_ROUTER
    TS_ROUTER --> DNS
    TS_ROUTER --> MLB
    TS_ROUTER --> PVE_HOSTS

    LAN_CLIENTS -->|DNS :53| DNS
    LAN_CLIENTS -->|kubectl :6443| VIP
    LAN_CLIENTS -->|App Traffic| MLB
    LAN_CLIENTS -->|Web UI :8006| PVE_HOSTS

    PUB_CLIENTS -.->|Optional future tunnel routes| CF_TUNNEL
    CF_TUNNEL -.->|ClusterIP only (no Proxmox/LAN)| SVC_MEDIA

    VIP --> CP_NODES
    MLB --> K8S_SERVICES
    CP_NODES <-->|Flannel CNI| WORKER_NODES
    WORKER_NODES --- K8S_SERVICES

    K8S_SERVICES -.->|PVCs| NFS_PROV
    NFS_PROV <-->|NFS :2049| NFS_SERVER
    K8S_SERVICES -.->|Config PVCs| SSD_PROV
    SSD_PROV <-->|NFS :2049| SSD_SERVER
```

---

## Internal DNS & Tailscale Split DNS Directory

All internal services are resolved via **AdGuard Home (`192.168.0.213`)** on the local LAN and over **Tailscale Split DNS** (`internal` and `lan` → `192.168.0.213`, routed with HA failover through `node1` and `node2` advertising `192.168.0.192/26`).

| Service | Local / Tailscale Address | IP & Port | Exposure |
| --- | --- | --- | --- |
| **Nexus Dashboard** | `http://nexus.internal` | `192.168.0.218:80` | LAN & Tailscale only |
| **AdGuard Home** | `http://adguard.internal` | `192.168.0.213:80` / `:53` | LAN & Tailscale |
| **BambuBuddy** | `http://bambuddy.internal` | `192.168.0.214:80` | LAN & Tailscale |
| **Jellyfin** | `http://jellyfin.internal` | `192.168.0.215:80` | **LAN & Tailscale only** (no Cloudflare exposure) |
| **Seerr** | `http://seerr.internal` | `192.168.0.221:80` | **LAN & Tailscale only** (`media` ns) |
| **Radarr** | `http://radarr.internal` | `192.168.0.222:80` | **LAN & Tailscale only** (`media` ns) |
| **Sonarr** | `http://sonarr.internal` | `192.168.0.223:80` | **LAN & Tailscale only** (`media` ns) |
| **Prowlarr** | `http://prowlarr.internal` | `192.168.0.224:80` | **LAN & Tailscale only** (`media` ns) |
| **qBittorrent** | `http://qbittorrent.internal` | `192.168.0.225:80` | **LAN & Tailscale only** (`media` ns · Gluetun ProtonVPN) |
| **Bazarr** | `http://bazarr.internal` | `192.168.0.226:80` | **LAN & Tailscale only** (`media` ns) |
| **Home Assistant** | `http://homeassist.internal` | `192.168.0.216:80` | LAN & Tailscale |
| **Donetick** | `http://donetick.internal` / `https://donetick.outrunjanko.com` | `192.168.0.228:80` / Traefik `192.168.0.212:443` | LAN, Tailscale, & Public HTTPS (Cloudflare Tunnel) |
| **openGym** | `https://gym.outrunjanko.com` | ClusterIP `opengym.opengym.svc.cluster.local:80` (Cloudflare Tunnel) | **Public HTTPS via Cloudflare Tunnel (Invite-Only)** |
| **Grafana** | `http://grafana.internal` | `192.168.0.220:80` | LAN & Tailscale |
| **Proxmox VE** | `https://proxmox.internal:8006` | `192.168.0.203:8006` (`node1`–`node4`: `.200`–`.203`) | **LAN & Tailscale only** (no Cloudflare exposure) |
| **Minecraft Server** | `minecraft.internal:25565` | `192.168.0.217:25565` | LAN, Tailscale, & Public WAN `:25565` |

---

## Security Perimeter

- **Proxmox VE is private-only:** No Cloudflare Tunnel or public DNS record points to Proxmox, and `setup-scripts/proxmox-node-setup.sh` ensures no host-level `cloudflared` daemon runs on Proxmox nodes.
- **Cloudflare Tunnel Egress Lock-down (`kubernetes/core/cloudflared/networkpolicy.yml`):** Restricts `cloudflared` pods in K3s so they can only connect to Cloudflare Edge (`7844/TCP+UDP`, `443/TCP`), CoreDNS (`53`), in-cluster workloads (excluding the Kubernetes API `10.43.0.1`), and the MetalLB pool (excluding Nexus Dashboard `.218`). All Proxmox hosts (`192.168.0.200`–`.203`), `kube-vip` (`.211`), and Tailscale (`100.64.0.0/10`) are blocked at the network policy layer.
- **Nexus Dashboard Perimeter (`kubernetes/app/homelab-dashboard/`):** Enforces LAN/Tailscale-only access via `externalTrafficPolicy: Local`, a strict `NetworkPolicy`, and application-level source IP + anti-tunnel header validation.

---

## Environment Rebuild Guide

### 1. Prepare Proxmox Physical Hosts
Run on each Proxmox node (`node1`–`node4`) after fresh install:
```bash
sudo ./setup-scripts/proxmox-node-setup.sh
```
Join Tailscale:
- On **`node1` & `node2`** (HA subnet routers for homelab `.200`–`.253` & AdGuard Split DNS, avoiding external `/24` Wi-Fi conflicts):
  ```bash
  sudo tailscale up --authkey=<your-key> --ssh --advertise-routes=192.168.0.192/26
  ```
- On **`node3`–`node4`**:
  ```bash
  sudo tailscale up --authkey=<your-key> --ssh
  ```
- On **`node1`**, create the SSD-backed NFS export for app config volumes (StorageClass `nfs-ssd`), carved from the SSD's ZFS or LVM-thin pool:
  ```bash
  sudo SSD_POOL=<zfs-pool | vg/thinpool> SIZE=40G ./setup-scripts/nfs-ssd-config-export.sh
  ```

### 2. Provision VMs & Tailscale Networking with Terraform
1. **Provision K3s control-plane & worker VMs** (auto-generates `configuration/ansible/inventory/hosts.yml`):
   ```bash
   cd infrastructure/terraform
   terraform init
   terraform apply
   ```
2. **Apply Tailscale MagicDNS, Split DNS (`internal` & `lan` → `192.168.0.213`), and HA `node1`/`node2` subnet route approval (`192.168.0.192/26`):**
   ```bash
   export TAILSCALE_API_KEY="<your-tailscale-api-key>"
   cd infrastructure/terraform/tailscale
   terraform init
   terraform apply
   ```

### 3. Bootstrap K3s, Monitoring, Apps, & AdGuard Rewrites with Ansible
```bash
cd configuration/ansible

# 1. Install HA K3s, kube-vip, cert-manager, cloudflared (+ egress NetworkPolicy), MetalLB, & Tailscale
ansible-playbook -i inventory/hosts.yml playbooks/k3s-install.yml --ask-vault-pass

# 2. Deploy kube-prometheus-stack (Prometheus, Alertmanager, Grafana) & Proxmox VE Exporter
ansible-playbook -i inventory/hosts.yml playbooks/monitoring.yml --ask-vault-pass

# 3. Deploy NFS provisioners (node4 media + node1 SSD config), AdGuard Home (+ all LAN/Tailscale DNS rewrites), Nexus Dashboard, & all apps
ansible-playbook -i inventory/hosts.yml playbooks/apps-and-dns.yml
```

---

## Repository Layout

- `setup-scripts/` — Bare-metal Proxmox host bootstrap (`proxmox-node-setup.sh`), node1 SSD config NFS export (`nfs-ssd-config-export.sh`), and CPU thermal UI patch (`pve-cpu-temp.sh`).
- `infrastructure/terraform/` — Proxmox VM templates, HA K3s control-plane & worker VM definitions, plus `infrastructure/terraform/tailscale/` for Tailscale Split DNS & subnet routing.
- `configuration/ansible/` — Playbooks for K3s installation (`k3s-install.yml`), observability (`monitoring.yml`), and full app + AdGuard DNS rewrite deployment (`apps-and-dns.yml`).
- `kubernetes/core/` — Core platform manifests (`kube-vip`, `metallb`, `cert-manager`, `cloudflared`, `nfs-provisioner`, `nfs-ssd-provisioner`, `pve-exporter`, `monitoring`, `antigravity`).
- `kubernetes/app/` — Application stacks (`adguard-home`, `homelab-dashboard`, `bambuddy`, `jellyfin`, `media-stack`, `homeassistant`, `minecraft`).
