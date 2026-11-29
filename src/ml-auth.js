// Autorização única do Mercado Livre.
// 1) Rode sem código (localmente `npm run auth:ml` ou no GitHub o modo auth_ml) e abra o link exibido.
// 2) Autorize e copie o valor de ?code=... da URL para onde você foi redirecionado.
// 3) Rode de novo passando o código (o code vale poucos minutos).
import { loadEnv } from './store.js';
await loadEnv();
const { exchangeCode } = await import('./ml.js');

const code = (process.argv[2] || '').trim();
if (!code) {
  const url = new URL('https://auth.mercadolivre.com.br/authorization');
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: process.env.ML_CLIENT_ID,
    redirect_uri: process.env.ML_REDIRECT_URI,
  });
  console.log('Abra e autorize:\n' + url + '\n\nDepois rode de novo informando o code.');
} else {
  await exchangeCode(code);
  console.log('✅ Mercado Livre autorizado');
}
