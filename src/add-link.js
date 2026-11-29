import { setAffiliateLink } from './affiliate.js';

const [id, url] = process.argv.slice(2).map((s) => (s || '').trim());
if (!id || !url) {
  console.log('Uso: npm run link -- MLB1234567890 https://mercadolivre.com/sec/xxxxx');
  process.exit(1);
}
setAffiliateLink(id.toUpperCase(), url);
console.log(`✅ Link salvo para ${id}. Ele será postado na próxima execução.`);
