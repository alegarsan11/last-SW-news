// Interfaz de Radar: feed, filtros, vistas, acciones y ajustes.
import { TOPICS } from '/shared/topics.js';
import { dedupe } from '/shared/dedupe.js';
import * as store from './storage.js';
import { matchesQuery, bestOfWeek } from './ranking.js';

const $ = (sel) => document.querySelector(sel);
const PAGE = 40;

const ui = { view: 'feed', topic: 'all', source: 'all', q: '', limit: PAGE };
let config = { ai: false, sync: false, authRequired: false };
let serverSources = []; // estado de las fuentes por defecto devuelto por /api/items
let customStatus = {}; // id -> {ok, count, error}
let feedUpdatedAt = null;
let allItems = []; // elementos deduplicados y ordenados por fecha
let loading = false;

// ---------- utilidades ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '#');
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });
const dtf = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' });

function relDate(iso) {
  const diff = (new Date(iso) - Date.now()) / 1000;
  const abs = Math.abs(diff);
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  if (abs < 7 * 86400) return rtf.format(Math.round(diff / 86400), 'day');
  return dtf.format(new Date(iso));
}

/** Primeras 2–3 frases del abstract. */
function shortText(text, maxChars = 360) {
  const sentences = String(text || '').match(/[^.!?]+[.!?]+(\s|$)/g) || [text || ''];
  let out = '';
  for (const s of sentences.slice(0, 3)) {
    if (out && (out + s).length > maxChars) break;
    out += s;
  }
  out = out.trim();
  return out.length > maxChars ? out.slice(0, maxChars).replace(/\s+\S*$/, '') + '…' : out;
}

function toast(msg, action) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  el.hidden = false;
  if (action) el.querySelector('button').onclick = () => {
    action.run();
    el.hidden = true;
  };
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (el.hidden = true), action ? 5000 : 3000);
}

const ICONS = {
  save: '<svg viewBox="0 0 24 24"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Zm1 2v12.6l5-2.9 5 2.9V5H7Z"/></svg>',
  saved: '<svg viewBox="0 0 24 24"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z"/></svg>',
  read: '<svg viewBox="0 0 24 24"><path d="m9.5 16.2-4.2-4.2-1.4 1.4 5.6 5.6 11-11-1.4-1.4z"/></svg>',
  dismiss: '<svg viewBox="0 0 24 24"><path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-6 8a6 6 0 0 1 9.7-4.7l-8.4 8.4A6 6 0 0 1 6 12Zm6 6a6 6 0 0 1-3.7-1.3l8.4-8.4A6 6 0 0 1 12 18Z"/></svg>',
  pdf: '<svg viewBox="0 0 24 24"><path d="M6 2h8l6 6v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm7 1.5V9h5.5L13 3.5ZM8 13v5h1.5v-1.5h1a1.75 1.75 0 0 0 0-3.5H8Zm1.5 1.2h1a.55.55 0 0 1 0 1.1h-1v-1.1Z"/></svg>',
  open: '<svg viewBox="0 0 24 24"><path d="M14 3h7v7h-2V6.4l-9.3 9.3-1.4-1.4L17.6 5H14V3ZM5 5h6v2H6v11h11v-5h2v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/></svg>',
  ai: '<svg viewBox="0 0 24 24"><path d="m12 2 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Zm7 12 1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3Z"/></svg>',
};

// ---------- fuentes ----------

function sourceList() {
  const s = store.settings();
  return [
    ...serverSources.map((x) => ({ ...x, custom: false })),
    ...s.customFeeds.map((f) => ({ id: f.id, name: f.name, home: f.url, custom: true, ...(customStatus[f.id] || {}) })),
  ];
}
const sourceName = (id) => sourceList().find((s) => s.id === id)?.name || (id === 'arxiv' ? 'arXiv' : id === 'hf' ? 'HF Daily Papers' : id);

