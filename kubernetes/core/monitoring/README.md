# Homelab Discord Alerting (`monitoring`)

Configures native **Alertmanager → Discord** notifications and a **03:55 AM Pre-Reboot Warning CronJob** without storing webhook secrets in Git.

## Alerts Configured

1. **Node Down (`HomelabK3sNodeDown`, `HomelabNodeExporterDown`, `HomelabProxmoxHostDown`)**
   - Fires after `5m` when any K3s node becomes `NotReady`, its `node-exporter` endpoint stops responding, or any physical Proxmox VE host (`node1`–`node4`) goes offline. Sends a `RESOLVED` notification when healthy again.
2. **Pod Restarted (`HomelabPodRestarted`)**
   - Fires whenever any container increments `kube_pod_container_status_restarts_total` across any namespace.
3. **High RAM Usage >90% (`HomelabHighMemoryUsage`)**
   - Fires when any node's memory utilization exceeds `90%` for `5m` (includes node hostname and IP).
4. **Before Automated Daily Restarts (`cluster-reboot-discord-notify`)**
   - Fires at **`03:55 AM America/Los_Angeles`** (5 minutes before `kube-system/cluster-daily-reboot` at `04:00 AM`), reporting pre-flight node readiness and the rolling host reboot sequence.

## One-Time Secret Creation (Out-of-Band from Git)

```bash
kubectl create secret generic discord-webhook-secret \
  -n monitoring \
  --from-literal=webhook-url="https://discord.com/api/webhooks/<ID>/<TOKEN>"
```

## Deploying

```bash
kubectl apply -k kubernetes/core/monitoring
```

## Grafana Dashboards

Three cross-linked custom dashboards live under `dashboards/` and are generated as ConfigMaps labeled `grafana_dashboard: "1"` in the `monitoring` namespace. The Grafana sidecar (`grafana-sc-dashboard`) automatically loads them into `http://grafana.internal` (`192.168.0.220`).

| Dashboard | UID | Highlights |
| --- | --- | --- |
| **Homelab / Per-Node Health** | `homelab-node-health` | Cluster fleet & Proxmox VE (`node1`–`node4`) overview tables, node Ready/pressure timeline, hypervisor CPU/RAM & VM CPU steal, CPU modes, load vs vCPUs, Linux PSI, OS vs K8s allocatable memory, disk I/O & latency, network & sockets/FDs, and drill-down pods list. |
| **Homelab / Per-Namespace Overview** | `homelab-namespace-overview` | Namespace KPI snapshot (pods, restarts, CPU, throttling, memory, network, firing alerts), pod inventory table with workload & pod links, Deployments/DaemonSets/StatefulSets rollout availability, continuous per-workload restart/CPU/throttle/memory/network/storage graphs, and deduplicated PVC usage. |
| **Homelab / Per-Pod Deep Dive** | `homelab-pod-deep-dive` | Workload (`pod type`) selector with active-pod-only dropdown (default `All` for continuous history across rollouts/restarts), active pod(s) table with node links, container inventory (including native sidecars such as `gluetun`), readiness/restart events, CPU & memory vs requests/limits, CFS throttling, memory composition (WSS/RSS/cache/kernel), per-interface network (`eth0`, `tun0`), mounted PVCs, and container filesystem I/O. |
