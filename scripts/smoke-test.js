// Prueba rápida: descarga las fuentes reales y comprueba deduplicación, temas y ranking.
import { buildFeed } from '../lib/feeds.js';
import { bestOfWeek } from '../public/js/ranking.js';
import { mergeState } from '../public/shared/state-merge.js';
import assert from 'node:assert/strict';

const feed = await buildFeed();
for (const s of feed.sources) console.log(`${s.ok ? 'OK ' : 'ERR'} ${s.name.padEnd(18)} ${s.ok ? s.count : s.error}`);
assert(feed.items.length > 100, 'muy pocos elementos');
const ids = feed.items.map((i) => i.id);
assert.equal(new Set(ids).size, ids.length, 'ids duplicados');
assert(feed.items.every((i) => i.title && i.link && i.date), 'elementos incompletos');
console.log(`${feed.items.length} elementos, ${feed.items.filter((i) => i.sources.length > 1).length} fusionados entre fuentes`);

const top = bestOfWeek(feed.items, ['LLM security', 'supply chain', 'event-driven', 'agents'], 15);
assert(top.length > 0, 'ranking vacío');
console.log('Top semana:'); top.slice(0, 5).forEach((t) => console.log(`  ${t.rank.toFixed(1)} [${t.matched}] ${t.title.slice(0, 80)}`));

const now = Date.now();
const a = { items: { x: { saved: true, t: now } }, settings: { k: 1 }, settingsT: 1 };
const b = { items: { x: { saved: false, read: true, t: now + 1 } }, settings: { k: 2 }, settingsT: 0 };
const m = mergeState(a, b);
assert.equal(m.items.x.read, true);
assert.equal(m.settings.k, 1);
console.log('OK');
