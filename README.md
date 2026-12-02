# Agente ML → Instagram

Agente em Node.js que posta ofertas de afiliado do Mercado Livre no Instagram, sozinho, pelo GitHub Actions.

1. **Pega os produtos** da sua fila de links de afiliado (`data/produtos.txt`) e lê título, preço, desconto e foto da página do produto.
2. **Escreve a legenda** com IA (Claude) ou por template, com hashtags e `#publi`.
3. **Cria a arte** 1080×1350 (foto, preço "de/por", selo de desconto, "link na bio").
4. **Posta no Instagram** pela API oficial.
5. Publica também na **Página do Facebook** (com o link de afiliado clicável), se `FB_ACCESS_TOKEN` estiver configurado.
6. Gera um **vídeo vertical para o TikTok** de cada produto, com legenda pronta, na página `/tiktok/` (baixar, copiar legenda, marcar "já postei"). Os vídeos ficam na Release "tiktok" e são apagados após 30 dias.
7. Atualiza a **vitrine "link na bio"** (`docs/index.html`) com o seu link de afiliado de cada produto.

```
fila de links (meli.la/...) ──► lê a página ──► legenda ──► arte ──► Instagram ──► vitrine
```

> **API do Mercado Livre é opcional.** Se um dia o ML liberar um app para você (`ML_CLIENT_ID`/`ML_CLIENT_SECRET`),
> o agente também passa a buscar ofertas sozinho pelos termos do `config.json` e monta o link de afiliado com
> `parametrosAfiliado`. Sem isso, ele usa só a fila de links.

## Ativação

**1. Chaves** (Settings → Secrets and variables → Actions → New repository secret):

| Secret | Onde pegar |
|---|---|
| `IG_USER_ID`, `IG_ACCESS_TOKEN` | developers.facebook.com → app com caso de uso Instagram (login do Instagram) → gerar token |
| `GH_PAT` | GitHub → Settings → Developer settings → token fine-grained só deste repo, permissão **Secrets: Read and write** (para renovar o token do Instagram) |
| `ANTHROPIC_API_KEY` | opcional; legendas mais criativas |

**2. Adicione produtos:** Actions → "Agente ML -> Instagram" → Run workflow → modo `adicionar` →
cole um ou mais links de afiliado no campo *link* (separados por espaço).
Ou edite `data/produtos.txt` direto no GitHub, um link por linha.

**3. Teste:** modo `checar` (confere tudo sem postar) → modo `teste` (**publica 1 post real**).

**4. Vitrine:** Settings → Pages → branch `main`, pasta `/docs`. Coloque a URL na bio do Instagram.

Pronto: posta sozinho às 9h, 12h, 16h e 20h (Brasília), **1 produto por vez, em Reels** da fila (`postsPorExecucao` no `config.json`).
Mantenha a fila abastecida. O token do Instagram é renovado sozinho a cada 7 dias.

| Modo | Para quê |
|---|---|
| `adicionar` + *link* | coloca links de afiliado na fila |
| `checar` | testa Instagram, imagens e o 1º link da fila, sem postar |
| `teste` | publica 1 post real |
| `preview` | gera as artes sem postar (baixe em Artifacts → "artes") |
| `postar` | o mesmo que o agendamento faz |
| `auth_ml`, `afiliado`, `link` | só para quem usa a API do Mercado Livre |

## Instalação local (opcional)

```bash
npm install
cp .env.example .env   # preencha as chaves
```

### 1. Mercado Livre
- Crie um app em developers.mercadolivre.com.br (DevCenter) com uma Redirect URI (pode ser `https://localhost/callback`).
- `npm run auth:ml` → abra o link, autorize, copie o `code` da URL de retorno → `npm run auth:ml -- <code>`.
- O token é renovado sozinho (`data/ml-token.json`).

### 2. Instagram
- A conta precisa ser **Profissional** (Empresa ou Criador).
- Crie um app em developers.facebook.com com o produto **Instagram** (login do Instagram) e a permissão
  `instagram_business_content_publish`. Gere um token de longa duração e pegue o `IG_USER_ID`.
- Se usar login do Facebook (conta ligada a uma Página), troque `IG_API_HOST=graph.facebook.com`.

### 3. Cloudinary (só para rodar fora do GitHub Actions)
O Instagram só aceita imagem por **URL pública**. Fora do GitHub, crie uma conta grátis no Cloudinary e preencha `CLOUDINARY_*`.

### 4. IA (opcional, recomendado)
Preencha `ANTHROPIC_API_KEY`. Sem ela, o agente escolhe por regras (desconto, frete, vendas) e usa legenda em template.

### 5. Vitrine
Links na legenda do Instagram não são clicáveis. Publique a pasta `docs/` no GitHub Pages
(Settings → Pages → branch `main`, pasta `/docs`) e coloque a URL na bio.

## Uso

```bash
npm run preview   # gera artes e legendas em out/ sem postar (bom para testar)
npm start         # posta de verdade
```

Ajuste nicho, termos, desconto mínimo e quantidade de posts em `config.json`.

### Agendar (ex.: 3x por dia)
```cron
0 9,13,19 * * * cd /caminho/agente-ml-instagram && npm start >> data/log.txt 2>&1
```

## Cuidados
- Mantenha o `#publi`: o programa de afiliados e o CONAR pedem que a publicidade seja identificada.
- Não poste em excesso: o Instagram limita publicações pela API (`content_publishing_limit`) e pode reduzir o alcance de contas muito repetitivas.
- Preço e estoque mudam: o post reflete o momento da busca.
