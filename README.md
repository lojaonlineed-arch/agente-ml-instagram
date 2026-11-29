# Agente ML → Instagram

Agente em Node.js que:

1. **Pesquisa** produtos no Mercado Livre (termos em `config.json`) e filtra por desconto, preço, frete e condição.
2. **Escolhe** os melhores com IA (Claude) e escreve a **headline** da arte e a **legenda** com hashtags e `#publi`.
3. Monta o **link de afiliado** de cada produto automaticamente.
4. **Cria a arte** 1080×1350 (foto do anúncio, preço, selo de desconto, "link na bio").
5. **Posta no Instagram** pela API oficial (Content Publishing).
6. Atualiza a **vitrine "link na bio"** (`docs/index.html`) com todos os produtos postados.

```
npm start  ──► busca ML ──► IA escolhe + legenda ──► tem link de afiliado?
                                                     ├─ sim ─► arte ─► GitHub ─► Instagram ─► vitrine
                                                     └─ não ─► data/pendentes.md (você gera o link)
```

## Como o link de afiliado é gerado

O Mercado Livre **não tem API pública para gerar links de afiliado**. Mas todo link de afiliado
carrega sua identificação nos parâmetros `matt_word` e `matt_tool`. Você informa **um** link
gerado no portal (modo `afiliado`), e o agente aplica esses parâmetros ao anúncio de cada produto.

Se esses parâmetros não estiverem configurados, os produtos vão para `data/pendentes.md`.
Aí você cadastra cada link à mão com o modo `link` (ou `npm run link -- MLB123 <link>`).

## Ativação (uma vez só, ~30 min) — depois roda sozinho

Roda no GitHub Actions: funciona com celular e computador desligados.
As imagens ficam no próprio repositório e o link de afiliado é montado automaticamente.

**1. Repositório:** crie um repositório **público** e suba esta pasta. As chaves ficam em Secrets, nunca no código.

**2. Chaves** (Settings → Secrets and variables → Actions → New repository secret):

| Secret | Onde pegar |
|---|---|
| `ML_CLIENT_ID`, `ML_CLIENT_SECRET` | developers.mercadolivre.com.br → criar aplicação |
| `ML_REDIRECT_URI` | a mesma URL de retorno cadastrada no app (ex.: `https://www.google.com`) |
| `IG_USER_ID`, `IG_ACCESS_TOKEN` | developers.facebook.com → app com produto Instagram (login do Instagram) → gerar token |
| `GH_PAT` | GitHub → Settings → Developer settings → token fine-grained só deste repo, permissão **Secrets: Read and write** |
| `ANTHROPIC_API_KEY` | opcional; deixa as legendas e a escolha dos produtos mais inteligentes |

**3. Rode o workflow** (Actions → "Agente ML -> Instagram" → Run workflow), nesta ordem:

| Modo | Para quê |
|---|---|
| `auth_ml` (vazio) | mostra o link de autorização do Mercado Livre. Abra, autorize e copie o `code=` da URL |
| `auth_ml` + *codigo* | conecta o Mercado Livre (o code expira em minutos) |
| `afiliado` + *link* | só se trocar de conta de afiliado: extrai os parâmetros. Hoje já estão em `config.json` → `parametrosAfiliado` |
| `checar` | testa tudo sem postar |
| `teste` | **publica 1 post real** |

**4. Vitrine:** Settings → Pages → branch `main`, pasta `/docs`. Coloque a URL na bio do Instagram.

Pronto: posta sozinho às 9h, 13h e 19h (Campo Grande). Para mudar, edite o `cron` em `.github/workflows/agente.yml`.

**Confira o link automático:** o modo `checar` mostra um link de exemplo. Abra numa aba anônima e veja se
os parâmetros de afiliado continuam na URL. Se um dia o ML mudar o formato, o agente cai na fila manual
(`data/pendentes.md` + modo `link`).

O token do Instagram é renovado sozinho a cada 7 dias. O do Mercado Livre, a cada execução.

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