function isSourceEnabled(item) {
  const s = store.settings();
  const customIds = new Set(s.customFeeds.map((f) => f.id));
  // Se oculta si todas sus fuentes están desactivadas o son fuentes personalizadas ya eliminadas.
  return (item.sources || [item.source]).some(
    (id) => !s.disabledSources.includes(id) && (!id.startsWith('custom-') || customIds.has(id)),
  );
}

// ---------- carga de datos ----------

function rebuildItems() {
  allItems = dedupe(Object.values(store.archive));
  for (const it of allItems) it.aiSummary = store.summaries[it.id];
}

async function loadFeed() {
  if (loading) return;
  loading = true;
  $('#btn-refresh').classList.add('spinning');
  renderStatus();
  try {
    const custom = store.settings().customFeeds;
    const [core, ...customResults] = await Promise.allSettled([
      store.api('/api/items'),
      ...custom.map((f) =>
        store.api(`/api/rss?${new URLSearchParams({ url: f.url, id: f.id, topics: (f.topics || []).join(',') })}`),
      ),
    ]);
    if (core.status === 'fulfilled') {
      serverSources = core.value.sources;
      feedUpdatedAt = core.value.updatedAt;
      store.addToArchive(core.value.items);
    } else {
      toast(`No se pudo cargar el feed: ${core.reason.message}`);
    }
    customResults.forEach((r, i) => {
      const f = custom[i];
      if (r.status === 'fulfilled') {
        customStatus[f.id] = { ok: true, count: r.value.items.length };
        store.addToArchive(r.value.items.map((it) => ({ ...it, source: f.id, sources: [f.id] })));
      } else {
        customStatus[f.id] = { ok: false, error: r.reason.message };
      }
    });
    rebuildItems();
  } finally {
    loading = false;
    $('#btn-refresh').classList.remove('spinning');
    render();
  }
}

// ---------- resúmenes IA (bajo demanda, solo de lo que se ve en pantalla) ----------

const aiQueue = new Set();
const aiInflight = new Set();
let aiTimer = null;
let aiBlocked = false;

function requestSummary(id) {
  if (!config.ai || aiBlocked || store.summaries[id] || aiInflight.has(id)) return;
  aiQueue.add(id);
  clearTimeout(aiTimer);
  aiTimer = setTimeout(flushAi, 400);
}

async function flushAi() {
  if (aiInflight.size >= 16) return void (aiTimer = setTimeout(flushAi, 800));
  const ids = [...aiQueue].slice(0, 8);
  if (!ids.length) return;
  ids.forEach((id) => (aiQueue.delete(id), aiInflight.add(id)));
  if (aiQueue.size) aiTimer = setTimeout(flushAi, 200);
  const byId = new Map(allItems.map((it) => [it.id, it]));
  const items = ids.map((id) => byId.get(id)).filter(Boolean).map((it) => ({ id: it.id, title: it.title, text: it.summary }));
  ids.forEach((id) => updateCard(id));
  try {
    const { summaries } = await store.api('/api/summarize', { method: 'POST', body: { items } });
    store.addSummaries(summaries);
    for (const it of allItems) if (summaries[it.id]) it.aiSummary = summaries[it.id];
  } catch (err) {
    if (err.status === 401 || err.status === 501) {
      aiBlocked = true;
      toast(err.status === 401 ? 'Resúmenes IA: falta la clave de acceso (Ajustes)' : err.message);
    } else if (err.data?.summaries) {
      store.addSummaries(err.data.summaries);
    }
  } finally {
    ids.forEach((id) => (aiInflight.delete(id), updateCard(id)));
  }
}

const cardObserver = new IntersectionObserver(
  (entries) => {
    if (!store.settings().aiAuto) return;
    for (const e of entries) if (e.isIntersecting) requestSummary(e.target.dataset.id);
  },
  { rootMargin: '200px' },
);

// ---------- render ----------

