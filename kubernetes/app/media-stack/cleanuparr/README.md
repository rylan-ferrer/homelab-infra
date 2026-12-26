# Cleanuparr (Seeker & Optional Queue Cleaner)

Runs in the `media` namespace with persistent local-path SQLite storage on `k3s-worker-2`, backed up daily at `03:30 America/Los_Angeles` by `media-config-backup-w2`.

## Initial Setup

1. Open `http://cleanuparr.internal` (`http://192.168.0.229`) and complete the initial admin account setup.
2. Connect your `*arr` apps under **Settings → Apps**:
   - **Radarr:** `http://radarr-svc.media.svc.cluster.local` (API key from Radarr **Settings → General** or `media/media-mover-secrets`)
   - **Sonarr:** `http://sonarr-svc.media.svc.cluster.local` (API key from Sonarr **Settings → General** or `media/media-mover-secrets`)
3. Enable **Seeker** with conservative rate limits (e.g., 1–2 missing items every 15–30 minutes, plus optional cutoff-unmet upgrades) so Prowlarr indexers aren't rate-limited.
4. Leave **Queue Cleaner** disabled initially while observing `minimumSeeders=5`. If you later want automated stalled-torrent removal + re-search, connect qBittorrent at `http://qbittorrent-svc.media.svc.cluster.local` and enable **Queue Cleaner**.
