# 🍒 BitBucket CherryPicker — Chrome Extension

Cherry-pick BitBucket Pull Requests to any local branch with a single click.

---

## Architecture

```
Chrome Extension (popup/content/background)
        │
        │ Native Messaging (stdio JSON)
        ▼
cherry_picker_host.py  ←→  git (local)  ←→  BitBucket remote
```

- **Content script** — reads PR title, source/target branch, commit SHAs directly from the BitBucket page DOM (no API key needed)
- **Popup** — branch picker UI + cherry-pick trigger
- **Background service worker** — bridges extension ↔ native host
- **Native host (Python)** — runs all git operations: clone, fetch, checkout, cherry-pick, push

---

## Installation

### Prerequisites
- Python 3.8+
- Git (in your PATH)
- Google Chrome

### Step 1: Load the extension

1. Open `chrome://extensions`
2. Enable **Developer mode** (top-right toggle)
3. Click **Load unpacked**
4. Select the `extension/` folder from this package
5. Copy the **Extension ID** (looks like `abcdefghijklmnopqrstuvwxyzabcdef`)

### Step 2: Install the native host

**macOS / Linux:**
```bash
cd installer/
chmod +x install.sh
./install.sh
# Paste your Extension ID when prompted
```

**Windows:**
```
cd installer\
install.bat
```

### Step 3: Configure the extension

1. Click the 🍒 icon in Chrome → ⚙ Settings
2. Set **Local Repository Path** (e.g. `/Users/you/projects/my-repo`)
3. Set **Clone URL** (used if the folder doesn't exist yet)
4. Click **Test Connection** — you should see `✅ Connected!`
5. Click **Save Settings**

---

## Usage

1. Open any BitBucket Pull Request page
2. Click the 🍒 CherryPick extension icon
3. Select the **target branch** from the dropdown
4. Click **🍒 Cherry Pick & Push**

The extension will:
- Fetch the latest from remote
- Checkout the target branch
- Cherry-pick all PR commits onto it
- Push to origin
- Show a success message or a conflict error

### Conflict handling
If a conflict is detected, the cherry-pick is aborted cleanly and the error is shown in the popup. You'll need to resolve it manually.

---

## File structure

```
cherry-pick-extension/
├── extension/
│   ├── manifest.json
│   ├── background.js
│   ├── content.js
│   ├── icons/
│   └── pages/
│       ├── popup.html + popup.js
│       └── options.html + options.js
├── native-host/
│   ├── cherry_picker_host.py     ← git operations engine
│   └── com.bitbucket.cherrypicker.json
└── installer/
    ├── install.sh    (macOS/Linux)
    └── install.bat   (Windows)
```

---

## Troubleshooting

**"Native host not installed"**
→ Run the installer script and make sure the Extension ID matches.

**"Could not determine commits to cherry-pick"**
→ Open the **Commits tab** on the PR page before clicking the extension — this loads the commit SHAs into the DOM.

**"Failed to connect to native host"**
→ Check `~/.cherry_picker_native.log` for detailed error output.

**Stale branches in dropdown**
→ The extension runs `git fetch --prune` on every popup open. If your network is slow, branches may appear stale — wait a moment and reopen.

---

## Security

- No credentials are stored by the extension
- Authentication uses whatever git credentials are already configured on your machine (SSH keys, credential manager, etc.)
- The native host only accepts messages from the registered Chrome extension ID
