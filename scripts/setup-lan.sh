#!/usr/bin/env sh
set -eu

ROOT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
CERT_DIR="$ROOT_DIR/certs"
ENV_FILE="$ROOT_DIR/.env"

detect_ip() {
  if command -v ip >/dev/null 2>&1; then
    ip route get 1.1.1.1 2>/dev/null | awk '{
      for (i = 1; i <= NF; i++) {
        if ($i == "src") {
          print $(i + 1)
          exit
        }
      }
    }'
    return
  fi

  hostname -I 2>/dev/null | awk '{print $1}'
}

LAN_IP="${1:-$(detect_ip)}"
LAN_HOST="${LAN_HOST:-lan-video.local}"

if [ -z "$LAN_IP" ]; then
  echo "Could not detect LAN IP. Run: ./scripts/setup-lan.sh 192.168.x.x" >&2
  exit 1
fi

mkdir -p "$CERT_DIR"

cat > "$ENV_FILE" <<EOF_ENV
LAN_IP=$LAN_IP
LAN_HOST=$LAN_HOST
HTTP_PORT=8080
HTTPS_PORT=3443
LIVEKIT_API_KEY=devkey
LIVEKIT_API_SECRET=livekit-local-dev-secret-change-me-123456
DEFAULT_ROOM=lan-room
EOF_ENV

if [ ! -f "$CERT_DIR/lan-ca.key" ] || [ ! -f "$CERT_DIR/lan-ca.crt" ]; then
  openssl genrsa -out "$CERT_DIR/lan-ca.key" 4096
  openssl req -x509 -new -nodes \
    -key "$CERT_DIR/lan-ca.key" \
    -sha256 \
    -days 3650 \
    -out "$CERT_DIR/lan-ca.crt" \
    -subj "/CN=LAN Video Conference Local CA"
fi

HOSTNAME_VALUE="$(hostname 2>/dev/null || echo lan-video)"

cat > "$CERT_DIR/server.cnf" <<EOF_CERT
[req]
prompt = no
distinguished_name = req_distinguished_name
req_extensions = v3_req

[req_distinguished_name]
CN = $LAN_HOST

[v3_req]
basicConstraints = CA:FALSE
keyUsage = critical, digitalSignature, keyEncipherment
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
IP.1 = $LAN_IP
IP.2 = 127.0.0.1
DNS.1 = localhost
DNS.2 = $HOSTNAME_VALUE
DNS.3 = $HOSTNAME_VALUE.local
DNS.4 = $LAN_HOST
EOF_CERT

openssl genrsa -out "$CERT_DIR/server.key" 2048
openssl req -new \
  -key "$CERT_DIR/server.key" \
  -out "$CERT_DIR/server.csr" \
  -config "$CERT_DIR/server.cnf"
openssl x509 -req \
  -in "$CERT_DIR/server.csr" \
  -CA "$CERT_DIR/lan-ca.crt" \
  -CAkey "$CERT_DIR/lan-ca.key" \
  -CAcreateserial \
  -out "$CERT_DIR/server.crt" \
  -days 397 \
  -sha256 \
  -extfile "$CERT_DIR/server.cnf" \
  -extensions v3_req

chmod 600 "$CERT_DIR"/*.key

cat <<EOF_DONE
LAN setup complete.

Host IP:       $LAN_IP
App URL:       https://$LAN_HOST:3443/
IP fallback:   https://$LAN_IP:3443/
CA download:   http://$LAN_HOST:8080/ca/lan-ca.crt

Next: docker compose up --build
EOF_DONE
