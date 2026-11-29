// Gera docs/index.html: página "link na bio" com todos os produtos postados.
// Publique a pasta docs/ no GitHub Pages (ou Netlify/Vercel) e coloque a URL na bio.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJSON } from './store.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export function buildVitrine(cfg) {
  const posts = readJSON('postados.json', []).slice().reverse();
  const cards = posts.map((p) => `
    <a class="card" href="${esc(p.link)}" target="_blank" rel="sponsored noopener">
      <img src="${esc(p.imagem)}" alt="${esc(p.titulo)}" loading="lazy">
      <div><strong>${esc(p.titulo)}</strong>
        <span>${p.precoOriginal ? `<s>${brl(p.precoOriginal)}</s> ` : ''}${brl(p.preco)}</span></div>
    </a>`).join('');

  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Ofertas ${esc(cfg.perfilInstagram)}</title>
<style>
  :root{--y:#FFE600;--b:#2D3277}
  *{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif;background:#f5f5f5;color:#222}
  header{background:var(--y);padding:24px 16px;text-align:center}
  header h1{margin:0;color:var(--b);font-size:1.4rem}
  header p{margin:6px 0 0;font-size:.85rem}
  main{max-width:520px;margin:0 auto;padding:16px;display:grid;gap:12px}
  .card{display:flex;gap:12px;align-items:center;background:#fff;border-radius:14px;padding:10px;
        text-decoration:none;color:inherit;box-shadow:0 2px 8px #0001}
  .card img{width:88px;height:110px;object-fit:cover;border-radius:10px}
  .card strong{display:block;font-size:.95rem;line-height:1.3}
  .card span{color:var(--b);font-weight:700}.card s{color:#888;font-weight:400}
</style></head><body>
<header><h1>Ofertas ${esc(cfg.perfilInstagram)}</h1>
<p>Links de afiliado: posso ganhar comissão, sem custo extra para você.</p></header>
<main>${cards || '<p>Nenhuma oferta ainda.</p>'}</main>
</body></html>`;

  fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'docs', 'index.html'), html);
}
