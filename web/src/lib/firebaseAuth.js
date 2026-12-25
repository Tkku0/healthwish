// Firebase Identity Toolkit REST auth — koi SDK nahi, chhota rakhne ke liye.
// Token ke saath Firestore REST calls ko Authorization: Bearer ... me laga diya jayega.

const KEY = "AIzaSyCoi_9edMNxWd__lBHb0Kj2sPHOXDaHOiI";
const SIGNUP = `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${KEY}`;
const SIGNIN = `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${KEY}`;
const REFRESH = `https://securetoken.googleapis.com/v1/token?key=${KEY}`;

const K_UID = "hw_auth_uid";
const K_REFRESH = "hw_auth_refresh";
const K_EMAIL = "hw_auth_email";
const K_TOKEN = "hw_auth_token"; // short-lived, session me cache
const K_EXP = "hw_auth_exp";
const K_PROVIDER = "hw_auth_provider"; // "password" | "google_native"
const K_NAME = "hw_auth_name";

function jerr(data, fallback) {
  const e = data && data.error && data.error.message ? data.error.message : fallback || "Network error";
  return String(e).replace(/_/g, " ").slice(0, 140);
}

function nativeAuth() {
  return typeof window !== "undefined" && window.AndroidAuth ? window.AndroidAuth : null;
}

export function isNativeGoogleAvailable() {
  return !!nativeAuth();
}

export function isGoogleAuthConfigured() {
  const na = nativeAuth();
  if (!na) return false;
  try { return !!na.isGoogleConfigured(); } catch { return false; }
}

async function idslot(endpoint, body) {
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await res.json();
  if (!res.ok || !d.idToken) throw new Error(jerr(d));
  return d;
}

export function getSession() {
  const uid = localStorage.getItem(K_UID);
  const email = localStorage.getItem(K_EMAIL);
  if (!uid) return null;
  return {
    uid,
    email: email || "",
    provider: localStorage.getItem(K_PROVIDER) || "password",
    displayName: localStorage.getItem(K_NAME) || "",
  };
}

function storeNativeSession(data) {
  if (!data || !data.uid) return null;
  localStorage.setItem(K_UID, data.uid);
  localStorage.setItem(K_EMAIL, String(data.email || "").trim().toLowerCase());
  localStorage.setItem(K_PROVIDER, data.provider || "google_native");
  if (data.displayName) localStorage.setItem(K_NAME, String(data.displayName));
  if (data.idToken) {
    localStorage.setItem(K_TOKEN, data.idToken);
    localStorage.setItem(K_EXP, String(Math.floor(Date.now() / 1000) + Number(data.expiresIn || 3300)));
  }
  localStorage.removeItem(K_REFRESH);
  return getSession();
}

