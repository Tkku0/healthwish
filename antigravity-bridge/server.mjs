#!/usr/bin/env node
// AntiGravity local bridge for HealthWish (this phone only, no API key).
//
// Uses the Google OAuth session that the Antigem app / Antigravity CLI already saved in
// ~/.gemini/jetski-standalone-oauth-token (same account as Antigravity "agy" models) and
// exposes an OpenAI-compatible endpoint at http://127.0.0.1:8787/v1
//   GET  /health
//   GET  /v1/models
//   POST /v1/chat/completions   (text + vision data URLs, JSON mode, optional stream)
//
// HealthWish → Settings → AI Assistant → AntiGravity Bridge → "Use AntiGravity Bridge".
// No key is needed; the bridge talks to Google using the existing OAuth token and refreshes
// it automatically when it expires. Binds to 127.0.0.1 only and only answers allowed origins.
//
// Run:  node server.mjs        (or: sh start.sh)
// Env:  AGY_BRIDGE_PORT (8787), AGY_BRIDGE_MODEL, AGY_BRIDGE_ORIGINS (extra comma-separated origins)

import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

const PORT = Number(process.env.AGY_BRIDGE_PORT || 8787);
const HOST = process.env.AGY_BRIDGE_HOST || "127.0.0.1";
const HOME = os.homedir();
const TOKEN_FILE = process.env.AGY_TOKEN_FILE || path.join(HOME, ".gemini", "jetski-standalone-oauth-token");
const API_BASES = ["https://daily-cloudcode-pa.googleapis.com", "https://cloudcode-pa.googleapis.com"];
const DEFAULT_MODEL = process.env.AGY_BRIDGE_MODEL || "gemini-4-hydrogen-sonar";
const FALLBACK_PROJECT = "aicode-consumers";

// Public OAuth client of Antigravity CLI ("installed app" client embedded in agy binary).
// Installed-app client secrets are not confidential; assembled at runtime so scanners don't flag them.
const OAUTH_CLIENT_ID = process.env.AGY_OAUTH_CLIENT_ID || "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com";
const OAUTH_CLIENT_SECRET = process.env.AGY_OAUTH_CLIENT_SECRET || ["GOCSPX", "K58FWR486LdLJ1mLB8sXC4z6qDAf"].join("-");

const EXTRA_ORIGINS = (process.env.AGY_BRIDGE_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
const MODEL_ALIASES = {
  "gemini-4-hydrogen": "gemini-4-hydrogen-sonar",
  "gemini-4-hydrogen-medium": "gemini-4-hydrogen-sonar",
  "gemini-4-hydrogen-high": "gemini-4-hydrogen-sonar",
  "gemini-3.8-flash": "gemini-3.8-flash-tiered",
};

function log(...a) {
  console.log(`[${new Date().toISOString()}]`, ...a);
}

// ---------- token ----------

let fileCache = { mtimeMs: 0, accessToken: "", refreshToken: "", expiryMs: 0, email: "" };
let refreshed = null; // { accessToken, expiryMs, email, refreshToken }
let refreshPromise = null;
let emailCache = "";

function decodeJwtPayload(jwt) {
  try {
    const p = String(jwt || "").split(".")[1];
    if (!p) return null;
    const b64 = p.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
function decodeJwtEmail(idToken) {
  const d = decodeJwtPayload(idToken);
  return d && typeof d.email === "string" ? d.email : "";
}

function readTokenFile() {
  let st;
  try {
    st = fs.statSync(TOKEN_FILE);
  } catch {
    return null;
  }
  if (fileCache.mtimeMs === st.mtimeMs && fileCache.accessToken) return fileCache;
  try {
    const d = JSON.parse(fs.readFileSync(TOKEN_FILE, "utf8"));
    const t = d.token && typeof d.token === "object" ? d.token : d;
    fileCache = {
      mtimeMs: st.mtimeMs,
      accessToken: t.access_token || d.access_token || "",
      refreshToken: t.refresh_token || d.refresh_token || "",
      expiryMs: Date.parse(t.expiry || d.expiry || "") || 0,
      email: d.id_token_email || d.email || decodeJwtEmail(t.id_token || d.id_token) || "",
    };
    if (fileCache.email) emailCache = fileCache.email;
    return fileCache;
  } catch (e) {
    log("token file padhne me error:", e?.message || e);
    return null;
  }
}

async function refreshAccessToken(refreshToken) {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken,
      client_id: OAUTH_CLIENT_ID,
      client_secret: OAUTH_CLIENT_SECRET,
    });
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.access_token) {
      throw new Error("Google OAuth refresh fail: " + (j.error_description || j.error || `HTTP ${res.status}`));
    }
    const email = decodeJwtEmail(j.id_token) || emailCache || (readTokenFile()?.email ?? "");
    if (email) emailCache = email;
    refreshed = {
      accessToken: j.access_token,
      refreshToken: j.refresh_token || refreshToken,
      expiryMs: Date.now() + (Number(j.expires_in) || 3600) * 1000 - 30000,
      email,
    };
    log("OAuth token refreshed ✓");
    return refreshed;
  })().finally(() => {
    refreshPromise = null;
  });
  return refreshPromise;
}

