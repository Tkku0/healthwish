# AntiGravity Bridge (HealthWish AI — bina API key)

Ye ek chhota local server hai jo **isi phone** par chalta hai. Ye Antigem app ke Google login
(Antigravity `agy` OAuth session) ko use karke Gemini models tak requests bhejta hai, aur HealthWish
ke liye OpenAI-compatible endpoint banata hai:

```
http://127.0.0.1:8787/v1
```

- Koi Google API key / custom API key nahi.
- HealthWish ka login pehle jaisa **email/password** hi rahega — Google sirf AI models ke liye.
- Food photo scanner (vision), auto kcal/macros, Coach — sab isi bridge se ho sakta hai.
- Bridge `127.0.0.1` par hi sunta hai (LAN/Internet par nahi) aur sirf HealthWish pages
  (`https://tkku0.github.io`) + localhost origins ko CORS deta hai.

## Kaise chalao (phone par)

1. Antigem app kholo aur ensure karo ki Google account logged in hai (jisse Antigravity models chalte hain).
2. Terminal / Antigem terminal me:
   ```sh
   cd .../projects/healthwish/antigravity-bridge
   sh start.sh
   ```
   Ya seedha:
   ```sh
   node server.mjs
   ```
   Check: `sh start.sh status` → ONLINE + account email dikhega.
3. HealthWish kholo (`https://tkku0.github.io/healthwish/`) → **Settings → AI Assistant ✨ →
   AntiGravity Bridge** card → **Use AntiGravity Bridge**. Model dropdown me se koi model choose karo
   (default `gemini-4-hydrogen-sonar`). Bas — `Test 🔌` se confirm kar lo.
4. Agar Chrome local network permission maange ("Allow this site to access devices on your local
   network?"), **Allow** karo.

Band karna ho: `sh start.sh stop`.

> Ye bridge phone boot/app restart ke baad khud start nahi hota — Antigem app/Termux kholkar
> `sh start.sh` dobara chala lo. Antigem app band ho to Google token refresh/network band ho sakta hai.

## Kya-kya support karta hai

| Endpoint | Kaam |
|---|---|
| `GET /health` | Bridge + Google account + token status |
| `GET /v1/models` | Antigravity account ke available models (Gemini) |
| `POST /v1/chat/completions` | OpenAI-compatible chat; text, `image_url` (data URL, vision), `response_format: json_object`, `stream: true` |

Model aliases: `gemini-4-hydrogen` / `gemini-4-hydrogen-medium` / `gemini-4-hydrogen-high`
→ `gemini-4-hydrogen-sonar`; `gemini-3.8-flash` → `gemini-3.8-flash-tiered`.

## Kaam kaise karta hai (technical)

1. Token source: `~/.gemini/jetski-standalone-oauth-token` (same file jo Antigem/Antigravity
   Google login ke baad likhta hai). Expire hone par bridge embedded public OAuth client se
   `oauth2.googleapis.com/token` par refresh kar leta hai (in-memory, token kisi external server par nahi jata).
2. Google API: `daily-cloudcode-pa.googleapis.com/v1internal:generateContent`
   (fallback: `cloudcode-pa.googleapis.com`), `loadCodeAssist` se project (`aicode-consumers`),
   `fetchAvailableModels` se models.
3. Binding: `127.0.0.1:8787` only. Extra origins chahiye to `AGY_BRIDGE_ORIGINS=https://my-site.example` env do.
   Port badalna ho to `AGY_BRIDGE_PORT=8788 sh start.sh` aur HealthWish card me URL update karo.

## Troubleshooting

- **"Antigravity Google login nahi mila"** → Antigem app me Google login karo / Antigravity model ek baar
  chalao taaki token file bane.
- **Model 404** → `/v1/models` se available model chuno (list HealthWish card me bhi aati hai).
- **HealthWish me fetch fail / mixed-content / local network error** → Chrome me local network permission
  Allow karo; page ko ek baar hard reload karo.
- **Port busy** → `AGY_BRIDGE_PORT=8788 sh start.sh` aur HealthWish card me `http://127.0.0.1:8788/v1`.
- **Logs** → `antigravity-bridge/bridge.log`.

Note: Ye official Google API nahi hai — Antigravity CLI ke internal OAuth/Cloud Code endpoints use karta
hai (jaise Antigem app karta hai). `agy` update se endpoints/model names badal sakte hain.
