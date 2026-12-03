// Orquestrador: pesquisa -> IA escolhe -> link de afiliado -> arte -> upload -> Instagram -> vitrine.
// Modos:
//   node src/agent.js              posta de verdade (só produtos com link de afiliado)
//   node src/agent.js --dry-run    gera artes e legendas em out/, não posta
//   node src/agent.js --checar     testa todas as credenciais, sem postar nada
//   node src/agent.js --teste      publica 1 post real
// Fontes de produtos, nesta ordem:
//   1) data/produtos.txt — seus links de afiliado (não precisa da API do Mercado Livre)
//   2) busca pela API do Mercado Livre (só se ML_CLIENT_ID estiver configurado)
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { OUT, ROOT, readJSON, writeJSON, sleep, loadEnv } from './store.js';
import { search, bestPicture } from './ml.js';
import { choosePosts } from './ai.js';
import { getAffiliateLink, autoLink, savePending, pendingItems, clearPending } from './affiliate.js';
import { renderPost } from './image.js';
import { uploadImage, hostingMode } from './upload.js';
import { publishImage, publishReel, maybeRefreshToken, accountInfo, publishingQuota } from './instagram.js';
import { buildVitrine } from './vitrine.js';
import { readQueue, readSheetQueue, fetchProduct, removeFromQueue, ehLinkAfiliado } from './curadoria.js';
import { facebookEnabled, getPage, publishPhoto as publishFacebook, publishReel as publishFacebookReel } from './facebook.js';
import { tiktokEnabled, makeTikTokKit, makeVideo, pruneOld as pruneTikTok, buildTikTokPage } from './tiktok.js';

await loadEnv();
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const TESTE = args.includes('--teste');
const AGENDADO = args.includes('--agendado');