function currentList() {
  const s = store.settings();
  let list;
  if (ui.view === 'saved') {
    const byId = new Map(allItems.map((it) => [it.id, it]));
    list = Object.entries(store.state.items)
      .filter(([, e]) => e.saved)
      .sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0))
      .map(([id, e]) => byId.get(id) || { ...e.snap, aiSummary: store.summaries[id] })
      .filter((it) => it && it.title);
  } else {
    list = allItems.filter((it) => !store.entry(it.id).dismissed && isSourceEnabled(it));
    if (ui.view === 'feed' && s.hideRead) list = list.filter((it) => !store.entry(it.id).read);
  }
  if (ui.source !== 'all') list = list.filter((it) => (it.sources || [it.source]).includes(ui.source));
  if (ui.q) list = list.filter((it) => matchesQuery(it, ui.q, (it.sources || [it.source]).map(sourceName).join(' ')));
  if (ui.view === 'top') list = bestOfWeek(list, s.keywords, Infinity);

  const counts = { all: list.length };
  for (const it of list) for (const t of it.topics || []) counts[t] = (counts[t] || 0) + 1;
  if (ui.topic !== 'all') list = list.filter((it) => it.topics?.includes(ui.topic));
  if (ui.view === 'top') list = list.slice(0, 15);
  return { list, counts };
}

function cardHtml(it) {
  const e = store.entry(it.id);
  const sources = (it.sources || [it.source]).map((id) => `<span class="src">${esc(sourceName(id))}</span>`).join(' · ');
  const tags = (it.topics || []).map((t) => `<span class="tag ${t}">${esc(TOPICS[t] || t)}</span>`).join('');
  const kw = (it.matched || []).map((k) => `<span class="tag kw">🎯 ${esc(k)}</span>`).join('');
  const ai = it.aiSummary || store.summaries[it.id];
  let sum;
  if (ai) sum = `<p class="sum"><span class="ai">IA</span>${esc(ai)}</p>`;
  else if (aiInflight.has(it.id)) sum = `<p class="sum pending">Resumiendo… ${esc(shortText(it.summary, 160))}</p>`;
  else sum = `<p class="sum">${esc(shortText(it.summary))}</p>`;
  const needsDetails = it.summary && (ai || shortText(it.summary).length < it.summary.length - 5);
  const canAi = config.ai && !ai && !aiInflight.has(it.id) && !aiBlocked;

  return `<article class="card${e.read ? ' read' : ''}" data-id="${esc(it.id)}">
    <div class="meta">${sources}<span>·</span><time datetime="${esc(it.date)}" title="${esc(new Date(it.date).toLocaleString('es'))}">${esc(relDate(it.date))}</time>${it.upvotes ? `<span class="upvotes">▲ ${it.upvotes}</span>` : ''}</div>
    <h3><a href="${safeUrl(it.link)}" target="_blank" rel="noopener" data-act="open">${esc(it.title)}</a></h3>
    ${it.authors ? `<p class="authors">${esc(it.authors)}</p>` : ''}
    ${sum}
    ${needsDetails ? `<details class="abstract"><summary>${ai ? 'Texto original' : 'Leer más'}</summary>${esc(it.summary)}</details>` : ''}
    <div class="tags">${kw}${tags}</div>
    <div class="actions">
      ${it.pdf ? `<a class="act" href="${safeUrl(it.pdf)}" target="_blank" rel="noopener" data-act="open">${ICONS.pdf}<span class="lbl">PDF</span></a>` : ''}
      <a class="act" href="${safeUrl(it.link)}" target="_blank" rel="noopener" data-act="open">${ICONS.open}<span class="lbl">Original</span></a>
      ${canAi && !store.settings().aiAuto ? `<button type="button" class="act" data-act="ai">${ICONS.ai}<span class="lbl">Resumir</span></button>` : ''}
      <button type="button" class="act save spacer${e.saved ? ' on' : ''}" data-act="save" aria-pressed="${!!e.saved}" title="Guardar para leer">${e.saved ? ICONS.saved : ICONS.save}<span class="lbl">${e.saved ? 'Guardado' : 'Guardar'}</span></button>
      <button type="button" class="act${e.read ? ' on' : ''}" data-act="read" aria-pressed="${!!e.read}" title="Marcar como leído">${ICONS.read}<span class="lbl">Leído</span></button>
      ${ui.view !== 'saved' ? `<button type="button" class="act" data-act="dismiss" title="No me interesa">${ICONS.dismiss}<span class="lbl">No me interesa</span></button>` : ''}
    </div>
  </article>`;
}