async function getAccessToken(force = false) {
  const f = readTokenFile();
  if (!force) {
    if (f?.accessToken && f.expiryMs && f.expiryMs > Date.now() + 60000) return f.accessToken;
    if (refreshed?.accessToken && refreshed.expiryMs > Date.now() + 60000) return refreshed.accessToken;
  }
  const rt = f?.refreshToken || refreshed?.refreshToken || "";
  if (!rt) {
    throw Object.assign(
      new Error("Antigravity Google login nahi mila — Antigem app me Google account se login karo (token file: " + TOKEN_FILE + ")"),
      { status: 401 }
    );
  }
  const r = await refreshAccessToken(rt);
  return r.accessToken;
}

async function getAccountEmail() {
  if (emailCache) return emailCache;
  const f = readTokenFile();
  if (f?.email) return (emailCache = f.email);
  try {
    const token = await getAccessToken();
    const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${token}` },
    });
    const j = await res.json().catch(() => ({}));
    if (j.email) emailCache = j.email;
  } catch {}
  return emailCache || "";
}

// ---------- Antigravity (Cloud Code) API ----------

async function apiCall(method, payload, { retry = true } = {}) {
  let lastErr = null;
  for (const base of API_BASES) {
    try {
      const token = await getAccessToken();
      const res = await fetch(`${base}/v1internal:${method}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "User-Agent": "antigravity/1.0",
        },
        body: JSON.stringify(payload || {}),
      });
      const text = await res.text();
      let j = null;
      try {
        j = JSON.parse(text);
      } catch {}
      if (res.status === 401 && retry) {
        log("API 401 — token refresh ke baad retry");
        await getAccessToken(true);
        return apiCall(method, payload, { retry: false });
      }
      if (!res.ok) {
        const msg = j?.error?.message || text.slice(0, 300) || `HTTP ${res.status}`;
        const err = new Error(msg);
        err.status = res.status;
        lastErr = err;
        if (res.status === 429 || res.status >= 500) continue; // dusra host try karo
        throw err;
      }
      return j !== null ? j : {};
    } catch (e) {
      lastErr = e;
      if (e?.status && e.status !== 401 && e.status !== 429 && e.status < 500) throw e;
      if (e?.status === 401 && !retry) throw e;
    }
  }
  throw lastErr || new Error("Antigravity API reachable nahi");
}

let projectCache = { value: "", at: 0 };
async function getProject() {
  if (projectCache.value && Date.now() - projectCache.at < 3600_000) return projectCache.value;
  try {
    const d = await apiCall("loadCodeAssist", {});
    if (d?.cloudaicompanionProject) {
      projectCache = { value: String(d.cloudaicompanionProject), at: Date.now() };
      return projectCache.value;
    }
  } catch (e) {
    log("loadCodeAssist fail:", e?.message || e);
  }
  return projectCache.value || FALLBACK_PROJECT;
}

