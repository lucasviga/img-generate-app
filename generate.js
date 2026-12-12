#!/usr/bin/env node
// Gera uma imagem para cada arquivo de prompt da pasta de prompts, em paralelo,
// usando a Images API do OpenRouter.
//
// Uso:
//   node generate.js [opções]
//
// Opções (todas podem também vir do .env; a linha de comando tem prioridade):
//   -p, --prompts <pasta>      Pasta com os prompts (.md ou .txt)   [PROMPTS_DIR, padrão: prompts]
//   -o, --output <pasta>       Pasta onde salvar as imagens         [OUTPUT_DIR, padrão: output]
//   -m, --model <slug>         Modelo do OpenRouter                 [OPENROUTER_MODEL]
//   -s, --size <LxA>           Tamanho final, ex.: 1920x1080        [IMAGE_SIZE, padrão: 1920x1080]
//   -q, --quality <nível>      low | medium | high | auto           [IMAGE_QUALITY, padrão: high]
//   -c, --concurrency <n>      Quantas imagens gerar ao mesmo tempo [CONCURRENCY, padrão: 4]
//   -r, --reference <arquivo>  Imagem de referência para TODOS os prompts
//   -t, --template <arquivo>   Prompt base que envolve cada prompt  [BASE_TEMPLATE, padrão: templates/base.md]
//       --raw                  Envia o prompt sem o prompt base     [USE_BASE_TEMPLATE=false]
//       --show-prompt          Mostra o prompt final de cada imagem (útil com --dry-run)
//       --only <prefixos>      Só os prompts cujo nome começa com estes prefixos (separados por vírgula)
//   -f, --force                Gera de novo mesmo se a imagem já existir
//       --dry-run              Só mostra o que seria gerado, sem chamar a API
//   -h, --help                 Mostra esta ajuda

import { readdir, readFile, writeFile, rename, mkdir, access } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import sharp from 'sharp';

const ROOT = path.dirname(new URL(import.meta.url).pathname);

try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // .env é opcional se as variáveis já estiverem no ambiente
}

const env = process.env;

const { values: args } = parseArgs({
  options: {
    prompts: { type: 'string', short: 'p', default: env.PROMPTS_DIR || 'prompts' },
    output: { type: 'string', short: 'o', default: env.OUTPUT_DIR || 'output' },
    model: { type: 'string', short: 'm', default: env.OPENROUTER_MODEL || 'openai/gpt-image-2.6-sunburst' },
    size: { type: 'string', short: 's', default: env.IMAGE_SIZE || '1920x1080' },
    quality: { type: 'string', short: 'q', default: env.IMAGE_QUALITY || 'high' },
    concurrency: { type: 'string', short: 'c', default: env.CONCURRENCY || '4' },
    reference: { type: 'string', short: 'r' },
    template: { type: 'string', short: 't', default: env.BASE_TEMPLATE || path.join(ROOT, 'templates/base.md') },
    raw: { type: 'boolean', default: /^(false|0|no|nao|não)$/i.test(env.USE_BASE_TEMPLATE || '') },
    'show-prompt': { type: 'boolean', default: false },
    only: { type: 'string' },
    force: { type: 'boolean', short: 'f', default: false },
    'dry-run': { type: 'boolean', default: false },
    help: { type: 'boolean', short: 'h', default: false },
  },
});

if (args.help) {
  const source = await readFile(new URL(import.meta.url), 'utf8');
  console.log(source.split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(0);
}

const API_URL = 'https://openrouter.ai/api/v1/images';
const PROMPT_EXTS = ['.md', '.txt'];
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];
const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const MAX_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

const PROMPTS_DIR = path.resolve(args.prompts);
const OUTPUT_DIR = path.resolve(args.output);
const concurrency = Math.max(1, Number.parseInt(args.concurrency, 10) || 1);

function parseSize(value) {
  const match = /^(\d+)x(\d+)$/i.exec(value.trim());
  if (!match) fail(`Tamanho inválido "${value}". Use o formato LARGURAxALTURA, ex.: 1920x1080`);
  const width = Number(match[1]);
  const height = Number(match[2]);
  if (Math.max(width, height) / Math.min(width, height) > 3) {
    fail('A proporção não pode passar de 3:1.');
  }
  return { width, height };
}

// Modelos GPT Image só aceitam lados múltiplos de 16. Pedimos o tamanho
// arredondado para cima e depois cortamos o excesso pelo centro.
const roundUp16 = (n) => Math.ceil(n / 16) * 16;

