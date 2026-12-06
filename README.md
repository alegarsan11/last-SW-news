# Radar · novedades de investigación y tecnología en informática

App web para leer a diario, desde el móvil o el ordenador, lo último en ciberseguridad, IA, ingeniería de software, sistemas distribuidos/cloud y herramientas nuevas.

- **Fuentes**: arXiv (cs.CR, cs.AI, cs.LG, cs.CL, cs.SE, cs.DC), Hugging Face Daily Papers, InfoQ, tl;dr sec, Netflix Tech Blog, Cloudflare Blog, Uber Engineering y cualquier RSS/Atom que añadas desde los ajustes.
- **Feed unificado** ordenado por fecha, con filtros por tema y por fuente, y búsqueda por palabras clave (admite `"frases exactas"`).
- **Tarjetas** con título, fuente, fecha, etiquetas de tema, resumen corto en español generado con IA (si está configurada; si no, las primeras frases del abstract) y enlaces al PDF y al original.
- Botones **Guardar**, **Leído** (también se marca al abrir el enlace) y **No me interesa** (con deshacer).
- **Lo mejor de la semana**: los 15 elementos de los últimos 7 días que mejor encajan con tus palabras clave de interés, con un pequeño extra por los votos de HF.
- **Sin duplicados**: un paper que aparece en arXiv y en HF se muestra una sola vez, con ambas fuentes.
- Modo oscuro automático o manual, diseño para móvil e instalable en la pantalla de inicio.

## Cómo funciona

```
public/            Frontend estático (HTML + CSS + JS sin compilar)
  js/app.js        Interfaz: feed, filtros, vistas, acciones y ajustes
  js/storage.js    Persistencia en localStorage y sincronización con el servidor
  js/ranking.js    Búsqueda y ranking de "Lo mejor de la semana"
  shared/          Código que usan el navegador y el servidor (temas, deduplicación, fusión de estados)
api/               Funciones serverless (Vercel)
  items.js         GET  feed unificado de las fuentes por defecto
  rss.js           GET  lee una fuente RSS añadida por ti
  summarize.js     POST resúmenes en español con Claude
  state.js         GET/PUT estados y ajustes, para sincronizar dispositivos
  config.js        GET  qué funciones opcionales están activas
lib/               Descarga y parseo de fuentes, almacén clave-valor, cliente de Claude
scripts/           Servidor de desarrollo y prueba de humo
```

- **Descarga y caché**: las funciones descargan las fuentes en el servidor (sin problemas de CORS). La respuesta de `/api/items` se cachea en el CDN de Vercel durante 3 h (`s-maxage`) con `stale-while-revalidate`: la renovación ocurre en segundo plano y nadie espera a arXiv.
- **Historial**: arXiv publica cientos de papers de IA al día, así que la API solo devuelve los ~2 días más recientes de esas categorías. El navegador guarda un archivo local de los últimos 10 días (papers) y 45 días (posts) para que "Lo mejor de la semana" tenga una semana completa.
- **Estados y ajustes**: se guardan siempre en `localStorage`. Si configuras Upstash y `ACCESS_TOKEN`, también se sincronizan entre dispositivos (gana el cambio más reciente de cada elemento).
- **Resúmenes IA**: solo se piden los de las tarjetas que ves en pantalla, en lotes de 8, y se cachean en el navegador (y en Redis si lo hay). Así no se resume todo arXiv.

## Probar en local

Requiere Node 20 o superior.

```bash
npm install
cp .env.example .env.local   # opcional: rellena lo que quieras activar
npm run dev                  # http://localhost:4000
npm run check                # prueba de humo contra las fuentes reales
```

En local, la sincronización usa un fichero (`.data/store.json`) en lugar de Redis; basta con definir `ACCESS_TOKEN`.

## Desplegar gratis en Vercel

1. Sube el proyecto a un repositorio de GitHub.
2. En [vercel.com](https://vercel.com) → **Add New → Project** → importa el repositorio. No hace falta tocar nada: Vercel sirve `public/` y convierte `api/*.js` en funciones.
3. (Opcional) En **Settings → Environment Variables** añade:
   | Variable | Para qué |
   |---|---|
   | `ACCESS_TOKEN` | Clave larga y aleatoria. Protege los resúmenes IA y la sincronización. **Ponla siempre si configuras la API de Claude**: si no, cualquiera con la URL puede gastar tu saldo. |
   | `ANTHROPIC_API_KEY` | Activa los resúmenes en español. Se crea en [platform.claude.com](https://platform.claude.com) → API Keys. |
   | `CLAUDE_MODEL` | Opcional. Por defecto `claude-opus-5-5`. Para gastar mucho menos usa `claude-haiku-5-5`. |
   | `REFRESH_SECONDS` | Opcional. Por defecto 10800 (3 h). |
4. (Opcional, para sincronizar móvil y ordenador) En el proyecto de Vercel → **Storage → Create → Upstash (Redis)**, plan gratuito, y conéctalo al proyecto. Crea `KV_REST_API_URL` y `KV_REST_API_TOKEN` automáticamente. También puedes crear la base en [upstash.com](https://upstash.com) y poner `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN`.
5. **Redeploy** para aplicar las variables. Abre la app, ve a **Ajustes → Clave de acceso** y pega tu `ACCESS_TOKEN` (en cada dispositivo).
6. En el móvil: menú del navegador → **Añadir a pantalla de inicio**.

El plan Hobby de Vercel y el gratuito de Upstash sobran para uso personal: unas pocas invocaciones por hora y algunos cientos de escrituras al día.

## Notas

- **Uber Engineering** bloquea a los lectores que no son navegadores (responde 404/406 a peticiones automáticas), así que aparece como "fuente con errores". Puedes desactivarla en Ajustes.
- **Resúmenes**: se piden con `effort: low` y salida JSON estructurada. Con los modelos que lo admiten se activa el reintento automático en otro modelo si el primero rechaza un texto (`fallbacks: "default"`). Si cambias a un modelo sin esa opción, se desactiva solo.
- **Copia de seguridad**: Ajustes → Exportar/Importar genera un JSON con tus guardados, leídos y ajustes. Sirve para mover datos sin sincronización.
- **Añadir temas o fuentes por defecto**: `public/shared/topics.js` (temas y reglas por palabras clave) y `lib/sources.js` (fuentes y consultas a arXiv).
