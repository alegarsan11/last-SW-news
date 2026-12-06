// GET /api/rss?url=...&name=...&topics=a,b -> elementos de una fuente RSS/Atom añadida por el usuario.
import { fetchRss } from '../lib/feeds.js';
import { REFRESH_SECONDS } from '../lib/sources.js';
import { json } from '../lib/http.js';
import { TOPICS } from '../public/shared/topics.js';

// Evita que la función se use para acceder a redes internas.
const PRIVATE_HOST = /^(localhost|0\.0\.0\.0|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|\[?f[cd])/i;

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  let url;
  try {
    url = new URL(params.get('url') || '');
  } catch {
    return json({ error: 'URL no válida' }, 400);
  }
  if (!/^https?:$/.test(url.protocol) || PRIVATE_HOST.test(url.hostname)) return json({ error: 'URL no permitida' }, 400);

  const id = params.get('id') || `custom:${url.hostname}`;
  const topics = (params.get('topics') || '').split(',').filter((t) => t in TOPICS);
  try {
    const items = await fetchRss({ id, url: url.href, topics });
    return json({ items }, 200, {
      'Cache-Control': `public, max-age=300, s-maxage=${REFRESH_SECONDS}, stale-while-revalidate=86400`,
    });
  } catch (err) {
    return json({ error: `No se pudo leer la fuente: ${err.message}` }, 502, { 'Cache-Control': 'no-store' });
  }
}
