// "Cérebro" do agente: escolhe os melhores produtos e escreve as legendas.
// Usa a API do Claude; sem chave, cai num modo por regras.

const fmt = (v) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export async function choosePosts(candidatos, cfg, n) {
  if (!process.env.ANTHROPIC_API_KEY) return fallback(candidatos, cfg, n);

  const lista = candidatos.map(({ id, titulo, preco, precoOriginal, descontoPct, freteGratis, vendidos, termo }) =>
    ({ id, titulo, preco, precoOriginal, descontoPct, freteGratis, vendidos, termo }));

  const prompt = `Você é um social media especialista em vendas no Instagram, cuidando do perfil ${cfg.perfilInstagram},
um perfil de ${cfg.nicho}. Abaixo há produtos do Mercado Livre em JSON. Escolha os ${n} melhores para postar hoje
(se ${n} for igual ao total, use todos), priorizando desconto real, marca conhecida, apelo visual e variedade.

Para cada escolhido, escreva:
- "headline": até 5 palavras para ir NA IMAGEM, sem emoji, que desperte curiosidade ou destaque a economia
  (ex.: "O MAIS ELOGIADO DO ANO", "ECONOMIZE R$ 80 HOJE"). Nada de "achadinho do dia" genérico.
- "legenda": em português do Brasil, natural e persuasiva, com esta estrutura:
  1) GANCHO na 1ª linha (é o que aparece antes do "mais"): uma frase curta que prende, que fale de um desejo,
     dor ou situação real de quem compraria (ex.: "Sabe aquele perfume que todo mundo pergunta qual é? 👀").
  2) 2 ou 3 linhas curtas sobre por que vale a pena, usando SÓ informações que estão no título
     (marca, tamanho, tipo, uso). Nunca invente características, notas olfativas ou avaliações.
  3) Preço: se houver preço antigo, mostre "de R$ X por R$ Y" e quanto a pessoa economiza em reais.
  4) Urgência honesta: "preço de oferta pode mudar a qualquer momento".
  5) Chamada: "👉 Link na bio" (links na legenda não são clicáveis).
  6) Engajamento: peça para SALVAR o post ou MARCAR alguém que ia gostar.
  7) Linha final com 4 a 6 hashtags relevantes e específicas do produto (inclua #publi).
  Use emojis com moderação (3 a 6 no total). Máximo de ~10 linhas.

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

const GANCHOS = [
  'Olha o preço que eu achei hoje 👀',
  'Se você estava esperando a hora certa, é agora 🔥',
  'Achei esse preço e precisava te mostrar 😱',
  'Presente certeiro com preço de oferta 🎁',
  'Pra quem gosta de qualidade sem pagar caro ✨',
  'Corre que esse preço não dura muito ⏳',
];

function fallback(candidatos, cfg, n) {
  const score = (c) => c.descontoPct * 2 + (c.freteGratis ? 10 : 0) + Math.min(c.vendidos || 0, 500) / 50;
  const vistos = new Set();
  return [...candidatos]
    .sort((a, b) => score(b) - score(a))
    .filter((c) => c.fonte === 'curadoria' || (!vistos.has(c.termo) && vistos.add(c.termo))) // 1 por termo, para variar
    .slice(0, n)
    .map((c) => {
      const economia = c.precoOriginal ? c.precoOriginal - c.preco : 0;
      const gancho = GANCHOS[Math.abs([...c.id].reduce((a, ch) => a + ch.charCodeAt(0), 0)) % GANCHOS.length];
      return {
        ...c,
        headline: economia >= 10 ? `ECONOMIZE ${fmt(Math.floor(economia)).replace(',00', '')}` : c.descontoPct ? `${c.descontoPct}% OFF HOJE` : 'PREÇO DE OFERTA',
        legenda: [
          gancho,
          '',
          `🛍️ ${c.titulo}`,
          c.precoOriginal ? `De ${fmt(c.precoOriginal)} por ${fmt(c.preco)} (você economiza ${fmt(economia)})` : `Por apenas ${fmt(c.preco)}`,
          c.freteGratis ? '🚚 Frete grátis' : null,
          '⏳ Preço de oferta pode mudar a qualquer momento',
          '👉 Link na bio',
          '',
          '📌 Salva pra não perder e marca quem ia amar!',
          '',
          cfg.hashtagsFixas.join(' '),
        ].filter((l) => l !== null).join('\n'),
      };
    });
}
