import { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, nativeImage } from 'electron';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFile, writeFile, rename, mkdir, access, stat } from 'node:fs/promises';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// lib/ e templates/ ficam na raiz do repositório durante o desenvolvimento
// e em "resources" no app instalado (veja extraResources no package.json).
const SHARED_DIR = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..');
const core = await import(pathToFileURL(path.join(SHARED_DIR, 'lib/core.mjs')).href);

const CONCURRENCY = 4;
const MAX_PROMPT_FILE_BYTES = 200 * 1024;
const KEYS_PAGE = 'https://openrouter.ai/settings/keys';
const CREDITS_PAGE = 'https://openrouter.ai/settings/credits';

// ---------- Opções que o usuário pode escolher ----------

const ASPECTS = [
  { id: '16:9', label: '16:9', description: 'Telas e vídeos', w: 16, h: 9, icon: 'rectangle-horizontal' },
  { id: '9:16', label: '9:16', description: 'Stories e celular', w: 9, h: 16, icon: 'rectangle-vertical' },
  { id: '1:1', label: '1:1', description: 'Quadrado', w: 1, h: 1, icon: 'square' },
  { id: '4:3', label: '4:3', description: 'Apresentações', w: 4, h: 3, icon: 'presentation' },
];

// O valor é o lado menor da imagem, em pixels.
const RESOLUTIONS = [
  { id: 'sd', label: 'SD', short: 480 },
  { id: 'hd', label: 'HD', short: 720 },
  { id: 'fullhd', label: 'Full HD', short: 1080 },
  { id: '2k', label: '2K', short: 1440 },
  { id: '4k', label: '4K', short: 2160 },
];

const QUALITIES = [
  { id: 'low', label: 'Rascunho', description: 'Mais rápida e barata. Boa para testar ideias.' },
  { id: 'medium', label: 'Média', description: 'Boa qualidade com custo menor.' },
  { id: 'high', label: 'Alta', description: 'Ótima qualidade. Recomendada.' },
  { id: 'max', label: 'Máxima', description: 'O máximo de detalhes. Mais lenta e mais cara.' },
];

const DEFAULT_SETTINGS = {
  aspect: '16:9',
  resolution: 'fullhd',
  quality: 'high',
  outputDir: null, // null = Área de Trabalho
};

function dimensionsFor(aspectId, resolutionId) {
  const aspect = ASPECTS.find((a) => a.id === aspectId) ?? ASPECTS[0];
  const resolution = RESOLUTIONS.find((r) => r.id === resolutionId) ?? RESOLUTIONS[2];
  const short = resolution.short;
  // Lado maior arredondado para número par (ex.: SD 16:9 = 854 × 480).
  const long = Math.round((short * Math.max(aspect.w, aspect.h)) / Math.min(aspect.w, aspect.h) / 2) * 2;
  return aspect.w >= aspect.h ? { width: long, height: short } : { width: short, height: long };
}

// ---------- Configuração salva (chave criptografada + preferências) ----------

const configPath = () => path.join(app.getPath('userData'), 'config.json');
let config = { apiKey: null, encrypted: false, settings: { ...DEFAULT_SETTINGS } };

async function loadConfig() {
  try {
    const saved = JSON.parse(await readFile(configPath(), 'utf8'));
    config = { ...config, ...saved, settings: { ...DEFAULT_SETTINGS, ...saved.settings } };
  } catch {
    // primeira execução
  }
}

async function saveConfig() {
  await mkdir(path.dirname(configPath()), { recursive: true });
  const tmp = `${configPath()}.tmp`;
  await writeFile(tmp, JSON.stringify(config, null, 2), { mode: 0o600 });
  await rename(tmp, configPath());
}

// A chave decifrada fica só na memória enquanto o app está aberto.
let apiKey = null;
const getApiKey = () => apiKey;

async function loadApiKey() {
  if (!config.apiKey) return;
  try {
    if (!config.encrypted) {
      apiKey = Buffer.from(config.apiKey, 'base64').toString('utf8');
      return;
    }
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(Buffer.from(config.apiKey, 'base64'));
    apiKey = result;
    if (shouldReEncrypt) {
      await setApiKey(result);
      await saveConfig();
    }
  } catch {
    apiKey = null; // não foi possível decifrar: o usuário cola a chave de novo
  }
}

async function setApiKey(key) {
  apiKey = key || null;
  if (!key) {
    config.apiKey = null;
    config.encrypted = false;
    return;
  }
  const canEncrypt = await safeStorage.isAsyncEncryptionAvailable();
  config.encrypted = canEncrypt;
  config.apiKey = canEncrypt
    ? (await safeStorage.encryptStringAsync(key)).toString('base64')
    : Buffer.from(key, 'utf8').toString('base64');
}

const keyHint = (key) => (key ? `••••${key.slice(-4)}` : null);
const outputDir = () => config.settings.outputDir || app.getPath('desktop');

// ---------- Prompt base ----------

let baseTemplate = null;
async function loadTemplate() {
  baseTemplate = await readFile(path.join(SHARED_DIR, 'templates/base.md'), 'utf8');
}

// ---------- Mensagens de erro em linguagem simples ----------

