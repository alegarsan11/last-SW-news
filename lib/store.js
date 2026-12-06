// Almacén clave-valor opcional:
//  - Upstash Redis (REST) si hay UPSTASH_REDIS_REST_URL/TOKEN (o KV_REST_API_URL/TOKEN de la integración de Vercel).
//  - Un fichero JSON local si hay LOCAL_STORE_FILE (lo usa el servidor de desarrollo).
//  - null si no hay nada configurado: la app funciona igual, solo sin sincronización entre dispositivos.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

function upstash(url, token) {
  const cmd = async (...args) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
    });
    const data = await res.json();
    if (!res.ok || data.error) throw new Error(data.error || `Upstash HTTP ${res.status}`);
    return data.result;
  };
  return {
    async get(key) {
      const v = await cmd('GET', key);
      return v == null ? null : JSON.parse(v);
    },
    async mget(keys) {
      if (!keys.length) return [];
      return (await cmd('MGET', ...keys)).map((v) => (v == null ? null : JSON.parse(v)));
    },
    async set(key, value, ttlSeconds) {
      const args = ['SET', key, JSON.stringify(value)];
      if (ttlSeconds) args.push('EX', String(ttlSeconds));
      await cmd(...args);
    },
  };
}

function fileStore(path) {
  let cache = null;
  const load = async () => (cache ??= JSON.parse(await readFile(path, 'utf8').catch(() => '{}')));
  const save = async () => {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(cache));
  };
  return {
    async get(key) {
      return (await load())[key] ?? null;
    },
    async mget(keys) {
      const data = await load();
      return keys.map((k) => data[k] ?? null);
    },
    async set(key, value) {
      (await load())[key] = value;
      await save();
    },
  };
}

let store;
export function getStore() {
  if (store !== undefined) return store;
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
  if (url && token) store = upstash(url, token);
  else if (process.env.LOCAL_STORE_FILE) store = fileStore(process.env.LOCAL_STORE_FILE);
  else store = null;
  return store;
}
