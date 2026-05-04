const DEFAULT_SETTINGS = {
  mtUrl: 'http://192.168.1.1:8080',
  groupName: 'extension',
  selectedInterface: '',
  apiPrefix: '/api/v1',
  groupMode: 'single'
};

function normalizeBaseUrl(url) {
  return String(url || DEFAULT_SETTINGS.mtUrl).trim().replace(/\/+$/, '');
}

function apiUrl(settings, path) {
  const prefix = settings.apiPrefix || '/api/v1';
  return `${normalizeBaseUrl(settings.mtUrl)}${prefix}${path}`;
}

async function loadSettings() {
  return await chrome.storage.sync.get(DEFAULT_SETTINGS);
}

async function saveSettings(partial) {
  await chrome.storage.sync.set(partial);
}

async function requestJson(settings, path, options = {}) {
  const res = await fetch(apiUrl(settings, path), {
    ...options,
    headers: {
      'Accept': 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = text; }
  if (!res.ok) {
    throw new Error(`${options.method || 'GET'} ${path}: HTTP ${res.status} ${text || res.statusText}`);
  }
  return data;
}

function asArray(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.items)) return payload.items;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.interfaces)) return payload.interfaces;
  if (Array.isArray(payload?.groups)) return payload.groups;
  if (Array.isArray(payload?.rules)) return payload.rules;
  return [];
}

function pickId(obj) {
  return obj?.id ?? obj?.ID ?? obj?.Id ?? obj?.groupID ?? obj?.groupId ?? obj?.uuid ?? obj?.name ?? obj?.Name;
}

function pickName(obj) {
  return obj?.name ?? obj?.Name ?? obj?.interface ?? obj?.Interface ?? obj?.ifname ?? obj?.IfName ?? obj?.device ?? obj?.Device ?? obj?.id ?? obj?.ID;
}

function groupNameOf(group) {
  return String(group?.name ?? group?.Name ?? pickId(group) ?? '').trim();
}

function ruleValueOf(rule) {
  return String(rule?.rule ?? rule?.Rule ?? rule?.value ?? rule?.Value ?? rule?.domain ?? rule?.Domain ?? rule?.namespace ?? rule?.Namespace ?? rule?.host ?? rule?.Host ?? '').trim().toLowerCase();
}

async function getInterfaces(settings) {
  const candidates = [
    '/system/interfaces',
    '/interfaces'
  ];
  let lastErr;
  for (const path of candidates) {
    try {
      const payload = await requestJson(settings, path);
      return asArray(payload).map(x => {
        if (typeof x === 'string') return { id: x, name: x, raw: x };
        const id = String(pickName(x) || '').trim();
        const title = String(x?.alias || x?.Alias || x?.title || x?.Title || x?.description || x?.Description || id).trim();
        return { id, name: title === id ? id : `${title} (${id})`, raw: x };
      }).filter(x => x.id);
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error('Не удалось получить список интерфейсов');
}

async function getGroups(settings) {
  const payload = await requestJson(settings, '/groups');
  return asArray(payload);
}

async function findGroup(settings, groupName) {
  const groups = await getGroups(settings);
  return groups.find(g => groupNameOf(g) === groupName) || null;
}

async function createGroup(settings, groupName, iface) {
  return await requestJson(settings, '/groups', {
    method: 'POST',
    body: JSON.stringify({ name: groupName, interface: iface, enable: true })
  });
}

async function ensureGroup(settings, groupName, iface) {
  let group = await findGroup(settings, groupName);
  if (group) return group;
  group = await createGroup(settings, groupName, iface);
  return group || { id: groupName, name: groupName };
}

async function getGroupRules(settings, groupId) {
  const payload = await requestJson(settings, `/groups/${encodeURIComponent(groupId)}/rules`);
  return asArray(payload);
}

async function getRulesIndex(settings) {
  let groups = [];
  try {
    const payload = await requestJson(settings, '/groups?with_rules=true');
    groups = asArray(payload);
  } catch (_) {
    groups = await getGroups(settings);
  }
  const index = new Map();
  for (const group of groups) {
    const id = pickId(group);
    const name = groupNameOf(group);
    if (!id) continue;
    let rules = asArray(group?.rules ?? group?.Rules);
    if (!rules.length) {
      try { rules = await getGroupRules(settings, id); } catch (_) { rules = []; }
    }
    for (const rule of rules) {
      const value = ruleValueOf(rule);
      if (!value) continue;
      if (!index.has(value)) index.set(value, []);
      index.get(value).push({ groupId: id, groupName: name, rule });
    }
  }
  return { groups, index };
}

async function addRule(settings, groupId, domain) {
  return await requestJson(settings, `/groups/${encodeURIComponent(groupId)}/rules`, {
    method: 'POST',
    body: JSON.stringify({ name: domain, rule: domain, type: 'namespace', enable: true })
  });
}

async function saveConfig(settings) {
  const candidates = [
    ['/system/config/save', 'POST'],
    ['/config/save', 'POST'],
    ['/system/save', 'POST']
  ];
  let lastErr;
  for (const [path, method] of candidates) {
    try { return await requestJson(settings, path, { method }); }
    catch (e) { lastErr = e; }
  }
  throw lastErr;
}

function targetGroupName(settings, tabGroupName) {
  if (settings.groupMode === 'tabSite') return tabGroupName || settings.groupName;
  if (settings.groupMode === 'perSite') return tabGroupName || settings.groupName;
  return settings.groupName;
}

async function addDomainsToMagiTrickle(domains, tabGroupName = '') {
  const settings = await loadSettings();
  if (!settings.selectedInterface) {
    const ifaces = await getInterfaces(settings);
    if (!ifaces.length) throw new Error('MT не вернул доступные интерфейсы');
    settings.selectedInterface = ifaces[0].id;
    await saveSettings({ selectedInterface: settings.selectedInterface });
  }

  const uniqueDomains = Array.from(new Set(domains.map(d => String(d).trim().toLowerCase()).filter(Boolean)));
  const { index } = await getRulesIndex(settings);
  const groupName = targetGroupName(settings, String(tabGroupName || '').trim().toLowerCase());
  const groupCache = new Map();
  const added = [];
  const skippedExistingTarget = [];
  const skippedExistingOther = [];

  for (const domain of uniqueDomains) {
    const hits = index.get(domain) || [];
    const sameGroupHit = hits.find(x => x.groupName === groupName);
    const otherGroupHit = hits.find(x => x.groupName !== groupName);

    if (sameGroupHit) {
      skippedExistingTarget.push({ domain, group: sameGroupHit.groupName });
      continue;
    }

    if (otherGroupHit) {
      skippedExistingOther.push({ domain, group: otherGroupHit.groupName });
      continue;
    }

    let group = groupCache.get(groupName);
    if (!group) {
      group = await ensureGroup(settings, groupName, settings.selectedInterface);
      groupCache.set(groupName, group);
    }

    const groupId = pickId(group);
    if (!groupId) throw new Error(`Не удалось определить ID группы ${groupName}`);

    await addRule(settings, groupId, domain);
    added.push({ domain, group: groupName });
    if (!index.has(domain)) index.set(domain, []);
    index.get(domain).push({ groupId, groupName, rule: { value: domain } });
  }

  if (added.length) await saveConfig(settings);
  return { added, skippedExistingTarget, skippedExistingOther, interface: settings.selectedInterface, groupMode: settings.groupMode, groupName };
}

globalThis.MTApi = {
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
  getInterfaces,
  addDomainsToMagiTrickle
};