function friendlyError(err) {
  const status = err?.status;
  if (status === 401) return 'A chave do OpenRouter é inválida ou foi revogada. Troque a chave pelo botão no topo.';
  if (status === 402) return 'Sua conta do OpenRouter está sem créditos. Adicione créditos e tente de novo.';
  if (status === 403) return `O pedido foi recusado pelo OpenRouter: ${err.apiMessage}`;
  if (status === 429) return 'Muitos pedidos ao mesmo tempo. Espere um pouco e tente de novo.';
  if (status === 400) return `O pedido foi recusado: ${err.apiMessage}`;
  if (status >= 500) return 'O serviço de imagens está instável agora. Tente de novo em alguns minutos.';
  if (err?.name === 'TimeoutError') return 'A geração demorou demais. Tente de novo.';
  if (err instanceof TypeError && /fetch/i.test(err.message)) return 'Sem conexão com a internet.';
  return err?.message || 'Erro desconhecido.';
}

// ---------- Arquivos ----------

const exists = (p) => access(p).then(() => true, () => false);

function slugify(text, fallback = 'imagem') {
  const slug = text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return slug || fallback;
}

function baseNameFor(job) {
  if (job.source === 'file' && job.name) return slugify(job.name.replace(/\.md$/i, ''));
  const words = job.prompt.split(/\s+/).slice(0, 6).join(' ');
  return slugify(words);
}

// Reserva um nome que não existe na pasta nem foi usado nesta geração.
async function reserveFileName(dir, base, reserved) {
  for (let i = 1; ; i++) {
    const name = i === 1 ? `${base}.png` : `${base}-${i}.png`;
    const full = path.join(dir, name);
    if (!reserved.has(full) && !(await exists(full))) {
      reserved.add(full);
      return full;
    }
  }
}

// Ajusta a imagem ao tamanho exato, cortando o excesso pelo centro.
function fitCover(buffer, width, height) {
  let image = nativeImage.createFromBuffer(buffer);
  if (image.isEmpty()) throw new Error('A imagem recebida está vazia ou corrompida.');
  const { width: w, height: h } = image.getSize();
  if (w === width && h === height) return image;

  const scale = Math.max(width / w, height / h);
  const rw = Math.max(width, Math.round(w * scale));
  const rh = Math.max(height, Math.round(h * scale));
  if (rw !== w || rh !== h) image = image.resize({ width: rw, height: rh, quality: 'best' });
  return image.crop({
    x: Math.floor((rw - width) / 2),
    y: Math.floor((rh - height) / 2),
    width,
    height,
  });
}

function thumbnailOf(image) {
  const { width, height } = image.getSize();
  const thumb = width >= height ? image.resize({ width: 480, quality: 'good' }) : image.resize({ height: 480, quality: 'good' });
  return `data:image/jpeg;base64,${thumb.toJPEG(82).toString('base64')}`;
}

// ---------- Janela ----------

let win = null;
const generatedFiles = new Set();
let run = null; // { stop: boolean }

function createWindow() {
  const isMac = process.platform === 'darwin';
  win = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 980,
    minHeight: 660,
    show: false,
    backgroundColor: '#0b0b0d',
    title: 'Gerador de Imagens',
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    trafficLightPosition: isMac ? { x: 18, y: 18 } : undefined,
    titleBarOverlay: isMac ? undefined : { color: '#0b0b0d', symbolColor: '#a1a1aa', height: 52 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'renderer/index.html'));
}

const send = (channel, payload) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
};

// ---------- IPC ----------

function publicState() {
  const key = getApiKey();
  return {
    hasKey: Boolean(key),
    keyHint: keyHint(key),
    settings: { ...config.settings, outputDir: outputDir() },
    usingDesktop: !config.settings.outputDir,
    options: {
      aspects: ASPECTS.map(({ id, label, description, icon }) => ({ id, label, description, icon })),
      resolutions: RESOLUTIONS.map(({ id, label }) => ({
        id,
        label,
        sizes: Object.fromEntries(ASPECTS.map((a) => [a.id, dimensionsFor(a.id, id)])),
      })),
      qualities: QUALITIES,
    },
    model: 'GPT Image 2.6 Sunburst',
    concurrency: CONCURRENCY,
  };
}

ipcMain.handle('app:init', () => publicState());

ipcMain.handle('key:save', async (_event, rawKey) => {
  const key = String(rawKey ?? '').trim();
  if (!key) return { ok: false, error: 'Cole a sua chave do OpenRouter.' };
  if (/\s/.test(key)) return { ok: false, error: 'A chave não pode ter espaços. Confira se copiou certinho.' };
  try {
    await core.checkApiKey(key);
  } catch (err) {
    if (err?.status === 401 || err?.status === 403) {
      return { ok: false, error: 'Essa chave não foi aceita pelo OpenRouter. Confira se copiou a chave inteira.' };
    }
    return { ok: false, error: friendlyError(err) };
  }
  await setApiKey(key);
  await saveConfig();
  return { ok: true, state: publicState() };
});

ipcMain.handle('key:remove', async () => {
  await setApiKey(null);
  await saveConfig();
  return publicState();
});

