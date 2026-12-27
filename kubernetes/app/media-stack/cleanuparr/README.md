# Cleanuparr (Seeker & Queue Cleaner)

Runs in the `media` namespace with persistent local-path SQLite storage on `k3s-worker-2`, backed up daily at `03:30 America/Los_Angeles` by `media-config-backup-w2`.

## Declarative Configuration

`arr-config-job.yml` (`arr-mediamanagement-config`) idempotently configures Cleanuparr using `CLEANUPARR_API_KEY` from `media/media-mover-secrets`:

- **Apps:** Radarr (`http://radarr-svc.media.svc.cluster.local`, external `http://radarr.internal`, `version: 6`) and Sonarr (`http://sonarr-svc.media.svc.cluster.local`, external `http://sonarr.internal`, `version: 4`)
- **Download Client:** qBittorrent (`http://qbittorrent-svc.media.svc.cluster.local`, external `http://qbittorrent.internal`, credentials from `QBT_USER` / `QBT_PASSWORD` — empty when cluster subnet auth bypass is enabled)
- **Seeker:** Enabled every `15m` (`0 */15 * * * ?`), round-robin across Radarr and Sonarr, `proactiveSearchEnabled: true`, `monitoredOnly: true`, `useCutoff: false`, `activeDownloadLimit: 3`, `minCycleTimeDays: 7`, `postReleaseGraceHours: 6` (also handles automatic replacement searches after Queue Cleaner removes a bad download)
- **Queue Cleaner:** Enabled every `5m` (`0 0/5 * * * ?`) with:
  - Stall rule **`Public Stalled (15m)`**: `maxStrikes: 3`, `privacyType: Public`, `resetStrikesOnProgress: true`
  - **Stuck metadata (`metaDL`):** `downloadingMetadataMaxStrikes: 3` (15 minutes)
  - **Failed imports & errored downloads:** `maxStrikes: 3` (15 minutes, `patternMode: Exclude`)

## Web UI

Open `http://cleanuparr.internal` (`http://192.168.0.229`) with your configured admin account to inspect events, strike counts, Seeker history, or tune rules.
