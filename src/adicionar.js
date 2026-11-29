// Adiciona links de afiliado à fila (data/produtos.txt).
// Uso: npm run adicionar -- https://meli.la/abc https://meli.la/def
import { addToQueue, readQueue } from './curadoria.js';

const n = addToQueue(process.argv.slice(2).join(' '));
console.log(`✅ ${n} link(s) adicionado(s). Fila atual: ${readQueue().length}.`);
