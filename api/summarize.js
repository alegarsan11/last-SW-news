// POST /api/summarize {items:[{id,title,text}]} -> {summaries:{id:texto}}
import { json, checkAuth } from '../lib/http.js';
import { aiEnabled, summarizeBatch, Anthropic } from '../lib/summarize.js';
import { getStore } from '../lib/store.js';

const MAX_ITEMS = 10;
const TTL = 60 * 24 * 3600;

export async function POST(request) {
  const denied = checkAuth(request);
  if (denied) return denied;
  if (!aiEnabled()) return json({ error: 'Resúmenes IA no configurados (falta ANTHROPIC_API_KEY)' }, 501);

  const body = await request.json().catch(() => ({}));
  const items = (Array.isArray(body.items) ? body.items : [])
    .filter((i) => i && typeof i.id === 'string' && typeof i.title === 'string')
    .slice(0, MAX_ITEMS);
  if (!items.length) return json({ summaries: {} });

  const store = getStore();
  const summaries = {};
  if (store) {
    const cached = await store.mget(items.map((i) => `sum:${i.id}`)).catch(() => []);
    items.forEach((i, n) => cached[n] && (summaries[i.id] = cached[n]));
  }
  const missing = items.filter((i) => !summaries[i.id]);
  if (missing.length) {
    try {
      const fresh = await summarizeBatch(missing);
      Object.assign(summaries, fresh);
      if (store) await Promise.all(Object.entries(fresh).map(([id, s]) => store.set(`sum:${id}`, s, TTL))).catch(() => {});
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) return json({ error: 'Límite de peticiones de la API alcanzado', summaries }, 429);
      if (err instanceof Anthropic.AuthenticationError) return json({ error: 'ANTHROPIC_API_KEY no válida', summaries }, 502);
      if (err instanceof Anthropic.APIError) return json({ error: `Error de la API (${err.status})`, summaries }, 502);
      return json({ error: String(err.message || err), summaries }, 500);
    }
  }
  return json({ summaries });
}