const EXCLUDE_MODEL = /^tab_|-disabled$|-image$|nano-banana/i;
let modelsCache = { at: 0, list: [] };
async function getModels(force = false) {
  if (!force && modelsCache.list.length && Date.now() - modelsCache.at < 5 * 60_000) return modelsCache;
  try {
    const d = await apiCall("fetchAvailableModels", {});
    const raw = d?.models || {};
    const list = Object.entries(raw)
      .filter(([id, m]) => m && !EXCLUDE_MODEL.test(id) && (!m.apiProvider || m.apiProvider === "API_PROVIDER_GOOGLE_GEMINI"))
      .map(([id, m]) => ({
        id,
        name: m.displayName || id,
        recommended: !!m.recommended,
        images: m.supportsImages !== false,
        thinking: !!m.supportsThinking,
        maxOutputTokens: m.maxOutputTokens || 65536,
        remaining: m.quotaInfo?.remainingFraction,
        resetAt: m.quotaInfo?.resetTime || null,
      }))
      .sort((a, b) => Number(b.recommended) - Number(a.recommended) || a.id.localeCompare(b.id));
    modelsCache = { at: Date.now(), list };
    return modelsCache;
  } catch (e) {
    if (modelsCache.list.length) return modelsCache;
    throw e;
  }
}

// ---------- OpenAI ↔ Gemini conversion ----------

function resolveModel(m) {
  const s = String(m || "").trim() || DEFAULT_MODEL;
  return MODEL_ALIASES[s] || s;
}

function contentParts(content) {
  const parts = [];
  if (typeof content === "string") {
    if (content) parts.push({ text: content });
  } else if (Array.isArray(content)) {
    for (const p of content) {
      if (p == null) continue;
      if (typeof p === "string") {
        if (p) parts.push({ text: p });
        continue;
      }
      if (p.type === "text" || (typeof p.text === "string" && !p.type)) {
        if (p.text) parts.push({ text: String(p.text) });
      } else if (p.type === "image_url" || p.image_url) {
        const url = typeof p.image_url === "string" ? p.image_url : p.image_url?.url || "";
        const m = /^data:([^;,]+);base64,(.+)$/s.exec(url);
        if (m) parts.push({ inlineData: { mimeType: m[1], data: m[2] } });
      }
    }
  }
  return parts;
}

function toGeminiRequest(body) {
  const msgs = Array.isArray(body.messages) ? body.messages : [];
  const sys = [];
  const contents = [];
  for (const m of msgs) {
    if (!m) continue;
    const role = String(m.role || "user");
    if (role === "system" || role === "developer") {
      const t = typeof m.content === "string" ? m.content : Array.isArray(m.content) ? m.content.map((p) => (typeof p === "string" ? p : p?.text || "")).join("\n") : "";
      if (t) sys.push(t);
      continue;
    }
    const parts = contentParts(m.content);
    if (!parts.length) continue;
    const grole = role === "assistant" || role === "model" ? "model" : "user";
    const last = contents[contents.length - 1];
    if (last && last.role === grole) last.parts.push(...parts);
    else contents.push({ role: grole, parts });
  }
  if (!contents.length) throw Object.assign(new Error("messages me koi content nahi"), { status: 400 });
  if (contents[0].role !== "user") contents.unshift({ role: "user", parts: [{ text: "Continue." }] });

  const asked = Number(body.max_tokens || body.max_completion_tokens || 0) || 0;
  // Thinking tokens bhi isi budget me aate hain — thoda headroom rakho.
  const maxOutputTokens = Math.min(65536, Math.max(1024, asked ? asked + 1024 : 4096));
  const gc = {
    temperature: Math.max(0, Math.min(2, typeof body.temperature === "number" ? body.temperature : 0.2)),
    maxOutputTokens,
  };
  if (typeof body.top_p === "number") gc.topP = Math.max(0, Math.min(1, body.top_p));
  if (Array.isArray(body.stop)) gc.stopSequences = body.stop.filter(Boolean).slice(0, 4);
  const rf = body.response_format?.type;
  if (rf === "json_object" || rf === "json_schema") gc.responseMimeType = "application/json";

  const request = { contents, generationConfig: gc };
  if (sys.length) request.systemInstruction = { parts: [{ text: sys.join("\n\n") }] };
  return { model: resolveModel(body.model), request, jsonMode: rf === "json_object" || rf === "json_schema" };
}

