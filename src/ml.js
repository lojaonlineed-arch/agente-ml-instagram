// Mercado Livre: OAuth (refresh token) + busca de produtos.
// A API exige access token em todas as chamadas, inclusive na busca pública.
import { readJSON, writeJSON, saveSecretForCI } from './store.js';

const API = 'https://api.mercadolibre.com';
const TOKEN_FILE = 'ml-token.json';

export async function exchangeCode(code) {
  return saveToken(await oauth({
    grant_type: 'authorization_code',
    code,
    redirect_uri: process.env.ML_REDIRECT_URI,
  }));
}

async function oauth(params) {
  const body = new URLSearchParams({
    client_id: process.env.ML_CLIENT_ID,
    client_secret: process.env.ML_CLIENT_SECRET,
    ...params,
  });
  const res = await fetch(`${API}/oauth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body,
  });
  const json = await res.json();
  if (!res.ok) throw new Error(`ML OAuth ${res.status}: ${JSON.stringify(json)}`);
  return json;
}

function saveToken(t) {
  const token = { ...t, expires_at: Date.now() + (t.expires_in - 120) * 1000 };
  writeJSON(TOKEN_FILE, token); // o refresh_token muda a cada renovação: precisa salvar sempre
  // No GitHub Actions o arquivo some ao fim da execução: o workflow pega este
  // arquivo e grava o novo refresh token no Secret ML_REFRESH_TOKEN.
  if (t.refresh_token) saveSecretForCI('ml-refresh-token', t.refresh_token);
  return token;
}

async function getAccessToken() {
  let token = readJSON(TOKEN_FILE, null);
  if (!token && process.env.ML_REFRESH_TOKEN) {
    token = saveToken(await oauth({ grant_type: 'refresh_token', refresh_token: process.env.ML_REFRESH_TOKEN }));
  }
  if (!token) throw new Error('Sem token do Mercado Livre. Rode o modo auth_ml (ou npm run auth:ml)');
  if (Date.now() > token.expires_at) {
    token = saveToken(await oauth({ grant_type: 'refresh_token', refresh_token: token.refresh_token }));
  }
  return token.access_token;
}

async function api(pathname) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { Authorization: `Bearer ${await getAccessToken()}` },
  });
  const json = await res.json().catch(() => ({}));
  if (res.status === 403) {
    throw new Error(`ML 403 em ${pathname}: seu app não tem permissão para este recurso. ` +
      'Confira as permissões do app no DevCenter do Mercado Livre.');
  }
  if (!res.ok) throw new Error(`ML ${res.status} em ${pathname}: ${JSON.stringify(json)}`);
  return json;
}

/** Busca produtos e devolve um formato enxuto. */
export async function search(termo, { limit = 50 } = {}) {
  const q = new URLSearchParams({ q: termo, limit: String(limit) });
  const { results = [] } = await api(`/sites/MLB/search?${q}`);
  return results.map((r) => {
    const original = r.original_price || null;
    const desconto = original && original > r.price ? Math.round((1 - r.price / original) * 100) : 0;
    return {
      id: r.id,
      termo,
      titulo: r.title,
      preco: r.price,
      precoOriginal: original,
      descontoPct: desconto,
      moeda: r.currency_id,
      condicao: r.condition,
      freteGratis: !!r.shipping?.free_shipping,
      permalink: r.permalink,
      thumbnail: r.thumbnail,
      vendidos: r.sold_quantity ?? null,
    };
  });
}

/** Foto em alta resolução do anúncio (a thumbnail da busca é pequena). */
export async function bestPicture(item) {
  try {
    const full = await api(`/items/${item.id}`);
    return full.pictures?.[0]?.secure_url || full.pictures?.[0]?.url || item.thumbnail;
  } catch {
    // fallback: troca o sufixo da thumbnail pelo tamanho maior
    return item.thumbnail?.replace(/-[A-Z]\.(jpg|webp)$/i, '-O.$1');
  }
}