const { width: WIDTH, height: HEIGHT } = parseSize(args.size);
const REQUEST_SIZE = `${roundUp16(WIDTH)}x${roundUp16(HEIGHT)}`;

const gcd = (a, b) => (b ? gcd(b, a % b) : a);
const ASPECT = `${WIDTH / gcd(WIDTH, HEIGHT)}:${HEIGHT / gcd(WIDTH, HEIGHT)}`;

async function loadTemplate() {
  if (args.raw) return null;
  const file = path.resolve(args.template);
  if (!(await exists(file))) fail(`Prompt base não encontrado: ${rel(file)} (use --raw para não usar)`);
  const template = await readFile(file, 'utf8');
  if (!template.includes('{{prompt}}')) fail(`O prompt base ${rel(file)} precisa ter o marcador {{prompt}}`);
  return { file, template };
}

// Monta o prompt final: o texto do usuário entra no lugar de {{prompt}}.
function buildPrompt(template, userPrompt) {
  if (!template) return userPrompt;
  const values = {
    prompt: userPrompt,
    width: String(WIDTH),
    height: String(HEIGHT),
    aspect: ASPECT,
    orientation: WIDTH > HEIGHT ? 'landscape' : WIDTH < HEIGHT ? 'portrait' : 'square',
  };
  return template.template
    .replace(/\{\{(prompt|width|height|aspect|orientation)\}\}/g, (_, key) => values[key])
    .trim();
}

function fail(message) {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

const exists = (p) => access(p).then(() => true, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const elapsed = (t0) => `${((Date.now() - t0) / 1000).toFixed(1)}s`;
const rel = (p) => path.relative(process.cwd(), p) || '.';

async function loadImageAsReference(file) {
  const ext = path.extname(file).toLowerCase();
  if (!MIME[ext]) fail(`Formato de referência não suportado: ${file} (use jpg, png ou webp)`);
  const data = await readFile(file);
  return { type: 'image_url', image_url: { url: `data:${MIME[ext]};base64,${data.toString('base64')}` } };
}

async function listJobs() {
  if (!(await exists(PROMPTS_DIR))) fail(`Pasta de prompts não encontrada: ${rel(PROMPTS_DIR)}`);

  const files = (await readdir(PROMPTS_DIR)).sort();
  const only = args.only ? args.only.split(',').map((s) => s.trim()).filter(Boolean) : null;

  return files
    .filter((f) => PROMPT_EXTS.includes(path.extname(f).toLowerCase()))
    .filter((f) => !f.toLowerCase().startsWith('readme'))
    .filter((f) => !only || only.some((prefix) => f.startsWith(prefix)))
    .map((f) => {
      const name = path.basename(f, path.extname(f));
      // Referência automática: uma imagem com o mesmo nome do prompt,
      // ex.: prompts/farol.md + prompts/farol.jpg
      const reference = files.find(
        (other) => IMAGE_EXTS.includes(path.extname(other).toLowerCase()) && path.basename(other, path.extname(other)) === name,
      );
      return {
        name,
        promptPath: path.join(PROMPTS_DIR, f),
        referencePath: reference ? path.join(PROMPTS_DIR, reference) : null,
        outputPath: path.join(OUTPUT_DIR, `${name}.png`),
      };
    });
}

class HttpError extends Error {
  constructor(status, body, retryAfter) {
    super(`HTTP ${status}: ${body.slice(0, 500)}`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const isRetryable = (err) => !(err instanceof HttpError) || err.status === 429 || err.status >= 500;

async function requestImage(apiKey, prompt, references) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Title': 'img-generate-app',
    },
    body: JSON.stringify({
      model: args.model,
      prompt,
      size: REQUEST_SIZE,
      quality: args.quality,
      output_format: 'png',
      n: 1,
      ...(references.length ? { input_references: references } : {}),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await res.text();
  if (!res.ok) {
    const retryAfter = Number(res.headers.get('retry-after')) || 0;
    throw new HttpError(res.status, text, retryAfter);
  }

  const image = JSON.parse(text)?.data?.[0];
  if (image?.b64_json) return Buffer.from(image.b64_json, 'base64');
  if (image?.url) {
    const download = await fetch(image.url, { signal: AbortSignal.timeout(120_000) });
    if (!download.ok) throw new Error(`Falha ao baixar a imagem: HTTP ${download.status}`);
    return Buffer.from(await download.arrayBuffer());
  }
  throw new Error(`A resposta não trouxe imagem: ${text.slice(0, 300)}`);
}

async function requestWithRetry(apiKey, prompt, references, label) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await requestImage(apiKey, prompt, references);
    } catch (err) {
      if (attempt >= MAX_RETRIES || !isRetryable(err)) throw err;
      const wait = err.retryAfter ? err.retryAfter * 1000 : 2000 * 2 ** attempt + Math.random() * 1000;
      console.warn(`  ↻ ${label}: ${err.message.split('\n')[0]} — tentativa ${attempt + 1}/${MAX_RETRIES} em ${Math.round(wait / 1000)}s`);
      await sleep(wait);
    }
  }
}

async function readPrompt(job, template) {
  const userPrompt = (await readFile(job.promptPath, 'utf8')).trim();
  if (!userPrompt) throw new Error('arquivo de prompt vazio');
  return buildPrompt(template, userPrompt);
}

async function runJob(apiKey, job, globalReference, template) {
  const t0 = Date.now();
  const prompt = await readPrompt(job, template);

  const references = [];
  if (globalReference) references.push(globalReference);
  if (job.referencePath) references.push(await loadImageAsReference(job.referencePath));

  const raw = await requestWithRetry(apiKey, prompt, references, job.name);

  const png = await sharp(raw)
    .resize(WIDTH, HEIGHT, { fit: 'cover', position: 'centre' })
    .png()
    .toBuffer();

  const tmp = `${job.outputPath}.tmp`;
  await writeFile(tmp, png);
  await rename(tmp, job.outputPath);
  return elapsed(t0);
}

async function pool(items, limit, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await worker(items[next++]);
  });
  await Promise.all(runners);
}

