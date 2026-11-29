// Descobre seus parâmetros de afiliado (matt_word e matt_tool) a partir de UM link gerado no portal.
// Uso: npm run afiliado -- https://mercadolivre.com/sec/xxxxx
import { extractAffiliateIds } from './affiliate.js';

const link = (process.argv[2] || '').trim();
if (!link) {
  console.log('Uso: npm run afiliado -- <um link de afiliado gerado no portal>');
  process.exit(1);
}
const ids = await extractAffiliateIds(link);
if (!ids) {
  console.log('❌ Não achei os parâmetros de afiliado nesse link.\n' +
    'Abra o link no navegador, copie a URL completa da página do produto e rode de novo com ela.');
  process.exit(1);
}
console.log(`✅ Encontrado!\n\nCadastre este Secret no GitHub:\n  ML_AFFILIATE_PARAMS = ${ids}`);
