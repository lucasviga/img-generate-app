// Lógica compartilhada entre a linha de comando (generate.js) e o app desktop (desktop/).
// Sem dependências: só fetch do Node/Electron.

export const MODEL = 'openai/gpt-image-2.6-sunburst';
export const API_URL = 'https://openrouter.ai/api/v1/images';
export const KEY_URL = 'https://openrouter.ai/api/v1/key';

const MAX_RETRIES = 3;
const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;

const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// Limites do GPT Image: lados múltiplos de 16 e total de pixels entre
// 655.360 e 8.294.400 (3840 × 2160). Pedimos um tamanho válido com a mesma
// proporção e depois ajustamos para o tamanho exato (cortando o excesso pelo
// centro e reduzindo, se preciso).
export const MIN_PIXELS = 655_360;
export const MAX_PIXELS = 8_294_400;

export const roundUp16 = (n) => Math.ceil(n / 16) * 16;
const roundDown16 = (n) => Math.max(16, Math.floor(n / 16) * 16);

export function requestSize(width, height) {
  const pixels = width * height;
  let scale = 1;
  if (pixels < MIN_PIXELS) scale = Math.sqrt(MIN_PIXELS / pixels);
  else if (pixels > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / pixels);

  let w = roundUp16(width * scale);
  let h = roundUp16(height * scale);
  if (w * h > MAX_PIXELS) {
    w = roundDown16(width * scale);
    h = roundDown16(height * scale);
  }
  return `${w}x${h}`;
}

export function describeSize(width, height) {
  const d = gcd(width, height);
  return {
    aspect: `${width / d}:${height / d}`,
    orientation: width > height ? 'landscape' : width < height ? 'portrait' : 'square',
  };
}

export function validateSize(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 256 || height < 256) {
    return 'Cada lado precisa ter pelo menos 256 pixels.';
  }
  if (Math.max(width, height) / Math.min(width, height) > 3) {
    return 'A proporção não pode passar de 3:1.';
  }
  return null;
}

// Monta o prompt final: o texto do usuário entra no lugar de {{prompt}}
// dentro do prompt base. Sem prompt base, envia o texto como está.
export function buildPrompt(template, userPrompt, { width, height }) {
  if (!template) return userPrompt;
  const values = { prompt: userPrompt, width: String(width), height: String(height), ...describeSize(width, height) };
  return template
    .replace(/\{\{(prompt|width|height|aspect|orientation)\}\}/g, (_, key) => values[key])
    .trim();
}

export class HttpError extends Error {
  constructor(status, body, retryAfter) {
    let message = body;
    try {
      message = JSON.parse(body)?.error?.message || body;
    } catch {
      // corpo não é JSON
    }
    super(`HTTP ${status}: ${String(message).slice(0, 500)}`);
    this.status = status;
    this.apiMessage = String(message).slice(0, 500);
    this.retryAfter = retryAfter;
  }
}

const isRetryable = (err) =>
  err.name !== 'AbortError' && (!(err instanceof HttpError) || err.status === 429 || err.status >= 500);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function requestOnce({ apiKey, model = MODEL, prompt, width, height, quality, references, appTitle }) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-Title': appTitle || 'img-generate-app',
    },
    body: JSON.stringify({
      model,
      prompt,
      size: requestSize(width, height),
      quality,
      output_format: 'png',
      n: 1,
      ...(references?.length ? { input_references: references } : {}),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const text = await res.text();
  if (!res.ok) {
    throw new HttpError(res.status, text, Number(res.headers.get('retry-after')) || 0);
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

// Gera uma imagem e devolve os bytes como veio da API (ainda sem o corte
// final). Tenta de novo em erros 429/5xx e falhas de rede.
export async function generateImage(options) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await requestOnce(options);
    } catch (err) {
      if (attempt >= MAX_RETRIES || !isRetryable(err)) throw err;
      const wait = err.retryAfter ? err.retryAfter * 1000 : 2000 * 2 ** attempt + Math.random() * 1000;
      options.onRetry?.({ attempt: attempt + 1, max: MAX_RETRIES, wait, error: err });
      await sleep(wait);
    }
  }
}

// Confere se a chave do OpenRouter é válida.
export async function checkApiKey(apiKey) {
  const res = await fetch(KEY_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  if (!res.ok) throw new HttpError(res.status, text, 0);
  return JSON.parse(text)?.data ?? {};
}

// Executa `worker` para cada item, no máximo `limit` ao mesmo tempo.
// `shouldContinue` permite parar antes de começar os próximos itens.
export async function pool(items, limit, worker, shouldContinue = () => true) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length && shouldContinue()) await worker(items[next++]);
  });
  await Promise.all(runners);
}
