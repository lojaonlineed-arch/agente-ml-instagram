import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = path.join(ROOT, 'data');
export const OUT = path.join(ROOT, 'out');

export function readJSON(file, fallback) {
  const p = path.isAbsolute(file) ? file : path.join(DATA, file);
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

export function writeJSON(file, value) {
  const p = path.isAbsolute(file) ? file : path.join(DATA, file);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(value, null, 2));
}

/** Grava um token renovado em .tokens/ (fora do git) para o workflow atualizar o Secret. */
export function saveSecretForCI(name, value) {
  const dir = path.join(ROOT, '.tokens');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), value);
}

/** Carrega o .env se o pacote dotenv existir (no GitHub Actions usamos Secrets). */
export async function loadEnv() {
  try { await import('dotenv/config'); } catch { /* sem dotenv: variáveis já vêm do ambiente */ }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