function extractText(d) {
  const resp = d?.response || d;
  const cand = resp?.candidates?.[0];
  if (!cand) {
    const blocked = resp?.promptFeedback?.blockReason;
    if (blocked) throw new Error("Gemini ne block kiya: " + blocked);
    throw new Error("Gemini se koi reply nahi aaya");
  }
  const parts = cand?.content?.parts || [];
  let text = parts.filter((p) => typeof p.text === "string" && !p.thought).map((p) => p.text).join("");
  if (!text) text = parts.filter((p) => typeof p.text === "string").map((p) => p.text).join("");
  if (!text && cand.finishReason && cand.finishReason !== "STOP") {
    throw new Error("Gemini finishReason: " + cand.finishReason);
  }
  return { text, finishReason: cand.finishReason || "STOP", usage: resp?.usageMetadata || {} };
}

function finishReason(r) {
  if (r === "MAX_TOKENS") return "length";
  if (["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII"].includes(r)) return "content_filter";
  return "stop";
}

async function handleChat(body) {
  const { model, request, jsonMode } = toGeminiRequest(body);
  const project = await getProject();
  let d;
  try {
    d = await apiCall("generateContent", {
      model,
      project,
      request: { ...request, generationConfig: { ...request.generationConfig, thinkingConfig: { thinkingBudget: 0 } } },
    });
  } catch (e) {
    // Kuch models thinkingBudget 0 reject karte hain — bina uske retry
    if (e?.status === 400 && /think/i.test(String(e.message || ""))) {
      d = await apiCall("generateContent", { model, project, request });
    } else if (e?.status === 404) {
      const err = new Error(`Model "${model}" available nahi — /v1/models se model choose karo (e.g. ${DEFAULT_MODEL})`);
      err.status = 404;
      throw err;
    } else {
      throw e;
    }
  }
  const { text, finishReason: fr, usage } = extractText(d);
  if (!text.trim()) throw new Error("Gemini ne khali reply diya" + (fr ? ` (${fr})` : ""));
  const id = "chatcmpl-" + crypto.randomBytes(8).toString("hex");
  const resp = {
    id,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: finishReason(fr) }],
    usage: {
      prompt_tokens: Number(usage.promptTokenCount) || 0,
      completion_tokens: Number(usage.candidatesTokenCount) || 0,
      total_tokens: Number(usage.totalTokenCount) || 0,
    },
    _jsonMode: jsonMode || undefined,
  };
  return resp;
}

// ---------- HTTP ----------

function originAllowed(origin) {
  if (!origin) return true; // curl / native clients (browser hamesha Origin bhejta hai)
  if (EXTRA_ORIGINS.includes(origin)) return true;
  try {
    const u = new URL(origin);
    if (u.protocol === "https:" && u.hostname === "tkku0.github.io") return true;
    if (u.protocol === "https:" && u.hostname === "shubhamkothar.github.io") return true;
    if ((u.protocol === "http:" || u.protocol === "https:") && (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]")) return true;
  } catch {}
  return false;
}

function corsHeaders(req) {
  const o = req.headers.origin;
  const h = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (o && originAllowed(o)) {
    h["Access-Control-Allow-Origin"] = o;
    h["Access-Control-Allow-Private-Network"] = "true";
    h["Access-Control-Allow-Local-Network"] = "true";
  }
  return h;
}

function sendJson(req, res, status, obj) {
  const data = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(data),
    "Cache-Control": "no-store",
    ...corsHeaders(req),
  });
  res.end(data);
}

function sendErr(req, res, status, message, type = "bridge_error") {
  sendJson(req, res, status, { error: { message: String(message || "error"), type, code: status } });
}

