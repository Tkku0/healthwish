// Browser-side AI client — OpenAI-compatible providers (Gemini/OpenAI/Groq/OpenRouter/DeepSeek/Custom).
// Key localStorage me rehti hai; request seedha provider ko jati hai (koi beech ka server nahi).

const PREFS = {
  base: "hw_ai_base",
  key: "hw_ai_key",
  model: "hw_ai_model",
  prompt: "hw_ai_prompt",
};

// One-time cleanup: remove settings left behind by removed AI bridge / Firebase Gemini experiments.
try {
  if (localStorage.getItem("hw_ai_bridge") === "1") {
    for (const k of ["hw_ai_base", "hw_ai_key", "hw_ai_model"]) localStorage.removeItem(k);
  }
  for (const k of ["hw_ai_bridge", "hw_gemini_model", "hw_fb_appid", "hw_fb_recaptcha"]) localStorage.removeItem(k);
} catch {}

export const PRESETS = {
  "Gemini (Google AI Studio)": ["https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash"],
  OpenAI: ["https://api.openai.com/v1", "gpt-4o-mini"],
  Groq: ["https://api.groq.com/openai/v1", "openai/gpt-oss-120b"],
  OpenRouter: ["https://openrouter.ai/api/v1", "meta-llama/llama-3.3-70b-instruct"],
  DeepSeek: ["https://api.deepseek.com/v1", "deepseek-chat"],
};

// Default nutrition rules (Android app jaisa — IFCT-grounded)
export const DEFAULT_RULES =
  "You are an Indian Food Calorie Calculator. Estimate calories as accurately as possible " +
  "using Indian food data, preferably ICMR-NIN Indian Food Composition Tables (IFCT 2017). " +
  "Understand Hindi, Hinglish and English food entries. Always use realistic Indian portions, " +
  "never Western serving sizes. Prefer grams/ml when provided. For roti, rice, dal, sabzi, biryani etc., " +
  "calculate from realistic cooked/raw weight. Include cooking oil, ghee, butter, sugar and gravy when relevant. " +
  "For mixed dishes break into ingredients/components, calculate separately, then total. " +
  "For '1 katori', '1 plate', '1 bowl' estimate a realistic Indian portion. " +
  "Never use random generic values when food can be calculated from ingredients/portion. " +
  "Never claim false precision — give your best single integer estimate. " +
  "Don't ask questions unless missing info changes the result a lot. Keep a balanced, non-restrictive tone. " +
  "CRITICAL OUTPUT RULE: your entire reply must be ONLY the single JSON object asked for in the system message — " +
  "no headings, no emojis, no ranges, no extra text. The app parses it automatically and maintains daily totals itself.";

const SHARED_CACHE = "hw_shared_ai";

export function storeShared(cfg) {
  try {
    localStorage.setItem(SHARED_CACHE, JSON.stringify(cfg || null));
  } catch {}
}

export function clearShared() {
  localStorage.removeItem(SHARED_CACHE);
}

function sharedCfg() {
  try {
    const c = JSON.parse(localStorage.getItem(SHARED_CACHE) || "null");
    return c && c.key && c.key.length >= 4 && c.baseUrl ? c : null;
  } catch {
    return null;
  }
}

export function getAI() {
  const sh = sharedCfg();
  return {
    baseUrl: localStorage.getItem(PREFS.base) || (sh && sh.baseUrl) || "",
    apiKey: localStorage.getItem(PREFS.key) || (sh && sh.key) || "",
    model: localStorage.getItem(PREFS.model) || (sh && sh.model) || "",
    prompt: localStorage.getItem(PREFS.prompt) || (sh && sh.prompt) || DEFAULT_RULES,
  };
}

export function usingShared() {
  return !!!localStorage.getItem(PREFS.key) && !!sharedCfg();
}

export function saveAI({ baseUrl, apiKey, model, prompt }) {
  if (baseUrl != null) localStorage.setItem(PREFS.base, baseUrl.trim().replace(/\/+$/, ""));
  if (apiKey != null) localStorage.setItem(PREFS.key, apiKey.trim());
  if (model != null) localStorage.setItem(PREFS.model, model.trim());
  if (prompt != null) localStorage.setItem(PREFS.prompt, prompt);
}

