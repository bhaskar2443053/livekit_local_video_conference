#!/bin/sh
set -eu

NODE_IP="${LIVEKIT_NODE_IP:-}"

if [ -z "$NODE_IP" ]; then
  NODE_IP="$(
    ip -4 route get 1.1.1.1 2>/dev/null | awk '{
      for (i = 1; i <= NF; i++) {
        if ($i == "src") {
          print $(i + 1)
          exit
        }
      }
    }'
  )"
fi

if [ -z "$NODE_IP" ]; then
  NODE_IP="${LAN_IP:?Could not detect LAN IP. Set LIVEKIT_NODE_IP or LAN_IP in .env.}"
fi

exec /livekit-server --config /etc/livekit.yaml --node-ip "$NODE_IP"
