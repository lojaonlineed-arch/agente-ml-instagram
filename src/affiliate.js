// Links de afiliado.
// O Mercado Livre não tem API pública para gerar links de afiliado. Duas estratégias:
//  1) AUTOMÁTICA: links de afiliado do ML carregam os parâmetros matt_word (seu usuário)
//     e matt_tool (sua ferramenta). Com ML_MATT_WORD e ML_MATT_TOOL configurados, o agente
//     monta o link de qualquer produto sozinho. Pegue os valores com `npm run afiliado -- <um link seu>`.
//  2) MANUAL (fallback): produtos sem link vão para data/pendentes.md e você cadastra com o modo "link".
// Um link cadastrado manualmente sempre tem prioridade sobre o automático.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, ROOT, readJSON, writeJSON } from './store.js';

const LINKS = 'links.json';
const VALIDO = /^https:\/\/((www\.)?mercadoli(vre|bre)\.com(\.br)?\/(sec|social)\/|meli\.la\/)/i;
// Parâmetros que identificam o afiliado na URL final do produto.
// (o "ref" é específico de cada link gerado, por isso não é reaproveitado)
const PARAM_AFILIADO = /^(matt_|tracking_id$)/i;

/** item pode ser o objeto do produto (com permalink) ou só o ID. */
export function getAffiliateLink(item) {
  const id = typeof item === 'string' ? item : item.id;
  const manual = readJSON(LINKS, {})[id];
  if (manual) return manual;
  if (typeof item !== 'string' && item.permalink) return autoLink(item.permalink);
  return null;
}

export function autoLink(permalink) {
  // ML_AFFILIATE_PARAMS: a query de afiliado completa (ex.: "matt_word=joao&matt_tool=123").
  // Também lido de config.json ("parametrosAfiliado"); ML_MATT_WORD/ML_MATT_TOOL continuam aceitos.
  const extra = process.env.ML_AFFILIATE_PARAMS
    || readJSON(path.join(ROOT, 'config.json'), {}).parametrosAfiliado
    || (process.env.ML_MATT_WORD && process.env.ML_MATT_TOOL
      ? `matt_word=${encodeURIComponent(process.env.ML_MATT_WORD)}&matt_tool=${encodeURIComponent(process.env.ML_MATT_TOOL)}`
      : '');
  if (!extra) return null;
  const url = new URL(permalink);
  url.search = ''; // remove rastreios da busca
  url.hash = '';
  for (const [k, v] of new URLSearchParams(extra)) url.searchParams.set(k, v);
  return url.toString();
}

/** Extrai os parâmetros de afiliado de um link (segue os redirecionamentos do link curto). */
export async function extractAffiliateIds(link) {
  const pick = (u) => {
    const out = new URLSearchParams();
    for (const [k, v] of new URL(u).searchParams) if (PARAM_AFILIADO.test(k)) out.set(k, v);
    return out.toString() ? out : null;
  };
  let url = link;
  for (let i = 0; i < 8; i++) {
    const found = pick(url);
    if (found) return found.toString();
    const res = await fetch(url, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0' } });
    const next = res.headers.get('location');
    if (!next) {
      // página intermediária: procura uma URL com os parâmetros dentro do HTML
      const html = await res.text();
      const m = html.match(/https?:[^"'\s<>]*(matt_word|tracking_id)=[^"'\s<>]*/i);
      if (m) return pick(m[0].replace(/&amp;/g, '&'))?.toString() || null;
      break;
    }
    url = new URL(next, url).toString();
  }
  return null;
}

export function setAffiliateLink(id, url) {
  if (!VALIDO.test(url)) {
    console.warn('⚠️  O link não parece um link de afiliado (esperado meli.la/..., mercadolivre.com/sec/... ou /social/...). Salvando mesmo assim.');
  }
  const links = readJSON(LINKS, {});
  links[id] = url;
  writeJSON(LINKS, links);
}

export function savePending(items) {
  const fila = readJSON('pendentes.json', {});
  for (const it of items) fila[it.id] = it;
  writeJSON('pendentes.json', fila);

  const md = ['# Produtos aguardando link de afiliado', '',
    'Gere o link em https://afiliados.mercadolivre.com.br (Ferramentas > Gerador de link) e rode:', '',
    '`npm run link -- <ID> <LINK>`', ''];
  for (const it of Object.values(fila)) {
    md.push(`- **${it.id}** — ${it.titulo} — R$ ${it.preco}`, `  ${it.permalink}`);
  }
  fs.writeFileSync(path.join(DATA, 'pendentes.md'), md.join('\n') + '\n');
}

export function pendingItems() {
  const fila = readJSON('pendentes.json', {});
  return Object.values(fila).filter((it) => getAffiliateLink(it));
}

export function clearPending(id) {
  const fila = readJSON('pendentes.json', {});
  delete fila[id];
  writeJSON('pendentes.json', fila);
}
