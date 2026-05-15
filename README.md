# LAN LiveKit Video Conference

Self-hosted video conferencing for devices on the same Wi-Fi/LAN. LiveKit runs in Docker, and the browser app uses each client device camera and microphone. To publish a USB webcam connected to the server machine, open the web app on that machine and join the same room.

## Run

1. Generate the LAN config and local HTTPS certificate:

   ```sh
   chmod +x scripts/setup-lan.sh
   ./scripts/setup-lan.sh
   ```

   If the detected IP is not the Wi-Fi/LAN address you want, pass it explicitly:

   ```sh
   ./scripts/setup-lan.sh 192.168.1.25
   ```

2. Start LiveKit and the web app:

   ```sh
   docker compose up --build
   ```

3. Open the app from another device on the same network:

   ```text
   https://lan-video.local:3443/
   ```

   If your network does not resolve `.local` names, use the IP fallback printed by `setup-lan.sh`.

## iPad Setup

iPad Safari requires a trusted secure origin before camera and microphone APIs are available.

1. With the containers running, open this on the iPad:

   ```text
   http://lan-video.local:8080/ca/lan-ca.crt
   ```

2. Install the downloaded profile in Settings.
3. Go to Settings > General > About > Certificate Trust Settings.
4. Enable full trust for `LAN Video Conference Local CA`.
5. Open:

   ```text
   https://lan-video.local:3443/
   ```

The stable hostname `lan-video.local` is included in the local certificate. If you use the IP fallback and the host computer gets a new IP address, rerun `./scripts/setup-lan.sh <new-ip>`, restart Docker Compose, and reinstall/trust the new certificate on the iPad if needed.

## Meeting View

The meeting uses a large selected video with smaller thumbnails for the other participants. Click a participant tile, or focus it and press Enter, to move that participant into the large view.

Each participant tile includes a live mic visualizer. Local audio uses the green/yellow waveform, and remote audio uses the pink/cyan waveform.

## Ports

- `8080/tcp`: HTTP redirect and CA certificate download.
- `3443/tcp`: HTTPS web app and WSS LiveKit signaling through Caddy.
- `7881/tcp`: LiveKit ICE/TCP fallback.
- `7882/udp`: LiveKit ICE/UDP media.

If a local firewall is enabled on the host, allow these ports for devices on your LAN.

## Configuration

The setup script writes `.env`. The LiveKit API key and secret in `.env` must match `livekit.yaml`:

```env
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=livekit-local-dev-secret-change-me-123456
```

For a private LAN demo this is enough. For anything exposed beyond your LAN, replace the key/secret, use a real domain with a publicly trusted TLS certificate, and review LiveKit production deployment guidance.