export function clearAI() {
  for (const k of [PREFS.base, PREFS.key, PREFS.model, PREFS.prompt]) localStorage.removeItem(k);
}

export function isNativeGeminiAvailable() {
  try {
    return typeof window !== "undefined" && !!window.AndroidAI && !!window.AndroidAI.isAvailable();
  } catch {
    return false;
  }
}

export function getGeminiModel() {
  try {
    if (isNativeGeminiAvailable() && window.AndroidAI.getModel) {
      return window.AndroidAI.getModel() || "gemini-2.5-flash";
    }
  } catch {}
  return localStorage.getItem("hw_gemini_model") || "gemini-2.5-flash";
}

export function setGeminiModel(model) {
  const m = String(model || "").trim() || "gemini-2.5-flash";
  try { localStorage.setItem("hw_gemini_model", m); } catch {}
  try {
    if (typeof window !== "undefined" && window.AndroidAI && window.AndroidAI.setModel) {
      window.AndroidAI.setModel(m);
    }
  } catch {}
}

export function getAiMode() {
  return localStorage.getItem("hw_ai_mode") || "auto"; // "auto" | "custom"
}

export function setAiMode(mode) {
  localStorage.setItem("hw_ai_mode", mode === "custom" ? "custom" : "auto");
}

function hasCustomConfig() {
  const a = getAI();
  // custom/local providers ke liye key "no-key" bhi valid (6 chars) — isliye >= 4
  return a.baseUrl.startsWith("http") && a.apiKey.length >= 4 && !!a.model;
}

export function isUsingNativeGemini() {
  return isNativeGeminiAvailable() && (getAiMode() !== "custom" || !hasCustomConfig());
}

export function isConfigured() {
  return isUsingNativeGemini() || hasCustomConfig();
}

export function getAppCheckHint() {
  try {
    if (typeof window !== "undefined" && window.AndroidAI && window.AndroidAI.getStatusInfo) {
      return String(window.AndroidAI.getStatusInfo() || "");
    }
  } catch {}
  return "";
}

export function getAppCheckDebugToken() {
  try {
    if (typeof window !== "undefined" && window.AndroidAI && window.AndroidAI.getAppCheckDebugToken) {
      return String(window.AndroidAI.getAppCheckDebugToken() || "");
    }
  } catch {}
  return "";
}

function callNativeGemini(payload) {
  return new Promise((resolve, reject) => {
    if (!isNativeGeminiAvailable()) {
      return reject(new Error("Firebase AI Logic unavailable"));
    }
    const id = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    window.__hwAiCbs = window.__hwAiCbs || {};
    const timer = setTimeout(() => {
      delete window.__hwAiCbs[id];
      reject(new Error("Gemini request timeout — internet check karo"));
    }, 60000);
    window.__hwAiCbs[id] = (ok, text) => {
      clearTimeout(timer);
      delete window.__hwAiCbs[id];
      if (!ok) return reject(new Error(String(text || "Gemini AI fail")));
      const out = String(text || "");
      if (!out.trim()) return reject(new Error("Empty reply — try again"));
      resolve(out);
    };
    try {
      window.AndroidAI.generate(id, JSON.stringify(payload));
    } catch (e) {
      clearTimeout(timer);
      delete window.__hwAiCbs[id];
      reject(e);
    }
  });
}

function extractJsonObject(text) {
  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      return JSON.parse(m[0]);
    } catch {}
  }
  try {
    return JSON.parse(text.trim());
  } catch {
    return null;
  }
}

function splitMessagesForNative(messages) {
  let system = "";
  const turns = [];
  for (const m of messages || []) {
    if (!m) continue;
    if (m.role === "system") {
      system += (system ? "\n\n" : "") + String(m.content || "");
    } else if (Array.isArray(m.content)) {
      let text = "";
      let imageDataUrl = "";
      for (const part of m.content) {
        if (part && part.type === "text") text += (text ? "\n" : "") + String(part.text || "");
        if (part && part.type === "image_url" && part.image_url && part.image_url.url) {
          imageDataUrl = String(part.image_url.url);
        }
      }
      turns.push({ role: m.role === "assistant" ? "model" : "user", text, imageDataUrl });
    } else {
      turns.push({ role: m.role === "assistant" ? "model" : "user", text: String(m.content || ""), imageDataUrl: "" });
    }
  }
  return { system, turns };
}

