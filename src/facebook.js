// Publicação na Página do Facebook (opcional).
// Precisa de FB_ACCESS_TOKEN: token de "usuário do sistema" do portfólio empresarial,
// com acesso à Página e às permissões pages_manage_posts, pages_read_engagement e pages_show_list.
// FB_PAGE_ID é opcional: sem ele, usa a primeira Página que o token gerencia.
const API = () => `https://graph.facebook.com/${process.env.IG_API_VERSION || 'v25.0'}`;

export const facebookEnabled = () => !!process.env.FB_ACCESS_TOKEN;

async function call(method, path, params) {
  const url = new URL(API() + path);
  const body = new URLSearchParams(params);
  const res = method === 'GET'
    ? await fetch((url.search = body, url))
    : await fetch(url, { method, body });
  const json = await res.json();
  if (!res.ok || json.error) throw new Error(`Facebook ${res.status}: ${json.error?.message || JSON.stringify(json)}`);
  return json;
}

let pagina = null;
/** Descobre a Página e o token dela a partir do token do usuário do sistema. */
export async function getPage() {
  if (pagina) return pagina;
  const { data = [] } = await call('GET', '/me/accounts', {
    fields: 'id,name,access_token', limit: '100', access_token: process.env.FB_ACCESS_TOKEN,
  });
  const alvo = process.env.FB_PAGE_ID
    ? data.find((p) => p.id === process.env.FB_PAGE_ID)
    : data[0];
  if (!alvo) {
    throw new Error(data.length
      ? `Página ${process.env.FB_PAGE_ID} não encontrada. Páginas disponíveis: ${data.map((p) => `${p.name} (${p.id})`).join(', ')}`
      : 'O token não tem acesso a nenhuma Página. Atribua a Página ao usuário do sistema e gere o token de novo.');
  }
  pagina = alvo;
  return pagina;
}

/** No Facebook o link na legenda é clicável: troca o "link na bio" pelo link de afiliado. */
export function facebookCaption(legenda, link) {
  if (!link) return legenda;
  const linha = `👉 Compre aqui: ${link}`;
  return /link na bio/i.test(legenda)
    ? legenda.replace(/^.*link na bio.*$/gim, linha)
    : `${legenda}\n\n${linha}`;
}

/** Publica um Reel na Página: inicia sessão -> envia o vídeo para rupload -> finaliza como PUBLISHED. */
export async function publishReel(mp4Path, legenda, link) {
  const fs = await import('node:fs');
  const page = await getPage();
  const { video_id: videoId, upload_url: uploadUrl } = await call('POST', `/${page.id}/video_reels`, {
    upload_phase: 'start', access_token: page.access_token,
  });
  const video = fs.readFileSync(mp4Path);
  const up = await fetch(uploadUrl, {
    method: 'POST',
    headers: { Authorization: `OAuth ${page.access_token}`, offset: '0', file_size: String(video.length) },
    body: video,
  });
  const upJson = await up.json().catch(() => ({}));
  if (!up.ok || upJson.success === false) throw new Error(`Upload do Reel ${up.status}: ${JSON.stringify(upJson)}`);

  await call('POST', `/${page.id}/video_reels`, {
    upload_phase: 'finish', video_id: videoId, video_state: 'PUBLISHED',
    description: facebookCaption(legenda, link), access_token: page.access_token,
  });
  return { postId: videoId, permalink: `https://www.facebook.com/reel/${videoId}`, pagina: page.name };
}

export async function publishPhoto(imageUrl, legenda, link) {
  const page = await getPage();
  const { post_id, id } = await call('POST', `/${page.id}/photos`, {
    url: imageUrl,
    caption: facebookCaption(legenda, link),
    published: 'true',
    access_token: page.access_token,
  });
  const postId = post_id || id;
  return { postId, permalink: postId ? `https://www.facebook.com/${postId}` : null, pagina: page.name };
}
