// Kit para o TikTok: vídeo + legenda, publicados numa página para postar pelo celular.
// Os vídeos ficam como anexos de uma "Release" do GitHub (tag "tiktok"), e não no histórico
// do repositório, para ele não crescer sem parar. Vídeos com mais de 30 dias são apagados.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, OUT, readJSON, writeJSON } from './store.js';
import { renderVerticalFrame, renderVideo, tiktokCaption } from './video.js';

const TAG = 'tiktok';
const DIAS = 30;
const gh = (...args) => execFileSync('gh', args, { cwd: ROOT, stdio: 'pipe' }).toString().trim();

export const tiktokEnabled = () => !!process.env.GITHUB_REPOSITORY && !!process.env.GH_TOKEN;

function ensureRelease() {
  try { gh('release', 'view', TAG); }
  catch {
    gh('release', 'create', TAG, '--title', 'Vídeos para o TikTok',
      '--notes', 'Arquivos gerados automaticamente pelo agente. Os vídeos com mais de 30 dias são apagados.');
  }
}

/** Gera o vídeo do produto. Se estiver no GitHub, sobe o vídeo e registra na página. */
/** Gera só o MP4 vertical (usado nos Reels e no TikTok). */
export async function makeVideo(item, postJpg, cfg) {
  fs.mkdirSync(OUT, { recursive: true });
  const frame = await renderVerticalFrame(postJpg, item, cfg);
  const arquivo = path.join(OUT, `${item.id}.mp4`);
  renderVideo(frame, arquivo);
  return arquivo;
}

export async function makeTikTokKit(item, postJpg, imagemUrl, cfg, mp4Pronto = null) {
  const arquivo = mp4Pronto && fs.existsSync(mp4Pronto) ? mp4Pronto : await makeVideo(item, postJpg, cfg);
  const legenda = tiktokCaption(item.legenda, item.id);
  fs.writeFileSync(path.join(OUT, `${item.id}-tiktok.txt`), legenda);
  if (!tiktokEnabled()) return { arquivo, video: null };

  ensureRelease();
  gh('release', 'upload', TAG, arquivo, '--clobber');
  const video = `https://github.com/${process.env.GITHUB_REPOSITORY}/releases/download/${TAG}/${item.id}.mp4`;

  const lista = readJSON('tiktok.json', []).filter((v) => v.id !== item.id);
  lista.push({ id: item.id, titulo: item.titulo, preco: item.preco, legenda, video, capa: imagemUrl, data: new Date().toISOString() });
  writeJSON('tiktok.json', lista);
  return { arquivo, video };
}

