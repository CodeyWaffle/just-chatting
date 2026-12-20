// Cloudflare Pages Function: POST /api/chat
// The OpenRouter key lives only in the OPENROUTER_API_KEY secret
// (Pages project > Settings > Variables and secrets). It is never
// sent to the browser or stored in this repository.

// The page sends only a chat selection ("deep", "normal" or "stress");
// model names never reach the browser. Each selection routes to its own
// model first, with the others as fallbacks if it fails. All are free
// OpenRouter chat models. When a reply falls back to the small model
// (and the person did not pick the light selection), the page warns
// that chat quality might worsen.
const NEMOTRON = { id: 'nvidia/nemotron-3.5-super-vl:free', maxTokens: 400, reasoningOff: true };
const GEMMA = { id: 'google/gemma-4-31b-it:free', maxTokens: 400, reasoningOff: true };
const GLM = { id: 'z-ai/glm-5.3:free', maxTokens: 800, reasoningOff: false };
const LFM = { id: 'liquid/lfm-3-1.7b:free', maxTokens: 800, reasoningOff: false, degraded: true };
const CHAINS = {
  deep: [NEMOTRON, GEMMA, GLM, LFM],
  normal: [GEMMA, GLM, LFM],
  stress: [LFM, GEMMA, GLM],
};
const MAX_MESSAGES = 41;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 24000;
const ATTEMPT_TIMEOUT_MS = 25000;

// Free-model requests are capped per minute and per day, and failed
// attempts count too, so re-trying a model that just failed on every
// message burns the quota and keeps the small fallback answering.
// Remember recent failures (per function instance) and skip those
// models for a short cooldown instead.
const cooldowns = globalThis.__jcCooldowns || (globalThis.__jcCooldowns = new Map());
function coolingDown(id) {
  const until = cooldowns.get(id);
  return !!until && until > Date.now();
}
function coolDown(id, ms) {
  cooldowns.set(id, Date.now() + ms);
}

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function tryModel(model, key, messages) {
  const payload = {
    model: model.id,
    temperature: 1,
    max_tokens: model.maxTokens,
    messages,
  };
  if (model.reasoningOff) payload.reasoning = { enabled: false };

  const send = (body) => fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + key,
      'X-Title': 'just-chatting',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  });
  let upstream = await send(payload);
  if (upstream.status === 400 && payload.reasoning) {
    const retry = { ...payload };
    delete retry.reasoning;
    upstream = await send(retry);
  }
  if (!upstream.ok) {
    if (upstream.status === 429) {
      const retryAfter = Number(upstream.headers.get('Retry-After'));
      coolDown(model.id, Math.min(Math.max(retryAfter * 1000 || 45000, 15000), 180000));
    } else if (upstream.status >= 500) {
      coolDown(model.id, 30000);
    }
    return null;
  }

  const text = await upstream.text();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const content = parsed.choices && parsed.choices[0] &&
    parsed.choices[0].message && parsed.choices[0].message.content;
  if (!content || !String(content).trim()) return null;
  return text;
}

export async function onRequestPost(context) {
  const key = context.env.OPENROUTER_API_KEY;
  if (!key) return json({ error: 'server unavailable' }, 503);

  let body;
  try {
    body = await context.request.json();
  } catch {
    return json({ error: 'bad_request' }, 400);
  }

  const messages = body && body.messages;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
    return json({ error: 'bad_request' }, 400);
  }

  let total = 0;
  const clean = [];
  for (const m of messages) {
    if (!m || !['system', 'user', 'assistant'].includes(m.role) ||
        typeof m.content !== 'string' || m.content.length > MAX_MESSAGE_CHARS) {
      return json({ error: 'bad_request' }, 400);
    }
    total += m.content.length;
    if (total > MAX_TOTAL_CHARS) return json({ error: 'bad_request' }, 400);
    clean.push({ role: m.role, content: m.content });
  }

  // Models and generation settings are fixed here, server-side, so the
  // proxy cannot be used to call other (paid) models with this key.
  const mode = ['deep', 'normal', 'stress'].includes(body.mode) ? body.mode : 'normal';
  const chain = CHAINS[mode];
  // Models not in cooldown first, in chain order. If every model is
  // cooling down, try only the selection's own model rather than
  // burning several capped requests that will likely fail anyway.
  const ready = chain.filter((m) => !coolingDown(m.id));
  const attempts = ready.length ? ready : [chain[0]];
  for (const model of attempts) {
    let text = null;
    try {
      text = await tryModel(model, key, clean);
    } catch {
      coolDown(model.id, 30000);
      text = null;
    }
    if (text) {
      const headers = { 'Content-Type': 'application/json' };
      if (model.degraded && mode !== 'stress') headers['X-Quality-Worsened'] = '1';
      return new Response(text, { status: 200, headers });
    }
  }

  return json({ error: 'server unavailable' }, 503);
}

// Temporary diagnostic: GET /api/chat reports whether the key is
// configured and the free-model daily quota (numbers only, no key).
export async function onRequestGet(context) {
  const key = context.env.OPENROUTER_API_KEY;
  if (!key) return json({ keyConfigured: false }, 503);
  try {
    const r = await fetch('https://openrouter.ai/api/v1/key', {
      headers: { 'Authorization': 'Bearer ' + key },
      signal: AbortSignal.timeout(10000),
    });
    const j = await r.json().catch(() => ({}));
    const d = j.data || {};
    return json({
      keyConfigured: true,
      upstreamStatus: r.status,
      freeDaily: d.free_model_daily_requests || null,
      usage: d.usage ?? null,
      limit: d.limit ?? null,
      limitRemaining: d.limit_remaining ?? null,
    }, 200);
  } catch {
    return json({ keyConfigured: true, upstreamStatus: 0 }, 502);
  }
}
