// content.js — runs on BitBucket PR pages, extracts MR data from DOM

function extractMRData() {
  const data = {
    title: null,
    prId: null,
    sourceBranch: null,
    targetBranch: null,
    commits: [],
    repoSlug: null,
    workspace: null,
    url: window.location.href
  };

  // Extract workspace and repo from URL
  // Format: bitbucket.org/{workspace}/{repo}/pull-requests/{id}
  const urlMatch = window.location.pathname.match(
    /\/([^/]+)\/([^/]+)\/pull-requests\/(\d+)/
  );
  if (urlMatch) {
    data.workspace = urlMatch[1];
    data.repoSlug = urlMatch[2];
    data.prId = urlMatch[3];
  }

  // Extract PR title
  const titleEl =
    document.querySelector('[data-testid="pull-request-title"]') ||
    document.querySelector('h1[class*="title"]') ||
    document.querySelector('.pull-request-title') ||
    document.querySelector('h1');
  if (titleEl) data.title = titleEl.textContent.trim();

  // Extract branch names — BitBucket renders these in the PR header
  // Try multiple selectors for different BB versions
  const branchEls = document.querySelectorAll(
    '[data-testid="branch-name"], [class*="branch-name"], .branch-name, [aria-label*="branch"]'
  );

  if (branchEls.length >= 2) {
    data.sourceBranch = branchEls[0].textContent.trim();
    data.targetBranch = branchEls[1].textContent.trim();
  }

  // Fallback: look for "From X into Y" text pattern
  if (!data.sourceBranch) {
    const bodyText = document.body.innerText;
    const branchPattern = /from\s+([^\s]+)\s+into\s+([^\s]+)/i;
    const match = bodyText.match(branchPattern);
    if (match) {
      data.sourceBranch = match[1];
      data.targetBranch = match[2];
    }
  }

  // Extract commit SHAs from the commits tab if available
  const commitEls = document.querySelectorAll(
    '[data-testid="commit-hash"], [class*="commit-hash"], .commit-hash, [href*="/commits/"]'
  );
  commitEls.forEach(el => {
    const sha = el.textContent.trim().match(/^[0-9a-f]{7,40}$/i);
    if (sha && !data.commits.includes(sha[0])) {
      data.commits.push(sha[0]);
    }
    // Also try href
    const hrefMatch = (el.getAttribute('href') || '').match(/\/commits\/([0-9a-f]{40})/);
    if (hrefMatch && !data.commits.includes(hrefMatch[1])) {
      data.commits.push(hrefMatch[1]);
    }
  });

  return data;
}

// Listen for messages from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'GET_PR_DATA') {
    sendResponse({ success: true, data: extractMRData() });
  }
  return true;
});
