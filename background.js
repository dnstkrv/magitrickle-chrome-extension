const tabDomains = new Map();

let pslPromise = null;
let pslCache = null;

function isTrackableHost(host) {
  if (!host) return false;
  host = host.toLowerCase().replace(/\.$/, '');
  return !(
    host === 'localhost' ||
    host.endsWith('.local') ||
    /^\d{1,3}(\.\d{1,3}){3}$/.test(host) ||
    host.includes(':')
  );
}

async function loadPublicSuffixList() {
  if (pslCache) return pslCache;
  if (pslPromise) return pslPromise;

  pslPromise = fetch(chrome.runtime.getURL('public_suffix_list.dat'))
    .then(r => {
      if (!r.ok) throw new Error(`Не удалось загрузить Public Suffix List: HTTP ${r.status}`);
      return r.text();
    })
    .then(text => {
      const exact = new Set();
      const wildcard = new Set();
      const exception = new Set();

      let inIcannSection = false;

      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim();

        if (line === '/' + '/ ===BEGIN ICANN DOMAINS===') {
          inIcannSection = true;
          continue;
        }
        if (line === '/' + '/ ===END ICANN DOMAINS===') {
          break;
        }
        if (!inIcannSection || !line || line.startsWith('/' + '/')) continue;

        const normalized = line.toLowerCase();
        if (normalized.startsWith('!')) {
          exception.add(normalized.slice(1));
        } else if (normalized.startsWith('*.')) {
          wildcard.add(normalized.slice(2));
        } else {
          exact.add(normalized);
        }
      }

      pslCache = { exact, wildcard, exception };
      return pslCache;
    });

  return pslPromise;
}

function findPublicSuffixLength(host, psl) {
  const labels = host.split('.').filter(Boolean);

  let bestLen = 1;

  for (let i = 0; i < labels.length; i++) {
    const candidate = labels.slice(i).join('.');

    if (psl.exception.has(candidate)) {
      return labels.length - i - 1;
    }

    if (psl.exact.has(candidate)) {
      bestLen = Math.max(bestLen, labels.length - i);
    }

    if (i > 0) {
      const wildcardCandidate = labels.slice(i).join('.');
      if (psl.wildcard.has(wildcardCandidate)) {
        bestLen = Math.max(bestLen, labels.length - i + 1);
      }
    }
  }

  return bestLen;
}

async function registrableDomain(host) {
  host = (host || '').toLowerCase().replace(/\.$/, '');
  if (!isTrackableHost(host)) return null;

  const labels = host.split('.').filter(Boolean);
  if (labels.length < 2) return null;

  const psl = await loadPublicSuffixList();
  const suffixLen = findPublicSuffixLength(host, psl);
  const domainLen = suffixLen + 1;

  if (labels.length < domainLen) return null;

  return labels.slice(-domainLen).join('.');
}

async function addUrl(tabId, url) {
  if (tabId < 0 || !url) return;
  try {
    const u = new URL(url);
    const d = await registrableDomain(u.hostname);
    if (!d) return;
    if (!tabDomains.has(tabId)) tabDomains.set(tabId, new Set());
    tabDomains.get(tabId).add(d);
  } catch (_) {}
}

chrome.runtime.onInstalled.addListener(() => {
  loadPublicSuffixList().catch(() => {});
});

chrome.runtime.onStartup.addListener(() => {
  loadPublicSuffixList().catch(() => {});
});

chrome.webRequest.onBeforeRequest.addListener(
  details => { addUrl(details.tabId, details.url); },
  { urls: ['<all_urls>'] }
);

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading') {
    tabDomains.set(tabId, new Set());
    if (tab?.url) addUrl(tabId, tab.url);
  }
});

chrome.tabs.onRemoved.addListener(tabId => tabDomains.delete(tabId));

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'GET_TAB_DOMAINS') {
    const domains = Array.from(tabDomains.get(msg.tabId) || []).sort();
    sendResponse({ domains });
    return true;
  }
  if (msg?.type === 'NORMALIZE_HOST') {
    registrableDomain(msg.host).then(domain => sendResponse({ domain })).catch(e => sendResponse({ error: String(e.message || e) }));
    return true;
  }
  if (msg?.type === 'RESET_TAB_DOMAINS') {
    tabDomains.set(msg.tabId, new Set());
    sendResponse({ ok: true });
    return true;
  }
});
