// Descarga y normalización de fuentes: arXiv (API Atom), Hugging Face Daily Papers (JSON) y RSS/Atom genéricos.
import { XMLParser } from 'fast-xml-parser';
import { ARXIV_QUERIES, DEFAULT_SOURCES, REFRESH_SECONDS } from './sources.js';
import { classify } from '../public/shared/topics.js';
import { dedupe, normalizeArxivId } from '../public/shared/dedupe.js';

const UA = 'RadarSWNews/1.0 (personal feed reader)';
const MAX_BYTES = 6 * 1024 * 1024;
const SUMMARY_CHARS = 800;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
  htmlEntities: true,
  isArray: (name) => ['entry', 'item', 'author', 'category', 'link'].includes(name),
});

// ---------- utilidades ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function fetchText(url, { timeout = 25000 } = {}) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, application/json;q=0.9, */*;q=0.5' },
    signal: AbortSignal.timeout(timeout),
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > MAX_BYTES) throw new Error('Respuesta demasiado grande');
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error('Respuesta demasiado grande');
  return text;
}

const txt = (v) => {
  if (v == null) return '';
  if (Array.isArray(v)) return txt(v[0]);
  if (typeof v === 'object') return txt(v['#text'] ?? '');
  return String(v);
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function stripHtml(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#?\w+);/g, (m, e) => {
      if (ENTITIES[e]) return ENTITIES[e];
      if (e[0] === '#') {
        const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return m;
    })
    .replace(/\s+/g, ' ')
    .trim();
}

const clip = (s, n = SUMMARY_CHARS) => (s.length > n ? s.slice(0, n).replace(/\s+\S*$/, '') + '…' : s);
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const isoDate = (d) => {
  const t = new Date(d);
  return Number.isNaN(t.getTime()) ? null : t.toISOString();
};

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

// ---------- arXiv ----------

function parseArxiv(xml) {
  const feed = parser.parse(xml).feed || {};
  return (feed.entry || []).map((e) => {
    const arxivId = normalizeArxivId(txt(e.id));
    const categories = (e.category || []).map((c) => c['@_term']).filter(Boolean);
    const title = clean(txt(e.title));
    const summary = clip(clean(txt(e.summary)));
    const authors = (e.author || []).map((a) => txt(a.name));
    return {
      id: `arxiv:${arxivId}`,
      arxivId,
      source: 'arxiv',
      title,
      link: `https://arxiv.org/abs/${arxivId}`,
      pdf: `https://arxiv.org/pdf/${arxivId}`,
      date: isoDate(txt(e.published)) || new Date().toISOString(),
      authors: authors.slice(0, 4).join(', ') + (authors.length > 4 ? ' et al.' : ''),
      summary,
      categories,
      topics: classify({ title, summary }, { categories, isPaper: true }),
    };
  });
}

export async function fetchArxiv() {
  const all = [];
  for (const [i, q] of ARXIV_QUERIES.entries()) {
    if (i > 0) await sleep(3000); // cortesía con la API de arXiv
    const query = q.cats.map((c) => `cat:${c}`).join(' OR ');
    const url = `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(query)}&sortBy=submittedDate&sortOrder=descending&max_results=${q.max}`;
    all.push(...parseArxiv(await fetchText(url, { timeout: 40000 })));
  }
  return all;
}

// ---------- Hugging Face Daily Papers ----------

