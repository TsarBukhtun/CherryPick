// options.js

const $ = id => document.getElementById(id);

// Load saved config
chrome.storage.sync.get(['repoPath', 'cloneUrl', 'remoteName'], data => {
  $('repo-path').value = data.repoPath || '';
  $('clone-url').value = data.cloneUrl || '';
  $('remote-name').value = data.remoteName || '';
});

$('save-btn').addEventListener('click', () => {
  const repoPath = $('repo-path').value.trim();
  const cloneUrl = $('clone-url').value.trim();
  const remoteName = $('remote-name').value.trim() || 'origin';

  if (!repoPath) {
    showStatus('error', 'Repository path is required.');
    return;
  }

  chrome.storage.sync.set({ repoPath, cloneUrl, remoteName }, () => {
    showStatus('success', '✅ Settings saved.');
  });
});

$('test-btn').addEventListener('click', async () => {
  const repoPath = $('repo-path').value.trim();
  const cloneUrl = $('clone-url').value.trim();
  showStatus('', '⏳ Testing connection…');

  try {
    const result = await sendNative({
      action: 'ping',
      repo_path: repoPath,
      clone_url: cloneUrl
    });
    showStatus('success', `✅ Connected! Git: ${result.git_version || 'ok'}\nRepo: ${result.repo_status || 'ok'}`);
  } catch (e) {
    showStatus('error', '❌ ' + e.message);
  }
});

function sendNative(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: 'NATIVE_COMMAND', payload }, response => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (response?.success) resolve(response.result);
      else reject(new Error(response?.error || 'Failed'));
    });
  });
}

function showStatus(type, msg) {
  const el = $('status-msg');
  el.className = 'status-msg' + (type ? ' ' + type : '');
  el.textContent = msg;
  if (type) el.style.display = 'block';
}
