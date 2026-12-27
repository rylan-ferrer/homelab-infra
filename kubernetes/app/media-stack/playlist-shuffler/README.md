# Jellyfin Playlist Shuffler (Moonfin TV Compatible)

Server-side, **playlist-specific automatic shuffling** companion service for Jellyfin `13.0` (`namespace: media`). Because Jellyfin's `GET /Playlists/{playlistId}/Items` ignores `SortBy` and always returns items in stored playlist order, reordering opted-in playlists server-side makes **Moonfin on Android TV and Roku** (and every other Jellyfin client) play them in a fresh random order simply by pressing **Play**.

Non-opted-in playlists are never modified.

## Opting a Playlist Into Shuffling

In Jellyfin Web (**⋮ → Edit Metadata**), add any of the following (case-insensitive):

| Method | Value | Shuffle Mode |
| --- | --- | --- |
| **Tag** | `shuffle` | Standard random shuffle (Fisher-Yates; avoids repeating the previous first item when ≥ 2 items) |
| **Tag** | `shuffle:balanced` | Shuffled round-robin by `SeriesId` / `AlbumId` — gives every show equal turns near the top and avoids back-to-back episodes from the same show |
| **Tag** | `shuffle:unwatched` | Shuffles unwatched items to the front, followed by shuffled watched items |
| **Tag** | `shuffle:least-played` | Favors lowest play count / least recently played items with randomized tie-breaking |
| **Overview marker** | `[shuffle]`, `[shuffle:balanced]`, `[shuffle:unwatched]`, `[shuffle:least-played]` | Same modes via playlist description |
| **Env allowlist** | `PLAYLIST_ALLOWLIST="Name 1,<playlist-id>"` | Uses `DEFAULT_MODE` |
| **Auto-sync Tag** | `sync-shows` | Automatically adds newly imported episodes (non-specials) from every show already in the playlist |
| **Auto-sync Overview** | `[sync-shows]` | Same auto-sync opt-in via playlist description (can be combined with any shuffle mode or used standalone) |

## Jellyfin Web One-Click Buttons

[jellyfin-web-buttons.js](./jellyfin-web-buttons.js) is loaded into Jellyfin Web via `n00bcodr`'s **JavaScript Injector** plugin (`Dashboard → Plugins → JavaScript Injector`, script name `"Playlist Auto-Shuffle Buttons"`). It adds one-click toggle pills in two places:

- **Playlist detail page** (`Auto-Shuffle: Off | Random | Balanced | Unwatched | Least Played | Sync New Episodes`) — updates playlist tags immediately via the Jellyfin API.
- **Edit Metadata → Tags** (`Auto-Shuffle tags: shuffle | shuffle:balanced | shuffle:unwatched | shuffle:least-played | Off | sync-shows`) — inserts or clears tags inside `#listTags` before you click **Save**.

Hard-refresh Jellyfin Web (`Ctrl+Shift+R` / `Cmd+Shift+R`) after updating the script.

## When Playlists Reshuffle

1. **Initial opt-in / discovery** — Pre-shuffled immediately so it is ready before you open Moonfin.
2. **After playback finishes** — Polls `/Sessions` every 5s; marks a playlist dirty while Moonfin plays from it, and reshuffles once **0 active sessions** remain for `POST_PLAYBACK_COOLDOWN_SEC` (20s).
3. **Item changes** — Reshuffles when items are added or removed (while idle).
4. **Scheduled fallback** — Reshuffles every `SCHEDULE_INTERVAL_SEC` (default 24h; set `0` to disable).
5. **Manual HTTP trigger** — `POST /shuffle` or `POST /shuffle/<playlist_id>` (append `?force=true` to override active-playback protection).

## Crash Safety (Jellyfin 13.0 API Design)

Jellyfin 13.0 rejects API keys on `POST /Playlists/{id}` (`UpdatePlaylist`) and `MoveItem`, so this service uses:

1. Atomic snapshot write to `/tmp/snapshots/<playlistId>.json`
2. Chunked `DELETE /Playlists/{id}/Items?entryIds=...` (deduplicated entry IDs)
3. Chunked `POST /Playlists/{id}/Items?ids=...&userId=<ownerId>` (exact order & duplicate multiplicity)
4. Count verification via `GET /Playlists/{id}/Items?userId=<ownerId>` before removing the snapshot

If the pod restarts mid-reorder, leftover snapshots are automatically reconciled and restored on startup.

## Environment Variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `JELLYFIN_URL` | `http://jellyfin-svc.media.svc.cluster.local` | Internal Jellyfin base URL |
| `JELLYFIN_API_KEY` | *(from `media-mover-secrets`)* | Jellyfin Admin API key |
| `SHUFFLE_TAG_PREFIX` | `shuffle` | Tag / `[marker]` prefix used to opt playlists in |
| `DEFAULT_MODE` | `random` | Default mode when no `:mode` suffix is specified |
| `PLAYLIST_ALLOWLIST` | `""` | Optional comma-separated playlist names or GUIDs |
| `SESSION_POLL_SEC` | `5` | `/Sessions` polling interval (seconds) |
| `DISCOVERY_INTERVAL_SEC` | `30` | Playlist discovery & reconciliation interval (seconds) |
| `POST_PLAYBACK_COOLDOWN_SEC` | `20` | Wait time after playback stops before reshuffling (seconds) |
| `SCHEDULE_INTERVAL_SEC` | `86400` | Fallback reshuffle interval (`0` disables) |
| `MIN_SHUFFLE_INTERVAL_SEC` | `60` | Minimum gap between automatic reshuffles per playlist |
| `CHUNK_SIZE` | `50` | Max IDs per `DELETE`/`POST` API chunk |
| `SYNC_SHOWS_TAG` | `sync-shows` | Tag / `[marker]` enabling automatic new-episode sync |
| `SYNC_INTERVAL_SEC` | `300` | How often to scan series for newly added episodes (seconds) |
| `SYNC_INCLUDE_SPECIALS` | `false` | Whether to include Season 0 specials during auto-sync |
| `SNAPSHOT_DIR` | `/tmp/snapshots` | Crash-recovery snapshot directory |
| `STATUS_PORT` | `8080` | HTTP health/status/trigger port |

## Inspecting Status & Triggering Manually

```bash
# Health & status
kubectl get --raw /api/v1/namespaces/media/services/http:playlist-shuffler-svc:80/proxy/healthz
kubectl get --raw /api/v1/namespaces/media/services/http:playlist-shuffler-svc:80/proxy/status

# Trigger immediate reshuffle of all idle opted-in playlists (syncs first if sync-shows enabled)
kubectl exec -n media deploy/playlist-shuffler -- python3 -c "import urllib.request; print(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8080/shuffle', method='POST')).read().decode())"

# Trigger immediate new-episode sync across all idle sync-shows playlists
kubectl exec -n media deploy/playlist-shuffler -- python3 -c "import urllib.request; print(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8080/sync', method='POST')).read().decode())"

# Trigger a single playlist by ID
kubectl exec -n media deploy/playlist-shuffler -- python3 -c "import urllib.request; print(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8080/shuffle/<playlist-id>', method='POST')).read().decode())"

# Logs
kubectl logs -n media deploy/playlist-shuffler --tail=50
```
