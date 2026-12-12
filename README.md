# img-generate-app

Gere imagens com IA a partir de textos. As imagens são criadas pelo [OpenRouter](https://openrouter.ai) com o modelo **GPT Image 2.6 Sunburst**, várias ao mesmo tempo.

Existem duas formas de usar:

- **[App desktop](#app-desktop)**: uma janela simples, para quem não é técnico. Você escreve a descrição ou importa arquivos `.md`, escolhe o formato e clica em **Gerar**.
- **[Linha de comando](#linha-de-comando)**: para quem prefere o terminal. Lê uma pasta de prompts e gera uma imagem para cada arquivo.

As duas usam o mesmo [prompt base](#prompt-base-o-que-acontece-por-trás), que dá a todas as imagens o mesmo padrão de qualidade.

---

## App desktop

![Tela do app](docs/screenshot.png)

### Instalar

Baixe o instalador do seu sistema na página de **[versões (Releases)](https://github.com/lucasviga/img-generate-app/releases/latest)**, na parte **Assets**:

| Sistema | Arquivo para baixar |
| --- | --- |
| macOS com chip Apple (M1, M2, M3, M4…) | `Gerador-de-Imagens-x.y.z-mac-arm64.dmg` |
| macOS com processador Intel | `Gerador-de-Imagens-x.y.z-mac-x64.dmg` |
| Windows 10 ou 11 | `Gerador-de-Imagens-x.y.z-win-x64.exe` |
| Linux (Ubuntu, Fedora, Debian…) | `Gerador-de-Imagens-x.y.z-linux-x86_64.AppImage` |

> O app não é assinado digitalmente, então o sistema mostra um aviso na primeira vez que você abre. Isso é esperado: siga os passos abaixo uma única vez.

#### macOS

1. Não sabe qual é o seu processador? Clique no menu  > **Sobre Este Mac**. Se aparecer **Chip Apple M…**, baixe o `arm64`. Se aparecer **Processador Intel**, baixe o `x64`.
2. Abra o arquivo `.dmg` e arraste o **Gerador de Imagens** para a pasta **Aplicativos**.
3. Abra o app pela pasta **Aplicativos**. O macOS vai dizer que não pode verificar o app: clique em **OK** (ou **Concluído**).
4. Vá em **Ajustes do Sistema** > **Privacidade e Segurança**, role até o fim e clique em **Abrir Mesmo Assim** ao lado de "Gerador de Imagens". Confirme com a sua senha.

Se mesmo assim o app não abrir, ou aparecer a mensagem de que ele **está danificado**, abra o **Terminal** e rode:

```bash
xattr -dr com.apple.quarantine "/Applications/Gerador de Imagens.app"
```

#### Windows

1. Abra o arquivo `.exe` que você baixou.
2. Se aparecer **"O Windows protegeu o computador"** (SmartScreen), clique em **Mais informações** e depois em **Executar assim mesmo**.
3. Siga o instalador. Você pode escolher a pasta de instalação.
4. Abra o **Gerador de Imagens** pelo menu Iniciar ou pelo atalho na Área de Trabalho.

#### Linux

O `.AppImage` é o app inteiro em um arquivo só, e não precisa de instalação.

1. Dê permissão para o arquivo rodar: clique com o botão direito > **Propriedades** > **Permissões** > marque **Permitir executar como programa**. Ou, no terminal:

   ```bash
   chmod +x Gerador-de-Imagens-*.AppImage
   ```

2. Dê dois cliques no arquivo, ou rode `./Gerador-de-Imagens-*.AppImage` no terminal.

Se nada acontecer, falta a biblioteca FUSE, comum no Ubuntu 22.04 ou mais novo:

```bash
sudo apt install libfuse2t64   # Ubuntu 24.04 ou mais novo
sudo apt install libfuse2      # Ubuntu 22.04 e Debian
```

### Como usar

1. Abra o app **Gerador de Imagens**.
2. Na primeira vez, cole a sua **chave do OpenRouter** e clique em **Salvar e continuar**. Não tem chave? Clique em **Criar uma chave no OpenRouter**. A chave fica guardada com criptografia, só no seu computador.
3. Escreva o que você quer na caixa de texto, em português mesmo, e clique em **Adicionar à lista**. Repita para criar várias imagens de uma vez.
   - Você também pode clicar em **Importar arquivo .md** ou **arrastar arquivos `.md`** para a janela. Cada arquivo vira uma imagem com o mesmo nome do arquivo.
4. Na barra da esquerda, escolha:
   - **Formato:** 16:9 (telas e vídeos), 9:16 (stories e celular), 1:1 (quadrado) ou 4:3 (apresentações).
   - **Resolução:** SD, HD, Full HD, 2K ou 4K. O tamanho exato em pixels aparece ao lado de cada opção.
   - **Qualidade:** Rascunho, Média, Alta ou Máxima. Mais qualidade custa mais e demora mais.
   - **Salvar em:** a pasta onde as imagens serão salvas. O padrão é a **Área de Trabalho**.
5. Clique em **Gerar imagens**. Até 4 imagens são feitas ao mesmo tempo, e cada uma aparece na lista assim que fica pronta. Clique na miniatura para abrir a imagem.

O padrão é **16:9, Full HD (1920 × 1080), qualidade Alta**.

> **Dica:** use a qualidade **Rascunho** para testar ideias rápido e barato. Quando gostar do resultado, gere de novo em **Alta**.

### Instalar e abrir (para desenvolvedores)

```bash
git clone https://github.com/lucasviga/img-generate-app.git
cd img-generate-app
npm run app
```

### Gerar o instalador

Na pasta principal do projeto (`img-generate-app/`) ou dentro de `desktop/`:

```bash
npm run dist:mac     # cria um .dmg para macOS
npm run dist:win     # cria um instalador .exe para Windows
npm run dist:linux   # cria um AppImage para Linux
```

O instalador fica na pasta `desktop/dist/`. Cada comando só funciona direito no próprio sistema (o `.dmg` precisa de um Mac, por exemplo).

### Publicar uma nova versão

Os instaladores dos três sistemas são gerados pelo GitHub Actions ([`.github/workflows/release.yml`](.github/workflows/release.yml)). Para lançar uma versão, atualize o `version` em `desktop/package.json`, faça o commit e crie uma tag:

```bash
git tag v1.0.1
git push origin v1.0.1
```

Em alguns minutos, a versão aparece em [Releases](https://github.com/lucasviga/img-generate-app/releases) com o `.dmg`, o `.exe` e o `.AppImage`.

---

## Linha de comando

Você escreve um prompt por arquivo dentro da pasta `prompts/`, roda um comando, e o app cria uma imagem para cada prompt na pasta `output/`, com o mesmo nome do arquivo. O tamanho padrão é **1920×1080 (16:9, Full HD)**.

### O que você precisa

- [Node.js](https://nodejs.org) 20.12 ou mais novo. Para conferir, rode `node -v`.
- Uma conta no OpenRouter com créditos e uma chave de API. Crie a chave em <https://openrouter.ai/settings/keys>.

### Instalação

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

### Como usar

#### 1. Escreva os prompts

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

#### 2. Confira antes de gerar (sem gastar créditos)

```bash
npm run generate:dry
```

Esse comando mostra quais imagens seriam criadas, sem chamar a API.

#### 3. Gere as imagens

```bash
npm run generate
```

No fim, o app mostra quantas imagens foram criadas, quantas foram puladas e quais deram erro.

### Dicas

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

### Opções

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

---

## Prompt base (o que acontece por trás)

Antes de enviar, o app coloca o seu texto dentro do arquivo [`templates/base.md`](templates/base.md). Esse prompt base garante o mesmo padrão em todas as imagens:

- **Tamanho:** Full HD 1920×1080, em 16:9, por padrão. Se você escolher outro formato ou resolução (no app ou com `--size`), a proporção e a orientação (paisagem, retrato ou quadrado) se ajustam sozinhas.
- **Câmera:** fotografia de médio formato (Phase One IQ4, lente 80mm, f/11).
- **Estrutura em planos:** primeiro plano com textura nítida (pedras, grama, madeira, tecido), profundidade criada por contraste e cor, nunca por desfoque, e tudo em foco.
- **Composição:** um ponto de interesse claro, espaço livre, horizonte baixo em cenas externas e elementos distantes pequenos mas nítidos.
- **Céu e luz:** céu com textura e separação de tons, e uma luz natural e coerente, com detalhe nas sombras.
- **Acabamento:** fotorrealista, com alto microcontraste, cores fiéis e grão de filme sutil.
- **O que evitar:** texto, letras, logos, marca-d'água, bordas, desfoque, aparência de pintura ou 3D, cores lavadas e vinheta.

Se o seu prompt pedir algo diferente das regras do prompt base, **o seu prompt vence**.

Na linha de comando, para ver o prompt final exatamente como ele será enviado, sem gastar créditos:

```bash
npm run generate -- --dry-run --show-prompt
```

Você pode editar `templates/base.md` à vontade. Ele só precisa manter o marcador `{{prompt}}`, que é onde entra o seu texto. Também existem `{{width}}`, `{{height}}`, `{{aspect}}` (ex.: `16:9`) e `{{orientation}}` (`landscape`, `portrait` ou `square`).

Se você já escreveu prompts completos e não quer o prompt base, use `--raw` ou coloque `USE_BASE_TEMPLATE=false` no `.env` (só na linha de comando; o app desktop sempre usa o prompt base).

## Como funciona o tamanho da imagem

O GPT Image tem três regras de tamanho: largura e altura múltiplas de 16, e o total de pixels entre 655.360 e 8.294.400 (3840 × 2160, o 4K).

Por isso o app pede ao modelo um tamanho válido com a mesma proporção e depois ajusta a imagem para o tamanho exato que você escolheu:

- **Full HD (1920 × 1080):** pede 1920 × 1088 e corta 4 pixels em cima e 4 embaixo.
- **Tamanhos pequenos (SD):** pede uma imagem maior e reduz.
- **4K (3840 × 2160):** é exatamente o tamanho máximo, então vem pronto.

Todas as imagens são salvas em PNG.

## Problemas comuns

| Mensagem | O que fazer |
| --- | --- |
| `Defina OPENROUTER_API_KEY no arquivo .env` | (Linha de comando) Crie o `.env` a partir do `.env.example` e cole a sua chave. |
| `Essa chave não foi aceita` ou `HTTP 401` | A chave está errada ou foi revogada. Gere outra no OpenRouter. No app, troque a chave pelo botão com a chave no topo da janela. |
| `Sua conta está sem créditos` ou `HTTP 402` | Faltam créditos na sua conta do OpenRouter. |
| `Muitos pedidos ao mesmo tempo` ou `HTTP 429` | O app tenta de novo sozinho. Se continuar, espere alguns minutos (na linha de comando, diminua o `--concurrency`). |
| `O pedido foi recusado` | O modelo recusou a descrição (por exemplo, por regras de conteúdo). Reescreva a descrição. |
| `HTTP 400` com o tamanho | O modelo escolhido não aceita esse tamanho. Tente outro `--size` ou o modelo padrão. |
| `Nenhum prompt encontrado` | Confira se os arquivos estão em `prompts/` e terminam em `.md` ou `.txt`. |
