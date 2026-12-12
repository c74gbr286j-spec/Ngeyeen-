// Ngèyeen — relais sécurisé de l'assistant IA (Supabase Edge Function).
//
// Rôle : garder la clé secrète du fournisseur d'IA côté serveur (jamais dans l'application),
// vérifier que la personne connectée a le droit d'utiliser l'assistant, puis transmettre
// UN appel au modèle et renvoyer sa réponse au fil de l'eau.
//
// Ce relais ne lit ni n'écrit aucune donnée familiale : il ne reçoit que ce que l'application
// lui envoie pour une question (texte pseudonymisé et extraits calculés sur l'appareil).
// Il ne conserve rien.
//
// Secrets à définir dans Supabase (Edge Functions → Secrets) :
//   AI_PROVIDER              groq (gratuit, par défaut) | gemini | anthropic
//   GROQ_API_KEY             si AI_PROVIDER=groq
//   GEMINI_API_KEY           si AI_PROVIDER=gemini
//   ANTHROPIC_API_KEY        si AI_PROVIDER=anthropic
//   AI_MODEL                 facultatif : modèle à utiliser (sinon valeur par défaut ci-dessous)
//   ASSISTANT_ALLOWED_EMAILS adresses autorisées, séparées par des virgules (obligatoire)

import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";

const PROVIDER = (Deno.env.get("AI_PROVIDER") || "groq").toLowerCase();
const DEFAULT_MODEL: Record<string, string> = {
  groq: "openai/gpt-oss-120b",
  gemini: "gemini-3.8-flash",
  anthropic: "claude-sonnet-5-5",
};
const MODEL = Deno.env.get("AI_MODEL") || DEFAULT_MODEL[PROVIDER] || "";
const OPENAI_COMPAT: Record<string, { url: string; key: string }> = {
  groq: { url: "https://api.groq.com/openai/v1/chat/completions", key: "GROQ_API_KEY" },
  gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", key: "GEMINI_API_KEY" },
};
const MAX_BODY = 600_000; // octets : une conversation normale tient largement dedans
const MAX_TOKENS = 8000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function keyName(): string {
  return PROVIDER === "anthropic" ? "ANTHROPIC_API_KEY" : OPENAI_COMPAT[PROVIDER]?.key || "";
}

async function checkUser(req: Request): Promise<string | null> {
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return "Connexion requise.";
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
  const { data, error } = await sb.auth.getUser();
  if (error || !data?.user) return "Session expirée : reconnectez-vous.";
  const allowed = (Deno.env.get("ASSISTANT_ALLOWED_EMAILS") || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (!allowed.length) return "L’assistant n’est pas encore autorisé : ajoutez ASSISTANT_ALLOWED_EMAILS dans les secrets Supabase.";
  if (!allowed.includes((data.user.email || "").toLowerCase())) return "Ce compte n’est pas autorisé à utiliser l’assistant IA.";
  return null;
}

// ---------- Flux renvoyé à l'application : une ligne JSON par événement ----------
// {"t":"text","d":"…"}   morceau de texte
// {"t":"final","message":{"content":[…blocs…],"stop_reason":"end_turn"|"tool_use"|…}}
// {"t":"error","message":"…"}
function stream(run: (send: (o: unknown) => void) => Promise<void>): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctrl) {
      const send = (o: unknown) => ctrl.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      try { await run(send); } catch (e) { send({ t: "error", message: friendlyError(e) }); }
      ctrl.close();
    },
  });
  return new Response(body, { headers: { ...CORS, "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" } });
}
function friendlyError(e: unknown): string {
  const s = String((e as Error)?.message || e);
  if (/429|rate.?limit|quota/i.test(s)) return "Limite gratuite atteinte pour le moment. Réessayez un peu plus tard (la limite se renouvelle chaque jour).";
  if (/401|403|api.?key|auth/i.test(s)) return "Clé du fournisseur d’IA refusée : vérifiez le secret dans Supabase.";
  return "Le service d’IA n’a pas répondu correctement : " + s.slice(0, 200);
}

