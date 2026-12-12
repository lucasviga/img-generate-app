// Tudo fica dentro deste bloco: window.api (do preload) não pode ser
// redeclarado no escopo global.
(() => {
'use strict';

const api = window.api;
const $ = (selector) => document.querySelector(selector);

const MAX_PROMPT_BYTES = 200 * 1024;

const state = {
  app: null, // estado vindo do processo principal
  jobs: [],
  running: false,
  runIds: new Set(),
};

let nextId = 1;
const newId = () => `job-${Date.now()}-${nextId++}`;

// ---------- Utilidades ----------

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

function icons() {
  window.lucide.createIcons({ attrs: { 'stroke-width': 1.75 } });
}

let toastTimer = null;
function toast(message, kind = 'info') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast ${kind}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), kind === 'error' ? 6000 : 3500);
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function titleFromPrompt(prompt) {
  const words = prompt.replace(/\s+/g, ' ').trim().split(' ');
  const short = words.slice(0, 7).join(' ');
  return words.length > 7 ? `${short}…` : short;
}

function currentSize() {
  const { settings, options } = state.app;
  const resolution = options.resolutions.find((r) => r.id === settings.resolution);
  return resolution.sizes[settings.aspect];
}

// ---------- Telas ----------

function showKeyView({ changing = false } = {}) {
  $('#view-app').hidden = true;
  $('#view-key').hidden = false;
  $('#btn-key').hidden = true;
  $('#key-title').textContent = changing ? 'Trocar a chave do OpenRouter' : 'Conecte sua chave do OpenRouter';
  $('#btn-cancel-key').hidden = !changing;
  $('#key-input').value = '';
  $('#key-error').hidden = true;
  setTimeout(() => $('#key-input').focus(), 50);
}

function showAppView() {
  $('#view-key').hidden = true;
  $('#view-app').hidden = false;
  $('#btn-key').hidden = false;
  $('#key-hint').textContent = state.app.keyHint;
  renderSettings();
  renderJobs();
}

// ---------- Configurações (barra lateral) ----------

function renderSettings() {
  const { settings, options, usingDesktop, model } = state.app;

  $('#aspect-options').innerHTML = options.aspects
    .map(
      (a) => `
      <button class="option" role="radio" type="button" data-aspect="${a.id}" aria-checked="${a.id === settings.aspect}">
        <i data-lucide="${a.icon}"></i>
        <span class="option-text">
          <span class="option-title">${a.label}</span>
          <span class="option-sub">${a.description}</span>
        </span>
      </button>`,
    )
    .join('');

  $('#resolution-options').innerHTML = options.resolutions
    .map((r) => {
      const size = r.sizes[settings.aspect];
      return `
      <button class="option" role="radio" type="button" data-resolution="${r.id}" aria-checked="${r.id === settings.resolution}">
        <span class="option-title">${r.label}</span>
        <span class="option-sub">${size.width} × ${size.height}</span>
      </button>`;
    })
    .join('');

  $('#quality-options').innerHTML = options.qualities
    .map(
      (q) => `<button role="radio" type="button" data-quality="${q.id}" aria-checked="${q.id === settings.quality}">${q.label}</button>`,
    )
    .join('');

  const quality = options.qualities.find((q) => q.id === settings.quality);
  let hint = quality?.description ?? '';
  if (settings.resolution === '4k' && (settings.quality === 'high' || settings.quality === 'max')) {
    hint += ' Em 4K cada imagem pode levar alguns minutos.';
  }
  $('#quality-hint').textContent = hint;

  $('#folder-path').textContent = usingDesktop ? 'Área de Trabalho' : settings.outputDir;
  $('#btn-folder').title = settings.outputDir;
  $('#btn-reset-folder').hidden = usingDesktop;
  $('#model-name').textContent = `Modelo: ${model}`;

  $('#sidebar').classList.toggle('locked', state.running);
  icons();
  renderSummary();
}

async function updateSettings(patch) {
  if (state.running) return;
  state.app = await api.updateSettings(patch);
  renderSettings();
}

// ---------- Lista de imagens ----------

function statusView(job) {
  switch (job.status) {
    case 'running':
      return { icon: 'loader-circle', cls: 'running', text: job.note || 'Gerando…', spin: true };
    case 'done':
      return { icon: 'check', cls: 'done', text: job.size };
    case 'error':
      return { icon: 'circle-alert', cls: 'error', text: 'Não foi possível gerar' };
    default:
      return state.running && state.runIds.has(job.id)
        ? { icon: 'clock', cls: '', text: 'Na fila' }
        : { icon: 'clock', cls: '', text: 'Pronta para gerar' };
  }
}

