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

The menu's chat selection routes each chat to a different model, and the
page never sees model names — it only sends the selection. “I wanna think
deep” goes to Nemotron 3.5 Super VL, “Discuss normal topics” to GLM 5.3,
and “Just wanna chat without stress” to LFM3-1.7B, each with the other
free models (including Gemma 4 31B) as fallbacks if it fails. When a
reply falls back to the small LFM3 model outside the light selection, the
page shows “chat quality might worsen”. If every model fails, the page
shows “server unavailable”.