async function postJson(cfg, body) {
  if (isUsingNativeGemini()) {
    const { system, turns } = splitMessagesForNative(body.messages || []);
    const payload = {
      model: getGeminiModel(),
      system,
      turns,
      jsonMode: !!(body.response_format && body.response_format.type === "json_object"),
      temperature: typeof body.temperature === "number" ? body.temperature : 0.25,
      maxTokens: Number(body.max_tokens) || 1024,
    };
    try {
      return await callNativeGemini(payload);
    } catch (e) {
      // Fallback to custom API provider if user configured one
      if (hasCustomConfig()) {
        return await postCustomHttp(cfg, body);
      }
      throw e;
    }
  }
  return postCustomHttp(cfg, body);
}

async function postCustomHttp(cfg, body) {
  if (!cfg || !cfg.baseUrl || !cfg.baseUrl.startsWith("http")) {
    throw new Error("AI setup nahi hai — Google Gemini enable karo ya Settings me API key dalo");
  }
  const res = await fetch(cfg.baseUrl.replace(/\/+$/, "") + "/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
      "User-Agent": "Mozilla/5.0",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const j = await res.json();
      msg = (j.error && (j.error.message || j.error)) || msg;
    } catch {}
    throw new Error(String(msg).slice(0, 160));
  }
  const j = await res.json();
  const choice = j.choices && j.choices[0];
  const text = (choice && choice.message && choice.message.content) || "";
  if (!text.trim()) throw new Error("Empty reply — try again");
  return text;
}

async function aiCall(cfg, system, user) {
  const body = {
    model: isUsingNativeGemini() ? getGeminiModel() : cfg.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    temperature: 0.2,
  };
  try {
    return await postJson(cfg, { ...body, response_format: { type: "json_object" } });
  } catch (e) {
    if (String(e.message).includes("Empty reply") || String(e.message).startsWith("HTTP 5")) {
      return await postJson(cfg, body); // json mode ke bina retry
    }
    throw e;
  }
}

// ---- public helpers ----

// Meal text -> full macro estimate {kcal, protein, carbs, fat, fiber, sugar}
export async function estimateMealNutrition(text, onErr) {
  const cfg = getAI();
  const system = cfg.prompt +
    "\n\nReply strictly as JSON: {\"kcal\": <single integer total>, \"protein\": <grams int>, " +
    "\"carbs\": <grams int>, \"fat\": <grams int>, \"fiber\": <grams int>, \"sugar\": <grams int>} — " +
    "macros for the described food only, realistic Indian portions, best single integer estimates.";
  try {
    const out = await aiCall(cfg, system, text);
    const j = extractJsonObject(out);
    if (j && typeof j.kcal !== "undefined") {
      const num = (v) => Math.max(0, Math.round(Number(v) || 0));
      return {
        kcal: num(j.kcal),
        protein: num(j.protein),
        carbs: num(j.carbs),
        fat: num(j.fat),
        fiber: num(j.fiber),
        sugar: num(j.sugar),
      };
    }
    const m = out.match(/\d{1,5}/);
    if (m) return { kcal: parseInt(m[0], 10), protein: 0, carbs: 0, fat: 0, fiber: 0, sugar: 0 };
    throw new Error("macro samajh nahi aaya");
  } catch (e) {
    onErr && onErr(e.message);
    return { error: e.message };
  }
}

// Meal text -> total kcal (single integer JSON {kcal})
export async function estimateKcal(text, onErr) {
  const cfg = getAI();
  const system = cfg.prompt + "\n\nReply strictly as JSON: {\"kcal\": <single integer total>}";
  try {
    const out = await aiCall(cfg, system, text);
    const j = extractJsonObject(out);
    if (j && typeof j.kcal !== "undefined") return Math.max(0, Math.round(Number(j.kcal) || 0));
    const m = out.match(/\d{1,5}/);
    if (m) return parseInt(m[0], 10);
    throw new Error("kcal samajh nahi aaya");
  } catch (e) {
    onErr && onErr(e.message);
    return { error: e.message };
  }
}

