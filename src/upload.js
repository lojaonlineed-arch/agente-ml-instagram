// Hospeda a imagem numa URL pública (o Instagram baixa a imagem a partir dela).
// Padrão: o próprio repositório do GitHub (docs/img/ + raw.githubusercontent.com). Sem conta extra.
// Opcional: Cloudinary, se as variáveis CLOUDINARY_* estiverem configuradas.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, sleep } from './store.js';

export function hostingMode() {
  if (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET) return 'cloudinary';
  if (process.env.GITHUB_REPOSITORY) return 'github';
  return null;
}

export async function uploadImage(buffer, publicId) {
  const mode = hostingMode();
  if (mode === 'cloudinary') return uploadCloudinary(buffer, publicId);
  if (mode === 'github') return uploadGitHub(buffer, publicId);
  throw new Error('Sem hospedagem de imagem: rode no GitHub Actions ou configure CLOUDINARY_* no .env');
}

async function uploadGitHub(buffer, publicId) {
  const rel = `docs/img/${publicId}.jpg`;
  fs.mkdirSync(path.join(ROOT, 'docs', 'img'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, rel), buffer);

  const git = (...a) => execFileSync('git', a, { cwd: ROOT, stdio: 'pipe' }).toString().trim();
  git('add', rel);
  git('commit', '-m', `agente: imagem ${publicId} [skip ci]`);
  git('push');
  const sha = git('rev-parse', 'HEAD');

  // URL fixada no commit: disponível na hora e nunca muda.
  const url = `https://raw.githubusercontent.com/${process.env.GITHUB_REPOSITORY}/${sha}/${rel}`;
  for (let i = 0; i < 20; i++) {
    const res = await fetch(url, { method: 'HEAD' }).catch(() => null);
    if (res?.ok) return url;
    await sleep(3000);
  }
  throw new Error(`Imagem não ficou acessível em ${url}. O repositório precisa ser público.`);
}

async function uploadCloudinary(buffer, publicId) {
  const { CLOUDINARY_CLOUD_NAME: cloud, CLOUDINARY_API_KEY: key, CLOUDINARY_API_SECRET: secret } = process.env;
  const params = { folder: 'agente-ml', public_id: publicId, timestamp: Math.floor(Date.now() / 1000) };
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join('&');
  const signature = crypto.createHash('sha1').update(toSign + secret).digest('hex');

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: 'image/jpeg' }), `${publicId}.jpg`);
  for (const [k, v] of Object.entries(params)) form.append(k, String(v));
  form.append('api_key', key);
  form.append('signature', signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: 'POST', body: form });
  const json = await res.json();
  if (!res.ok) throw new Error(`Cloudinary ${res.status}: ${json.error?.message}`);
  return json.secure_url;
}
