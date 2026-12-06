// Fuentes por defecto. Las fuentes RSS adicionales se añaden desde los ajustes de la app.

export const ARXIV_QUERIES = [
  // arXiv recomienda pocas peticiones grandes y 3 s entre ellas.
  // Categorías con poco volumen: ~1 semana de papers.
  { cats: ['cs.CR', 'cs.SE', 'cs.DC'], max: 400 },
  // Categorías de IA: muchísimo volumen (~1-2 días).
  { cats: ['cs.AI', 'cs.LG', 'cs.CL'], max: 500 },
];

export const DEFAULT_SOURCES = [
  { id: 'arxiv', name: 'arXiv', kind: 'arxiv', home: 'https://arxiv.org' },
  { id: 'hf', name: 'HF Daily Papers', kind: 'hf', home: 'https://huggingface.co/papers', topics: ['ai'] },
  { id: 'infoq', name: 'InfoQ', kind: 'rss', url: 'https://feed.infoq.com/', topics: ['swe'] },
  { id: 'tldrsec', name: 'tl;dr sec', kind: 'rss', url: 'https://tldrsec.com/feed.xml', topics: ['security'] },
  { id: 'netflix', name: 'Netflix Tech Blog', kind: 'rss', url: 'https://netflixtechblog.com/feed', topics: [], fallback: ['distributed'] },
  { id: 'cloudflare', name: 'Cloudflare Blog', kind: 'rss', url: 'https://blog.cloudflare.com/rss/', topics: [], fallback: ['distributed'] },
  { id: 'uber', name: 'Uber Engineering', kind: 'rss', url: 'https://www.uber.com/blog/engineering/rss/', topics: [], fallback: ['distributed'] },
];

export const REFRESH_SECONDS = Number(process.env.REFRESH_SECONDS || 3 * 3600);