function thumbView(job) {
  if (job.status === 'done' && job.thumb) {
    return `<img src="${job.thumb}" alt="" data-action="open" title="Abrir imagem" draggable="false" />`;
  }
  if (job.status === 'running') return '<i data-lucide="loader-circle" class="spin"></i>';
  if (job.status === 'error') return '<i data-lucide="image-off"></i>';
  return '<i data-lucide="image"></i>';
}

function actionsView(job) {
  if (job.status === 'done') {
    return `
      <button class="icon-btn" type="button" data-action="open" title="Abrir imagem"><i data-lucide="maximize"></i></button>
      <button class="icon-btn" type="button" data-action="reveal" title="Mostrar na pasta"><i data-lucide="folder-open"></i></button>
      <button class="icon-btn" type="button" data-action="remove" title="Tirar da lista"><i data-lucide="x"></i></button>`;
  }
  if (job.status === 'running' || (state.running && state.runIds.has(job.id))) return '';
  return `<button class="icon-btn" type="button" data-action="remove" title="Remover"><i data-lucide="trash-2"></i></button>`;
}

function renderJobs() {
  const list = $('#jobs');
  list.innerHTML = state.jobs
    .map((job) => {
      const status = statusView(job);
      const label = job.status === 'done' ? job.fileName : job.title;
      return `
      <article class="job" data-id="${job.id}" data-status="${job.status}">
        <div class="thumb">${thumbView(job)}</div>
        <div class="job-body">
          <div class="job-title">
            <i data-lucide="${job.source === 'file' ? 'file-text' : 'type'}"></i>
            <span title="${escapeHtml(label)}">${escapeHtml(label)}</span>
          </div>
          <p class="job-prompt" title="${escapeHtml(job.prompt.slice(0, 600))}">${escapeHtml(job.prompt.slice(0, 300))}</p>
          ${job.status === 'error' ? `<p class="job-error">${escapeHtml(job.error)}</p>` : ''}
          <div class="job-foot">
            <span class="status ${status.cls}">
              <i data-lucide="${status.icon}" class="${status.spin ? 'spin' : ''}"></i>
              <span>${escapeHtml(status.text)}</span>
            </span>
            <span class="job-actions">${actionsView(job)}</span>
          </div>
        </div>
      </article>`;
    })
    .join('');

  for (const job of state.jobs) {
    if (!job.aspectRatio) continue;
    const thumb = list.querySelector(`[data-id="${job.id}"] .thumb`);
    if (thumb) thumb.style.aspectRatio = job.aspectRatio;
  }

  $('#empty').hidden = state.jobs.length > 0;
  $('#count').textContent = state.jobs.length ? state.jobs.length : '';
  $('#btn-clear').hidden = state.running || !state.jobs.some((j) => j.status === 'done');
  icons();
  renderSummary();
}

function toGenerate() {
  return state.jobs.filter((j) => j.status === 'pending' || j.status === 'error');
}

function renderSummary() {
  if (!state.app) return;
  const generateBtn = $('#btn-generate');
  const label = $('#generate-label');

  if (state.running) {
    const ids = [...state.runIds];
    const finished = state.jobs.filter((j) => ids.includes(j.id) && (j.status === 'done' || j.status === 'error')).length;
    label.textContent = `Gerando… ${finished} de ${ids.length} prontas`;
    generateBtn.disabled = true;
    $('#btn-stop').hidden = false;
    $('#summary').textContent = `${state.app.concurrency} imagens por vez`;
    return;
  }

  $('#btn-stop').hidden = true;
  const pending = toGenerate().length;
  const typed = $('#prompt-input').value.trim() ? 1 : 0;
  const total = pending || typed;
  generateBtn.disabled = total === 0;
  label.textContent = total > 1 ? `Gerar ${total} imagens` : 'Gerar imagem';

  const { width, height } = currentSize();
  const quality = state.app.options.qualities.find((q) => q.id === state.app.settings.quality)?.label;
  $('#summary').textContent = `${width} × ${height} · qualidade ${quality?.toLowerCase()}`;
}

// ---------- Adicionar prompts ----------

