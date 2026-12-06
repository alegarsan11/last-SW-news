// Resúmenes en español con la API de Claude (solo si hay ANTHROPIC_API_KEY).
import Anthropic from '@anthropic-ai/sdk';

const MODEL = process.env.CLAUDE_MODEL || 'claude-opus-5-5';
// Modelos que admiten el reintento automático en otro modelo si hay una negativa (`fallbacks`).
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

const SYSTEM = `Eres un editor técnico que prepara un boletín diario de informática para un ingeniero de software hispanohablante.
Para cada elemento recibido (paper o artículo de blog) escribe un resumen en español de 2 o 3 frases (máximo unas 60 palabras):
qué propone o anuncia y por qué es relevante en la práctica. No repitas el título, no uses viñetas ni muletillas como "Este paper...".
Mantén en inglés los términos técnicos que se suelen usar así (LLM, fine-tuning, supply chain, etc.).
Devuelve exactamente un resumen por cada id recibido.`;

const SCHEMA = {
  type: 'object',
  properties: {
    summaries: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, summary: { type: 'string' } },
        required: ['id', 'summary'],
        additionalProperties: false,
      },
    },
  },
  required: ['summaries'],
  additionalProperties: false,
};

export const aiEnabled = () => Boolean(process.env.ANTHROPIC_API_KEY);

let client;

/** @param {{id:string,title:string,text:string}[]} items  @returns {Promise<Record<string,string>>} */
export async function summarizeBatch(items) {
  client ??= new Anthropic();
  const payload = items.map((i) => ({ id: i.id, title: i.title, text: String(i.text || '').slice(0, 2500) }));
  const params = {
    model: MODEL,
    max_tokens: 16000,
    system: SYSTEM,
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    messages: [{ role: 'user', content: JSON.stringify(payload) }],
  };
  if (FALLBACK_MODELS.has(MODEL)) {
    params.betas = ['server-side-fallback-2026-07-01'];
    params.fallbacks = 'default';
  }
  const response = await client.beta.messages.create(params);
  if (response.stop_reason === 'refusal') return {};
  const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
  const parsed = JSON.parse(text);
  const wanted = new Set(items.map((i) => i.id));
  const out = {};
  for (const s of parsed.summaries || []) if (wanted.has(s.id) && s.summary) out[s.id] = s.summary.trim();
  return out;
}

export { Anthropic };
