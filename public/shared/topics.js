// Temas y reglas de clasificación. Módulo compartido entre el servidor y el navegador.

export const TOPICS = {
  security: 'Ciberseguridad',
  ai: 'Inteligencia artificial',
  swe: 'Ingeniería de software',
  distributed: 'Distribuidos y cloud',
  tools: 'Herramientas nuevas',
};

// Categoría de arXiv -> tema
export const ARXIV_CATEGORY_TOPIC = {
  'cs.CR': 'security',
  'cs.AI': 'ai',
  'cs.LG': 'ai',
  'cs.CL': 'ai',
  'cs.SE': 'swe',
  'cs.DC': 'distributed',
};

// Reglas por palabras clave (sobre título + resumen, en minúsculas).
const RULES = {
  security: [
    /\bsecur/, /vulnerab/, /\bexploit/, /malware/, /ransomware/, /\bcve-\d/, /phishing/,
    /zero[- ]day/, /supply[- ]chain/, /\bthreat/, /jailbreak/, /prompt injection/, /backdoor/,
    /intrusion/, /cryptograph/, /\bprivacy\b/, /authenticat/, /\bxss\b/, /\bsandbox/, /\bfuzz/,
  ],
  ai: [
    /\bllms?\b/, /language model/, /machine learning/, /deep learning/, /neural/, /transformer/,
    /\bagent(s|ic)?\b/, /\bgpt/, /\bclaude\b/, /\bgemini\b/, /diffusion model/, /reinforcement learning/,
    /fine-?tun/, /\brag\b/, /retrieval-augmented/, /\bembedding/, /\bai\b/, /\bml\b/, /\bmcp\b/,
  ],
  swe: [
    /software engineering/, /\barchitect/, /microservice/, /refactor/, /\btesting\b/, /code review/,
    /devops/, /ci\/cd/, /technical debt/, /domain-driven/, /\bapi design/, /program repair/,
    /code generation/, /\bdeveloper/, /event-driven/, /design pattern/, /monolith/, /platform engineering/,
  ],
  distributed: [
    /distributed/, /\bcloud\b/, /kubernetes/, /\bk8s\b/, /serverless/, /consensus/, /replication/,
    /scalab/, /datacenter|data center/, /edge comput/, /\bkafka\b/, /stream processing/,
    /\bdatabase/, /\bstorage\b/, /fault[- ]toleran/, /observability/, /\bcontainer/, /\bgpu cluster/,
  ],
  tools: [
    /open[- ]source/, /\breleas(e|ed|ing)\b/, /\blaunch/, /introducing/, /\bannounc/, /now available/,
    /\btoolkit\b/, /\blibrary\b/, /\bframework\b/, /\bcli\b/, /\bv\d+\.\d+/, /general availability/,
  ],
};

/**
 * Devuelve la lista de temas de un elemento.
 * @param {{title:string, summary?:string}} item
 * @param {{categories?:string[], baseTopics?:string[], isPaper?:boolean}} opts
 */
export function classify(item, { categories = [], baseTopics = [], isPaper = false } = {}) {
  const topics = new Set(baseTopics);
  for (const c of categories) if (ARXIV_CATEGORY_TOPIC[c]) topics.add(ARXIV_CATEGORY_TOPIC[c]);

  const title = (item.title || '').toLowerCase();
  const body = `${title} ${(item.summary || '').toLowerCase()}`;
  for (const [topic, rules] of Object.entries(RULES)) {
    // En papers, "herramientas" solo por el título (los abstracts dicen "we release code" casi siempre).
    const text = isPaper && topic === 'tools' ? title : body;
    if (rules.some((r) => r.test(text))) topics.add(topic);
  }
  return [...topics];
}
