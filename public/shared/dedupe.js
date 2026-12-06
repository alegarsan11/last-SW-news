// Deduplicación de elementos (mismo paper en arXiv y en HF, mismo post en varias fuentes).
// Módulo compartido entre el servidor y el navegador.

export function normalizeArxivId(id) {
  if (!id) return null;
  const m = String(id).match(/(\d{4}\.\d{4,5})(v\d+)?/) || String(id).match(/([a-z-]+(\.[A-Z]{2})?\/\d{7})/i);
  return m ? m[1] : null;
}

export function canonicalUrl(url) {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) {
      if (/^(utm_|ref$|source$|fbclid|gclid)/.test(k)) u.searchParams.delete(k);
    }
    return (u.host.replace(/^www\./, '') + u.pathname.replace(/\/+$/, '') + u.search).toLowerCase();
  } catch {
    return String(url || '').toLowerCase();
  }
}

export function normalizeTitle(t) {
  return String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function keysOf(item) {
  const keys = [];
  if (item.arxivId) keys.push(`ax:${item.arxivId}`);
  if (item.link) keys.push(`u:${canonicalUrl(item.link)}`);
  const nt = normalizeTitle(item.title);
  if (nt.length > 20) keys.push(`t:${nt}`);
  return keys;
}

function mergeTwo(a, b) {
  // Preferimos la versión de arXiv como base (tiene PDF y abstract completo).
  const [base, other] = a.source === 'arxiv' || b.source !== 'arxiv' ? [a, b] : [b, a];
  const later = new Date(other.date) > new Date(base.date) ? other.date : base.date;
  return {
    ...other,
    ...base,
    date: later,
    sources: [...new Set([...(base.sources || [base.source]), ...(other.sources || [other.source])])],
    topics: [...new Set([...(base.topics || []), ...(other.topics || [])])],
    upvotes: Math.max(base.upvotes || 0, other.upvotes || 0) || undefined,
    pdf: base.pdf || other.pdf,
    summary: (base.summary || '').length >= (other.summary || '').length ? base.summary : other.summary,
  };
}

/** Fusiona una lista de elementos eliminando duplicados. Devuelve ordenado por fecha desc. */
export function dedupe(items) {
  const byKey = new Map();
  const result = [];
  for (const item of items) {
    const keys = keysOf(item);
    const hit = keys.map((k) => byKey.get(k)).find((x) => x !== undefined);
    if (hit === undefined) {
      const idx = result.push({ ...item, sources: item.sources || [item.source] }) - 1;
      keys.forEach((k) => byKey.set(k, idx));
    } else {
      result[hit] = mergeTwo(result[hit], item);
      keysOf(result[hit]).concat(keys).forEach((k) => byKey.set(k, hit));
    }
  }
  return result.sort((a, b) => new Date(b.date) - new Date(a.date));
}
