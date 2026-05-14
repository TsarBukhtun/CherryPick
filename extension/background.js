// background.js — service worker, bridges popup ↔ native host

const NATIVE_HOST = 'com.bitbucket.cherrypicker';

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'NATIVE_COMMAND') {
    sendNativeCommand(message.payload)
      .then(result => sendResponse({ success: true, result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true; // keep channel open for async
  }

  if (message.type === 'GET_BRANCHES') {
    sendNativeCommand({ action: 'list_branches', ...message.payload })
      .then(result => sendResponse({ success: true, result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }
});

function sendNativeCommand(payload) {
  return new Promise((resolve, reject) => {
    try {
      const port = chrome.runtime.connectNative(NATIVE_HOST);
      let responded = false;

      port.onMessage.addListener(response => {
        responded = true;
        port.disconnect();
        if (response.success) {
          resolve(response);
        } else {
          reject(new Error(response.error || 'Native host error'));
        }
      });

      port.onDisconnect.addListener(() => {
        if (!responded) {
          const err = chrome.runtime.lastError?.message || 'Native host disconnected';
          reject(new Error(err));
        }
      });

      port.postMessage(payload);
    } catch (e) {
      reject(new Error('Failed to connect to native host: ' + e.message));
    }
  });
}
