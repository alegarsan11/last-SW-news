// GET /api/config -> qué funciones opcionales están activas en el servidor.
import { json, authRequired } from '../lib/http.js';
import { aiEnabled } from '../lib/summarize.js';
import { getStore } from '../lib/store.js';

export function GET() {
  return json({ ai: aiEnabled(), sync: Boolean(getStore()) && authRequired(), authRequired: authRequired() });
}