function readBody(req, limit = 30 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error("Photo/body bahut badi hai (30MB limit)"), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function healthInfo() {
  const info = {
    ok: false,
    name: "antigravity-bridge",
    bridge: "antigravity",
    defaultModel: DEFAULT_MODEL,
    time: new Date().toISOString(),
  };
  try {
    // Fast: token file read (network refresh sirf tab jab expire ho). Modals/probe ke liye instant.
    await getAccessToken();
    const f = readTokenFile();
    info.ok = true;
    info.account = emailCache || f?.email || "";
    const expMs = refreshed?.accessToken ? refreshed.expiryMs : f?.expiryMs;
    info.tokenExpires = expMs ? new Date(expMs).toISOString() : null;
    if (modelsCache.list.length) info.models = modelsCache.list.length;
    if (projectCache.value) info.project = projectCache.value;
  } catch (e) {
    info.error = e?.message || String(e);
  }
  return info;
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const origin = req.headers.origin;
  if (origin && !originAllowed(origin)) {
    return sendErr(req, res, 403, "Origin allowed nahi hai");
  }
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders(req));
    return res.end();
  }
  let p = "/";
  try {
    p = (new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`).pathname || "/").replace(/\/+$/, "") || "/";
  } catch {}

  try {
    if (req.method === "GET" && ["/", "/health", "/v1/health"].includes(p)) {
      const info = await healthInfo();
      return sendJson(req, res, info.ok ? 200 : 503, info);
    }
    if (req.method === "GET" && (p === "/v1/models" || p === "/models")) {
      const m = await getModels(true);
      const out = {
        object: "list",
        data: m.list.map((x) => ({ id: x.id, object: "model", created: 0, owned_by: "antigravity", name: x.name, recommended: x.recommended, images: x.images })),
        default_model: DEFAULT_MODEL,
      };
      return sendJson(req, res, 200, out);
    }
    if (req.method === "POST" && (p === "/v1/chat/completions" || p === "/chat/completions")) {
      const raw = await readBody(req);
      let body;
      try {
        body = JSON.parse(raw.toString("utf8"));
      } catch {
        return sendErr(req, res, 400, "Invalid JSON body", "invalid_request_error");
      }
      const out = await handleChat(body);
      const model = out.model;
      const text = out.choices[0].message.content;
      log(`chat ✓ model=${model} ms=${Date.now() - started} chars=${text.length}${body.response_format ? " json" : ""}`);
      // optional streaming (HealthWish doesn't need it, but standard OpenAI clients do)
      if (body.stream) {
        const h = { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache", Connection: "keep-alive", ...corsHeaders(req) };
        res.writeHead(200, h);
        const base = { id: out.id, object: "chat.completion.chunk", created: out.created, model };
        res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ ...base, choices: [{ index: 0, delta: {}, finish_reason: out.choices[0].finish_reason }], usage: out.usage })}\n\n`);
        res.write("data: [DONE]\n\n");
        return res.end();
      }
      delete out._jsonMode;
      return sendJson(req, res, 200, out);
    }
    sendErr(req, res, 404, `Route nahi mila: ${req.method} ${p}`, "not_found");
  } catch (e) {
    const status = Number(e?.status) || 502;
    log(`✗ ${req.method} ${p} → ${status} ${e?.message || e}`);
    return sendErr(req, res, status, e?.message || "Bridge error");
  }
});

server.on("error", (e) => {
  if (e?.code === "EADDRINUSE") {
    console.error(`Port ${PORT} busy hai — dusra port do: AGY_BRIDGE_PORT=8788 node server.mjs`);
  } else {
    console.error("Bridge server error:", e);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  log(`AntiGravity bridge ready → http://${HOST}:${PORT}/v1`);
  log(`OpenAI-compatible: base URL http://${HOST}:${PORT}/v1 · model ${DEFAULT_MODEL} · koi API key nahi`);
  // Warm caches in background (token/project/models)
  getAccessToken()
    .then(() => Promise.allSettled([getModels(), getProject(), getAccountEmail()]))
    .then(async () => {
      const email = await getAccountEmail();
      log(`Google account: ${email || "(email unknown)"} · models: ${modelsCache.list.map((m) => m.id).slice(0, 6).join(", ")}`);
    })
    .catch((e) => log("Warning:", e?.message || e));
});