ipcMain.handle('settings:update', async (_event, patch) => {
  const next = { ...config.settings };
  if (patch?.aspect && ASPECTS.some((a) => a.id === patch.aspect)) next.aspect = patch.aspect;
  if (patch?.resolution && RESOLUTIONS.some((r) => r.id === patch.resolution)) next.resolution = patch.resolution;
  if (patch?.quality && QUALITIES.some((q) => q.id === patch.quality)) next.quality = patch.quality;
  config.settings = next;
  await saveConfig();
  return publicState();
});

ipcMain.handle('folder:choose', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Escolha onde salvar as imagens',
    defaultPath: outputDir(),
    buttonLabel: 'Usar esta pasta',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (!result.canceled && result.filePaths[0]) {
    config.settings.outputDir = result.filePaths[0];
    await saveConfig();
  }
  return publicState();
});

ipcMain.handle('folder:reset', async () => {
  config.settings.outputDir = null;
  await saveConfig();
  return publicState();
});

ipcMain.handle('folder:open', async () => {
  await mkdir(outputDir(), { recursive: true });
  await shell.openPath(outputDir());
});

ipcMain.handle('prompts:import', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Escolha arquivos de prompt',
    buttonLabel: 'Importar',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Prompts (Markdown)', extensions: ['md'] }],
  });
  if (result.canceled) return [];

  const prompts = [];
  for (const file of result.filePaths) {
    const info = await stat(file);
    if (info.size > MAX_PROMPT_FILE_BYTES) {
      prompts.push({ name: path.basename(file), error: 'Arquivo grande demais (máximo 200 KB).' });
      continue;
    }
    prompts.push({ name: path.basename(file), text: await readFile(file, 'utf8') });
  }
  return prompts;
});

ipcMain.handle('link:open', async (_event, which) => {
  const url = which === 'credits' ? CREDITS_PAGE : KEYS_PAGE;
  await shell.openExternal(url);
});

ipcMain.handle('file:open', async (_event, file) => {
  if (generatedFiles.has(file)) await shell.openPath(file);
});

ipcMain.handle('file:reveal', async (_event, file) => {
  if (generatedFiles.has(file)) shell.showItemInFolder(file);
});

ipcMain.handle('generate:stop', () => {
  if (run) run.stop = true;
});

ipcMain.handle('generate:start', async (_event, jobs) => {
  if (run) return { ok: false, error: 'Já existe uma geração em andamento.' };
  const apiKey = getApiKey();
  if (!apiKey) return { ok: false, error: 'Conecte a sua chave do OpenRouter primeiro.' };

  const valid = (Array.isArray(jobs) ? jobs : [])
    .filter((j) => j && typeof j.id === 'string' && typeof j.prompt === 'string' && j.prompt.trim())
    .map((j) => ({ id: j.id, name: String(j.name || ''), source: j.source === 'file' ? 'file' : 'typed', prompt: j.prompt.trim() }));
  if (valid.length === 0) return { ok: false, error: 'Nenhuma descrição para gerar.' };

  const { aspect, resolution, quality } = config.settings;
  const { width, height } = dimensionsFor(aspect, resolution);
  const dir = outputDir();

  try {
    await mkdir(dir, { recursive: true });
  } catch {
    return { ok: false, error: `Não foi possível usar a pasta ${dir}. Escolha outra pasta.` };
  }

  run = { stop: false };
  const reserved = new Set();
  const started = new Set();
  let created = 0;
  let failed = 0;

  await core.pool(
    valid,
    CONCURRENCY,
    async (job) => {
      started.add(job.id);
      send('generate:progress', { id: job.id, status: 'running' });
      try {
        const prompt = core.buildPrompt(baseTemplate, job.prompt, { width, height });
        const raw = await core.generateImage({
          apiKey,
          prompt,
          width,
          height,
          quality,
          appTitle: 'Gerador de Imagens',
          onRetry: ({ attempt, max }) =>
            send('generate:progress', { id: job.id, status: 'running', note: `Tentando de novo (${attempt}/${max})…` }),
        });
        const image = fitCover(raw, width, height);
        const file = await reserveFileName(dir, baseNameFor(job), reserved);
        const tmp = `${file}.tmp`;
        await writeFile(tmp, image.toPNG());
        await rename(tmp, file);
        generatedFiles.add(file);
        created++;
        send('generate:progress', {
          id: job.id,
          status: 'done',
          file,
          fileName: path.basename(file),
          size: `${width} × ${height}`,
          thumb: thumbnailOf(image),
        });
      } catch (err) {
        failed++;
        send('generate:progress', { id: job.id, status: 'error', error: friendlyError(err) });
      }
    },
    () => !run.stop,
  );

  let cancelled = 0;
  for (const job of valid) {
    if (!started.has(job.id)) {
      cancelled++;
      send('generate:progress', { id: job.id, status: 'pending' });
    }
  }

  run = null;
  return { ok: true, created, failed, cancelled, outputDir: dir };
});

// ---------- Ciclo de vida ----------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    await Promise.all([loadConfig(), loadTemplate()]);
    await loadApiKey();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