// Horários de postagem (relógio de Brasília): 1 Reel por hora, das 9h às 20h.
// Cota do dia: cada execução agendada conta quantos horários já chegaram hoje e quantos posts já
// foram feitos; se estiver devendo, posta 1. Execução adiantada não faz nada; atrasada ou perdida
// é compensada na seguinte. O disparo externo (pontual) e o do GitHub (atrasado) nunca duplicam.
// O workflow roda em "turno": fica ligado e chama o agente de novo a cada horário (modo --espera
// diz quanto esperar), então não depende do agendamento do GitHub ser pontual.
const FUSO = 'America/Sao_Paulo';
const HORARIOS = [9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20];
const MARGEM_MIN = 10; // pode postar até 10 min antes do horário
const INTERVALO_MIN = 25; // nunca dois posts com menos de 25 min de diferença (evita rajadas)
const LIMITE_MIN = 21 * 60 + 30; // depois das 21h30 não posta mais (o que faltar fica na fila p/ amanhã)
const NOVA_TENTATIVA_MIN = 10; // se um post falhar, tenta de novo depois deste tempo
function cotaDoDia() {
  const agora = new Date(new Date().toLocaleString('en-US', { timeZone: FUSO }));
  const dia = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}-${String(agora.getDate()).padStart(2, '0')}`;
  const agoraMin = agora.getHours() * 60 + agora.getMinutes();
  const minutos = agoraMin + MARGEM_MIN;
  const devidos = HORARIOS.filter((h) => h * 60 <= minutos).length;
  const feitos = readJSON('horarios.json', []).filter((x) => x.startsWith(dia)).length;
  return { dia, devidos, feitos, agoraMin };
}
function minutosDesdeUltimoPost() {
  const ultimo = readJSON('postados.json', []).at(-1);
  return ultimo ? (Date.now() - Date.parse(ultimo.data)) / 60e3 : Infinity;
}
/** Segundos até a próxima tentativa do turno (se o dia acabou, até o 1º horário de amanhã). */
function segundosAteProximo() {
  const { devidos, feitos, agoraMin } = cotaDoDia();
  if (feitos >= HORARIOS.length || agoraMin >= LIMITE_MIN) {
    return (24 * 60 - agoraMin + HORARIOS[0] * 60 - MARGEM_MIN) * 60;
  }
  if (feitos < devidos) {
    // Devendo: respeita o intervalo mínimo; se o último post já é antigo, foi falha -> nova tentativa.
    const falta = INTERVALO_MIN - minutosDesdeUltimoPost();
    return Math.round(Math.max(falta, NOVA_TENTATIVA_MIN) * 60);
  }
  const proximo = HORARIOS[feitos] * 60 - MARGEM_MIN;
  return Math.max(30, (proximo - agoraMin) * 60);
}
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const TEM_API_ML = !!(process.env.ML_CLIENT_ID && process.env.ML_CLIENT_SECRET);

/** Links da fila: arquivo data/produtos.txt + planilha do Google (se configurada), sem os já postados. */
async function linksNaFila() {
  const jaPostados = new Set(readJSON('postados.json', []).map((p) => p.link));
  let planilha = [];
  try { planilha = await readSheetQueue(cfg.planilhaCsv); }
  catch (e) { console.error(`❌ Planilha: ${e.message}`); }
  return [...new Set([...readQueue(), ...planilha])].filter((l) => !jaPostados.has(l));
}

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
  let link = item.linkAfiliado || getAffiliateLink(item);
  if (!link && TESTE) {
    link = item.permalink;
    console.warn('⚠️  Sem link de afiliado configurado: a vitrine vai apontar para o anúncio normal (sem comissão).');
  }
  const foto = item.fonte === 'curadoria' ? item.thumbnail : await bestPicture(item);
  const jpg = await renderPost(item, foto);
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, `${item.id}.jpg`), jpg);
  fs.writeFileSync(path.join(OUT, `${item.id}.txt`), item.legenda);

  if (DRY) {
    try { await makeTikTokKit(item, jpg, null, cfg); console.log(`🎬 Prévia do vídeo: out/${item.id}.mp4`); }
    catch (e) { console.error(`⚠️  Vídeo do TikTok falhou: ${e.message}`); }
    return console.log(`🖼️  Prévia: out/${item.id}.jpg ${link ? '(com link)' : '(SEM link de afiliado)'}`);
  }

  const url = await uploadImage(jpg, item.id);

  // Reels têm muito mais alcance que foto. Se o vídeo ou o Reel falhar, cai para a foto.
  const querReels = (cfg.formato || 'reels') === 'reels';
  let mp4 = null;
  if (querReels) {
    try { mp4 = await makeVideo(item, jpg, cfg); }
    catch (e) { console.error(`⚠️  Não gerei o vídeo (${e.message}); vou postar foto.`); }
  }

  let permalink = null;
  let formato = 'foto';
  if (mp4) {
    try {
      ({ permalink } = await publishReel(mp4, item.legenda));
      formato = 'reels';
    } catch (e) {
      console.error(`⚠️  Reel no Instagram falhou (${e.message}); postando como foto.`);
      console.log(`::warning title=Reel Instagram::${e.message.split('\n')[0]}`);
    }
  }
  if (!permalink) ({ permalink } = await publishImage(url, item.legenda));
  console.log(`📸 Instagram (${formato}): ${permalink || ''}`);

  let facebook = null;
  if (facebookEnabled()) {
    try {
      if (mp4) {
        try { facebook = (await publishFacebookReel(mp4, item.legenda, link)).permalink; }
        catch (e) {
          console.error(`⚠️  Reel no Facebook falhou (${e.message}); postando como foto.`);
          console.log(`::warning title=Reel Facebook::${e.message.split('\n')[0]}`);
        }
      }
      if (!facebook) facebook = (await publishFacebook(url, item.legenda, link)).permalink;
      console.log(`📘 Facebook: ${facebook}`);
    } catch (e) {
      console.error(`⚠️  Instagram OK, mas o Facebook falhou: ${e.message}`);
    }
  }
  const postados = readJSON('postados.json', []);
  postados.push({ id: item.id, titulo: item.titulo, preco: item.preco, precoOriginal: item.precoOriginal,
    link, imagem: url, instagram: permalink, facebook, formato, data: new Date().toISOString() });
  writeJSON('postados.json', postados);
  clearPending(item.id);
  if (item.linkAfiliado) removeFromQueue(item.linkAfiliado);
  console.log(`✅ Postado: ${item.titulo}\n   ${permalink || ''}`);

  // Kit do TikTok (vídeo + legenda). Uma falha aqui não afeta os posts já feitos.
  try {
    const { video } = await makeTikTokKit(item, jpg, url, cfg, mp4);
    if (video) console.log(`🎬 TikTok: vídeo pronto na página /tiktok/`);
  } catch (e) {
    console.error(`⚠️  Vídeo do TikTok falhou: ${e.message}`);
    console.log(`::warning title=TikTok::${e.message.split('\n')[0]}`);
  }
}

function finalizarPaginas() {
  buildVitrine(cfg);
  try { pruneTikTok(); buildTikTokPage(cfg); }
  catch (e) { console.error(`⚠️  Página do TikTok: ${e.message}`); }
}

async function checar() {
  const ok = (nome, msg) => console.log(`✅ ${nome}: ${msg}`);
  const erro = (nome, e) => { console.log(`❌ ${nome}: ${e.message || e}`); falhas++; };
  let falhas = 0;

  if (cfg.planilhaCsv) {
    try { ok('Planilha', `${(await readSheetQueue(cfg.planilhaCsv)).length} link(s) encontrados`); }
    catch (e) { erro('Planilha', e); }
  }
  const fila = await linksNaFila();
  const semAfiliado = fila.filter((l) => !ehLinkAfiliado(l));
  if (semAfiliado.length) erro('Links sem afiliado', `${semAfiliado.length} link(s) na fila não são de afiliado (não geram comissão): ${semAfiliado.slice(0, 5).join(' ')}`);
  if (fila.length) {
    try {
      const p = await fetchProduct(fila[0]);
      ok('Fila de links', `${fila.length} link(s). 1º: ${p.titulo} — R$ ${p.preco}${p.precoOriginal ? ` (de R$ ${p.precoOriginal})` : ''}`);
    } catch (e) { erro('Fila de links', e); }
  } else console.log('➖ Fila de links vazia: adicione links de afiliado com o modo "adicionar"');

  if (!TEM_API_ML) console.log('➖ API do Mercado Livre: não configurada (o agente usa só a fila de links)');
  else try {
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

  if (facebookEnabled()) {
    try { const p = await getPage(); ok('Facebook', `Página "${p.name}" (${p.id})`); }
    catch (e) { erro('Facebook', e); }
  } else console.log('➖ Facebook: FB_ACCESS_TOKEN não configurado (posta só no Instagram)');

  console.log(falhas ? `\n${falhas} problema(s) para corrigir.` : '\nTudo certo! Pode rodar o modo "teste".');
  if (falhas) process.exitCode = 1;
}

/** Gera os vídeos do TikTok dos posts das últimas 24h que ficaram sem vídeo. */
async function tiktokRecentes() {
  const feitos = new Set(readJSON('tiktok.json', []).map((v) => v.id));
  const limite = Date.now() - 24 * 3600e3;
  const faltando = readJSON('postados.json', []).filter((p) => Date.parse(p.data) >= limite && !feitos.has(p.id) && p.link);
  console.log(`🎬 ${faltando.length} post(s) recente(s) sem vídeo`);
  for (const p of faltando) {
    try {
      const produto = await fetchProduct(p.link);
      const [item] = await choosePosts([{ ...produto, id: p.id }], cfg, 1);
      const jpg = await renderPost(item, item.thumbnail);
      await makeTikTokKit(item, jpg, p.imagem, cfg);
      console.log(`✅ Vídeo pronto: ${item.titulo}`);
    } catch (e) {
      console.error(`❌ ${p.titulo}: ${e.message}`);
      process.exitCode = 1;
    }
  }
  pruneTikTok();
  buildTikTokPage(cfg);
}

async function main() {
  if (args.includes('--checar')) return checar();
  if (args.includes('--tiktok-recentes')) return tiktokRecentes();
  if (args.includes('--espera')) return console.log(segundosAteProximo());
  if (AGENDADO) {
    const { dia, devidos, feitos, agoraMin } = cotaDoDia();
    if (agoraMin >= LIMITE_MIN) {
      console.log(`⏭️  ${dia}: passou das ${LIMITE_MIN / 60 | 0}h${LIMITE_MIN % 60}; o que faltou fica na fila para amanhã.`);
      return;
    }
    if (feitos >= devidos) {
      console.log(`⏭️  ${dia}: ${feitos} de ${devidos} post(s) devidos até agora (Brasília). Nada a fazer.`);
      return;
    }
    const minutosDesdeUltimo = minutosDesdeUltimoPost();
    if (minutosDesdeUltimo < INTERVALO_MIN) {
      console.log(`⏭️  Último post há ${Math.round(minutosDesdeUltimo)} min; espero ${INTERVALO_MIN} min entre posts.`);
      return;
    }
    console.log(`🕘 ${dia}: post ${feitos + 1} de ${HORARIOS.length} (devidos até agora: ${devidos})`);
    const postsAntes = readJSON('postados.json', []).length;
    process.on('exit', (code) => {
      // Só marca o horário como cumprido se um post foi publicado de verdade.
      // Se falhar (ou não houver produto), o horário continua "devendo" e a próxima tentativa posta.
      const postou = readJSON('postados.json', []).length > postsAntes;
      if (code === 0 && postou) writeJSON('horarios.json', [...readJSON('horarios.json', []), `${dia} #${feitos + 1}`].slice(-200));
      else if (code === 0) console.log('⚠️  Nenhum post publicado nesta tentativa; o horário segue pendente.');
    });
  }
  if (!DRY) await maybeRefreshToken();

  const postados = readJSON('postados.json', []);
  const usados = new Set(postados.map((p) => p.id));
  let vagas = TESTE ? 1 : cfg.postsPorExecucao;

  // 0) Seus links de afiliado (data/produtos.txt).
  const lidos = [];
  for (const link of await linksNaFila()) {
    if (lidos.length >= vagas) break;
    try {
      const p = await fetchProduct(link);
      if (usados.has(p.id)) { console.log(`↩️  Já postado antes, removendo da fila: ${p.titulo}`); if (!DRY) removeFromQueue(link); continue; }
      console.log(`📎 ${p.titulo} — R$ ${p.preco}`);
      lidos.push(p);
    } catch (e) {
      console.error(`❌ ${link}: ${e.message}`);
    }
    await sleep(500);
  }
  if (lidos.length) {
    const comLegenda = await choosePosts(lidos, cfg, lidos.length);
    for (const it of comLegenda) {
      try { await postar(it); usados.add(it.id); vagas--; }
      catch (e) { console.error(`❌ Falha ao postar ${it.titulo}: ${e.message}`); }
    }
  }
  if (vagas <= 0 || !TEM_API_ML) {
    if (!TEM_API_ML && !lidos.length) console.log('Nada para postar: adicione links de afiliado com o modo "adicionar".');
    if (!DRY) finalizarPaginas();
    return;
  }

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

  if (!DRY) finalizarPaginas();
}

main().catch((e) => { console.error('💥', e.message); process.exit(1); });
