// "Cérebro" do agente: escolhe os melhores produtos e escreve as legendas.
// Usa a API do Claude; sem chave, cai num modo por regras.

const fmt = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export async function choosePosts(candidatos, cfg, n) {
  if (!process.env.ANTHROPIC_API_KEY) return fallback(candidatos, cfg, n);

  const lista = candidatos.map(({ id, titulo, preco, precoOriginal, descontoPct, freteGratis, vendidos, termo }) =>
    ({ id, titulo, preco, precoOriginal, descontoPct, freteGratis, vendidos, termo }));

  const prompt = `Você é o social media de um perfil de Instagram de ${cfg.nicho} (${cfg.perfilInstagram}).
Abaixo há produtos do Mercado Livre em JSON. Escolha os ${n} melhores para postar hoje (se ${n} for igual ao total, use todos),
priorizando desconto real, apelo visual, utilidade e variedade (evite dois produtos quase iguais).

Para cada escolhido, escreva:
- "headline": até 6 palavras, chamativa, para ir NA IMAGEM (sem emoji)
- "legenda": legenda em português do Brasil, 3 a 6 linhas curtas, com emojis moderados,
  destaque o preço, diga que o link está na bio (links na legenda não são clicáveis),
  e termine com 5 a 8 hashtags relevantes. Não invente características que não estão no título.
  Deixe claro que é publicidade/afiliado (ex.: "#publi").

Responda SOMENTE com JSON válido no formato:
{"posts":[{"id":"MLB...","headline":"...","legenda":"..."}]}

Produtos:
${JSON.stringify(lista)}`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': process.env.ANTHROPIC_API_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
      max_tokens: 2000,
      messages: [{ role: 'user', content: prompt }],
    }),
  });
  const json = await res.json();
  if (!res.ok) {
    console.warn('⚠️  IA indisponível, usando modo por regras:', json.error?.message || res.status);
    return fallback(candidatos, cfg, n);
  }
  const text = json.content.map((c) => c.text || '').join('');
  const parsed = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
  const porId = new Map(candidatos.map((c) => [c.id, c]));
  return parsed.posts
    .filter((p) => porId.has(p.id))
    .slice(0, n)
    .map((p) => ({ ...porId.get(p.id), headline: p.headline, legenda: withFixedTags(p.legenda, cfg) }));
}

function withFixedTags(legenda, cfg) {
  const faltando = cfg.hashtagsFixas.filter((h) => !legenda.toLowerCase().includes(h.toLowerCase()));
  return faltando.length ? `${legenda}\n${faltando.join(' ')}` : legenda;
}

function fallback(candidatos, cfg, n) {
  const score = (c) => c.descontoPct * 2 + (c.freteGratis ? 10 : 0) + Math.min(c.vendidos || 0, 500) / 50;
  const vistos = new Set();
  return [...candidatos]
    .sort((a, b) => score(b) - score(a))
    .filter((c) => c.fonte === 'curadoria' || (!vistos.has(c.termo) && vistos.add(c.termo))) // 1 por termo, para variar
    .slice(0, n)
    .map((c) => ({
      ...c,
      headline: c.descontoPct ? `${c.descontoPct}% OFF hoje` : 'Achadinho do dia',
      legenda: [
        `🔥 ${c.titulo}`,
        c.precoOriginal ? `De ${fmt(c.precoOriginal)} por ${fmt(c.preco)} 😱` : `Por apenas ${fmt(c.preco)}`,
        c.freteGratis ? '🚚 Frete grátis' : null,
        `👉 Link na bio ${cfg.perfilInstagram}`,
        '',
        cfg.hashtagsFixas.join(' '),
      ].filter((l) => l !== null).join('\n'),
    }));
}
