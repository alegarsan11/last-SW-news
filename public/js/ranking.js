// Búsqueda por palabras clave y ranking de "Lo mejor de la semana".

export const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

/** Todas las palabras de la búsqueda deben aparecer (admite "frases entre comillas"). */
export function matchesQuery(item, query, sourceName) {
  const terms = [...norm(query).matchAll(/"([^"]+)"|(\S+)/g)].map((m) => m[1] || m[2]);
  if (!terms.length) return true;
  const hay = norm(`${item.title} ${item.summary} ${item.authors || ''} ${sourceName} ${item.aiSummary || ''}`);
  return terms.every((t) => hay.includes(t));
}

// Coincidencia de palabra completa (con plural simple) para evitar falsos positivos tipo "rag" en "storage".
function wordRegex(words) {
  return words.map((w) => new RegExp(`(^|[^a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(s|es)?(?=$|[^a-z0-9])`));
}

/** Puntúa un elemento según las palabras clave de interés. Devuelve {score, matched}. */
export function interestScore(item, keywords) {
  const title = norm(item.title);
  const body = norm(`${item.summary} ${item.aiSummary || ''}`);
  let score = 0;
  const matched = [];
  for (const kw of keywords) {
    const k = norm(kw).trim();
    if (!k) continue;
    const words = k.split(/\s+/).map((w) => w.replace(/s$/, ''));
    const phrase = wordRegex([k.replace(/s$/, '')])[0];
    const each = wordRegex(words);
    let s = 0;
    if (phrase.test(title)) s = 6;
    else if (phrase.test(body)) s = 3;
    else if (words.length > 1 && each.every((r) => r.test(title))) s = 3;
    else if (words.length > 1 && each.every((r) => r.test(`${title} ${body}`))) s = 1.5;
    if (s) {
      score += s;
      matched.push(kw);
    }
  }
  return { score, matched };
}

const WEEK = 7 * 86400000;

/** 10–15 elementos más relevantes de los últimos 7 días. */
export function bestOfWeek(items, keywords, limit = 15) {
  const now = Date.now();
  return items
    .filter((it) => now - new Date(it.date) < WEEK)
    .map((it) => {
      const { score, matched } = interestScore(it, keywords);
      if (!score) return null;
      const ageDays = (now - new Date(it.date)) / 86400000;
      const popularity = it.upvotes ? Math.min(4, Math.log2(1 + it.upvotes) / 2) : 0;
      const multiSource = (it.sources?.length || 1) > 1 ? 1 : 0;
      return { ...it, matched, rank: score + popularity + multiSource + (7 - ageDays) * 0.15 };
    })
    .filter(Boolean)
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit);
}
