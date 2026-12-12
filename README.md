# img-generate-app

Gere imagens a partir de arquivos de texto. Você escreve um prompt por arquivo dentro da pasta `prompts/`, roda um comando, e o app cria uma imagem para cada prompt na pasta `output/`, com o mesmo nome do arquivo.

As imagens são geradas pelo [OpenRouter](https://openrouter.ai). O modelo padrão é o **GPT Image 2.6 Sunburst**, e o tamanho padrão é **1920×1080 (16:9, Full HD)**. Várias imagens são geradas ao mesmo tempo.

## O que você precisa

- [Node.js](https://nodejs.org) 20.12 ou mais novo. Para conferir, rode `node -v`.
- Uma conta no OpenRouter com créditos e uma chave de API. Crie a chave em <https://openrouter.ai/settings/keys>.

## Instalação

```bash
git clone https://github.com/lucasviga/img-generate-app.git
cd img-generate-app
npm install
cp .env.example .env
```

Abra o arquivo `.env` e cole a sua chave:

```
OPENROUTER_API_KEY=sk-or-v1-...
```

> O arquivo `.env` guarda a sua chave e **não** é enviado para o GitHub. Nunca compartilhe esse arquivo.

## Como usar

### 1. Escreva os prompts

Crie um arquivo `.md` ou `.txt` para cada imagem dentro da pasta `prompts/`. O nome do arquivo vira o nome da imagem:

```
prompts/
├── 01-praia-ao-amanhecer.md   →  output/01-praia-ao-amanhecer.png
├── 02-cidade-a-noite.md       →  output/02-cidade-a-noite.png
└── 03-floresta.txt            →  output/03-floresta.png
```

Basta descrever a cena, em português ou em qualquer outro idioma. Você não precisa escrever nada sobre câmera, qualidade ou tamanho: o app cuida disso com o **prompt base** (veja abaixo). Veja o exemplo em [`prompts/exemplo-farol.md`](prompts/exemplo-farol.md):

```
Um farol antigo de pedra, branco e vermelho, sobre rochas escuras e molhadas
no litoral, na hora azul. A lâmpada do farol está acesa e lança um feixe de
luz quente sobre o mar calmo. [...]
```

### 2. Confira antes de gerar (sem gastar créditos)

```bash
npm run generate:dry
```

Esse comando mostra quais imagens seriam criadas, sem chamar a API.

### 3. Gere as imagens

```bash
npm run generate
```

No fim, o app mostra quantas imagens foram criadas, quantas foram puladas e quais deram erro.

## Prompt base (o que acontece por trás)

Antes de enviar, o app coloca o seu texto dentro do arquivo [`templates/base.md`](templates/base.md). Esse prompt base garante o mesmo padrão em todas as imagens:

- **Tamanho:** Full HD 1920×1080, em 16:9. Se você mudar o `--size`, a proporção e a orientação (paisagem, retrato ou quadrado) se ajustam sozinhas.
- **Câmera:** fotografia de médio formato (Phase One IQ4, lente 80mm, f/11).
- **Estrutura em planos:** primeiro plano com textura nítida (pedras, grama, madeira, tecido), profundidade criada por contraste e cor, nunca por desfoque, e tudo em foco.
- **Composição:** um ponto de interesse claro, espaço livre, horizonte baixo em cenas externas e elementos distantes pequenos mas nítidos.
- **Céu e luz:** céu com textura e separação de tons, e uma luz natural e coerente, com detalhe nas sombras.
- **Acabamento:** fotorrealista, com alto microcontraste, cores fiéis e grão de filme sutil.
- **O que evitar:** texto, letras, logos, marca-d'água, bordas, desfoque, aparência de pintura ou 3D, cores lavadas e vinheta.

Se o seu prompt pedir algo diferente das regras do prompt base, **o seu prompt vence**.

Para ver o prompt final exatamente como ele será enviado, sem gastar créditos:

```bash
npm run generate -- --dry-run --show-prompt
```

Você pode editar `templates/base.md` à vontade. Ele só precisa manter o marcador `{{prompt}}`, que é onde entra o seu texto. Também existem `{{width}}`, `{{height}}`, `{{aspect}}` (ex.: `16:9`) e `{{orientation}}` (`landscape`, `portrait` ou `square`).

Se você já escreveu prompts completos e não quer o prompt base, use `--raw` ou coloque `USE_BASE_TEMPLATE=false` no `.env`.

## Dicas

**Imagens que já existem são puladas.** Se você rodar de novo, só os prompts novos são gerados, e você não paga duas vezes. Para refazer uma imagem, apague o arquivo em `output/` ou use `--force`.

**Gerar só algumas imagens.** Use `--only` com o começo do nome do arquivo:

```bash
npm run generate -- --only 02
npm run generate -- --only 01,03 --force
```

> Repare no `--` depois de `npm run generate`: ele passa as opções para o app.

**Imagem de referência.** Coloque uma imagem com o **mesmo nome** do prompt na pasta `prompts/`, e ela é enviada junto como referência:

```
prompts/
├── cena.md
└── cena.jpg    ← referência usada só para o prompt "cena"
```

Para usar a mesma referência em todos os prompts, use `--reference`:

```bash
npm run generate -- --reference minha-referencia.jpg
```

Dica: diga no prompt o que pegar da referência (composição, cores, luz) e o que **não** copiar.

## Opções

Todas as opções podem ser passadas no comando ou definidas no `.env`. O comando tem prioridade.

| Opção no comando | Variável no `.env` | Padrão | Para que serve |
| --- | --- | --- | --- |
| `--prompts`, `-p` | `PROMPTS_DIR` | `prompts` | Pasta com os prompts |
| `--output`, `-o` | `OUTPUT_DIR` | `output` | Pasta onde as imagens são salvas |
| `--model`, `-m` | `OPENROUTER_MODEL` | `openai/gpt-image-2.6-sunburst` | Modelo do OpenRouter |
| `--size`, `-s` | `IMAGE_SIZE` | `1920x1080` | Tamanho final da imagem |
| `--quality`, `-q` | `IMAGE_QUALITY` | `high` | `low`, `medium`, `high` ou `auto` (mais qualidade custa mais) |
| `--concurrency`, `-c` | `CONCURRENCY` | `4` | Quantas imagens gerar ao mesmo tempo |
| `--template`, `-t` | `BASE_TEMPLATE` | `templates/base.md` | Prompt base que envolve cada prompt |
| `--raw` | `USE_BASE_TEMPLATE=false` | | Envia o prompt sem o prompt base |
| `--show-prompt` | | | Mostra o prompt final de cada imagem |
| `--reference`, `-r` | | | Imagem de referência para todos os prompts |
| `--only` | | | Só os prompts que começam com estes nomes |
| `--force`, `-f` | | | Gera de novo mesmo se a imagem já existir |
| `--dry-run` | | | Mostra o que seria feito, sem gastar créditos |

Exemplos:

```bash
# Imagens quadradas, qualidade média, 6 por vez
npm run generate -- --size 1024x1024 --quality medium --concurrency 6

# Usar outra pasta de prompts e outra pasta de saída
npm run generate -- --prompts meus-prompts --output imagens
```

Para ver todas as opções no terminal, rode `npm run help`.

## Como funciona o tamanho da imagem

Os modelos GPT Image só aceitam larguras e alturas múltiplas de 16. Por isso o app pede o tamanho arredondado para cima (1920×1088, por exemplo) e depois corta o excesso pelo centro, entregando exatamente o tamanho que você escolheu. Todas as imagens são salvas em PNG.

## Problemas comuns

| Mensagem | O que fazer |
| --- | --- |
| `Defina OPENROUTER_API_KEY no arquivo .env` | Crie o `.env` a partir do `.env.example` e cole a sua chave. |
| `HTTP 401` | A chave está errada ou foi revogada. Gere outra no OpenRouter. |
| `HTTP 402` | Faltam créditos na sua conta do OpenRouter. |
| `HTTP 429` | Muitas requisições. O app tenta de novo sozinho; se continuar, diminua o `--concurrency`. |
| `HTTP 400` com o tamanho | O modelo escolhido não aceita esse tamanho. Tente outro `--size` ou o modelo padrão. |
| `Nenhum prompt encontrado` | Confira se os arquivos estão em `prompts/` e terminam em `.md` ou `.txt`. |
