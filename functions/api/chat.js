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
const GLM = { id: 'z-ai/glm-5.3:free', maxTokens: 2000, reasoningOff: false };
const LFM = { id: 'liquid/lfm-3-1.7b:free', maxTokens: 2000, reasoningOff: false, degraded: true };
const CHAINS = {
  deep: [NEMOTRON, GEMMA, GLM, LFM],
  normal: [GLM, GEMMA, LFM],
  stress: [LFM, GLM, GEMMA],
};
const MAX_MESSAGES = 41;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 24000;
const ATTEMPT_TIMEOUT_MS = 25000;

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

  const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + key,
      'X-Title': 'just-chatting',
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
  });
  if (!upstream.ok) return null;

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
  for (const model of CHAINS[mode]) {
    let text = null;
    try {
      text = await tryModel(model, key, clean);
    } catch {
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