export async function fetchHF(days = 7) {
  const dates = [...Array(days)].map((_, i) => new Date(Date.now() - i * 86400000).toISOString().slice(0, 10));
  const results = await Promise.allSettled(
    dates.map((d) => fetchText(`https://huggingface.co/api/daily_papers?date=${d}&limit=100`).then(JSON.parse)),
  );
  const ok = results.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
  if (!ok.length && results.every((r) => r.status === 'rejected')) throw results[0].reason;
  return ok.map((p) => {
    const paper = p.paper || {};
    const arxivId = normalizeArxivId(paper.id);
    const title = clean(p.title || paper.title);
    const summary = clip(clean(paper.summary || p.summary));
    const authors = (paper.authors || []).map((a) => a.name);
    return {
      id: arxivId ? `arxiv:${arxivId}` : `hf:${hash(title)}`,
      arxivId,
      source: 'hf',
      title,
      link: arxivId ? `https://huggingface.co/papers/${arxivId}` : 'https://huggingface.co/papers',
      pdf: arxivId ? `https://arxiv.org/pdf/${arxivId}` : undefined,
      date: isoDate(p.publishedAt || paper.submittedOnDailyAt) || new Date().toISOString(),
      authors: authors.slice(0, 4).join(', ') + (authors.length > 4 ? ' et al.' : ''),
      summary,
      upvotes: paper.upvotes || 0,
      topics: classify({ title, summary }, { baseTopics: ['ai'], isPaper: true }),
    };
  });
}

// ---------- RSS / Atom ----------

export function parseFeed(xml, source, limit = 40) {
  const doc = parser.parse(xml);
  const isAtom = !!doc.feed;
  const entries = isAtom ? doc.feed.entry || [] : doc.rss?.channel?.item || doc['rdf:RDF']?.item || [];
  return entries.slice(0, limit).map((e) => {
    let link;
    if (isAtom) {
      const links = e.link || [];
      const alt = links.find((l) => !l['@_rel'] || l['@_rel'] === 'alternate') || links[0];
      link = alt?.['@_href'];
    } else {
      link = txt(e.link?.[0]?.['@_href'] ? e.link[0]['@_href'] : e.link) || txt(e.guid);
    }
    const title = clean(stripHtml(txt(e.title)));
    const rawSummary = txt(e.description) || txt(e.summary) || txt(e['content:encoded']) || txt(e.content);
    const summary = clip(stripHtml(rawSummary), 700);
    const date = isoDate(txt(e.pubDate) || txt(e.published) || txt(e.updated) || txt(e['dc:date']));
    const creator = txt(e['dc:creator']) || txt(e.author?.[0]?.name) || '';
    return {
      id: `rss:${hash(link || title)}`,
      source: source.id,
      title,
      link,
      date: date || new Date().toISOString(),
      authors: clean(creator),
      summary,
      topics: withFallback(classify({ title, summary }, { baseTopics: source.topics || [] }), source),
    };
  }).filter((i) => i.title && i.link);
}

const withFallback = (topics, source) => (topics.length ? topics : source.fallback || ['swe']);

export async function fetchRss(source) {
  return parseFeed(await fetchText(source.url), source);
}

// ---------- feed unificado ----------

async function runSource(source) {
  const started = Date.now();
  try {
    const items =
      source.kind === 'arxiv' ? await fetchArxiv() : source.kind === 'hf' ? await fetchHF() : await fetchRss(source);
    return { items, status: { ok: true, count: items.length, ms: Date.now() - started } };
  } catch (err) {
    return { items: [], status: { ok: false, error: String(err?.message || err), ms: Date.now() - started } };
  }
}

export async function buildFeed() {
  const runs = await Promise.all(DEFAULT_SOURCES.map(runSource));
  const items = dedupe(runs.flatMap((r) => r.items)).map(({ categories, ...rest }) => rest);
  return {
    updatedAt: new Date().toISOString(),
    sources: DEFAULT_SOURCES.map((s, i) => ({ id: s.id, name: s.name, home: s.home || s.url, ...runs[i].status })),
    items,
  };
}

// Caché en memoria (útil en local y mientras la función sigue "caliente"). En Vercel la caché principal es el CDN.
let memo = null;
let inflight = null;
export async function getFeed() {
  if (memo && Date.now() - memo.at < REFRESH_SECONDS * 1000) return memo.feed;
  inflight ??= buildFeed()
    .then((feed) => {
      memo = { at: Date.now(), feed };
      return feed;
    })
    .finally(() => (inflight = null));
  return inflight;
}
