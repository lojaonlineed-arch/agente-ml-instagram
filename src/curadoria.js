// Modo curadoria: funciona SEM a API do Mercado Livre.
// Você coloca links de afiliado (meli.la/..., mercadolivre.com/sec/...) em data/produtos.txt,
// um por linha. O agente abre cada link, lê título, preço e foto da página do produto
// e publica usando o próprio link de afiliado (comissão garantida).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA } from './store.js';

const FILA = path.join(DATA, 'produtos.txt');
const CABECALHO = `# Cole aqui seus links de afiliado do Mercado Livre, um por linha.
# Gere no portal de afiliados (Ferramentas > Gerador de link) ou pelo botão Compartilhar do app.
# O agente publica de cima para baixo e apaga a linha depois de postar.
`;

/** Links gerados pelo portal/app de afiliados (meli.la, mercadolivre.com/sec, /social). */
export function ehLinkAfiliado(link) {
  return /^https:\/\/(meli\.la\/|(www\.)?mercadoli(vre|bre)\.com(\.br)?\/(sec|social)\/)/i.test(link)
    || /[?&]matt_tool=/.test(link);
}

export function readQueue() {
  if (!fs.existsSync(FILA)) return [];
  return fs.readFileSync(FILA, 'utf8').split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && /^https?:\/\//.test(l));
}

/**
 * Fila na planilha do Google (opcional): config.json -> "planilhaCsv" com o link
 * "Publicar na web" em formato CSV. Qualquer célula com um link http entra na fila,
 * na ordem da planilha. Links já postados são pulados automaticamente.
 */
export async function readSheetQueue(url) {
  if (!url) return [];
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Planilha respondeu ${res.status}. Confira se ela está publicada na web como CSV.`);
  const csv = await res.text();
  return [...csv.matchAll(/https?:\/\/[^\s,"]+/g)].map((m) => m[0]);
}

export function addToQueue(texto) {
  const links = String(texto).split(/[\s,]+/).filter((l) => /^https?:\/\//.test(l));
  if (!links.length) throw new Error('Nenhum link válido informado.');
  const semAfiliado = links.filter((l) => !ehLinkAfiliado(l));
  if (semAfiliado.length) {
    console.warn(`⚠️  ${semAfiliado.length} link(s) não parecem links de afiliado (meli.la/...): ${semAfiliado.join(' ')}\n` +
      '   Link comum de produto NÃO gera comissão. Gere pelo botão Compartilhar da Central de Afiliados.');
  }
  const atual = fs.existsSync(FILA) ? fs.readFileSync(FILA, 'utf8') : CABECALHO;
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(FILA, atual.replace(/\n*$/, '\n') + links.join('\n') + '\n');
  return links.length;
}

export function removeFromQueue(link) {
  if (!fs.existsSync(FILA)) return;
  const linhas = fs.readFileSync(FILA, 'utf8').split('\n').filter((l) => l.trim() !== link);
  fs.writeFileSync(FILA, linhas.join('\n'));
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

/** Abre o link de afiliado, segue os redirecionamentos e extrai os dados do produto. */
export async function fetchProduct(linkAfiliado) {
  const res = await fetch(linkAfiliado, {
    redirect: 'follow',
    headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html' },
  });
  if (!res.ok) throw new Error(`Página do produto respondeu ${res.status}`);
  const html = await res.text();
  const produto = parseProductHtml(html, res.url);
  if (!produto.titulo || !produto.preco || !produto.thumbnail) {
    throw new Error(`Não consegui ler título/preço/foto da página (${res.url}). ` +
      'Confira se o link leva para a página de UM produto, não para o seu perfil ou uma lista.');
  }
  return { ...produto, linkAfiliado };
}

export function parseProductHtml(html, finalUrl) {
  const meta = (prop) => {
    const re = new RegExp(`<meta[^>]+(?:property|name|itemprop)=["']${prop}["'][^>]*content=["']([^"']+)["']`, 'i');
    const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name|itemprop)=["']${prop}["']`, 'i');
    return decode((html.match(re) || html.match(re2) || [])[1]);
  };

  // 1) JSON-LD schema.org/Product (o mais confiável)
  let ld = null;
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1]);
      const lista = [data, ...(data['@graph'] || [])].flat();
      ld = lista.find((d) => /Product/i.test(d?.['@type'])) || ld;
    } catch { /* ignora blocos inválidos */ }
  }
  const offers = [ld?.offers].flat()[0] || {};
  const imagem = [ld?.image].flat()[0];

  const titulo = (ld?.name || meta('og:title') || '')
    .replace(/\s*\|\s*Mercado Livre.*$/i, '')
    .replace(/\s*-\s*R\$\s*[\d.,]+\s*$/i, ''); // o ML coloca " - R$ 54,99" no fim do og:title
  const preco = num(offers.price ?? offers.lowPrice) ?? num(meta('price')) ?? num(meta('product:price:amount'))
    ?? num(html.match(/"price"\s*:\s*([\d.]+)/)?.[1]);
  const precoOriginalRaw = num(html.match(/"original_price"\s*:\s*\{?\s*(?:"value"\s*:\s*)?([\d.]+)/)?.[1])
    ?? reaisPorExtenso(html.match(/aria-label="Antes:\s*([^"]+)"/i)?.[1])
    ?? num(html.match(/"previous_price"\s*:\s*\{?\s*(?:"value"\s*:\s*)?([\d.]+)/)?.[1]);
  const precoOriginal = precoOriginalRaw && preco && precoOriginalRaw > preco ? precoOriginalRaw : null;
  const thumbnail = (typeof imagem === 'string' ? imagem : imagem?.url) || meta('og:image');

  const idMatch = (finalUrl + ' ' + html.slice(0, 50000)).match(/MLB-?(\d{6,})/);
  const id = idMatch ? `MLB${idMatch[1]}` : 'CUR' + crypto.createHash('md5').update(finalUrl).digest('hex').slice(0, 10);

  return {
    id,
    fonte: 'curadoria',
    termo: 'curadoria',
    titulo: titulo?.trim(),
    preco,
    precoOriginal,
    descontoPct: precoOriginal ? Math.round((1 - preco / precoOriginal) * 100) : 0,
    freteGratis: /frete gr[aá]tis|"free_shipping"\s*:\s*true/i.test(html),
    condicao: 'new',
    permalink: finalUrl.split('#')[0],
    thumbnail,
    vendidos: null,
  };
}

/** "54 reais com 99 centavos" -> 54.99 */
function reaisPorExtenso(txt) {
  const m = txt?.match(/([\d.]+)\s*reais(?:\s*com\s*(\d+)\s*centavos)?/i);
  return m ? Number(m[1].replace(/\./g, '')) + (m[2] ? Number(m[2]) / 100 : 0) : null;
}

function num(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(String(v).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function decode(s) {
  return s?.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