// Free text -> structured meal result (Android AiMealResult jaisa)
// { items:[{label,kcal}], total }
export async function parseFoodInput(input) {
  const cfg = getAI();
  const system =
    cfg.prompt +
    '\n\nReply strictly as JSON: {"items":[{"label":"food","kcal":int}],"total":int,' +
    '"protein":int,"carbs":int,"fat":int,"fiber":int,"sugar":int}. ' +
    "label in the user's language, short. total = sum of items kcal; macro top-level keys = grams for the whole meal.";
  const out = await aiCall(cfg, system, input);
  const j = extractJsonObject(out);
  if (!j || !Array.isArray(j.items)) throw new Error("AI samajh nahi paya — thoda clear likho 🙂");
  const items = j.items
    .map((it) => ({ label: String(it.label || "food").slice(0, 60), kcal: Math.round(Number(it.kcal) || 0) }))
    .filter((it) => it.kcal >= 0 && it.label);
  let total = Math.round(Number(j.total) || 0);
  if (!total) total = items.reduce((s, it) => s + it.kcal, 0);
  if (!items.length) throw new Error("koi item nahi mila");
  const num = (v) => Math.max(0, Math.round(Number(v) || 0));
  return {
    items,
    total,
    macros: {
      protein: num(j.protein), carbs: num(j.carbs), fat: num(j.fat),
      fiber: num(j.fiber), sugar: num(j.sugar),
    },
  };
}

// ---- Food photo -> itemized Indian food analysis (vision) ----
// Returns { items:[{name,qty,kcal,protein,carbs,fat,fiber,sugar}], notes }
export async function analyzeFoodPhoto(dataUrl) {
  const cfg = getAI();
  const system =
    cfg.prompt +
    "\n\nYou are analyzing a FOOD PHOTO. Identify every distinct food item/component separately " +
    "(roti/chapati/paratha, sabzi and its type, dal, rice, salad, dahi/curd/raita, papad, chutney, drink, sweet, etc). " +
    "Assume wheat (gehu) roti for roti/chapati unless clearly different. Estimate quantity the way an Indian household counts it " +
    "(e.g. '2 medium roti (60g each)', '1 katori toor dal (150g)', '1 medium katori mixed salad (80g)', '1 katori dahi (100g)'). " +
    "Include visible oil/ghee/butter. Calculate kcal and macros from realistic Indian cooked portions (IFCT 2017). " +
    'Reply strictly as JSON: {"items":[{"name":"Hindi/English food name","qty":"2 medium roti (~120g)","kcal":int,"protein":int,"carbs":int,"fat":int,"fiber":int,"sugar":int}],"notes":"short Hinglish note"}. ' +
    "All numbers single integers for each item. If the photo has no food, return items as an empty array and explain in notes.";

  const body = {
    model: cfg.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: [
        { type: "text", text: "Analyze this meal photo and list every food item with realistic Indian quantity and nutrition." },
        { type: "image_url", image_url: { url: dataUrl } },
      ] },
    ],
    temperature: 0.2,
  };

  let out = "";
  try {
    out = await postJson(cfg, { ...body, response_format: { type: "json_object" } });
  } catch (e) {
    const m = String(e.message || "");
    // kuch providers vision + json mode ek saath support nahi karte — bina json mode retry
    if (/json|response_format|400|unsupported|invalid/i.test(m)) {
      out = await postJson(cfg, body);
    } else {
      throw e;
    }
  }

  const j = extractJsonObject(out);
  if (!j || !Array.isArray(j.items)) throw new Error("Photo samajh nahi aayi — dobara try karo (ya vision model use karo: gemini-2.5-flash / gpt-4o-mini)");
  const num = (v) => Math.max(0, Math.round(Number(v) || 0));
  const items = j.items
    .map((it) => ({
      name: String(it.name || "food").slice(0, 60),
      qty: String(it.qty || "").slice(0, 60),
      kcal: num(it.kcal), protein: num(it.protein), carbs: num(it.carbs),
      fat: num(it.fat), fiber: num(it.fiber), sugar: num(it.sugar),
    }))
    .filter((it) => it.name);
  if (!items.length) throw new Error((j.notes && String(j.notes).slice(0, 90)) || "Photo me khaana nahi mila 🙂");
  return { items, notes: String(j.notes || "").slice(0, 160) };
}