function renderChips(counts) {
  const chips = [['all', 'Todo'], ...Object.entries(TOPICS)];
  $('#topic-chips').innerHTML = chips
    .map(([id, label]) => `<button type="button" class="chip${ui.topic === id ? ' active' : ''}" data-topic="${id}">${esc(label)}<small>${counts[id] || 0}</small></button>`)
    .join('');
}

function renderSourceFilter() {
  const disabled = store.settings().disabledSources;
  const opts = sourceList().filter((s) => !disabled.includes(s.id));
  if (ui.source !== 'all' && !opts.some((s) => s.id === ui.source)) ui.source = 'all';
  $('#source-filter').innerHTML =
    `<option value="all">Todas las fuentes</option>` +
    opts.map((s) => `<option value="${esc(s.id)}"${ui.source === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('');
}

function renderStatus(shown) {
  const parts = [];
  if (loading) parts.push('Actualizando…');
  if (shown !== undefined) parts.push(`${shown} elementos`);
  if (feedUpdatedAt) parts.push(`fuentes actualizadas ${relDate(feedUpdatedAt)}`);
  const failed = sourceList().filter((s) => s.ok === false && !store.settings().disabledSources.includes(s.id));
  let html = esc(parts.join(' · '));
  if (failed.length) html += ` · <span class="err" title="${esc(failed.map((f) => `${f.name}: ${f.error}`).join('\n'))}">${failed.length} fuente(s) con errores</span>`;
  if (ui.view === 'top') html += ' · según tus palabras clave de interés (últimos 7 días)';
  $('#status').innerHTML = html;
}

function render() {
  const { list, counts } = currentList();
  renderChips(counts);
  renderSourceFilter();
  const saved = Object.values(store.state.items).filter((e) => e.saved).length;
  $('#saved-count').textContent = saved || '';

  cardObserver.disconnect();
  const visible = list.slice(0, ui.limit);
  if (!visible.length) {
    const msg =
      ui.view === 'saved' ? 'Aún no has guardado nada.' :
      ui.view === 'top' ? 'Nada coincide esta semana con tus palabras clave. Añade o cambia palabras en Ajustes.' :
      loading ? 'Cargando…' : 'No hay elementos con estos filtros.';
    $('#list').innerHTML = `<p class="empty">${esc(msg)}</p>`;
  } else {
    $('#list').innerHTML = visible.map(cardHtml).join('');
    document.querySelectorAll('.card').forEach((c) => cardObserver.observe(c));
  }
  renderStatus(list.length);
  render.hasMore = list.length > ui.limit;
}

function updateCard(id) {
  const el = document.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
  if (!el) return;
  const it = allItems.find((x) => x.id === id) || (store.entry(id).snap && { ...store.entry(id).snap });
  if (!it) return;
  const top = ui.view === 'top' ? currentList().list.find((x) => x.id === id) : null;
  const tmp = document.createElement('div');
  tmp.innerHTML = cardHtml(top || it);
  const next = tmp.firstElementChild;
  el.replaceWith(next);
  cardObserver.observe(next);
}

// ---------- acciones ----------

function findItem(id) {
  return allItems.find((x) => x.id === id) || store.entry(id).snap;
}

function onAction(act, id, cardEl) {
  const it = findItem(id);
  if (!it) return;
  const e = store.entry(id);
  if (act === 'save') {
    store.setEntry(it, { saved: !e.saved });
    if (ui.view === 'saved' && e.saved) {
      removeCard(cardEl);
      toast('Quitado de guardados', { label: 'Deshacer', run: () => (store.setEntry(it, { saved: true }), render()) });
    } else updateCard(id);
    $('#saved-count').textContent = Object.values(store.state.items).filter((x) => x.saved).length || '';
  } else if (act === 'read') {
    store.setEntry(it, { read: !e.read });
    if (ui.view === 'feed' && store.settings().hideRead && !e.read) removeCard(cardEl);
    else updateCard(id);
  } else if (act === 'open') {
    if (!e.read) {
      store.setEntry(it, { read: true });
      setTimeout(() => updateCard(id), 300);
    }
  } else if (act === 'dismiss') {
    store.setEntry(it, { dismissed: true });
    removeCard(cardEl);
    toast('Descartado', { label: 'Deshacer', run: () => (store.setEntry(it, { dismissed: false }), render()) });
  } else if (act === 'ai') {
    requestSummary(id);
  }
}

function removeCard(el) {
  el.classList.add('leaving');
  setTimeout(() => el.remove(), 200);
}

// ---------- ajustes ----------

function renderSettings() {
  const s = store.settings();
  $('#set-keywords').value = s.keywords.join('\n');
  $('#set-hide-read').checked = s.hideRead;
  $('#set-ai').checked = s.aiAuto;
  $('#set-ai').disabled = !config.ai;
  $('#ai-note').textContent = config.ai ? '' : '(no disponible: el servidor no tiene ANTHROPIC_API_KEY)';
  $('#set-theme').value = s.theme;
  $('#set-token').value = store.token.get();
  $('#feed-topic').innerHTML = `<option value="">Tema automático</option>` + Object.entries(TOPICS).map(([id, l]) => `<option value="${id}">${esc(l)}</option>`).join('');

  $('#set-sources').innerHTML = sourceList()
    .map((src) => {
      const st = src.ok === false ? `<span class="st bad" title="${esc(src.error)}">error</span>` : src.count !== undefined ? `<span class="st">${src.count}</span>` : '';
      return `<li><label><input type="checkbox" data-src="${esc(src.id)}" ${s.disabledSources.includes(src.id) ? '' : 'checked'} /> ${esc(src.name)}</label>${st}${src.custom ? `<button type="button" class="del" data-del="${esc(src.id)}">Eliminar</button>` : ''}</li>`;
    })
    .join('');

  const notes = [];
  if (config.authRequired) notes.push('El servidor exige clave de acceso para resúmenes IA y sincronización.');
  if (config.sync) {
    notes.push('Sincronización activa: tus guardados, leídos y ajustes se comparten entre dispositivos con la misma clave.');
    if (store.sync.lastError) notes.push(`Último error: ${store.sync.lastError}`);
    else if (store.sync.lastAt) notes.push(`Última sincronización ${relDate(new Date(store.sync.lastAt).toISOString())}.`);
  } else {
    notes.push('Sincronización no configurada en el servidor: los datos se guardan solo en este navegador (usa Exportar/Importar para moverlos).');
  }
  $('#sync-note').textContent = notes.join(' ');
  $('#sync-now').hidden = !config.sync;
}

function applyTheme() {
  const t = store.settings().theme;
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

function bindSettings() {
  const dlg = $('#settings');
  $('#btn-settings').onclick = () => {
    renderSettings();
    dlg.showModal();
  };
  dlg.addEventListener('close', () => render());

  $('#set-keywords').addEventListener('change', (e) => {
    const keywords = e.target.value.split(/\n|,/).map((k) => k.trim()).filter(Boolean);
    store.updateSettings({ keywords });
  });
  $('#set-hide-read').onchange = (e) => store.updateSettings({ hideRead: e.target.checked });
  $('#set-ai').onchange = (e) => store.updateSettings({ aiAuto: e.target.checked });
  $('#set-theme').onchange = (e) => {
    store.updateSettings({ theme: e.target.value });
    applyTheme();
  };
  $('#set-token').addEventListener('change', async (e) => {
    store.token.set(e.target.value.trim());
    aiBlocked = false;
    if (config.sync && (await store.pull())) {
      await store.push();
      toast('Sincronizado');
    }
    renderSettings();
  });
  $('#sync-now').onclick = async () => {
    await store.pull();
    await store.push();
    toast(store.sync.lastError ? `Error: ${store.sync.lastError}` : 'Sincronizado');
    renderSettings();
  };

  $('#set-sources').addEventListener('change', (e) => {
    const id = e.target.dataset.src;
    if (!id) return;
    const set = new Set(store.settings().disabledSources);
    e.target.checked ? set.delete(id) : set.add(id);
    store.updateSettings({ disabledSources: [...set] });
  });
  $('#set-sources').addEventListener('click', (e) => {
    const id = e.target.dataset.del;
    if (!id) return;
    const s = store.settings();
    store.updateSettings({
      customFeeds: s.customFeeds.filter((f) => f.id !== id),
      disabledSources: s.disabledSources.filter((x) => x !== id),
    });
    renderSettings();
  });
  $('#feed-add').onclick = async () => {
    const url = $('#feed-url').value.trim();
    const name = $('#feed-name').value.trim() || (() => { try { return new URL(url).hostname; } catch { return ''; } })();
    if (!/^https?:\/\//.test(url)) return toast('Introduce una URL http(s) válida');
    const topic = $('#feed-topic').value;
    const feed = { id: `custom-${Date.now().toString(36)}`, name, url, topics: topic ? [topic] : [] };
    const btn = $('#feed-add');
    btn.disabled = true;
    try {
      const { items } = await store.api(`/api/rss?${new URLSearchParams({ url, id: feed.id, topics: feed.topics.join(',') })}`);
      store.updateSettings({ customFeeds: [...store.settings().customFeeds, feed] });
      customStatus[feed.id] = { ok: true, count: items.length };
      store.addToArchive(items.map((it) => ({ ...it, source: feed.id, sources: [feed.id] })));
      rebuildItems();
      $('#feed-url').value = $('#feed-name').value = '';
      toast(`Añadida "${name}" (${items.length} elementos)`);
      renderSettings();
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
    }
  };

  $('#export').onclick = () => {
    const blob = new Blob([JSON.stringify(store.exportBackup(), null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `radar-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    URL.revokeObjectURL(a.href);
  };
  $('#import').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      store.importBackup(JSON.parse(await file.text()));
      applyTheme();
      renderSettings();
      toast('Datos importados');
    } catch {
      toast('El archivo no es una copia válida');
    }
    e.target.value = '';
  };
}

