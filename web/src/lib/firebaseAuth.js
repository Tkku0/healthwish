// Firebase Auth — Google sign-in + email/password via the Firebase JS SDK.
// Session keys stay in localStorage (same shape as before) so Firestore REST calls just keep working.
// Legacy REST refresh is kept as fallback for sessions created before the SDK switch.
import {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signInWithPopup,
  GoogleAuthProvider, signOut,
} from "firebase/auth";
import { getFirebaseAuth, firebaseConfig } from "./firebaseClient.js";

const REFRESH = `https://securetoken.googleapis.com/v1/token?key=${firebaseConfig.apiKey}`;

const K_UID = "hw_auth_uid";
const K_REFRESH = "hw_auth_refresh";
const K_EMAIL = "hw_auth_email";
const K_TOKEN = "hw_auth_token"; // short-lived, session me cache
const K_EXP = "hw_auth_exp";

function jerr(data, fallback) {
  const e = data && data.error && data.error.message ? data.error.message : fallback || "Network error";
  return String(e).replace(/_/g, " ").slice(0, 140);
}

function jwtExp(token) {
  try {
    const p = JSON.parse(atob(String(token).split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return Number(p.exp) || Math.floor(Date.now() / 1000) + 3000;
  } catch {
    return Math.floor(Date.now() / 1000) + 3000;
  }
}

function saveSession({ token, refreshToken, uid, email }) {
  if (token) {
    localStorage.setItem(K_TOKEN, token);
    localStorage.setItem(K_EXP, String(jwtExp(token)));
  }
  if (refreshToken) localStorage.setItem(K_REFRESH, refreshToken);
  if (uid) localStorage.setItem(K_UID, uid);
  if (email) localStorage.setItem(K_EMAIL, String(email).trim().toLowerCase());
}

function clearSession() {
  for (const k of [K_UID, K_REFRESH, K_EMAIL, K_TOKEN, K_EXP]) localStorage.removeItem(k);
}

function mapAuthError(e) {
  const code = String(e?.code || "");
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/i.test(code)) return new Error("INVALID_LOGIN");
  if (code === "auth/too-many-requests") return new Error("Bahut zyada tries — thodi der baad try karo");
  if (code === "auth/email-already-in-use") return new Error("Email already registered — login karo");
  if (code === "auth/weak-password") return new Error("Password kam se kam 6 chars");
  if (code === "auth/network-request-failed") return new Error("Network error — internet check karo");
  if (code === "auth/operation-not-allowed") return new Error("Ye sign-in method Firebase console me enable nahi hai");
  if (code === "auth/unauthorized-domain") return new Error("Ye domain Firebase Auth authorized domains me add nahi hai");
  if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") return new Error("Google popup band ho gaya");
  if (code === "auth/popup-blocked") return new Error("Browser ne popup block kiya — popup allow karo");
  return new Error(String(e?.message || code || "Auth fail").replace(/^Firebase:\s*/, "").slice(0, 140));
}

export function getSession() {
  const uid = localStorage.getItem(K_UID);
  const email = localStorage.getItem(K_EMAIL);
  if (!uid) return null;
  return { uid, email: email || "" };
}

export function isSignedIn() {
  return !!getSession();
}

export async function getValidToken() {
  if (!getSession()) return null;
  try {
    const auth = getFirebaseAuth();
    if (auth.authStateReady) await auth.authStateReady();
    const u = auth.currentUser;
    if (u) {
      const token = await u.getIdToken();
      saveSession({ token, uid: u.uid, email: u.email || localStorage.getItem(K_EMAIL) || "" });
      return token;
    }
  } catch {}
  const exp = Number(localStorage.getItem(K_EXP) || 0);
  if (exp && Date.now() / 1000 < exp - 120) {
    const t = localStorage.getItem(K_TOKEN);
    if (t) return t;
  }
  return refresh();
}

// legacy REST refresh — only for old sessions that have a refresh token but no SDK user
export async function refresh() {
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
  saveSession({ token: d.id_token, refreshToken: d.refresh_token, uid: d.user_id, email: localStorage.getItem(K_EMAIL) || "" });
  return d.id_token;
}

export async function emailAuth(email, password, isSignup = false) {
  const auth = getFirebaseAuth();
  try {
    const cred = isSignup
      ? await createUserWithEmailAndPassword(auth, email, password)
      : await signInWithEmailAndPassword(auth, email, password);
    const u = cred.user;
    saveSession({ token: await u.getIdToken(), refreshToken: u.refreshToken, uid: u.uid, email: u.email || email });
    return getSession();
  } catch (e) {
    throw mapAuthError(e);
  }
}

// Google popup sign-in; returns the local session {uid, email}
export async function googleAuth() {
  try {
    const auth = getFirebaseAuth();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const cred = await signInWithPopup(auth, provider);
    const u = cred.user;
    saveSession({ token: await u.getIdToken(), refreshToken: u.refreshToken, uid: u.uid, email: u.email || "" });
    return getSession();
  } catch (e) {
    throw mapAuthError(e);
  }
}

export function logout() {
  clearSession();
  firebaseSignOut();
}
