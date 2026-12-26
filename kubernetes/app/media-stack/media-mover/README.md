# Media Mover (SSD Staging → HDD Pool)

Stages all qBittorrent downloads onto a dedicated **100 GiB SSD-backed NFS volume** on `node1` (`/srv/nfs/media-staging`, mounted at `/staging`) so active BitTorrent I/O never touches the `node4` HDD (`/srv/nfs/jellyfin-media`, mounted at `/media`).

`media-mover` waits until Jellyfin has been continuously idle for **5 minutes** across **both** signals before transferring completed releases to `/media/torrents/complete/{movies,tv}`:

1. **Jellyfin `/Sessions` API** — blocks if any session reports `NowPlayingItem` (active or paused playback).
2. **Prometheus I/O metrics** — blocks if `jellyfin-app` combined RX+TX exceeds `JELLYFIN_IO_THRESHOLD_BPS` (default `256 KiB/s` over `[2m]`), catching streams, library scans, and background NFS reads.

Transfers run via a resumable, **per-pool bandwidth-capped** (`80 MiB/s` to dedicated `node3` HDDs, `45 MiB/s` to shared `node4` HDD) `4 MiB` chunked copy into `/media/torrents/.mover-tmp`, checking Jellyfin every **15 seconds**. If Jellyfin becomes active mid-file, `media-mover` flushes and pauses immediately, preserving partial progress for the next idle window. Once a release completes, it is atomically renamed into `/media/torrents/complete/{cat}/{name}`, removed from SSD staging, and Radarr/Sonarr is triggered for import.

## One-Time Secret Creation (Out-of-Band from Git)

```bash
kubectl create secret generic media-mover-secrets \
  -n media \
  --from-literal=JELLYFIN_API_KEY='<jellyfin-api-key>' \
  --from-literal=RADARR_API_KEY='<radarr-api-key>' \
  --from-literal=SONARR_API_KEY='<sonarr-api-key>' \
  --from-literal=PROWLARR_API_KEY='<prowlarr-api-key>' \
  --from-literal=CLEANUPARR_API_KEY='<64-hex-char-key>' \
  --from-literal=SEERR_API_KEY='<seerr-api-key>' \
  --from-literal=QBT_USER='<qbt-username>' \
  --from-literal=QBT_PASSWORD='<qbt-password>'
```

## Tuning Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `BW_LIMIT_MBPS` | `80` | Default fallback maximum copy throughput (MiB/s) |
| `BW_LIMIT_NODE3_MBPS` | `80` | Maximum copy throughput to `node3` dedicated HDD pool (MiB/s) |
| `BW_LIMIT_NODE4_MBPS` | `45` | Maximum copy throughput to `node4` shared OS+media HDD pool (MiB/s) |
| `CHUNK_SIZE_MIB` | `4` | Copy buffer chunk size (MiB) |
| `IDLE_COOLDOWN_SEC` | `300` | Continuous idle time required before moving |
| `CHECK_INTERVAL_SEC` | `15` | Mid-file Jellyfin check interval |
| `JELLYFIN_IO_THRESHOLD_BPS` | `262144` | Combined Jellyfin RX+TX threshold (bytes/s) |
| `POLL_INTERVAL_SEC` | `30` | Idle loop polling interval |
| `MIN_FILE_AGE_SEC` | `30` | Minimum file mtime age before moving |
| `SEERR_URL` | `http://seerr-svc.media.svc.cluster.local` | Seerr API URL for automatic root-folder switching |
| `AUTO_ROOT_SWITCH_ENABLED` | `true` | Auto-route Seerr default root folders & next transfer between `node4` (`/media`) and `node3` (`/media2`) |
| `AUTO_ROOT_CHECK_SEC` | `60` | Pool free-space check interval (seconds) |
| `AUTO_ROOT_MIN_FREE_GB` | `25` | Floor threshold (GiB): switch immediately when active pool drops below this |
| `AUTO_ROOT_SWITCH_MARGIN_GB` | `100` | Hysteresis margin (GiB): switch when the other pool has at least this much more free space |

## Checking Status

```bash
kubectl get --raw /api/v1/namespaces/media/services/http:media-mover-svc:80/proxy/status
kubectl logs -n media deploy/media-mover --tail=50
```
