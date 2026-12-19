// Cloudflare Pages Function: POST /api/chat
// The OpenRouter key lives only in the OPENROUTER_API_KEY secret
// (Pages project > Settings > Variables and secrets). It is never
// sent to the browser or stored in this repository.

const MODEL = 'nvidia/nemotron-3.5-super-vl:free';
const MAX_MESSAGES = 41;
const MAX_MESSAGE_CHARS = 4000;
const MAX_TOTAL_CHARS = 24000;

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export async function onRequestPost(context) {
  const key = context.env.OPENROUTER_API_KEY;
  if (!key) return json({ error: 'chat_unavailable' }, 500);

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

  // Model and generation settings are fixed here, server-side, so the
  // proxy cannot be used to call other (paid) models with this key.
  const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': 'Bearer ' + key,
      'X-Title': 'just-chatting',
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 1,
      max_tokens: 400,
      reasoning: { enabled: false },
      messages: clean,
    }),
  });

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: { 'Content-Type': 'application/json' },
  });
}
