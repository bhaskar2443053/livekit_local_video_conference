# Quickstart: LAN LiveKit Video Conference

Follow these simple steps to start your local video conference server.

## Prerequisites
- Make sure you have Docker and Docker Compose installed on your system.

## Starting the Server

1. **Setup your LAN configuration and generate SSL certificates:**
   Open a terminal in the project directory and run the setup script. This will automatically detect your local IP address and configure the necessary files.
   ```bash
   chmod +x scripts/setup-lan.sh
   ./scripts/setup-lan.sh
   ```
   *If you want to specify a specific IP address, you can pass it as an argument: `./scripts/setup-lan.sh 192.168.x.x`*

2. **Start the Docker containers:**
   Run the following command to build and start the LiveKit and Web App containers in the background.
   ```bash
   docker compose up --build -d
   ```

3. **Access the Conference:**
   Once the containers are running, you can access the application from any device on your local network. The setup script from step 1 will output the exact URL you need to use.
   For example: `https://lan-video.local:3443/`
   If `.local` names do not resolve on your network, use the IP fallback printed by the setup script.

## Accessing from other devices (e.g. iPad)
If you try to access the conference from another device like a phone or tablet, it might block your camera and microphone because the SSL certificate is self-signed.
To fix this:
1. Navigate to `http://lan-video.local:8080/ca/lan-ca.crt` on the device to download the certificate.
2. Install the certificate in your device's settings.
3. Trust the certificate (e.g., on iOS: Settings > General > About > Certificate Trust Settings > enable full trust).
4. Reload the web app.

## Meeting view
The selected participant appears in the large view. Click any smaller participant thumbnail to move it into the large view.
Each participant tile also shows a live mic visualizer: local audio uses green/yellow bars, and remote audio uses pink/cyan bars.

## Stopping the Server
When you are done, you can stop the server by running:
```bash
docker compose down
```
