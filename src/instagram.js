// Publicação no Instagram via Content Publishing API (conta Profissional).
// Fluxo: cria container com image_url pública -> espera FINISHED -> media_publish.
import { sleep, readJSON, writeJSON, saveSecretForCI } from './store.js';

// Host da API conforme o tipo de token:
//  - token do login do Instagram (começa com "IG")      -> graph.instagram.com
//  - token de usuário do sistema / login unificado / FB -> graph.facebook.com
export function apiHost() {
  if (process.env.IG_API_HOST) return process.env.IG_API_HOST;
  return (process.env.IG_ACCESS_TOKEN || '').startsWith('IG') ? 'graph.instagram.com' : 'graph.facebook.com';
}
const base = () => `https://${apiHost()}/${process.env.IG_API_VERSION || 'v25.0'}`;

async function call(method, path, params = {}) {
  const url = new URL(base() + path);
  const body = new URLSearchParams({ ...params, access_token: process.env.IG_ACCESS_TOKEN });
  let res;
  if (method === 'GET') {
    url.search = body;
    res = await fetch(url);
  } else {
    res = await fetch(url, { method, body });
  }
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`Instagram ${res.status}: ${json.error?.message || JSON.stringify(json)}`);
  return json;
}

export async function publishImage(imageUrl, caption) {
  const ig = process.env.IG_USER_ID;
  if (!ig || !process.env.IG_ACCESS_TOKEN) throw new Error('Configure IG_USER_ID e IG_ACCESS_TOKEN no .env');

  const { id: containerId } = await call('POST', `/${ig}/media`, { image_url: imageUrl, caption });

  for (let i = 0; i < 20; i++) {
    const { status_code } = await call('GET', `/${containerId}`, { fields: 'status_code' });
    if (status_code === 'FINISHED') break;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Error(`Container ${status_code}`);
    await sleep(3000);
  }

  const { id: mediaId } = await call('POST', `/${ig}/media_publish`, { creation_id: containerId });
  const { permalink } = await call('GET', `/${mediaId}`, { fields: 'permalink' }).catch(() => ({}));
  return { mediaId, permalink };
}

/**
 * Renova o token de longa duração (vale ~60 dias) a cada 7 dias.
 * Só existe para login do Instagram (graph.instagram.com).
 */
export async function maybeRefreshToken() {
  if (apiHost() !== 'graph.instagram.com') return; // token de usuário do sistema não expira
  const estado = readJSON('ig-token.json', {});
  if (estado.renovadoEm && Date.now() - Date.parse(estado.renovadoEm) < 7 * 864e5) return;

  const url = new URL('https://graph.instagram.com/refresh_access_token');
  url.search = new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: process.env.IG_ACCESS_TOKEN });
  const res = await fetch(url);
  const json = await res.json();
  if (!res.ok || !json.access_token) {
    console.warn('⚠️  Não renovei o token do Instagram:', json.error?.message || res.status);
    return;
  }
  process.env.IG_ACCESS_TOKEN = json.access_token;
  saveSecretForCI('ig-token', json.access_token);
  writeJSON('ig-token.json', { renovadoEm: new Date().toISOString(), expiraEmDias: Math.round(json.expires_in / 86400) });
  console.log('🔑 Token do Instagram renovado');
}

export async function accountInfo() {
  return call('GET', `/${process.env.IG_USER_ID}`, { fields: 'username' });
}

export async function publishingQuota() {
  const r = await call('GET', `/${process.env.IG_USER_ID}/content_publishing_limit`, { fields: 'quota_usage,config' });
  return r.data?.[0];
}