// ---------- Anthropic (Claude) ----------
async function runAnthropic(p: any, send: (o: unknown) => void) {
  const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY")! });
  const s = client.beta.messages.stream({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    system: p.system,
    messages: p.messages,
    tools: p.tools,
    output_config: { effort: "medium" },
    cache_control: { type: "ephemeral" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
  } as any);
  for await (const ev of s as any) {
    if (ev.type === "content_block_delta" && ev.delta?.type === "text_delta") send({ t: "text", d: ev.delta.text });
  }
  const m: any = await s.finalMessage();
  send({ t: "final", message: { content: m.content, stop_reason: m.stop_reason } });
}

// ---------- Fournisseurs compatibles OpenAI (Groq, Gemini) ----------
// L'application parle le format « blocs » (texte, tool_use, tool_result) ; on le traduit ici.
function toOpenAI(p: any) {
  const msgs: any[] = [{ role: "system", content: p.system }];
  for (const m of p.messages) {
    const blocks = typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.content;
    if (m.role === "assistant") {
      const text = blocks.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      const calls = blocks.filter((b: any) => b.type === "tool_use").map((b: any) => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input || {}) } }));
      msgs.push(calls.length ? { role: "assistant", content: text || null, tool_calls: calls } : { role: "assistant", content: text });
    } else {
      for (const b of blocks.filter((x: any) => x.type === "tool_result")) {
        msgs.push({ role: "tool", tool_call_id: b.tool_use_id, content: typeof b.content === "string" ? b.content : JSON.stringify(b.content) });
      }
      const text = blocks.filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n");
      if (text) msgs.push({ role: "user", content: text });
    }
  }
  const tools = (p.tools || []).map((t: any) => ({ type: "function", function: { name: t.name, description: t.description, parameters: stripExtras(t.input_schema) } }));
  return { messages: msgs, tools };
}
function stripExtras(o: any): any {
  if (Array.isArray(o)) return o.map(stripExtras);
  if (o && typeof o === "object") { const r: any = {}; for (const [k, v] of Object.entries(o)) if (k !== "additionalProperties") r[k] = stripExtras(v); return r; }
  return o;
}
async function runOpenAI(p: any, send: (o: unknown) => void) {
  const cfg = OPENAI_COMPAT[PROVIDER];
  const { messages, tools } = toOpenAI(p);
  // Les offres gratuites limitent le nombre de mots par minute : en cas de dépassement, on attend puis on réessaie.
  let res: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    res = await fetch(cfg.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + Deno.env.get(cfg.key) },
      body: JSON.stringify({ model: MODEL, messages, tools, tool_choice: "auto", stream: true, max_tokens: 2048, temperature: 0.3 }),
    });
    if (res.status !== 429 || attempt === 2) break;
    const wait = Math.min(30, Math.max(2, parseFloat(res.headers.get("retry-after") || "8")));
    await res.body?.cancel();
    send({ t: "wait", seconds: Math.ceil(wait) });
    await new Promise((r) => setTimeout(r, wait * 1000));
  }
  if (!res || !res.ok || !res.body) throw new Error((res?.status || "") + " " + (res ? (await res.text()).slice(0, 300) : ""));
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", text = "", finish = "";
  const calls: Record<number, { id: string; name: string; args: string }> = {};
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      let ch: any; try { ch = JSON.parse(data); } catch { continue; }
      const c = ch.choices?.[0];
      if (!c) continue;
      if (c.delta?.content) { text += c.delta.content; send({ t: "text", d: c.delta.content }); }
      for (const tc of c.delta?.tool_calls || []) {
        const k = tc.index ?? 0;
        calls[k] = calls[k] || { id: "", name: "", args: "" };
        if (tc.id) calls[k].id = tc.id;
        if (tc.function?.name) calls[k].name += tc.function.name;
        if (tc.function?.arguments) calls[k].args += tc.function.arguments;
      }
      if (c.finish_reason) finish = c.finish_reason;
    }
  }
  const content: any[] = [];
  if (text) content.push({ type: "text", text });
  for (const k of Object.keys(calls).sort((a, b) => +a - +b)) {
    const c = calls[+k];
    let input = {};
    try { input = c.args ? JSON.parse(c.args) : {}; } catch { input = { _invalid_json: c.args }; }
    content.push({ type: "tool_use", id: c.id || "call_" + k + "_" + Date.now(), name: c.name, input });
  }
  const stop = content.some((b) => b.type === "tool_use") ? "tool_use" : finish === "length" ? "max_tokens" : "end_turn";
  send({ t: "final", message: { content, stop_reason: stop } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const denied = await checkUser(req);
  if (denied) return json({ error: denied }, 403);
  const ready = !!(MODEL && keyName() && Deno.env.get(keyName()));
  if (req.method === "GET") return json({ provider: PROVIDER, model: MODEL, ready });
  if (req.method !== "POST") return json({ error: "Méthode non prise en charge." }, 405);
  if (!ready) return json({ error: "Aucune clé d’IA configurée dans Supabase (" + (keyName() || "AI_PROVIDER inconnu") + ")." }, 503);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "Conversation trop longue : commencez une nouvelle conversation." }, 413);
  let p: any;
  try { p = JSON.parse(raw); } catch { return json({ error: "Requête illisible." }, 400); }
  if (typeof p.system !== "string" || !Array.isArray(p.messages) || !Array.isArray(p.tools)) return json({ error: "Requête incomplète." }, 400);
  return stream((send) => (PROVIDER === "anthropic" ? runAnthropic(p, send) : runOpenAI(p, send)));
});
