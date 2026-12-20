// Firebase client for the web PWA — Google sign-in (Firebase Auth) + Gemini via Firebase AI Logic
// + App Check (reCAPTCHA Enterprise). Firebase web config + reCAPTCHA site key are public by design.
//
// Values come from Vite env (GitHub Actions repo Variables / .env.local) with safe defaults:
//   VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_APP_ID
//   VITE_APPCHECK_SITE_KEY (reCAPTCHA Enterprise site key registered for this web app in App Check)
import { getApps, initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "firebase/app-check";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from "firebase/auth";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";

const env = (typeof import.meta !== "undefined" && import.meta.env) || {};

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || "AIzaSyCoi_9edMNxWd__lBHb0Kj2sPHOXDaHOiI",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "healthwish-6ca22.firebaseapp.com",
  projectId: env.VITE_FIREBASE_PROJECT_ID || "healthwish-6ca22",
  // Web app registration in Firebase console > Project settings > Your apps > Web app.
  // Empty until the web app exists in the project (Auth + AI Logic need it).
  appId: env.VITE_FIREBASE_APP_ID || "",
};

// App Check reCAPTCHA Enterprise site key (Firebase console > App Check > Apps > Web app).
export const RECAPTCHA_SITE_KEY = env.VITE_APPCHECK_SITE_KEY || "";

export const DEFAULT_GEMINI_MODEL = "gemini-4-hydrogen";
const GEMINI_MODEL_KEY = "hw_gemini_model";

let _app = null;
let _ai = null;
let _auth = null;
let _appCheckTried = false;

export function getFirebaseApp() {
  if (_app) return _app;
  _app = getApps()[0] || initializeApp(firebaseConfig);
  if (!_appCheckTried && typeof window !== "undefined" && RECAPTCHA_SITE_KEY) {
    _appCheckTried = true;
    try {
      const host = window.location.hostname;
      const isLocal = host === "localhost" || host === "127.0.0.1";
      if (!self.FIREBASE_APPCHECK_DEBUG_TOKEN) {
        if (env.VITE_APPCHECK_DEBUG_TOKEN) self.FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN;
        else if (isLocal) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      }
      initializeAppCheck(_app, {
        provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY),
        isTokenAutoRefreshEnabled: true,
      });
    } catch (e) {
      console.warn("App Check init failed:", e?.message || e);
    }
  }
  return _app;
}

export function getFirebaseAuth() {
  if (!_auth) _auth = getAuth(getFirebaseApp());
  return _auth;
}

// true when Firebase AI Logic can actually be called (web app registered + App Check key present)
export function isGeminiReady() {
  return !!(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId && RECAPTCHA_SITE_KEY);
}

export function geminiMissingParts() {
  const missing = [];
  if (!firebaseConfig.appId) missing.push("Web appId (Firebase console > Project settings > Web app)");
  if (!RECAPTCHA_SITE_KEY) missing.push("App Check reCAPTCHA Enterprise site key");
  return missing;
}

export function getGeminiModelName() {
  try { return localStorage.getItem(GEMINI_MODEL_KEY) || DEFAULT_GEMINI_MODEL; }
  catch { return DEFAULT_GEMINI_MODEL; }
}

export function setGeminiModelName(name) {
  try {
    const v = String(name || "").trim();
    if (v) localStorage.setItem(GEMINI_MODEL_KEY, v);
    else localStorage.removeItem(GEMINI_MODEL_KEY);
  } catch {}
}

function getAIInstance() {
  if (!_ai) {
    _ai = getAI(getFirebaseApp(), {
      backend: new GoogleAIBackend(),
      useLimitedUseAppCheckTokens: true,
    });
  }
  return _ai;
}

// data:image/jpeg;base64,xxx -> { inlineData: { mimeType, data } }
function dataUrlToPart(url) {
  const m = /^data:([^;,]+);base64,(.+)$/.exec(String(url || ""));
  if (!m) return null;
  return { inlineData: { mimeType: m[1], data: m[2] } };
}

// OpenAI-style chat body -> Gemini contents (keeps the rest of ai.js untouched)
function bodyToGemini(body) {
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const system = msgs.filter((m) => m.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : (m.content || []).map((p) => p.text || "").join("\n")))
    .join("\n\n");
  const contents = [];
  for (const m of msgs) {
    if (m.role === "system") continue;
    const parts = [];
    if (typeof m.content === "string") parts.push({ text: m.content });
    else if (Array.isArray(m.content)) {
      for (const p of m.content) {
        if (p.type === "text") parts.push({ text: p.text || "" });
        else if (p.type === "image_url") {
          const part = dataUrlToPart(p.image_url?.url);
          if (part) parts.push(part);
        }
      }
    }
    if (parts.length) contents.push({ role: m.role === "assistant" ? "model" : "user", parts });
  }
  return { system, contents };
}

export async function geminiGenerateFromBody(body, modelName) {
  const { system, contents } = bodyToGemini(body);
  if (!contents.length) throw new Error("Gemini: koi message nahi");
  const generationConfig = {
    temperature: typeof body.temperature === "number" ? body.temperature : 0.2,
    maxOutputTokens: Number(body.max_tokens) || 2048,
  };
  if (body.response_format && body.response_format.type === "json_object") {
    generationConfig.responseMimeType = "application/json";
  }
  const model = getGenerativeModel(getAIInstance(), {
    model: modelName || getGeminiModelName(),
    ...(system ? { systemInstruction: system } : {}),
    generationConfig,
  });
  const result = await model.generateContent({ contents });
  return result.response.text();
}

export async function googleSignIn() {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function firebaseSignOut() {
  try { await signOut(getFirebaseAuth()); } catch {}
}