/** Remove da página e da Release os vídeos com mais de 30 dias. */
export function pruneOld() {
  const limite = Date.now() - DIAS * 864e5;
  const lista = readJSON('tiktok.json', []);
  const velhos = lista.filter((v) => Date.parse(v.data) < limite);
  if (!velhos.length) return;
  for (const v of velhos) {
    try { if (tiktokEnabled()) gh('release', 'delete-asset', TAG, `${v.id}.mp4`, '--yes'); }
    catch { /* já apagado */ }
  }
  writeJSON('tiktok.json', lista.filter((v) => Date.parse(v.data) >= limite));
  console.log(`🧹 ${velhos.length} vídeo(s) antigo(s) do TikTok removido(s)`);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Gera docs/tiktok/index.html. */
export function buildTikTokPage(cfg) {
  const lista = readJSON('tiktok.json', []).slice().reverse();
  const cards = lista.map((v) => `
  <article class="card" data-id="${esc(v.id)}">
    <img src="${esc(v.capa)}" alt="${esc(v.titulo)}" loading="lazy">
    <div class="info">
      <strong>${esc(v.titulo)}</strong>
      <span class="meta">${brl(v.preco)} · ${new Date(v.data).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
      <div class="acoes">
        <a class="btn" href="${esc(v.video)}">⬇️ Baixar vídeo</a>
        <button class="btn" data-copiar>📋 Copiar legenda</button>
        <button class="btn sec" data-postei>✅ Já postei</button>
      </div>
      <textarea readonly>${esc(v.legenda)}</textarea>
    </div>
  </article>`).join('');

  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>Para o TikTok</title>
<style>
  :root{--y:#FFE600;--b:#2D3277}
  *{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:#f3f3f3;color:#222}
  header{background:var(--y);padding:16px;text-align:center;position:sticky;top:0;z-index:2}
  header h1{margin:0;color:var(--b);font-size:1.25rem}
  header p{margin:4px 0 0;font-size:.85rem}
  label.f{display:inline-flex;gap:6px;align-items:center;margin-top:8px;font-size:.85rem}
  main{max-width:560px;margin:0 auto;padding:12px;display:grid;gap:12px}
  .card{display:flex;gap:12px;background:#fff;border-radius:14px;padding:10px;box-shadow:0 2px 8px #0001}
  .card img{width:96px;height:120px;object-fit:cover;border-radius:10px;flex:none}
  .info{flex:1;min-width:0}
  .info strong{display:block;font-size:.95rem;line-height:1.3}
  .meta{display:block;font-size:.8rem;color:#555;margin-top:2px}
  .acoes{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
  .btn{border:0;border-radius:999px;padding:8px 12px;font-size:.85rem;font-weight:600;background:var(--b);color:#fff;text-decoration:none;cursor:pointer}
  .btn.sec{background:#e8e8ef;color:var(--b)}
  textarea{position:absolute;left:-9999px}
  .card.postado{opacity:.45}
  .card.postado .btn.sec{background:#2e7d32;color:#fff}
  body.ocultar .card.postado{display:none}
  .vazio{text-align:center;color:#666}
</style></head><body>
<header>
  <h1>Vídeos para o TikTok</h1>
  <p>Baixe o vídeo, copie a legenda e poste pelo app do TikTok.</p>
  <label class="f"><input type="checkbox" id="ocultar"> Esconder os que já postei</label>
</header>
<main>${cards || '<p class="vazio">Nenhum vídeo ainda. Eles aparecem aqui a cada horário de postagem.</p>'}</main>
<script>
  const KEY = 'tiktok-postados';
  const ler = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
  const salvar = (v) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch {} };
  let postados = new Set(ler());
  const pintar = () => document.querySelectorAll('.card').forEach((c) => {
    const ok = postados.has(c.dataset.id);
    c.classList.toggle('postado', ok);
    c.querySelector('[data-postei]').textContent = ok ? '✅ Postado' : '✅ Já postei';
  });
  document.addEventListener('click', async (e) => {
    const card = e.target.closest('.card'); if (!card) return;
    if (e.target.matches('[data-copiar]')) {
      const t = card.querySelector('textarea').value;
      try { await navigator.clipboard.writeText(t); }
      catch { const ta = card.querySelector('textarea'); ta.select(); document.execCommand('copy'); }
      e.target.textContent = '✔️ Copiada!'; setTimeout(() => (e.target.textContent = '📋 Copiar legenda'), 1500);
    }
    if (e.target.matches('[data-postei]')) {
      const id = card.dataset.id;
      postados.has(id) ? postados.delete(id) : postados.add(id);
      salvar([...postados]); pintar();
    }
  });
  const chk = document.getElementById('ocultar');
  try { chk.checked = localStorage.getItem('tiktok-ocultar') === '1'; } catch {}
  const aplicar = () => { document.body.classList.toggle('ocultar', chk.checked); try { localStorage.setItem('tiktok-ocultar', chk.checked ? '1' : '0'); } catch {} };
  chk.addEventListener('change', aplicar); aplicar(); pintar();
</script>
</body></html>`;

  fs.mkdirSync(path.join(ROOT, 'docs', 'tiktok'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs', 'tiktok', 'index.html'), html);
}
