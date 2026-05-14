// popup.js

const $ = id => document.getElementById(id);

let prData = null;
let config = null;

async function init() {
  // Load config
  config = await getConfig();

  // Check if we're on a PR page
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const isBBPR = tab?.url?.match(/bitbucket\.org\/[^/]+\/[^/]+\/pull-requests\/\d+/);

  if (!isBBPR) {
    show('state-not-pr');
    return;
  }

  if (!config.repoPath) {
    show('state-not-configured');
    return;
  }

  // Try to get PR data from content script
  try {
    const response = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PR_DATA' });
    if (!response?.success) throw new Error('No response');
    prData = response.data;
  } catch (e) {
    // Content script might not be ready — inject and retry
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] });
      await sleep(300);
      const r2 = await chrome.tabs.sendMessage(tab.id, { type: 'GET_PR_DATA' });
      prData = r2?.data;
    } catch (e2) {
      show('state-not-pr');
      return;
    }
  }

  if (!prData?.prId) {
    show('state-not-pr');
    return;
  }

  // Show main UI, fill PR info
  show('main-ui');
  $('pr-title').textContent = prData.title || `PR #${prData.prId}`;
  $('source-branch').textContent = prData.sourceBranch || '?';
  $('target-branch').textContent = prData.targetBranch || '?';

  // Fetch branches from native host
  await loadBranches();
}

async function loadBranches() {
  const select = $('branch-select');
  select.innerHTML = '<option value="">Loading…</option>';

  try {
    const result = await sendNative({
      action: 'list_branches',
      repo_path: config.repoPath,
      clone_url: config.cloneUrl
    });

    const branches = result.branches || [];
    select.innerHTML = '';

    // Filter out source branch
    const filtered = branches.filter(b => b !== prData.sourceBranch);
    if (!filtered.length) {
      select.innerHTML = '<option value="">No branches found</option>';
      return;
    }

    filtered.forEach(b => {
      const opt = document.createElement('option');
      opt.value = b;
      opt.textContent = b;
      // Pre-select common targets like main/master/develop
      if (['main','master','develop','development'].includes(b)) {
        opt.selected = true;
      }
      select.appendChild(opt);
    });

    $('cherry-btn').disabled = false;

  } catch (e) {
    if (e.message?.includes('native host')) {
      show('state-no-native');
    } else {
      setStatus('error', '⚠ Could not load branches:\n' + e.message);
    }
  }
}

async function cherryPick() {
  const targetBranch = $('branch-select').value;
  if (!targetBranch) return;

  const btn = $('cherry-btn');
  btn.classList.add('loading');
  btn.disabled = true;
  setStatus('info', `⏳ Cherry-picking PR #${prData.prId} into ${targetBranch}…`);

  try {
    const result = await sendNative({
      action: 'cherry_pick',
      repo_path: config.repoPath,
      clone_url: config.cloneUrl,
      source_branch: prData.sourceBranch,
      target_branch: targetBranch,
      pr_id: prData.prId,
      workspace: prData.workspace,
      repo_slug: prData.repoSlug,
      commits: prData.commits
    });

    setStatus('success',
      `✅ Done! Cherry-pick pushed to "${targetBranch}".\n\n` +
      (result.log || '')
    );
  } catch (e) {
    const msg = e.message || 'Unknown error';
    const isConflict = msg.toLowerCase().includes('conflict');
    setStatus('error',
      isConflict
        ? `💥 Conflict detected in "${targetBranch}".\n\nResolve manually:\n${msg}`
        : `❌ Error:\n${msg}`
    );
  } finally {
    btn.classList.remove('loading');
    btn.disabled = false;
  }
}

function sendNative(payload) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: 'NATIVE_COMMAND', payload }, response => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      if (response?.success) {
        resolve(response.result);
      } else {
        reject(new Error(response?.error || 'Native command failed'));
      }
    });
  });
}

function getConfig() {
  return new Promise(resolve => {
    chrome.storage.sync.get(['repoPath', 'cloneUrl'], data => {
      resolve({ repoPath: data.repoPath || '', cloneUrl: data.cloneUrl || '' });
    });
  });
}

function show(id) {
  // Hide all screens
  ['state-not-pr','state-not-configured','state-no-native','main-ui'].forEach(s => {
    const el = $(s);
    if (el) { el.classList.remove('active'); }
  });
  const target = $(id);
  if (target) target.classList.add('active');
}

function setStatus(type, msg) {
  const box = $('status-box');
  box.className = 'status-box ' + type;
  box.textContent = msg;
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Events
$('cherry-btn').addEventListener('click', cherryPick);
$('open-settings').addEventListener('click', () => chrome.runtime.openOptionsPage());
$('go-to-settings')?.addEventListener('click', () => chrome.runtime.openOptionsPage());

init();
