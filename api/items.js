// GET /api/items -> feed unificado (arXiv + HF + RSS por defecto), cacheado en el CDN.
import { getFeed } from '../lib/feeds.js';
import { REFRESH_SECONDS } from '../lib/sources.js';
import { json } from '../lib/http.js';

export async function GET() {
  const feed = await getFeed();
  return json(feed, 200, {
    // El CDN de Vercel sirve la copia cacheada y la renueva en segundo plano cada REFRESH_SECONDS.
    'Cache-Control': `public, max-age=300, s-maxage=${REFRESH_SECONDS}, stale-while-revalidate=86400`,
  });
}