function addPrompt({ prompt, source = 'typed', name = '' }) {
  const text = prompt.trim();
  if (!text) return false;
  state.jobs.push({
    id: newId(),
    source,
    name,
    title: source === 'file' ? name : titleFromPrompt(text),
    prompt: text,
    status: 'pending',
  });
  return true;
}

function addFromComposer() {
  const input = $('#prompt-input');
  if (!addPrompt({ prompt: input.value })) {
    input.focus();
    return false;
  }
  input.value = '';
  renderJobs();
  input.focus();
  return true;
}

function addFiles(files) {
  let added = 0;
  const problems = [];
  for (const file of files) {
    if (file.error) problems.push(`${file.name}: ${file.error}`);
    else if (!file.text?.trim()) problems.push(`${file.name}: arquivo vazio`);
    else if (addPrompt({ prompt: file.text, source: 'file', name: file.name })) added++;
  }
  renderJobs();
  if (problems.length) toast(problems.join(' · '), 'error');
  else if (added) toast(`${plural(added, 'arquivo importado', 'arquivos importados')}.`);
}

async function importViaDialog() {
  const files = await api.importPrompts();
  if (files.length) addFiles(files);
}

// Arrastar e soltar arquivos .md
let dragDepth = 0;
const hasFiles = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');

window.addEventListener('dragenter', (event) => {
  if (!hasFiles(event) || $('#view-app').hidden) return;
  event.preventDefault();
  dragDepth++;
  $('#drop-overlay').hidden = false;
});

window.addEventListener('dragleave', (event) => {
  if (!hasFiles(event)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) $('#drop-overlay').hidden = true;
});

window.addEventListener('dragover', (event) => event.preventDefault());

window.addEventListener('drop', async (event) => {
  event.preventDefault();
  dragDepth = 0;
  $('#drop-overlay').hidden = true;
  if ($('#view-app').hidden) return;

  const dropped = [...(event.dataTransfer?.files ?? [])];
  const md = dropped.filter((f) => f.name.toLowerCase().endsWith('.md'));
  if (md.length === 0) {
    toast('Só arquivos .md podem ser importados.', 'error');
    return;
  }
  const files = await Promise.all(
    md.map(async (f) =>
      f.size > MAX_PROMPT_BYTES
        ? { name: f.name, error: 'arquivo grande demais (máximo 200 KB)' }
        : { name: f.name, text: await f.text() },
    ),
  );
  addFiles(files);
  if (md.length < dropped.length) toast('Alguns arquivos foram ignorados: só .md é aceito.', 'error');
});

// ---------- Gerar ----------

async function generate() {
  if (state.running) return;
  if (toGenerate().length === 0 && $('#prompt-input').value.trim()) addFromComposer();

  const jobs = toGenerate();
  if (jobs.length === 0) return;

  const { width, height } = currentSize();
  state.running = true;
  state.runIds = new Set(jobs.map((j) => j.id));
  for (const job of jobs) {
    job.status = 'pending';
    job.error = null;
    job.note = null;
    // Só imagens deitadas mudam o formato da miniatura; quadradas e em pé
    // ficam centralizadas na caixa padrão para a lista não ficar alta demais.
    job.aspectRatio = width > height ? `${width} / ${height}` : null;
  }
  renderSettings();
  renderJobs();

  let result;
  try {
    result = await api.generate(
      jobs.map(({ id, name, source, prompt }) => ({ id, name, source, prompt })),
    );
  } catch (err) {
    result = { ok: false, error: err.message };
  }

  state.running = false;
  state.runIds = new Set();
  renderSettings();
  renderJobs();

  if (!result.ok) {
    toast(result.error, 'error');
    return;
  }
  const parts = [];
  if (result.created) parts.push(plural(result.created, 'imagem criada', 'imagens criadas'));
  if (result.failed) parts.push(plural(result.failed, 'com erro', 'com erro'));
  if (result.cancelled) parts.push(plural(result.cancelled, 'não iniciada', 'não iniciadas'));
  toast(parts.join(' · ') || 'Nada foi gerado.', result.failed ? 'error' : 'info');
}

api.onProgress((update) => {
  const job = state.jobs.find((j) => j.id === update.id);
  if (!job) return;
  Object.assign(job, update);
  if (update.status === 'pending') state.runIds.delete(job.id);
  renderJobs();
});

// ---------- Eventos ----------

