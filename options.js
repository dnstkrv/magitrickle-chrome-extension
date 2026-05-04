const $ = sel => document.querySelector(sel);

function setStatus(text, isError = false) {
  const el = $('#status');
  el.textContent = text || '';
  el.className = isError ? 'error' : '';
}

async function fillForm() {
  const s = await MTApi.loadSettings();
  $('#mtUrl').value = s.mtUrl;
  $('#apiPrefix').value = s.apiPrefix;
  $('#groupName').value = s.groupName;
  $('#groupMode').value = s.groupMode === 'perSite' ? 'tabSite' : s.groupMode;
}

async function currentFormSettings() {
  return {
    mtUrl: $('#mtUrl').value.trim() || MTApi.DEFAULT_SETTINGS.mtUrl,
    apiPrefix: $('#apiPrefix').value.trim() || MTApi.DEFAULT_SETTINGS.apiPrefix,
    groupName: $('#groupName').value.trim() || MTApi.DEFAULT_SETTINGS.groupName,
    groupMode: $('#groupMode').value || MTApi.DEFAULT_SETTINGS.groupMode,
    selectedInterface: $('#interfaceSelect').value || ''
  };
}

async function saveForm() {
  const s = await currentFormSettings();
  await MTApi.saveSettings(s);
  setStatus('Настройки сохранены');
}

async function loadInterfaces() {
  await saveForm();
  const s = await MTApi.loadSettings();
  const select = $('#interfaceSelect');
  select.innerHTML = '<option value="">Загрузка...</option>';
  try {
    const ifaces = await MTApi.getInterfaces(s);
    select.innerHTML = '';
    for (const iface of ifaces) {
      const opt = document.createElement('option');
      opt.value = iface.id;
      opt.textContent = iface.name;
      opt.selected = iface.id === s.selectedInterface;
      select.appendChild(opt);
    }
    if (!s.selectedInterface && ifaces[0]) {
      select.value = ifaces[0].id;
      await MTApi.saveSettings({ selectedInterface: ifaces[0].id });
    }
    setStatus(`Интерфейсы получены: ${ifaces.length}`);
  } catch (e) {
    select.innerHTML = '<option value="">Ошибка загрузки</option>';
    setStatus(String(e.message || e), true);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  await fillForm();

  $('#save').onclick = saveForm;
  $('#loadInterfaces').onclick = loadInterfaces;
  $('#interfaceSelect').onchange = async e => {
    await MTApi.saveSettings({ selectedInterface: e.target.value });
    setStatus(`Выбран интерфейс: ${e.target.value}`);
  };

  await loadInterfaces();
});