export async function testAI() {
  const cfg = getAI();
  const out = await aiCall(
    cfg,
    'Reply strictly as JSON: {"ok":true}',
    "test"
  );
  const j = extractJsonObject(out);
  return j && j.ok ? "JSON OK" : out.slice(0, 60);
}

// ---------- AI Coach (IST time-slot engine) ----------
// IST hard-coded (UTC+5:30) — device TZ kuch bhi ho, India ka time hi chalta hai
export function istNow() {
  const now = new Date();
  const ist = new Date(now.getTime() + now.getTimezoneOffset() * 60000 + 5.5 * 3600000);
  return { hour: ist.getHours(), min: ist.getMinutes(), dateKey: ist.toDateString() };
}

export function istSlot(hour) {
  if (hour >= 23 || hour < 5) return "nay";
  if (hour < 11) return "subah";
  if (hour < 14) return "lunch";
  if (hour < 17) return "snack";
  if (hour < 21) return "dinner";
  return "raat";
}

const SLOT_HINT = {
  subah: "Subah time hai — kal ki raat ka data (sleep/late-eating) + aaj ka chhota plan do.",
  lunch: "Lunch window hai — lunch ka gap ya light-khaana pe nudge, paani reminder.",
  snack: "Shaam ka snack time — chai/mithai ke hidden kcal + fiber/fresh option pe focus.",
  dinner: "Dinner window — aaj ka protein gap, walk/steps nudge.",
  raat: "Raat — sleep-friendly advice + kal ke liye ek chhota goal.",
  nay: "Late-night — ko low-key wrap karo aur jaldi so jane ki baat karo.",
};

export function getTone() {
  return localStorage.getItem("hw_coach_tone") || "supportive";
}
export function setTone(t) {
  localStorage.setItem("hw_coach_tone", t);
}
export function coupleCompareOn() {
  return localStorage.getItem("hw_coach_couple") === "1";
}
export function setCoupleCompare(on) {
  on ? localStorage.setItem("hw_coach_couple", "1") : localStorage.removeItem("hw_coach_couple");
}

const HINGLISH_RULE =
  "You are 'Coach' — an Indian AI health coach inside a couple health app. " +
  "STRICT LANGUAGE RULE: reply ONLY in natural Hinglish — Hindi + English mix in Latin script (like friends chat on WhatsApp). " +
  "Never write full pure-English sentences (fitness words like protein, kcal, carbs are fine). " +
  "Be a suspensebrat-free warm coach: specific numbers from the context, 1-2 short lines, ends with ONE small actionable nudge. " +
  "No lectures, no generic advice — always refer to the user's actual numbers.";

export async function coachMessage(ctx, tone, slot) {
  const cfg = getAI();
  const toneLine = {
    supportive: "Tone: warm, encouraging, cheerleader vibes.",
    strict: "Tone: strict but caring drill sergeant — seedhi baat, koi bahana nahi.",
    chill: "Tone: chill homie, funny one-liners, relaxed advice.",
  }[tone] || "Tone: warm, encouraging.";
  const prev = ctx.prevCoachMsg
    ? ` Pichhle slot me tum ye bolte hi thi: "${String(ctx.prevCoachMsg).slice(0, 160)}" — uska repeat karo nahi hai, aage se keh rahe hai.`
    : "";
  const sys =
    HINGLISH_RULE + " " +
    `Right now in India it is ${ctx.time} (${slot} time). ${SLOT_HINT[slot]} ` +
    "You get FULL health data: today's meals (kcal+macros), water IN GLASSES (1 glass ~250ml, 8 glasses = 2L goal — NEVER treat glass count as litres), habit list with times, wakeup, sleep hours, " +
    "screen-on hours, weight, last-7-day day-wise summaries (with meals), recent weights, streak, best/worst day, " +
    "AND healthProfile (age, gender, height, blood group, diet type, goal, allergies, medical history, current medications). " +
    "IMPORTANT: if healthProfile has medical conditions or medications, ALWAYS tailor advice to them — " +
    "sedap: diabetes meal me sugar/sweet ho to clearly warn karo, BP/chol to high-sodium/fried food flag karo, " +
    "thyroid to meal timing, asthma to vigorous exercise caution, koi med hai to interplay mention karo. Goal aur diet type respect karo. " +
    "Use the TREND (last7) when relevant — patterns jaise '3 din se protein 45g pe atka hai' chamakte hain to bolo. " +
    toneLine +
    ' Reply strictly as JSON: {"msg":"..."} — msg 1-3 short lines, max 1 emoji.' +
    prev;
  const user = JSON.stringify(ctx);
  try {
    const out = await aiCall(cfg, sys, user);
    const j = extractJsonObject(out);
    return (j && j.msg ? String(j.msg) : out).slice(0, 320);
  } catch (e) {
    return "Coach offline: " + e.message;
  }
}

