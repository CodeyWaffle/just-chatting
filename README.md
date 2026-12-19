# just-chatting

A casual one-on-one chat page, deployed on Cloudflare Pages.

- `index.html` — the static chat page. It contains no API key.
- `functions/api/chat.js` — a Cloudflare Pages Function (`POST /api/chat`)
  that forwards chat requests to OpenRouter.

The OpenRouter key is stored only as the `OPENROUTER_API_KEY` secret in the
Cloudflare Pages project settings (Settings → Variables and secrets,
Production). It must never be committed to this repository or put in
`index.html`. The model and generation settings are fixed in the function,
so the proxy cannot be used to call other models with the key.
