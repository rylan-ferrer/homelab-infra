# Migration: app config volumes → node1 SSD NFS (`nfs-ssd`)

Moves every app's config/state PVC off the node4 NFS pool (`192.168.0.202:/srv/nfs/k8s-apps`, StorageClass `nfs-client`) onto a new SSD-backed export on **node1** (`192.168.0.203:/srv/nfs/k8s-config`, StorageClass `nfs-ssd`). Media libraries (`jellyfin-media-pvc`, `media-nfs-pvc`) stay on node4.

| Namespace | Old PVC (node4) | New PVC (node1 SSD) | Deployment |
| --- | --- | --- | --- |
| `media` | `seerr-pvc` | `seerr-config` | `seerr-app` |
| `media` | `radarr-pvc` | `radarr-config` | `radarr-app` |
| `media` | `sonarr-pvc` | `sonarr-config` | `sonarr-app` |
| `media` | `prowlarr-pvc` | `prowlarr-config` | `prowlarr-app` |
| `media` | `qbittorrent-pvc` | `qbittorrent-config` | `qbittorrent-app` |
| `media` | `bazarr-pvc` | `bazarr-config` | `bazarr-app` |
| `default` | `jellyfin-pvc` | `jellyfin-config` | `jellyfin-app` |
| `default` | `homeassistant-pvc` | `homeassistant-config` | `homeassistant-app` |
| `default` | `bambuddy-pvc` | `bambuddy-config` | `bambuddy-app` |
| `default` | `bambustudio-pvc` | `bambustudio-config` | `bambustudio-api` |
| `adguard-home` | `adguard-home-pvc` (static PV `adguard-home-pv`) | `adguard-home-config` | `adguard-home` |
| `minecraft` | `minecraft-data-pvc` | `minecraft-data` | `minecraft-server` |

A PVC's StorageClass can't be changed after creation, so the new volumes have new names. The old PVCs are no longer in the manifests, but `kubectl apply -k` doesn't prune, so they stay in the cluster, untouched, until you delete them in step 7. The copy Job only mounts them read-only.

> [!WARNING]
> Do **not** run `apps-and-dns.yml` (or `kubectl apply -k` on the app dirs) before step 5. If you do, the apps start on empty SSD volumes. The old data is still safe, and the Job's `rsync --delete` will overwrite whatever the apps wrote, but the apps will have run on fresh config in the meantime.

## 0. Prerequisites

- `kubectl` access to the cluster (all commands below run from the repo root).
- Recommended: snapshot or back up `/srv/nfs/k8s-apps` on node4.
- **AdGuard Home is the LAN DNS server.** While it's scaled down (steps 3–5), clients that use only `192.168.0.213` lose DNS. Either give clients a secondary resolver first, or migrate AdGuard separately in a short window (run the steps for just the `adguard-home` namespace).

## 1. Create the SSD export on node1

node1's SSD is a SK hynix SC401 256GB SATA drive (`sda`, non-rotational). Its Proxmox `local-lvm` storage is the LVM-thin pool `pve/data` (~141G, ~28% used). Run on node1:

```bash
sudo SSD_POOL=pve/data SIZE=20G ./setup-scripts/nfs-ssd-config-export.sh
```

The script refuses to run on a pool backed by a rotational disk. As of 2026-12-17 the 12 config volumes hold about 2.1G in total (largest: BambuBuddy 1.3G, Minecraft 605M, Jellyfin 116M), so 20G leaves plenty of room. The Jellyfin PVC requests 200Gi, but nfs-subdir doesn't enforce requested sizes.

Check from any k3s node: `showmount -e 192.168.0.203` should list `/srv/nfs/k8s-config`.

## 2. Deploy the `nfs-ssd` provisioner

```bash
kubectl apply -f kubernetes/core/nfs-ssd-provisioner/nfs-ssd-provisioner.yml
kubectl -n kube-system rollout status deploy/nfs-ssd-provisioner
kubectl get sc nfs-ssd
```

## 3. Stop the apps

```bash
kubectl -n media scale deploy seerr-app radarr-app sonarr-app prowlarr-app qbittorrent-app bazarr-app --replicas=0
kubectl -n default scale deploy jellyfin-app homeassistant-app bambuddy-app bambustudio-api --replicas=0
kubectl -n minecraft scale deploy minecraft-server --replicas=0
kubectl -n adguard-home scale deploy adguard-home --replicas=0   # DNS outage starts

# Wait until no pods are still running with the old volumes:
kubectl get pods -n media; kubectl get pods -n default; kubectl get pods -n minecraft; kubectl get pods -n adguard-home
```

## 4. Create the new PVCs and copy the data

```bash
for f in kubernetes/app/media-stack/*/pvc.yml kubernetes/app/{jellyfin,homeassistant,bambuddy,minecraft,adguard-home}/pvc.yml; do
  kubectl apply -f "$f"
done
kubectl get pvc -A | grep nfs-ssd        # all should be Bound

kubectl apply -f kubernetes/migrations/config-to-ssd/jobs.yml
for ns in adguard-home minecraft media default; do
  kubectl -n "$ns" wait --for=condition=complete job/config-to-ssd --timeout=2h
  kubectl -n "$ns" logs job/config-to-ssd
done
```

Each Job runs as `uid/gid 1000` (matching the apps, avoiding node4's `root_squash` on private `0600` app files) using `rsync -rltpH --no-owner --no-group --delete` for every volume pair, followed by a dry-run verification pass that must find zero differences. The log ends with a `verified (<size>)` line per app. If a Job fails, check its logs, fix the underlying issue, then delete the Job and re-apply it. Re-running the copy is safe.

## 5. Start the apps on the SSD volumes

```bash
kubectl apply -k kubernetes/app/adguard-home     # DNS outage ends
kubectl apply -k kubernetes/app/minecraft
kubectl apply -k kubernetes/app/media-stack
kubectl apply -k kubernetes/app/jellyfin
kubectl apply -k kubernetes/app/homeassistant
kubectl apply -k kubernetes/app/bambuddy
```

These manifests switch each Deployment to its `*-config` PVC and set `replicas: 1` again. Check that every app starts with its existing settings and history intact.

## 6. Clean up the Jobs

```bash
for ns in adguard-home minecraft media default; do kubectl -n "$ns" delete job config-to-ssd; done
```

## 7. Retire the old volumes (after a soak period)

Once you're sure everything works, delete the old PVCs:

```bash
kubectl -n media delete pvc seerr-pvc radarr-pvc sonarr-pvc prowlarr-pvc qbittorrent-pvc bazarr-pvc
kubectl -n default delete pvc jellyfin-pvc homeassistant-pvc bambuddy-pvc bambustudio-pvc
kubectl -n minecraft delete pvc minecraft-data-pvc
kubectl -n adguard-home delete pvc adguard-home-pvc && kubectl delete pv adguard-home-pv
kubectl get pv | grep Released   # old nfs-client PVs (reclaimPolicy Retain)
```

Deleting a PVC doesn't delete its files: the PVs use `Retain`. Delete the `Released` PVs with `kubectl delete pv <name>`, then remove the old directories under `/srv/nfs/k8s-apps` on node4 by hand.

## Rollback (any time before step 7)

The old PVCs were only mounted read-only, so they still hold the pre-migration data:

```bash
# scale the apps to 0 (step 3), then:
git revert <this-commit>
kubectl apply -k kubernetes/app/<each app>
```