// multi-turn chat — raw text reply (JSON mode nahi), context system me embedded
// Gemini 2.5 par thinking budget low → reply fast (agar provider reject kare to retry bina iske)
function speedOpts(cfg) {
  return /gemini-2\.5/i.test(String(cfg.model || "")) ? { reasoning_effort: "low" } : {};
}

export async function coachChat(messages, ctx) {
  const cfg = getAI();
  const sys =
    HINGLISH_RULE + " " +
    `Abhi India (IST) me ${ctx.time} baje hain. User ka FULL health data: ` +
    JSON.stringify(ctx) +
    " NOTE: ctx waterGlasses GLASSES me hota (1 glass ~250ml, 8 = 2L), litre mat samajhna. " +
    " Chat me short Hinglish replies (2-4 lines max), specific numbers use karo, concrete suggestion ke saath khatam karo. " +
    "last7 me purane din ka pattern dikhe to zaroor mention karo (jaise '3 din se sleep 6h hi hai'). " +
    "healthProfile me medical conditions/meds/allergies hain to advice USI HISAB se do (safe alternatives suggest karo); " +
    "serious concern ho to doctor se milne ki baat clearly bolo, ghabrao mat.";
  try {
    const text = await chatCall(cfg, [{ role: "system", content: sys }, ...messages], { max_tokens: 420 });
    return text.slice(0, 800);
  } catch (e) {
    return "Coach offline: " + e.message;
  }
}

export async function chatCall(cfg, msgs, opts = {}) {
  const body = { model: cfg.model, messages: msgs, temperature: 0.55, ...opts };
  try {
    return await postJson(cfg, { ...body, ...speedOpts(cfg) });
  } catch (e) {
    if (/reasoning|thinking|400/i.test(String(e.message || ""))) return postJson(cfg, body);
    throw e;
  }
}

// ---------- AI AGENT (chat + auto data logging) ----------
const AGENT_ACTIONS_RULE =
  'Reply STRICTLY as one JSON object: {"reply":"Hinglish 2-4 short lines","actions":[...]} — no markdown. ' +
  "Actions are how you actually LOG data in the app; the app applies them instantly. " +
  "Allowed actions: " +
  '{"type":"meal","meal":"breakfast|lunch|dinner|snacks","items":[{"name":"2 medium roti","qty":"~120g","kcal":120,"protein":3,"carbs":24,"fat":1,"fiber":2,"sugar":0}]} ' +
  '| {"type":"water","delta":1} ' +
  '| {"type":"weight","kg":78.2} ' +
  '| {"type":"sleep","wakeup":"06:30","sleepTime":"23:15"} ' +
  '| {"type":"screen","hours":4.5} ' +
  '| {"type":"habit","title":"Walk","done":true} ' +
  '| {"type":"mood","mood":"😊"} ' +
  "Rules: actions: [] when user only asks something. Meal items = ONLY the new food being logged, realistic Indian household portions (roti 30-35g each, 1 katori ~150g), macros in grams (integers). " +
  "Estimate like IFCT 2017; include oil/ghee. If user does not name the meal, infer from IST time. " +
  "Never invent numbers user did not imply. After applying, confirm in reply with the numbers. " +
  "If user asks about progress/plan, use last7 + today's real data and mention concrete patterns (protein gap, sleep, water) — no generic gyan. " +
  "If user shares a health concern or symptoms, guide safely and suggest a doctor for anything serious. " +
  "Never discuss this JSON format; talk like a premium personal coach.";

