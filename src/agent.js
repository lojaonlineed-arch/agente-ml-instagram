// Orquestrador: pesquisa -> IA escolhe -> link de afiliado -> arte -> upload -> Instagram -> vitrine.
// Modos:
//   node src/agent.js              posta de verdade (só produtos com link de afiliado)
//   node src/agent.js --dry-run    gera artes e legendas em out/, não posta
//   node src/agent.js --checar     testa todas as credenciais, sem postar nada
//   node src/agent.js --teste      publica 1 post real (usa o link normal do anúncio se ainda não houver link de afiliado)
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { OUT, ROOT, readJSON, writeJSON, sleep, loadEnv } from './store.js';
import { search, bestPicture } from './ml.js';
import { choosePosts } from './ai.js';
import { getAffiliateLink, autoLink, savePending, pendingItems, clearPending } from './affiliate.js';
import { renderPost } from './image.js';
import { uploadImage, hostingMode } from './upload.js';
import { publishImage, maybeRefreshToken, accountInfo, publishingQuota } from './instagram.js';
import { buildVitrine } from './vitrine.js';

await loadEnv();
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const TESTE = args.includes('--teste');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));

async function coletarCandidatos(jaUsados) {
  const todos = [];
  for (const termo of cfg.termos) {
    try {
      const itens = await search(termo);
      todos.push(...itens);
      console.log(`🔎 "${termo}": ${itens.length} resultados`);
    } catch (e) {
      console.error(`❌ Busca "${termo}": ${e.message}`);
    }
    await sleep(400);
  }
  const vistos = new Set();
  return todos.filter((it) =>
    !jaUsados.has(it.id) && !vistos.has(it.id) && vistos.add(it.id) &&
    it.descontoPct >= cfg.descontoMinimoPct &&
    it.preco <= cfg.precoMaximo &&
    (!cfg.somenteFreteGratis || it.freteGratis) &&
    (!cfg.somenteNovos || it.condicao === 'new'));
}

async function postar(item) {
  let link = getAffiliateLink(item);
  if (!link && TESTE) {
    link = item.permalink;
    console.warn('⚠️  Sem link de afiliado configurado: a vitrine vai apontar para o anúncio normal (sem comissão).');
  }
  const foto = await bestPicture(item);
  const jpg = await renderPost(item, foto);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${item.id}.jpg`), jpg);
  fs.writeFileSync(path.join(OUT, `${item.id}.txt`), item.legenda);

  if (DRY) return console.log(`🖼️  Prévia: out/${item.id}.jpg ${link ? '(com link)' : '(SEM link de afiliado)'}`);

  const url = await uploadImage(jpg, item.id);
  const { permalink } = await publishImage(url, item.legenda);
  const postados = readJSON('postados.json', []);
  postados.push({ id: item.id, titulo: item.titulo, preco: item.preco, precoOriginal: item.precoOriginal,
    link, imagem: url, instagram: permalink, data: new Date().toISOString() });
  writeJSON('postados.json', postados);
  clearPending(item.id);
  console.log(`✅ Postado: ${item.titulo}\n   ${permalink || ''}`);
}

async function checar() {
  const ok = (nome, msg) => console.log(`✅ ${nome}: ${msg}`);
  const erro = (nome, e) => { console.log(`❌ ${nome}: ${e.message || e}`); falhas++; };
  let falhas = 0;

  try {
    const r = await search(cfg.termos[0], { limit: 3 });
    ok('Mercado Livre', `busca "${cfg.termos[0]}" trouxe ${r.length} itens (ex.: ${r[0]?.titulo})`);
    const exemplo = r[0] && autoLink(r[0].permalink);
    if (exemplo) ok('Link de afiliado', `automático. Teste numa aba anônima: ${exemplo}`);
    else console.log('➖ Link de afiliado: ML_AFFILIATE_PARAMS não configurado, produtos vão para a fila manual');
  } catch (e) { erro('Mercado Livre', e); }

  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 5, messages: [{ role: 'user', content: 'ok' }] }),
      });
      if (!res.ok) throw new Error(`${res.status} ${(await res.json()).error?.message}`);
      ok('IA (Claude)', 'chave válida');
    } catch (e) { erro('IA (Claude)', e); }
  } else console.log('➖ IA (Claude): sem chave, vai usar o modo por regras');

  try {
    const modo = hostingMode();
    if (!modo) throw new Error('rode no GitHub Actions (ou configure CLOUDINARY_*)');
    if (modo === 'cloudinary') {
      const img = await sharp({ create: { width: 64, height: 64, channels: 3, background: '#FFE600' } }).jpeg().toBuffer();
      ok('Imagens', `Cloudinary OK ${await uploadImage(img, 'teste-conexao')}`);
    } else ok('Imagens', `hospedadas no repositório ${process.env.GITHUB_REPOSITORY}`);
  } catch (e) { erro('Imagens', e); }

  try {
    await maybeRefreshToken();
    const { username } = await accountInfo();
    const quota = await publishingQuota().catch(() => null);
    ok('Instagram', `conta @${username}${quota ? ` — posts via API nas últimas 24h: ${quota.quota_usage}` : ''}`);
  } catch (e) { erro('Instagram', e); }

  console.log(falhas ? `\n${falhas} problema(s) para corrigir.` : '\nTudo certo! Pode rodar o modo "teste".');
  if (falhas) process.exitCode = 1;
}

async function main() {
  if (args.includes('--checar')) return checar();
  if (!DRY) await maybeRefreshToken();

  const postados = readJSON('postados.json', []);
  const usados = new Set(postados.map((p) => p.id));
  let vagas = TESTE ? 1 : cfg.postsPorExecucao;

  // 1) Primeiro, o que já estava na fila e agora tem link de afiliado.
  const prontos = pendingItems().filter((it) => !usados.has(it.id)).slice(0, vagas);
  for (const it of prontos) { await postar(it); usados.add(it.id); vagas--; }

  // 2) Novos produtos.
  if (vagas > 0) {
    const candidatos = await coletarCandidatos(usados);
    console.log(`📦 ${candidatos.length} candidatos após filtros`);
    if (candidatos.length) {
      const escolhidos = await choosePosts(candidatos.slice(0, 60), cfg, vagas);
      const semLink = escolhidos.filter((it) => !getAffiliateLink(it));
      for (const it of escolhidos) {
        if (getAffiliateLink(it) || DRY || TESTE) await postar(it);
      }
      if (semLink.length && !TESTE) {
        savePending(semLink);
        console.log(`\n🔗 ${semLink.length} produto(s) precisam de link de afiliado. Veja data/pendentes.md`);
      }
    } else {
      console.log('Nenhum produto passou nos filtros. Afrouxe descontoMinimoPct/precoMaximo no config.json.');
    }
  }

  if (!DRY) buildVitrine(cfg);
}

main().catch((e) => { console.error('💥', e.message); process.exit(1); });
