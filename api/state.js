// GET/PUT /api/state -> estados (guardado/leído/descartado) y ajustes, para sincronizar dispositivos.
import { json, checkAuth, authRequired } from '../lib/http.js';
import { getStore } from '../lib/store.js';
import { mergeState, emptyState } from '../public/shared/state-merge.js';

const KEY = 'state:v1';

function guard(request) {
  if (!getStore() || !authRequired()) return json({ error: 'Sincronización no configurada' }, 501);
  return checkAuth(request);
}

export async function GET(request) {
  const denied = guard(request);
  if (denied) return denied;
  return json((await getStore().get(KEY)) || emptyState(), 200, { 'Cache-Control': 'no-store' });
}

export async function PUT(request) {
  const denied = guard(request);
  if (denied) return denied;
  const incoming = await request.json().catch(() => null);
  if (!incoming || typeof incoming.items !== 'object') return json({ error: 'Estado no válido' }, 400);
  if (JSON.stringify(incoming).length > 900_000) return json({ error: 'Estado demasiado grande' }, 413);
  const store = getStore();
  const merged = mergeState(await store.get(KEY), incoming);
  await store.set(KEY, merged);
  return json(merged, 200, { 'Cache-Control': 'no-store' });
}
