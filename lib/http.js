// Helpers HTTP comunes a todas las funciones.
import { timingSafeEqual } from 'node:crypto';

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

export const authRequired = () => Boolean(process.env.ACCESS_TOKEN);

/** Si hay ACCESS_TOKEN configurado, exige `Authorization: Bearer <token>`. Devuelve una Response de error o null. */
export function checkAuth(request) {
  const expected = process.env.ACCESS_TOKEN;
  if (!expected) return null;
  const got = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  if (a.length === b.length && timingSafeEqual(a, b)) return null;
  return json({ error: 'Clave de acceso incorrecta o ausente' }, 401);
}
