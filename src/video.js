// Vídeo vertical (1080x1920, ~7s) para TikTok/Reels, a partir da arte do post.
// Usa ffmpeg (já vem instalado nos servidores do GitHub Actions).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import sharp from 'sharp';

const W = 1080, H = 1920;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));

/** Quadro vertical: arte do post no meio, faixas com chamada e código do produto. */
export async function renderVerticalFrame(postJpg, item, cfg = {}) {
  const corEscura = '#2D3277';
  const svg = `
  <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    <!-- mesmas cores do topo e da base da arte do post, para não aparecer emenda -->
    <rect width="100%" height="335" fill="#FFE600"/>
    <rect y="335" width="100%" height="${H - 335}" fill="#FFF4A3"/>
    <text x="540" y="200" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="72" font-weight="800" fill="${corEscura}">OFERTA DO DIA</text>
    <text x="540" y="1760" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="44" font-weight="700" fill="#222">Compre pelo link da bio</text>
    <text x="540" y="1835" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="60" font-weight="800" fill="${corEscura}">LINK NA BIO</text>
    ${cfg.perfilTiktok ? `<text x="540" y="275" text-anchor="middle" font-family="DejaVu Sans, Arial" font-size="38" fill="#444">${esc(cfg.perfilTiktok)} • link na bio</text>` : ''}
  </svg>`;
  return sharp(Buffer.from(svg))
    .composite([{ input: postJpg, top: 330, left: 0 }])
    .jpeg({ quality: 92 })
    .toBuffer();
}

/** Gera o MP4 com um zoom lento (efeito "Ken Burns"). Devolve o caminho do arquivo. */
export function renderVideo(frameJpg, outFile, seconds = 7) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'video-'));
  const frame = path.join(tmp, 'frame.jpg');
  fs.writeFileSync(frame, frameJpg);
  const fps = 30, frames = seconds * fps;
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error',
    '-loop', '1', '-i', frame,
    '-vf', `scale=${W * 2}:${H * 2},zoompan=z='min(zoom+0.0006,1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${fps},format=yuv420p`,
    '-frames:v', String(frames),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
    '-movflags', '+faststart',
    outFile,
  ], { stdio: 'pipe' });
  fs.rmSync(tmp, { recursive: true, force: true });
  return outFile;
}

/** Legenda para o TikTok: links não são clicáveis lá, então direciona para o link da bio. */
export function tiktokCaption(legenda, id) {
  // o "link na bio @perfil-do-instagram" não faz sentido no TikTok
  const linhas = legenda.split('\n').filter((l) => !/link na bio/i.test(l));
  const iHashtags = linhas.findIndex((l) => l.trim().startsWith('#'));
  // Só o link de afiliado garante a comissão: o código público do anúncio (MLB...) não identifica você.
  const extra = '👉 Link na bio para comprar com desconto';
  if (iHashtags === -1) return `${legenda}\n${extra}`;
  linhas.splice(iHashtags, 0, extra);
  return linhas.join('\n');
}
