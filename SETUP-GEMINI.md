# Gemini via Google login — Firebase console setup (one time)

HealthWish web ab **Google account login + Firebase AI Logic (Gemini)** support karta hai.
Login ke baad food photo scanner, auto-calorie/macros, Coach, sab Gemini se automatically chalte hain —
custom API key ki zaroorat nahi. Purana custom API setup saved rahe to wo **fallback** ban jata hai.

Code ready hai. Neeche ke Firebase console steps ek baar karne hain (project `healthwish-6ca22`).

## 1. Google sign-in enable karo
1. Firebase console → project `healthwish-6ca22` → **Build → Authentication → Sign-in method**
2. **Google** provider → Enable → support email choose karo → Save.
3. **Authentication → Settings → Authorized domains** → Add domain: `shubhamkothar.github.io`
   (`localhost` default me hota hai.)

## 2. Web app register karo (appId lo)
1. **Project settings → General → Your apps → Add app → Web**
2. Nickname: `healthwish-web` → Register app.
3. Copy karo `appId` (`1:160938642203:web:...`) aur `apiKey`, `authDomain`, `projectId`.

## 3. Firebase AI Logic on karo
1. **Build → AI Logic → Get started**
2. Gemini API provider: **Gemini Developer API** (free Spark plan — no billing).
3. Isse `firebasevertexai.googleapis.com` API enable ho jati hai.

## 4. App Check (reCAPTCHA Enterprise) register karo
Firebase AI Logic 2 Nov 2026 se App Check enforce karta hai — App Check key ke bina requests 403 fail hongi.

1. **Build → App Check → Apps → Add app** → apna web app choose karo.
2. Provider: **reCAPTCHA Enterprise** → create score-based key (checkbox challenge OFF).
   Domains: `shubhamkothar.github.io` (local testing ke liye alag se `localhost` add karo).
3. Copy **site key**.
4. **App Check → APIs** → Firebase AI Logic → Enforce (auto-enforced hota hai, confirm kar lo).

Local dev: browser console me App Check debug token print hoga — use **App Check → Apps → Manage debug tokens** me add karo
(ya `VITE_APPCHECK_DEBUG_TOKEN` env se pass karo).

## 5. Values daalo

GitHub repo → **Settings → Secrets and variables → Actions → Variables** (New repository variable):

| Variable | Value |
|---|---|
| `VITE_FIREBASE_API_KEY` | Firebase web config ka `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `healthwish-6ca22.firebaseapp.com` |
| `VITE_FIREBASE_PROJECT_ID` | `healthwish-6ca22` |
| `VITE_FIREBASE_APP_ID` | web app ka `appId` |
| `VITE_APPCHECK_SITE_KEY` | reCAPTCHA Enterprise site key |

Ya local build ke liye `web/.env.local` me wahi `VITE_...` lines daalo.
Push to `main` → `Deploy Web` workflow build karke GitHub Pages pe deploy kar dega.

## 6. Use kaise hota hai
- Login screen pe **Sign in with Google** (ya email/password).
- Settings → AI card me `✨ Google account → Gemini (automatic)` dikhega, model default `gemini-4-hydrogen`
  (badalna ho to model field me badal ke Save karo).
- Google login wahi email use kare jo couple me member hai (ya Settings → Couple Access me partner email add karo),
  warna Firestore membership check fail karega.

## Missing setup ho to?
Settings me amber warning dikhegi ki kya missing hai (`Web appId` ya `App Check reCAPTCHA Enterprise site key`).
Jab tak poori setup nahi, Google login chalega par AI purane custom API se chalega (agar saved hai), warna manual mode.
