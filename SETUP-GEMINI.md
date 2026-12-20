# Gemini via Firebase AI Logic — console setup (one time)

HealthWish web me app login **pehle jaisa email/password** hi hai — Google login nahi.
Google/Firebase sirf **AI ke liye** use hota hai: login karne ke baad food photo scanner, auto-calorie/macros,
Coach — sab Firebase AI Logic ke through Gemini se automatically chalte hain, koi custom API key nahi.
Purana custom API setup saved rahe to wo **fallback** ban jata hai.

Code ready hai. Neeche ke Firebase console steps ek baar karne hain (project `healthwish-6ca22`).

## 1. Web app register karo (appId lo)
1. **Project settings → General → Your apps → Add app → Web**
2. Nickname: `healthwish-web` → Register app.
3. Copy karo `appId` (`1:160938642203:web:...`) aur `apiKey`, `authDomain`, `projectId`.

## 2. Firebase AI Logic on karo
1. **Build → AI Logic → Get started**
2. Gemini API provider: **Gemini Developer API** (free Spark plan — no billing).
3. Isse `firebasevertexai.googleapis.com` API enable ho jati hai.

## 3. App Check (reCAPTCHA Enterprise) register karo
Firebase AI Logic 2 Nov 2026 se App Check enforce karta hai — App Check key ke bina requests 403 fail hongi.

1. **Build → App Check → Apps → Add app** → apna web app choose karo.
2. Provider: **reCAPTCHA Enterprise** → create score-based key (checkbox challenge OFF).
   Domains: `shubhamkothar.github.io` (local testing ke liye alag se `localhost` add karo).
3. Copy **site key**.
4. **App Check → APIs** → Firebase AI Logic → Enforce (auto-enforced hota hai, confirm kar lo).

Local dev: browser console me App Check debug token print hoga — use **App Check → Apps → Manage debug tokens** me add karo
(ya `VITE_APPCHECK_DEBUG_TOKEN` env se pass karo).

## 4. Do public IDs daalo (API key NAHI)

`appId` aur reCAPTCHA site key **secret nahi hain** — public identifiers hain.
Do tareeke:

**A) App ke andar se (sabse aasan, rebuild nahi chahiye):**
Settings → AI Assistant → Gemini AI card → off hone par 2 fields dikhte hain
(`Firebase Web App ID` + `App Check reCAPTCHA Enterprise site key`) → paste karo → **Save & Reload**.
Bas — login karte hi Gemini on.

**B) GitHub repo Variables (sab devices / fresh install ke liye):**
Settings → Secrets and variables → Actions → Variables:
`VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`,
`VITE_FIREBASE_APP_ID`, `VITE_APPCHECK_SITE_KEY` → push to `main` (deploy hota hai).

## 5. Use kaise hota hai
- Login pehle jaisa: email/password. Google login button nahi hai.
- Login karte hi Gemini automatic on (existing Firebase Auth session + App Check).
- Settings → AI card me `✨ Gemini AI (Firebase AI Logic)` dikhega, model default `gemini-4-hydrogen`
  (badalna ho to model field me badal ke Save karo).

## Missing setup ho to?
Settings me amber warning dikhegi ki kya missing hai (`Web appId` ya `App Check reCAPTCHA Enterprise site key`).
Jab tak poori setup nahi, AI purane custom API se chalega (agar saved hai), warna manual mode.
