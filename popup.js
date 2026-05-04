const $ = sel => document.querySelector(sel);
let currentDomains = [];
let currentTabGroupName = '';

function setStatus(text, isError = false) {
  const el = $('#status');
  el.textContent = text || '';
  el.className = isError ? 'error' : '';
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function renderDomains(domains) {
  currentDomains = domains;
  const box = $('#domains');
  if (!domains.length) {
    box.className = 'domains muted';
    box.textContent = 'Пока нет доменов. Обнови страницу, немного подожди и снова открой расширение.';
    return;
  }
  box.className = 'domains';
  box.innerHTML = '';
  for (const d of domains) {
    const label = document.createElement('label');
    label.className = 'domain';
    label.innerHTML = `<input type="checkbox" checked value="${d}"><span>${d}</span>`;
    box.appendChild(label);
  }
}

async function loadDomains() {
  const tab = await activeTab();
  const resp = await chrome.runtime.sendMessage({ type: 'GET_TAB_DOMAINS', tabId: tab.id });
  const domains = new Set(resp?.domains || []);
  try {
    const host = new URL(tab.url).hostname;
    const normalized = await chrome.runtime.sendMessage({ type: 'NORMALIZE_HOST', host });
    currentTabGroupName = normalized?.domain || host || '';
  } catch (_) {
    currentTabGroupName = '';
  }
  $('#tabGroup').textContent = currentTabGroupName || 'не определена';
  renderDomains(Array.from(domains).sort());
}

async function loadInterfaces() {
  const settings = await MTApi.loadSettings();
  const select = $('#interfaceSelect');
  select.innerHTML = '<option value="">Загрузка...</option>';
  try {
    const ifaces = await MTApi.getInterfaces(settings);
    select.innerHTML = '';
    for (const iface of ifaces) {
      const opt = document.createElement('option');
      opt.value = iface.id;
      opt.textContent = iface.name;
      opt.selected = iface.id === settings.selectedInterface;
      select.appendChild(opt);
    }
    if (!settings.selectedInterface && ifaces[0]) {
      select.value = ifaces[0].id;
      await MTApi.saveSettings({ selectedInterface: ifaces[0].id });
    }
    if (!ifaces.length) select.innerHTML = '<option value="">Интерфейсы не найдены</option>';
  } catch (e) {
    select.innerHTML = '<option value="">Ошибка загрузки</option>';
    setStatus(String(e.message || e), true);
  }
}

function selectedDomains() {
  return Array.from(document.querySelectorAll('#domains input[type=checkbox]:checked')).map(x => x.value);
}

document.addEventListener('DOMContentLoaded', async () => {
  $('#openOptions').onclick = () => chrome.runtime.openOptionsPage();
  $('#refreshDomains').onclick = loadDomains;
  $('#selectAll').onclick = () => document.querySelectorAll('#domains input').forEach(x => x.checked = true);
  $('#selectNone').onclick = () => document.querySelectorAll('#domains input').forEach(x => x.checked = false);

  $('#interfaceSelect').onchange = async e => {
    await MTApi.saveSettings({ selectedInterface: e.target.value });
  };

  $('#add').onclick = async () => {
    const domains = selectedDomains();
    if (!domains.length) return setStatus('Ничего не выбрано', true);
    setStatus('Добавляю...');
    try {
      await MTApi.saveSettings({ selectedInterface: $('#interfaceSelect').value });
      const res = await MTApi.addDomainsToMagiTrickle(domains, currentTabGroupName);
      const added = res.added.map(x => `${x.domain} → ${x.group}`).join('\n') || 'нет';
      const alreadyTarget = res.skippedExistingTarget.map(x => `${x.domain} уже есть в ${x.group}`).join('\n') || 'нет';
      const alreadyOther = res.skippedExistingOther.map(x => `${x.domain} уже есть в другой группе: ${x.group}`).join('\n') || 'нет';
      setStatus(`Готово.\nДобавлено: ${res.added.length}\nУже было в целевой группе: ${res.skippedExistingTarget.length}\nУже было в другой группе: ${res.skippedExistingOther.length}\nИнтерфейс: ${res.interface}\nГруппа: ${res.groupName}\n\nДобавлено:\n${added}\n\nПропущено, уже в целевой группе:\n${alreadyTarget}\n\nПропущено, уже в другой группе:\n${alreadyOther}`);
    } catch (e) {
      setStatus(String(e.message || e), true);
    }
  };

  await loadInterfaces();
  await loadDomains();
});