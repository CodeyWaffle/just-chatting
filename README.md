# just-chatting

A casual one-on-one chat page, deployed on Cloudflare Pages.

- `index.html` — the static chat page. It contains no API key.
- `functions/api/chat.js` — a Cloudflare Pages Function (`POST /api/chat`)
  that forwards chat requests to OpenRouter.

The OpenRouter key is stored only as the `OPENROUTER_API_KEY` secret in the
Cloudflare Pages project settings (Settings → Variables and secrets,
Production). It must never be committed to this repository or put in
`index.html`. The models and generation settings are fixed in the function,
so the proxy cannot be used to call other models with the key.

Fallback chain, tried in order (all free OpenRouter chat models):
Nemotron 3.5 Super VL → Gemma 4 31B → GLM 5.3 → LFM3-1.7B. When a reply
comes from the small LFM3 model, the page shows “quality might worsen”.
If every model fails, the page shows “server unavailable”.
