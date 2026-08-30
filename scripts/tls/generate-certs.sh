#!/usr/bin/env bash
# Generate self-signed TLS certificates for local development.
# Usage: ./scripts/tls/generate-certs.sh [domain]
# The certificates will be placed in deploy/tls/

set -euo pipefail

DOMAIN="${1:-eclms.localhost}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TLS_DIR="$(dirname "$SCRIPT_DIR")/tls"
mkdir -p "$TLS_DIR"

KEY_FILE="$TLS_DIR/$DOMAIN.key"
CRT_FILE="$TLS_DIR/$DOMAIN.crt"

if [[ -f "$KEY_FILE" && -f "$CRT_FILE" ]]; then
    echo "Certificates for $DOMAIN already exist at $TLS_DIR"
    exit 0
fi

echo "Generating self-signed certificate for $DOMAIN..."

# Generate private key
openssl genrsa -out "$KEY_FILE" 2048

# Generate certificate
openssl req -new -x509 -key "$KEY_FILE" -out "$CRT_FILE" -days 365 \
    -subj "/CN=$DOMAIN" \
    -addext "subjectAltName=DNS:$DOMAIN,DNS:localhost,IP:127.0.0.1"

chmod 600 "$KEY_FILE"
chmod 644 "$CRT_FILE"

echo "Generated:"
echo "  Key:  $KEY_FILE"
echo "  Cert: $CRT_FILE"
echo ""
echo "Add to /etc/hosts: 127.0.0.1 $DOMAIN"