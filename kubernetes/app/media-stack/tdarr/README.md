# Tdarr (Tag-Driven Transcoding + Jellyfin Idle Gate)

Deploys **Tdarr `3.14.00`** (Rust server engine) in the `media` namespace on `k3s-worker-2` with an Intel UHD 630 iGPU slot (`gpu.intel.com/i915: "1"`, `supplementalGroups: [992]`) and a hardened `tdarr-controller` sidecar.

- **Web UI**: `http://tdarr.internal` (`192.168.0.230`)
- **Scratch / Staging cache**: `media-staging-pvc` (`subPath: tdarr-cache`, SSD-backed NFS on `node1`)
- **DB / Config / Logs**: `local-path` SSD PVCs on `k3s-worker-2` (`4 GiB` total)

## Opting a TV Show Into Transcoding

Untagged shows are **never scanned or modified**. Toggle any show either in **Jellyfin Web** (one-click pills) or **Sonarr UI** (tags) — `tdarr-controller` **bidirectionally syncs** tags every `30s` and creates/manages one dedicated Tdarr library per tagged show.

| Tag | Flow | Profile |
| --- | --- | --- |
| `transcode` | `flow-tv-qsv` (`TV - QSV HEVC 10-bit`) | Intel QSV HEVC 10-bit (`ICQ 23`), skips video re-encode if already HEVC |
| `transcode-anime` | `flow-tv-anime` (`TV - Anime x265 10-bit`) | CPU `libx265` 10-bit (`CRF 22`, `medium`, `-x265-params pools=2`) |
| `transcode-4k` | `flow-tv-4k` (`TV - 4K HDR Compress`) | 4K UHD/DCI4K `> 9 Mbps` → Intel QSV 10-bit HEVC `~7 Mbps` (`maxrate 10M`) |

All 3 Flows:
- Convert lossless audio (`FLAC`, `TrueHD`, `DTS`, `DCA`, `PCM`) → `EAC3 640k` (5.1+/8ch) or `AAC 192k` (2.0).
- Stream-copy compressed audio (`AAC`, `AC3`, `EAC3`, `Opus`) and all subtitles into `.mkv`.
- Require output to be **≥10% smaller** (`compareFileSizeRatio` `10%–90%`), otherwise fail and keep original.
- Pause in **Staging (`requireReview` Manual Accept)** before replacing the original (flip `autoAcceptTranscodes` in Tdarr UI when ready).
- Trigger Sonarr `RescanSeries` and Jellyfin `/Library/Refresh` after replacement.

## Jellyfin Web One-Click Buttons

[jellyfin-web-buttons.js](./jellyfin-web-buttons.js) is loaded via `n00bcodr`'s **JavaScript Injector** plugin (`Dashboard → Plugins → JavaScript Injector`, script name **`"Tdarr Auto-Transcode Buttons"`**). It coexists cleanly alongside `playlist-shuffler`'s `"Playlist Auto-Shuffle Buttons"` (separate `.jftd-*` CSS namespace and amber `#f59e0b` accent):

- **TV Show detail pages** (`Auto-Transcode: Off | QSV HEVC | Anime x265 | 4K HDR`) — saves tags immediately via the Jellyfin API.
- **Edit Metadata → Tags** (`Auto-Transcode tags: transcode | transcode-anime | transcode-4k | Off`) — inserts/clears tags in `#listTags` before saving.

Hard-refresh Jellyfin Web (`Ctrl+Shift+R` / `Cmd+Shift+R`) after updating the script.

## Playback Protection & Global Hardening

- **Jellyfin Idle Gate** (`15s` loop): Monitors both Jellyfin `/Sessions` (`NowPlayingItem`) and Prometheus `jellyfin-app` RX+TX (`JELLYFIN_IO_THRESHOLD_BPS=262144`). Immediately pauses all Tdarr nodes on activity and resumes after `IDLE_COOLDOWN_SEC` (`120s`) of continuous idleness.
- **Global Settings**: `autoPauseIfCacheFull: true` (`15%`), `workerStallDetector: true` (`600s`), `processPriority: "low"`.
- **Internal Node Worker Limits**: `transcodegpu: 1`, `transcodecpu: 1`, `healthcheckcpu: 1`.

## Checking Status & Triggering Sync

```bash
# Controller health & status
kubectl get --raw /api/v1/namespaces/media/services/http:tdarr-svc:8081/proxy/status

# Trigger an immediate Jellyfin <-> Sonarr -> Tdarr tag sync
kubectl exec -n media deploy/tdarr-app -c tdarr-controller -- python3 -c "import urllib.request; print(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8081/sync', method='POST')).read().decode())"

# Logs
kubectl logs -n media deploy/tdarr-app -c tdarr-controller --tail=50
```
