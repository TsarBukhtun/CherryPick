#!/usr/bin/env bash
# install.sh — registers the native messaging host on macOS and Linux
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
HOST_SCRIPT="$SCRIPT_DIR/cherry_picker_host.py"
HOST_MANIFEST="$SCRIPT_DIR/com.bitbucket.cherrypicker.json"
WRAPPER="$SCRIPT_DIR/cherry_picker_host_wrapper.sh"

# ── Detect Chrome extension ID ─────────────────────────────────────────────────
echo ""
echo "🍒  BitBucket CherryPicker — Native Host Installer"
echo "──────────────────────────────────────────────────"
echo ""
echo "Step 1: Load the extension in Chrome:"
echo "  1. Open chrome://extensions"
echo "  2. Enable 'Developer mode'"
echo "  3. Click 'Load unpacked' and select the 'extension/' folder"
echo "  4. Copy the Extension ID shown on the card"
echo ""
read -rp "Paste your Chrome Extension ID here: " EXT_ID

if [[ -z "$EXT_ID" ]]; then
  echo "❌ Extension ID cannot be empty."
  exit 1
fi

# ── Create wrapper script (handles Python path cross-platform) ─────────────────
cat > "$WRAPPER" <<EOF
#!/usr/bin/env bash
exec python3 "$HOST_SCRIPT"
EOF
chmod +x "$WRAPPER"
chmod +x "$HOST_SCRIPT"

# ── Write manifest with real paths ─────────────────────────────────────────────
cat > "$HOST_MANIFEST" <<EOF
{
  "name": "com.bitbucket.cherrypicker",
  "description": "BitBucket CherryPicker native git host",
  "path": "$WRAPPER",
  "type": "stdio",
  "allowed_origins": [
    "chrome-extension://$EXT_ID/"
  ]
}
EOF

# ── Register with Chrome ────────────────────────────────────────────────────────
OS="$(uname -s)"
if [[ "$OS" == "Darwin" ]]; then
  DEST="$HOME/Library/Application Support/Google/Chrome/NativeMessagingHosts"
else
  DEST="$HOME/.config/google-chrome/NativeMessagingHosts"
  # Also try Chromium
  CHROMIUM_DEST="$HOME/.config/chromium/NativeMessagingHosts"
  mkdir -p "$CHROMIUM_DEST"
  cp "$HOST_MANIFEST" "$CHROMIUM_DEST/com.bitbucket.cherrypicker.json"
  echo "ℹ️  Also installed for Chromium."
fi

mkdir -p "$DEST"
cp "$HOST_MANIFEST" "$DEST/com.bitbucket.cherrypicker.json"

echo ""
echo "✅ Native host installed!"
echo "   Manifest: $DEST/com.bitbucket.cherrypicker.json"
echo "   Host script: $HOST_SCRIPT"
echo ""
echo "Next: Open the extension popup and click Settings → Test Connection"