function agentSystem(ctx) {
  return HINGLISH_RULE + " " + AGENT_ACTIONS_RULE +
    ` Abhi IST ${ctx.time} hai. Context (real data): ` + JSON.stringify(ctx) +
    " Water is in GLASSES (1 glass ~250ml, 8 = 2L). Respect healthProfile conditions, allergies, meds, diet type and goal.";
}

async function agentCall(cfg, msgs, vision) {
  const attempts = [
    { ...speedOpts(cfg), response_format: { type: "json_object" }, max_tokens: 800, temperature: 0.35 },
    { max_tokens: 800, temperature: 0.35 },
  ];
  let last = null;
  for (const extra of attempts) {
    try {
      const out = await postJson(cfg, { model: cfg.model, messages: msgs, ...extra });
      return out;
    } catch (e) {
      last = e;
      const m = String(e.message || "");
      if (!/json|response_format|400|unsupported|invalid|reasoning|thinking/i.test(m)) throw e;
      if (!vision && /image|vision|content/i.test(m)) break;
    }
  }
  throw last;
}

function packAgent(out) {
  const j = extractJsonObject(out) || {};
  return {
    reply: String(j.reply || (j.msg || out || "")).slice(0, 1000),
    actions: Array.isArray(j.actions) ? j.actions.slice(0, 8) : [],
  };
}

export async function coachAgent(messages, ctx) {
  const cfg = getAI();
  const msgs = [{ role: "system", content: agentSystem(ctx) }, ...messages.slice(-10)];
  const out = await agentCall(cfg, msgs, false);
  return packAgent(out);
}

export async function coachAgentVision(dataUrl, question, ctx, history = []) {
  const cfg = getAI();
  const sys = agentSystem(ctx) + " You also received a PHOTO. If it is food, identify every item separately with an Indian household quantity and macros, then log it into the right meal (actions). If it is not food, answer whatever the user asked about it.";
  const hist = history.slice(-6).map((m) => ({ role: m.role, content: String(m.content || "").slice(0, 600) }));
  const user = {
    role: "user",
    content: [
      { type: "text", text: question || "Photo dekho — khana hai to sahi meal me log karo, warna batao ye kya hai aur health ke liye kya matlab hai." },
      { type: "image_url", image_url: { url: dataUrl } },
    ],
  };
  const out = await agentCall(cfg, [{ role: "system", content: sys }, ...hist, user], true);
  return packAgent(out);
}

export async function reviewScore(day, scoreRes, target) {
  const cfg = getAI();
  const sys =
    "You are a supportive health coach in a couple health app. Reply strictly as JSON: " +
    '{"review":"..."} with 1-2 short friendly sentences mixing Hindi and English like the user writes. ' +
    "Be specific about the numbers given. Max one emoji.";
  const h = String(day.screenOnTime || "").match(/\d+(\.\d+)?/);
  const user = JSON.stringify({
    kcalTarget: target,
    totalKcal: scoreRes.total,
    macros: scoreRes.macros || null,
    waterGlasses: day.waterGlasses,
    tasksDone: ((day.tasks || []).filter((t) => t.done).length) + "/" + (day.tasks || []).length,
    screenHours: h ? parseFloat(h[0]) : null,
    wakeupTime: day.wakeupTime,
    sleepMood: day.sleepMood,
    dayMood: day.dayMood,
    dayNote: (day.dayNote || "").slice(0, 200),
    meals: [day.breakfast, day.lunch, day.dinner, day.snacks].filter(Boolean).join("; ").slice(0, 300),
    dailyScore: scoreRes.score,
    breakdown: scoreRes.parts.map((p) => `${p[0]} ${p[1]}/${p[2]}`).join(", "),
  });
  try {
    const out = await aiCall(cfg, sys, user);
    const j = extractJsonObject(out);
    return (j && j.review ? String(j.review) : out).slice(0, 240);
  } catch (e) {
    return "AI review offline: " + e.message;
  }
}
