# LAN LiveKit Video Conference

A self-hosted browser video conference app for devices on the same Wi-Fi or LAN. It runs a local LiveKit server, a small Node.js token/static-file app, and Caddy as the HTTPS/WSS reverse proxy.

The app is intended for private local-network calls, demos, labs, classrooms, kiosks, and device testing without relying on a public video conferencing service.

## Features

- Room-based video calls over the local network.
- Browser camera and microphone publishing for each participant.
- LiveKit-powered WebRTC media, adaptive streaming, and dynacast.
- HTTPS access using a locally generated certificate authority.
- iPad and mobile-friendly setup with a downloadable local CA certificate.
- Large selected participant view with thumbnail participants.
- Live microphone visualizer on participant tiles.
- Copyable room links with `?room=` support.
- Docker Compose setup for LiveKit, the web app, and Caddy.

## Architecture

```text
Browser devices on LAN
        |
        | HTTPS / WSS
        v
      Caddy
        |-- /api and static app  -> Node.js app
        |-- LiveKit signaling    -> LiveKit server
        |
        v
 LiveKit WebRTC media over LAN
```

The Node.js app creates LiveKit access tokens. Caddy serves HTTPS, proxies the browser app, exposes the local CA certificate for device installation, and forwards LiveKit signaling traffic.

## Requirements

- Docker Engine with Docker Compose.
- OpenSSL for generating the local CA and server certificate.
- A host machine connected to the same LAN as the client devices.
- Firewall rules that allow the ports listed below.

Linux is the recommended host environment because this Compose setup uses `network_mode: host` for the LiveKit server.

## Windows Support

The project can run on Windows when using Docker Desktop with Linux containers, but networking is the main caveat.

This Compose file uses `network_mode: host` for the LiveKit server so LiveKit can advertise and bind the correct LAN address for WebRTC traffic. Docker's host network driver works natively on Linux hosts and is available in Docker Desktop 4.34+ as an opt-in feature. It does not work for Windows containers.

For the most reliable Windows setup, run the project inside WSL2 Ubuntu with Docker Desktop integration enabled, or use a Linux machine on the LAN. If you run directly from Windows, enable host networking in Docker Desktop and confirm that your Windows firewall allows the app ports.

Reference: [Docker host network driver documentation](https://docs.docker.com/engine/network/drivers/host/).

## Quick Start

1. Generate the LAN configuration and local HTTPS certificate:

   ```sh
   chmod +x scripts/setup-lan.sh
   ./scripts/setup-lan.sh
   ```

   If the detected IP is not the Wi-Fi/LAN address you want, pass it explicitly:

   ```sh
   ./scripts/setup-lan.sh 192.168.1.25
   ```

2. Start LiveKit, the web app, and Caddy:

   ```sh
   docker compose up --build
   ```

   To run in the background:

   ```sh
   docker compose up --build -d
   ```

3. Open the app from another device on the same network:

   ```text
   https://lan-video.local:3443/
   ```

   If your network does not resolve `.local` names, use the IP fallback printed by `setup-lan.sh`, for example:

   ```text
   https://192.168.1.25:3443/
   ```

## Joining a Meeting

1. Open the app URL in a browser.
2. Enter a room name and display name.
3. Allow camera and microphone permissions when prompted.
4. Share the copied room link with other devices on the same LAN.

To publish a USB webcam connected to the server machine, open the web app on that machine and join the same room.

## iPad and iPhone Setup

iPadOS and iOS Safari require a trusted secure origin before camera and microphone APIs are available. Because this project uses a local certificate, install and trust the generated local CA on the device.

1. With the containers running, open this on the iPad or iPhone:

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

The stable hostname `lan-video.local` is included in the generated certificate. If you use the IP fallback and the host computer gets a new IP address, rerun `./scripts/setup-lan.sh <new-ip>`, restart Docker Compose, and reinstall/trust the new certificate on the iPad or iPhone if needed.

## Configuration

The setup script writes `.env` and generates files under `certs/`. Both are intentionally ignored by git.

Example `.env`:

```env
LAN_IP=192.168.1.25
LAN_HOST=lan-video.local
HTTP_PORT=8080
HTTPS_PORT=3443
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=livekit-local-dev-secret-change-me-123456
DEFAULT_ROOM=lan-room
```

The LiveKit API key and secret in `.env` must match the values in `livekit.yaml`:

```yaml
keys:
  devkey: livekit-local-dev-secret-change-me-123456
```

For a private LAN demo, the default key and secret are acceptable. For anything exposed beyond your LAN, replace them, use a real domain with a publicly trusted TLS certificate, and review LiveKit production deployment guidance.

## Ports

- `8080/tcp`: HTTP redirect and CA certificate download.
- `3443/tcp`: HTTPS web app and WSS LiveKit signaling through Caddy.
- `7881/tcp`: LiveKit ICE/TCP fallback.
- `7882/udp`: LiveKit ICE/UDP media.

If a firewall is enabled on the host, allow these ports for devices on your LAN.

## Project Structure

```text
.
|-- Caddyfile                 # HTTPS proxy and local CA download route
|-- Dockerfile                # Node.js app image
|-- docker-compose.yml        # LiveKit, app, and Caddy services
|-- livekit.yaml              # LiveKit server config
|-- public/                   # Browser app assets
|-- scripts/setup-lan.sh      # Generates .env and local certificates
|-- scripts/livekit-start.sh  # Starts LiveKit with the detected LAN IP
`-- server/index.mjs          # Static server and LiveKit token endpoint
```

## Useful Commands

Start the stack:

```sh
docker compose up --build
```

Start in the background:

```sh
docker compose up --build -d
```

Stop the stack:

```sh
docker compose down
```

View logs:

```sh
docker compose logs -f
```

Regenerate LAN config and certificates for a new IP:

```sh
./scripts/setup-lan.sh 192.168.1.25
docker compose restart
```

## Troubleshooting

If another device cannot open the app, try the IP fallback URL printed by `setup-lan.sh` and confirm the host firewall allows ports `8080`, `3443`, `7881`, and `7882/udp`.

If camera or microphone access is blocked, make sure you are using `https://`, install and trust the local CA on iOS/iPadOS, and check browser site permissions.

If participants join but video or audio does not connect, confirm that the host IP in `.env` is the correct LAN interface and that UDP port `7882` is allowed through the firewall.

If `.local` does not resolve on your network, use the IP fallback URL or configure local DNS for `lan-video.local`.

## Security Notes

This project is designed for trusted local networks. Do not expose it directly to the internet with the default development key and local certificate.

The generated `.env` file and `certs/` directory can contain secrets and private keys. They are ignored by git and should stay out of source control.