function requestNativeToken() {
  const na = nativeAuth();
  if (!na) return Promise.reject(new Error("Native auth unavailable"));
  return new Promise((resolve, reject) => {
    const id = `tok_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    window.__hwTokenCbs = window.__hwTokenCbs || {};
    const timer = setTimeout(() => {
      delete window.__hwTokenCbs[id];
      reject(new Error("Google token refresh timeout"));
    }, 15000);
    window.__hwTokenCbs[id] = (ok, payload) => {
      clearTimeout(timer);
      delete window.__hwTokenCbs[id];
      if (!ok) return reject(new Error(String(payload || "Session expired — dobara login karo")));
      try {
        const d = typeof payload === "string" ? JSON.parse(payload) : payload;
        if (d && d.idToken) {
          localStorage.setItem(K_TOKEN, d.idToken);
          localStorage.setItem(K_EXP, String(Math.floor(Date.now() / 1000) + Number(d.expiresIn || 3300)));
          if (d.uid) localStorage.setItem(K_UID, d.uid);
          if (d.email) localStorage.setItem(K_EMAIL, String(d.email).trim().toLowerCase());
          resolve(d.idToken);
        } else {
          reject(new Error("Empty Google token"));
        }
      } catch (e) {
        reject(new Error(String(e.message || e)));
      }
    };
    try {
      na.refreshIdToken(id);
    } catch (e) {
      clearTimeout(timer);
      delete window.__hwTokenCbs[id];
      reject(e);
    }
  });
}

export async function getValidToken() {
  const sess = getSession();
  if (!sess) return null;
  const exp = Number(localStorage.getItem(K_EXP) || 0);
  if (exp && Date.now() / 1000 < exp - 120) {
    const t = localStorage.getItem(K_TOKEN);
    if (t) return t;
  }
  if (sess.provider === "google_native" && nativeAuth()) {
    return requestNativeToken();
  }
  return refresh();
}

export async function refresh() {
  if (localStorage.getItem(K_PROVIDER) === "google_native" && nativeAuth()) {
    return requestNativeToken();
  }
  const rt = localStorage.getItem(K_REFRESH);
  if (!rt) return null;
  const res = await fetch(REFRESH, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "refresh_token", refresh_token: rt }),
  });
  const d = await res.json();
  if (!res.ok) {
    if ((d.error && d.error.message === "INVALID_REFRESH_TOKEN") || /TOKEN_EXPIRED|USER_DISABLED|INVALID/i.test(String(d.error && d.error.message))) {
      logout(); // session khatam — dobara login
    }
    throw new Error(jerr(d, "Session expired — dobara login karo"));
  }
  localStorage.setItem(K_TOKEN, d.id_token);
  localStorage.setItem(K_EXP, String(Math.floor(Date.now() / 1000) + Number(d.expires_in || 3600)));
  localStorage.setItem(K_REFRESH, d.refresh_token);
  localStorage.setItem(K_UID, d.user_id);
  return d.id_token;
}

export async function emailAuth(email, password, isSignup = false) {
  const d = await idslot(isSignup ? SIGNUP : SIGNIN, { email, password, returnSecureToken: true });
  localStorage.setItem(K_TOKEN, d.idToken);
  localStorage.setItem(K_EXP, String(Math.floor(Date.now() / 1000) + Number(d.expiresIn || 3600)));
  localStorage.setItem(K_REFRESH, d.refreshToken);
  localStorage.setItem(K_UID, d.localId);
  localStorage.setItem(K_EMAIL, email.trim().toLowerCase());
  localStorage.setItem(K_PROVIDER, "password");
  localStorage.removeItem(K_NAME);
  // Mirror email/password sign-in into native FirebaseAuth when inside Android so Firebase AI Logic has a real auth session too
  const na = nativeAuth();
  if (na && na.signInWithEmailQuiet) {
    try { na.signInWithEmailQuiet(email.trim(), password); } catch {}
  }
  return getSession();
}

export function googleAuth() {
  const na = nativeAuth();
  if (!na) return Promise.reject(new Error("Google Sign-In Android app me supported hai"));
  return new Promise((resolve, reject) => {
    window.__hwGoogleAuthCb = (ok, payload) => {
      delete window.__hwGoogleAuthCb;
      if (!ok) return reject(new Error(String(payload || "Google login cancel/fail hua")));
      try {
        const d = typeof payload === "string" ? JSON.parse(payload) : payload;
        const sess = storeNativeSession(d);
        if (!sess) return reject(new Error("Google account data nahi mila"));
        resolve(sess);
      } catch (e) {
        reject(new Error(String(e.message || e)));
      }
    };
    try {
      na.signInWithGoogle();
    } catch (e) {
      delete window.__hwGoogleAuthCb;
      reject(e);
    }
  });
}

export function logout() {
  for (const k of [K_UID, K_REFRESH, K_EMAIL, K_TOKEN, K_EXP, K_PROVIDER, K_NAME]) localStorage.removeItem(k);
  const na = nativeAuth();
  if (na && na.signOut) {
    try { na.signOut(); } catch {}
  }
}
