# Automated 4:00 AM Full-Stack Cluster Reboot (`cluster-daily-reboot`)

Safely performs a daily **04:00 AM (`America/Los_Angeles`)** full-stack rolling reboot across all **4 Proxmox physical hosts** (`node1`–`node4`) and all **7 K3s VM nodes** (`k3s-cp-1..3`, `k3s-worker-1..4`).

## Safety Architecture

1. **Strict Single-Host Rolling Sequence & Quorum Gates**:
   - Before and after *every* host step, the orchestrator verifies:
     - Proxmox Corosync is `quorate == 1` with **4/4** Proxmox hosts `online`.
     - Kubernetes API `/readyz` is healthy and **7/7** K3s nodes are `Ready` and uncordoned (maintaining 3/3 etcd quorum between steps, and at least 2/3 etcd + 3/4 Corosync votes while any single host reboots).
   - If any pre-flight health check fails, the run aborts immediately rather than risking quorum loss.
2. **Ordered Guest Shutdown & Startup**:
   - On each Proxmox host, guest VMs are cordoned, drained via the Kubernetes Eviction API (respecting `PodDisruptionBudgets`), and cleanly shut down via QEMU Guest Agent (`worker` first, `control-plane` second) *before* the physical Proxmox host reboots.
   - Once the Proxmox host returns online and rejoins Corosync quorum, VMs are verified running and `Ready` in reverse order (`control-plane` first, `worker` second), uncordoned, and given a 20-second stabilization settle window.
3. **Deterministic Self-Host Pod Handoff**:
   - The `CronJob` excludes `k3s-worker-4` (`node4`) via `nodeAffinity` and always reboots non-self, non-NFS hosts first.
   - When the host currently running the orchestrator pod is next, the pod cordons that host, checkpoints progress in Lease `kube-system/cluster-reboot-state`, and exits with code `75` so the `Job` controller spawns a replacement pod on an **already-rebooted** host (at most 1 handoff per run).
4. **NFS Storage Protection (`node4` / `192.168.0.202`)**:
   - `node4` hosts the cluster NFS server (`/srv/nfs/k8s-apps`) and no control-plane VM, so it always reboots **last** while all 3 control-plane/etcd nodes are 100% online.
   - Before shutting down `k3s-worker-4` or rebooting `node4`, the orchestrator dynamically discovers all active NFS-backed `Deployments`, `StatefulSets`, and `Prometheus`/`Alertmanager` CRs, saves their exact replica counts in Lease `kube-system/cluster-reboot-state`, scales them to `0`, and waits until **all** NFS pods have cleanly flushed state (e.g., Minecraft chunks, Prometheus WAL, SQLite DBs) and unmounted NFS.
   - After `node4` reboots and TCP `192.168.0.202:2049` passes 3 consecutive readiness checks, all NFS workloads are restored to their exact saved replica counts.

## Operations

- **Deploy**:
  ```bash
  kubectl apply -k kubernetes/core/cluster-reboot
  ```
- **Trigger an immediate live dry-run (no reboots or disruptions)**:
  Create a one-off Job overriding the command args with `--dry-run`.
- **Trigger an on-demand full rolling reboot**:
  ```bash
  kubectl create job manual-reboot-$(date +%s) --from=cronjob/cluster-daily-reboot -n kube-system
  ```
- **Emergency recovery (uncordon all nodes & restore any saved NFS replica counts)**:
  Run `/etc/cluster-reboot/reboot_orchestrator.py --recover`.