function bindEvents() {
  document.body.classList.add(`platform-${api.platform}`);
  $('#kbd-mod').textContent = api.platform === 'darwin' ? '⌘' : 'Ctrl';

  // Chave
  $('#key-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#btn-save-key');
    const error = $('#key-error');
    error.hidden = true;
    button.disabled = true;
    button.querySelector('span').textContent = 'Verificando…';
    try {
      const result = await api.saveKey($('#key-input').value);
      if (!result.ok) {
        error.textContent = result.error;
        error.hidden = false;
        return;
      }
      state.app = result.state;
      showAppView();
      toast('Chave conectada.');
    } finally {
      button.disabled = false;
      button.querySelector('span').textContent = 'Salvar e continuar';
    }
  });

  $('#btn-toggle-key').addEventListener('click', () => {
    const input = $('#key-input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    $('#btn-toggle-key').innerHTML = `<i data-lucide="${show ? 'eye-off' : 'eye'}"></i>`;
    icons();
  });

  $('#btn-get-key').addEventListener('click', () => api.openLink('keys'));
  $('#btn-cancel-key').addEventListener('click', () => showAppView());

  const dialog = $('#key-dialog');
  $('#btn-key').addEventListener('click', () => {
    $('#dialog-key-hint').textContent = state.app.keyHint;
    dialog.showModal();
  });
  $('#btn-close-dialog').addEventListener('click', () => dialog.close());
  $('#btn-credits').addEventListener('click', () => api.openLink('credits'));
  $('#btn-change-key').addEventListener('click', () => {
    dialog.close();
    if (state.running) return toast('Espere a geração terminar para trocar a chave.', 'error');
    showKeyView({ changing: true });
  });
  $('#btn-remove-key').addEventListener('click', async () => {
    dialog.close();
    if (state.running) return toast('Espere a geração terminar para remover a chave.', 'error');
    state.app = await api.removeKey();
    showKeyView();
  });

  // Configurações
  $('#aspect-options').addEventListener('click', (event) => {
    const button = event.target.closest('[data-aspect]');
    if (button) updateSettings({ aspect: button.dataset.aspect });
  });
  $('#resolution-options').addEventListener('click', (event) => {
    const button = event.target.closest('[data-resolution]');
    if (button) updateSettings({ resolution: button.dataset.resolution });
  });
  $('#quality-options').addEventListener('click', (event) => {
    const button = event.target.closest('[data-quality]');
    if (button) updateSettings({ quality: button.dataset.quality });
  });
  $('#btn-folder').addEventListener('click', async () => {
    if (state.running) return;
    state.app = await api.chooseFolder();
    renderSettings();
  });
  $('#btn-reset-folder').addEventListener('click', async () => {
    if (state.running) return;
    state.app = await api.resetFolder();
    renderSettings();
  });
  $('#btn-open-folder').addEventListener('click', () => api.openFolder());

  // Composer
  const input = $('#prompt-input');
  input.addEventListener('input', renderSummary);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      addFromComposer();
    }
  });
  $('#btn-add').addEventListener('click', addFromComposer);
  $('#btn-import').addEventListener('click', importViaDialog);

  // Lista
  $('#jobs').addEventListener('click', (event) => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    const id = target.closest('[data-id]')?.dataset.id;
    const job = state.jobs.find((j) => j.id === id);
    if (!job) return;
    const action = target.dataset.action;
    if (action === 'open' && job.file) api.openFile(job.file);
    if (action === 'reveal' && job.file) api.revealFile(job.file);
    if (action === 'remove' && job.status !== 'running') {
      state.jobs = state.jobs.filter((j) => j !== job);
      renderJobs();
    }
  });
  $('#btn-clear').addEventListener('click', () => {
    state.jobs = state.jobs.filter((j) => j.status !== 'done');
    renderJobs();
  });

  // Ações
  $('#btn-generate').addEventListener('click', generate);
  $('#btn-stop').addEventListener('click', async () => {
    await api.stop();
    $('#btn-stop').disabled = true;
    $('#generate-label').textContent = 'Parando…';
    toast('As imagens que já começaram vão terminar. As outras não serão geradas.');
    setTimeout(() => ($('#btn-stop').disabled = false), 1500);
  });
}

async function start() {
  bindEvents();
  state.app = await api.init();
  if (state.app.hasKey) showAppView();
  else showKeyView();
  icons();
}

start();
})();
