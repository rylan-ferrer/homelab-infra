# qBittorrent + Gluetun (ProtonVPN WireGuard + NAT-PMP)

qBittorrent runs in the `media` namespace with **Gluetun** (`qmcgaw/gluetun`) configured as a Kubernetes **Native Sidecar** (`initContainers` with `restartPolicy: Always`). Gluetun enforces an `iptables` killswitch, DNS-over-TLS (`DOT=on`), and gates qBittorrent startup on the WireGuard tunnel healthcheck (`127.0.0.1:9999`), guaranteeing zero home-IP leaks.

## 1. Generate a ProtonVPN WireGuard Key (with NAT-PMP Enabled)

1. Log in to **ProtonVPN Account → Downloads → WireGuard configuration**.
2. Select **Platform: Router** (or GNU/Linux).
3. Under **VPN options**, enable **NAT-PMP (Port Forwarding)** (requires a ProtonVPN Plus/Unlimited/Visionary plan and a P2P-enabled server/country).
4. Pick a P2P-capable server/country (e.g., `United States`, `Netherlands`, `Switzerland`, `Canada`) and click **Create**.
5. Copy the `PrivateKey` value from the `[Interface]` section (do **not** commit this key to Git!).

## 2. Create the Out-of-Band Kubernetes Secret

Run on `node1` (or any host with `kubectl` access):

```bash
kubectl create secret generic qbittorrent-vpn-secret \
  -n media \
  --from-literal=WIREGUARD_PRIVATE_KEY='<your-protonvpn-wireguard-private-key>' \
  --from-literal=SERVER_COUNTRIES='United States' \
  --dry-run=client -o yaml | kubectl apply -f -

kubectl rollout restart deployment/qbittorrent-app -n media
kubectl rollout status deployment/qbittorrent-app -n media --timeout=180s
```

*(Optional: omit `SERVER_COUNTRIES` or set a comma-separated list like `'Netherlands,Switzerland'`; Gluetun automatically selects P2P/NAT-PMP-capable ProtonVPN servers when `VPN_PORT_FORWARDING=on`.)*

## 3. Initial qBittorrent Setup & Auto Port-Forward Sync

1. Get the temporary auto-generated admin password from logs:
   ```bash
   kubectl logs -n media deployment/qbittorrent-app -c qbittorrent | grep -i "temporary password"
   ```
2. Open `http://qbittorrent.internal` (`192.168.0.225`), log in as `admin`, and immediately set a permanent password under **Settings → Web UI**.
3. Under **Settings → Web UI**, enable **Bypass authentication for clients on localhost** so Gluetun's `VPN_PORT_FORWARDING_UP_COMMAND` can automatically sync ProtonVPN's dynamic NAT-PMP port into qBittorrent on every reconnect.
4. Under **Settings → Downloads**:
   - **Default Save Path:** `/staging/complete` (SSD staging volume on `node1`; `media-mover` pushes completed releases to `/media/torrents/complete` on the `node4` HDD once Jellyfin is idle)
   - **Keep incomplete torrents in:** `/staging/incomplete`
   - Categories: `movies` → `/staging/complete/movies`, `tv` → `/staging/complete/tv`
   - **Queueing → Max active downloads:** `3` (keeps concurrent 4K downloads within the 100 GiB SSD staging pool)
   - **Excluded File Names** (enabled via Web UI or API to block fake executable/malware releases):
     `*.exe`, `*.lnk`, `*.scr`, `*.bat`, `*.cmd`, `*.vbs`, `*.vbe`, `*.js`, `*.jse`, `*.msi`, `*.msp`, `*.com`, `*.pif`, `*.ps1`, `*.hta`, `*.cpl`, `*.dll`, `*.jar`, `*.reg`, `*.wsf`, `*.wsh`, `*.dmg`, `*.apk`, `*.iso`, `*.img`, `*.zip`, `*.zipx`, `*.rar`, `*.7z`, `*.arj`
5. Under **Settings → Connection**:
   - Confirm **Network interface** is set to `tun0` (or `wg0` — Gluetun sets this automatically via `{{VPN_INTERFACE}}` once localhost bypass is enabled).

## 4. Verify Zero IP / DNS Leaks

```bash
# 1. Confirm qBittorrent egress IP is ProtonVPN (NOT your home ISP IP)
kubectl exec -n media deployment/qbittorrent-app -c qbittorrent -- curl -fsS https://ipinfo.io/json

# 2. Check Gluetun logs for active WireGuard tunnel & NAT-PMP forwarded port
kubectl logs -n media deployment/qbittorrent-app -c gluetun --tail=50
```

## Optional: Routing Prowlarr Indexers Through ProtonVPN

Gluetun exposes an internal ClusterIP-only HTTP proxy at:
- `http://gluetun-proxy-svc.media.svc.cluster.local:8888`

In Prowlarr (**Settings → Indexers → Add Indexer Proxy → HTTP Proxy**), point to host `gluetun-proxy-svc.media.svc.cluster.local`, port `8888`, and tag any indexer you want routed through ProtonVPN.
