// Gera a arte do post (1080x1350, formato retrato do feed) com sharp + SVG.
import fs from 'node:fs';
import sharp from 'sharp';

const W = 1080, H = 1350;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const brl = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function wrap(text, maxChars, maxLines) {
  const words = text.split(/\s+/);
  const lines = [''];
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if ((cur + ' ' + w).trim().length <= maxChars) lines[lines.length - 1] = (cur + ' ' + w).trim();
    else if (lines.length < maxLines) lines.push(w);
    else { lines[lines.length - 1] = cur.replace(/.{0,1}$/, '…'); break; }
  }
  return lines;
}

async function loadImage(src) {
  if (/^https?:/.test(src)) {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`Falha ao baixar imagem ${res.status}: ${src}`);
    return Buffer.from(await res.arrayBuffer());
  }
  return fs.readFileSync(src);
}

export async function renderPost(item, pictureSrc, theme = {}) {
  const cor = theme.cor || '#FFE600';      // amarelo ML
  const corEscura = theme.corEscura || '#2D3277';

  const foto = await sharp(await loadImage(pictureSrc))
    .resize(860, 720, { fit: 'contain', background: '#ffffff' })
    .flatten({ background: '#ffffff' })
    .png().toBuffer();

  const titulo = wrap(item.titulo, 34, 2);
  const headline = esc((item.headline || '').toUpperCase());
  const temDesconto = item.precoOriginal && item.descontoPct > 0;

  const svg = `
  <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="${cor}"/><stop offset="1" stop-color="#FFF4A3"/>
      </linearGradient>
      <filter id="sh" x="-10%" y="-10%" width="120%" height="120%">
        <feDropShadow dx="0" dy="10" stdDeviation="18" flood-opacity="0.18"/>
      </filter>
    </defs>
    <rect width="100%" height="100%" fill="url(#bg)"/>
    <text x="540" y="110" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif"
          font-size="64" font-weight="800" fill="${corEscura}">${headline}</text>
    <rect x="70" y="160" width="940" height="790" rx="40" fill="#fff" filter="url(#sh)"/>
  </svg>`;

  // camada de cima: fica sobre a foto
  const overlay = `
  <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${temDesconto ? `
    <g transform="translate(880 250)">
      <circle r="95" fill="#E3222E"/>
      <text y="5" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="58" font-weight="800" fill="#fff">-${item.descontoPct}%</text>
      <text y="52" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="26" font-weight="700" fill="#fff">OFF</text>
    </g>` : ''}
    ${titulo.map((l, i) => `<text x="540" y="${1020 + i * 50}" text-anchor="middle"
        font-family="DejaVu Sans, Arial" font-size="40" font-weight="600" fill="#222">${esc(l)}</text>`).join('')}
    ${temDesconto ? `<text x="540" y="1135" text-anchor="middle" font-family="DejaVu Sans, Arial"
        font-size="36" fill="#555" text-decoration="line-through">de ${esc(brl(item.precoOriginal))}</text>` : ''}
    <text x="540" y="1215" text-anchor="middle" font-family="DejaVu Sans, Arial"
          font-size="84" font-weight="800" fill="${corEscura}">${esc(brl(item.preco))}</text>
    <rect x="190" y="1250" width="700" height="70" rx="35" fill="${corEscura}"/>
    <text x="540" y="1297" text-anchor="middle" font-family="DejaVu Sans, Arial"
          font-size="32" font-weight="700" fill="#fff">${item.freteGratis ? 'FRETE GRÁTIS • ' : ''}LINK NA BIO</text>
  </svg>`;

  return sharp(Buffer.from(svg))
    .composite([{ input: foto, top: 195, left: 110 }, { input: Buffer.from(overlay), top: 0, left: 0 }])
    .jpeg({ quality: 90 }) // Instagram aceita apenas JPEG via API
    .toBuffer();
}
