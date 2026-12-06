// Fusión de estados (guardado/leído/descartado + ajustes) entre dispositivos.
// Cada elemento lleva una marca de tiempo `t`: gana la más reciente.

export function emptyState() {
  return { v: 1, items: {}, settings: null, settingsT: 0 };
}

export function mergeState(a, b) {
  a = a || emptyState();
  b = b || emptyState();
  const items = { ...a.items };
  for (const [id, entry] of Object.entries(b.items || {})) {
    if (!items[id] || (entry.t || 0) > (items[id].t || 0)) items[id] = entry;
  }
  const useB = (b.settingsT || 0) > (a.settingsT || 0);
  return {
    v: 1,
    items: pruneItems(items),
    settings: useB ? b.settings : a.settings,
    settingsT: useB ? b.settingsT : a.settingsT,
  };
}

const MAX_AGE_MS = 90 * 24 * 3600 * 1000;

// Olvida leídos/descartados antiguos para que el estado no crezca sin límite (los guardados se conservan).
export function pruneItems(items) {
  const now = Date.now();
  const out = {};
  for (const [id, e] of Object.entries(items)) {
    if (e.saved || now - (e.t || 0) < MAX_AGE_MS) out[id] = e;
  }
  return out;
}