// ---------- arranque ----------

function bindUi() {
  document.querySelector('.views').addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    ui.view = b.dataset.view;
    ui.limit = PAGE;
    document.querySelectorAll('.views button').forEach((x) => x.classList.toggle('active', x === b));
    render();
    window.scrollTo({ top: 0 });
  });
  $('#topic-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-topic]');
    if (!b) return;
    ui.topic = b.dataset.topic;
    ui.limit = PAGE;
    render();
  });
  $('#source-filter').onchange = (e) => {
    ui.source = e.target.value;
    ui.limit = PAGE;
    render();
  };
  let qTimer;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      ui.q = e.target.value.trim();
      ui.limit = PAGE;
      render();
    }, 200);
  });
  $('#btn-refresh').onclick = async () => {
    await store.pull();
    loadFeed();
  };
  $('#list').addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const card = el.closest('.card');
    onAction(el.dataset.act, card.dataset.id, card);
  });
  // Scroll infinito
  new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && render.hasMore) {
      ui.limit += PAGE;
      render();
    }
  }, { rootMargin: '600px' }).observe($('#sentinel'));

  // Al volver a la app (cambiar de pestaña o desbloquear el móvil): sincroniza y refresca si hace falta.
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'hidden') {
      if (store.hasPendingPush()) store.push({ keepalive: true });
    } else {
      if (await store.pull()) render();
      if (!feedUpdatedAt || Date.now() - new Date(feedUpdatedAt) > 30 * 60000) loadFeed();
    }
  });
}

async function init() {
  applyTheme();
  bindUi();
  bindSettings();
  rebuildItems();
  render(); // pinta al instante con lo que haya en caché local

  config = await store.api('/api/config').catch(() => config);
  store.sync.enabled = config.sync;
  store.sync.onPulled = applyTheme;
  if (await store.pull()) applyTheme();
  await loadFeed();
}

init();