async function main() {
  const t0 = Date.now();
  const all = await listJobs();
  if (all.length === 0) fail(`Nenhum prompt (.md ou .txt) encontrado em ${rel(PROMPTS_DIR)}`);

  await mkdir(OUTPUT_DIR, { recursive: true });

  const skipped = [];
  const todo = [];
  for (const job of all) {
    if (!args.force && (await exists(job.outputPath))) skipped.push(job);
    else todo.push(job);
  }

  console.log(`Modelo: ${args.model} | tamanho ${WIDTH}x${HEIGHT} | qualidade ${args.quality} | ${concurrency} por vez`);
  console.log(`Prompts: ${rel(PROMPTS_DIR)} → Saída: ${rel(OUTPUT_DIR)}`);
  const template = await loadTemplate();
  console.log(`Prompt base: ${template ? rel(template.file) : 'desligado (--raw)'}`);
  if (args.reference) console.log(`Referência para todos: ${args.reference}`);
  console.log(`${all.length} prompt(s): ${todo.length} para gerar, ${skipped.length} já existem (pulados)\n`);

  const showPrompt = async (job) => {
    if (!args['show-prompt']) return;
    const prompt = await readPrompt(job, template).catch((err) => `(erro: ${err.message})`);
    console.log(`\n----- ${job.name} -----\n${prompt}\n`);
  };

  if (args['dry-run']) {
    for (const job of todo) {
      const ref = job.referencePath ? `  (referência: ${rel(job.referencePath)})` : '';
      console.log(`  geraria → ${rel(job.outputPath)}${ref}`);
      await showPrompt(job);
    }
    return;
  }
  if (todo.length === 0) return;

  const apiKey = env.OPENROUTER_API_KEY || env.OPEN_ROUTER_AI_KEY;
  if (!apiKey) fail('Defina OPENROUTER_API_KEY no arquivo .env (veja .env.example).');

  const globalReference = args.reference ? await loadImageAsReference(path.resolve(args.reference)) : null;
  const created = [];
  const failed = [];

  await pool(todo, concurrency, async (job) => {
    console.log(`  … ${job.name}${job.referencePath ? ' (com referência)' : ''}`);
    await showPrompt(job);
    try {
      const time = await runJob(apiKey, job, globalReference, template);
      created.push(job);
      console.log(`  ✓ ${job.name} (${time})`);
    } catch (err) {
      failed.push({ job, error: err.message });
      console.error(`  ✗ ${job.name}: ${err.message.split('\n')[0]}`);
    }
  });

  console.log(`\nConcluído em ${elapsed(t0)}: ${created.length} criada(s), ${skipped.length} pulada(s), ${failed.length} com erro.`);
  for (const { job, error } of failed) console.log(`  ERRO ${job.name}: ${error}`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
