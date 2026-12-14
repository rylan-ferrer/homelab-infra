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
