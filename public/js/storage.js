// Persistencia local (localStorage) y sincronización opcional con el servidor.
import { emptyState, mergeState } from '/shared/state-merge.js';

const KEYS = { state: 'radar.state', archive: 'radar.archive', summaries: 'radar.summaries', token: 'radar.token' };

export const DEFAULT_SETTINGS = {
  keywords: ['LLM security', 'supply chain', 'event-driven', 'agents'],
  disabledSources: [],
  customFeeds: [], // {id, name, url, topics}
  hideRead: false,
  aiAuto: true,
  theme: 'auto',
};

const ARCHIVE_DAYS_PAPERS = 10;
const ARCHIVE_DAYS_POSTS = 45;
const ARCHIVE_MAX = 2200;
const SUMMARIES_MAX = 2000;

function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false; // cuota excedida
  }
}

// ---------- estado (guardado/leído/descartado + ajustes) ----------

export let state = load(KEYS.state, null) || emptyState();
export const settings = () => ({ ...DEFAULT_SETTINGS, ...(state.settings || {}) });

export function entry(id) {
  return state.items[id] || {};
}

/** Cambia los flags de un elemento. Para los guardados se conserva una copia mínima por si sale del feed. */
export function setEntry(item, patch) {
  const next = { ...entry(item.id), ...patch, t: Date.now() };
  if (next.saved) {
    next.snap ??= { id: item.id, title: item.title, link: item.link, pdf: item.pdf, source: item.source, sources: item.sources, date: item.date, summary: item.summary?.slice(0, 600), topics: item.topics, authors: item.authors };
    next.savedAt ??= Date.now();
  } else {
    delete next.snap;
    delete next.savedAt;
  }
  state.items[item.id] = next;
  persistState();
}

export function updateSettings(patch) {
  state.settings = { ...settings(), ...patch };
  state.settingsT = Date.now();
  persistState();
}

export function persistState() {
  save(KEYS.state, state);
  schedulePush();
}

export function replaceState(next) {
  state = next;
  save(KEYS.state, state);
}

// ---------- archivo local de elementos (permite ver una semana completa aunque la API devuelva menos) ----------

export let archive = load(KEYS.archive, {});

export function addToArchive(items) {
  for (const it of items) archive[it.id] = it;
  pruneArchive();
}

function pruneArchive() {
  const now = Date.now();
  const keep = Object.values(archive).filter((it) => {
    const ageDays = (now - new Date(it.date)) / 86400000;
    const isPaper = it.sources?.every((s) => s === 'arxiv') ?? it.source === 'arxiv';
    return entry(it.id).saved || ageDays < (isPaper ? ARCHIVE_DAYS_PAPERS : ARCHIVE_DAYS_POSTS);
  });
  // Si sobran, descartamos primero los papers de arXiv más antiguos.
  keep.sort((a, b) => priority(b) - priority(a));
  archive = Object.fromEntries(keep.slice(0, ARCHIVE_MAX).map((it) => [it.id, it]));
  let n = keep.length;
  while (!save(KEYS.archive, archive) && n > 200) {
    n = Math.floor(n * 0.75);
    archive = Object.fromEntries(keep.slice(0, n).map((it) => [it.id, it]));
  }
}
const priority = (it) => new Date(it.date).getTime() + (it.source === 'arxiv' && it.sources?.length === 1 ? 0 : 7 * 86400000);

// ---------- resúmenes IA ----------

export const summaries = load(KEYS.summaries, {});
export function addSummaries(map) {
  Object.assign(summaries, map);
  const ids = Object.keys(summaries);
  if (ids.length > SUMMARIES_MAX) ids.slice(0, ids.length - SUMMARIES_MAX).forEach((id) => delete summaries[id]);
  save(KEYS.summaries, summaries);
}

// ---------- API y sincronización ----------

export const token = {
  get: () => localStorage.getItem(KEYS.token) || '',
  set: (v) => (v ? localStorage.setItem(KEYS.token, v) : localStorage.removeItem(KEYS.token)),
};

export async function api(path, { method = 'GET', body, keepalive } = {}) {
  const headers = {};
  if (token.get()) headers.Authorization = `Bearer ${token.get()}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), keepalive });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, data });
  return data;
}

export const sync = { enabled: false, onPulled: () => {}, lastError: null, lastAt: null };
let pushTimer = null;

function schedulePush() {
  if (!sync.enabled || !token.get()) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(push, 2000);
}

export async function push({ keepalive = false } = {}) {
  clearTimeout(pushTimer);
  pushTimer = null;
  if (!sync.enabled || !token.get()) return;
  try {
    const merged = await api('/api/state', { method: 'PUT', body: state, keepalive });
    replaceState(mergeState(state, merged));
    sync.lastError = null;
    sync.lastAt = Date.now();
  } catch (err) {
    sync.lastError = err.message;
  }
}

export async function pull() {
  if (!sync.enabled || !token.get()) return false;
  try {
    const remote = await api('/api/state');
    replaceState(mergeState(state, remote));
    sync.lastError = null;
    sync.lastAt = Date.now();
    sync.onPulled();
    return true;
  } catch (err) {
    sync.lastError = err.message;
    return false;
  }
}

export const hasPendingPush = () => pushTimer !== null;

export function importBackup(data) {
  replaceState(mergeState(state, data.state || data));
  persistState();
}
export function exportBackup() {
  return { exportedAt: new Date().toISOString(), state };
}
