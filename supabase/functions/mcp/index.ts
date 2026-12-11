// CO2 Counter: the AI connector, an MCP server (Supabase Edge Function).
//
// A paid extra (supabase/2026-12-ai-connector.sql). Someone with an active
// connector subscription makes a private link on the Account page:
//   https://<project>.supabase.co/functions/v1/mcp/<64-character secret>
// and adds it to Claude, ChatGPT, Cursor or another assistant. The secret is
// looked up by its SHA-256 hash; resetting the link stops the old one at once.
//
// Speaks MCP's Streamable HTTP transport (JSON-RPC over POST, plain JSON
// replies, no sessions). Tools: footprint, Acts, biggest moves, history and
// daily habits to read, and ticking a daily habit for today. It never changes
// survey answers. The figures come from the summary the app saves
// (ai_snapshots), so they're as of the last time the person opened Results or
// My Habits.
//
// Deploy with "Enforce JWT verification" OFF: assistants connect with the
// link, not a Supabase sign-in. The link can also be sent as
// "Authorization: Bearer <secret>" to .../functions/v1/mcp.
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

const env = (k: string) => { const v = (globalThis as any).Deno.env.get(k); return typeof v === "string" ? v.trim() : v; };
const SITE = "https://co2counter.co.uk/";
const VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, mcp-protocol-version, mcp-session-id, last-event-id",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};
const send = (body: unknown, status = 200) =>
  new Response(body == null ? null : JSON.stringify(body), { status, headers: { ...CORS, ...(body == null ? {} : { "Content-Type": "application/json" }) } });

async function db(path: string, init: RequestInit = {}) {
  const key = env("SUPABASE_SERVICE_ROLE_KEY");
  const res = await fetch(env("SUPABASE_URL") + "/rest/v1/" + path, {
    ...init,
    headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error("db " + res.status + " " + (await res.text()));
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
async function sha256(s: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
}

// ---------- dates (UK) ----------
const ukDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const addDays = (day: string, n: number) => { const t = new Date(day + "T12:00:00Z"); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const weekStart = (day: string) => { const t = new Date(day + "T12:00:00Z"); return addDays(day, -((t.getUTCDay() + 6) % 7)); };

// ---------- the tools ----------
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TOOLS = [
  { name: "get_footprint", title: "Footprint", description: "The person's yearly carbon footprint from their latest CO2 Counter survey: the total, each part of life (meals, money, commute, home, flights, pets, water), how it compares with a typical UK resident and the 1.5°C budget, and where realistic changes would take it. All figures are kg of CO₂e a year.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Footprint", ...READ } },
  { name: "get_acts", title: "The 7 Acts and the next one", description: "Real Zero's 7 Acts in CO2 Counter: which are done, waiting to be confirmed, or still to do, what each would save, and the next one to do. Use this to suggest what to do next.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "The 7 Acts", ...READ } },
  { name: "get_biggest_moves", title: "Biggest moves", description: "The person's three biggest realistic changes, with what each would save a year.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Biggest moves", ...READ } },
  { name: "get_history", title: "Survey history", description: "Their footprint each time they've taken or updated the survey, newest first, to see how it has changed.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Survey history", ...READ } },
  { name: "get_daily_habits", title: "Daily habits", description: "The small daily habits they track (with keys to log them), what's ticked today, this week day by day, points this week (10 a tick) and their streak.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Daily habits", ...READ } },
  { name: "log_daily_habit", title: "Tick a daily habit", description: "Tick one of their daily habits for today (UK time). Pass its key from get_daily_habits (like \"a3:meatfree\") or its name. Ticking twice changes nothing. To untick, they use the app.", inputSchema: { type: "object", properties: { habit: { type: "string", description: "The habit's key from get_daily_habits, or its name" } }, required: ["habit"], additionalProperties: false }, annotations: { title: "Tick a daily habit", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];
const INSTRUCTIONS =
  "CO2 Counter tracks this person's carbon footprint (kg of CO₂e a year, estimates) from their survey, Real Zero's 7 Acts, and small daily habits. " +
  "Use get_acts for what to do next and get_biggest_moves for the biggest cuts. To log a habit, call get_daily_habits first and pass one of its keys to log_daily_habit. " +
  "Survey answers can only be changed in the app: " + SITE;

class ToolError extends Error {}
type Who = { user_id: string; allowed: boolean; name: string; snapshot: any; snapshot_at: string | null };

const needSnap = (w: Who) => {
  if (!w.snapshot) throw new ToolError("No figures yet. Open CO2 Counter (" + SITE + ") and look at Results or My Habits once, signed in, so they sync here.");
  return w.snapshot;
};
const asOf = (w: Who) => ({ figures_as_of: w.snapshot_at, survey_taken: w.snapshot?.surveyAt || null });

async function habitDays(userId: string, from: string) {
  const rows = await db("daily_habits?select=day,habits&user_id=eq." + userId + "&day=gte." + from + "&order=day.desc");
  const map: Record<string, string[]> = {};
  for (const r of rows || []) map[r.day] = r.habits || [];
  return map;
}
function habitSummary(snap: any, days: Record<string, string[]>) {
  const today = ukDay(), ws = weekStart(today);
  const names: Record<string, string> = {};
  for (const h of snap?.habits || []) names[h.key] = h.name;
  const label = (k: string) => names[k] || k;
  const week = Array.from({ length: 7 }, (_, i) => addDays(ws, i)).filter((d) => d <= today)
    .map((d) => ({ day: d, ticked: (days[d] || []).map(label) }));
  const points = week.reduce((t, d) => t + d.ticked.length * 10, 0);
  let streak = 0, d = (days[today] || []).length ? today : addDays(today, -1);
  while ((days[d] || []).length) { streak++; d = addDays(d, -1); }
  return { today, ticked_today: (days[today] || []).map(label), this_week: week, points_this_week: points, streak_days: streak };
}

async function callTool(w: Who, name: string, args: any) {
  if (!w.allowed) throw new ToolError("This person's CO2 Counter AI connector subscription has ended. They can renew it at " + SITE + "#/account");
  if (name === "get_footprint") {
    const s = needSnap(w);
    return {
      total_kg_co2e_per_year: s.total,
      breakdown: s.breakdown,
      compared_with_typical_uk_resident: s.uk,
      against_1_5c_budget: s.budget,
      with_realistic_changes: s.realistic,
      ...asOf(w),
      note: "Estimates, from the person's survey answers. Changing answers happens in the app.",
    };
  }
  if (name === "get_acts") {
    const s = needSnap(w);
    const next = (s.acts || []).find((a: any) => a.n === s.next) || null;
    return { next_act: next, acts: s.acts, done: (s.acts || []).filter((a: any) => a.state === "done").length, of: 7, open_in_app: SITE + "#/habits", ...asOf(w) };
  }
  if (name === "get_biggest_moves") {
    const s = needSnap(w);
    return { biggest_moves: s.moves, ...asOf(w) };
  }
  if (name === "get_history") {
    const rows = await db("survey_history?select=total_yearly,completed_at&user_id=eq." + w.user_id + "&order=completed_at.desc&limit=24");
    const list = (rows || []).map((r: any) => ({ date: String(r.completed_at).slice(0, 10), total_kg_co2e_per_year: Math.round(Number(r.total_yearly) || 0) }));
    const first = list[list.length - 1], last = list[0];
    return { surveys: list, change_since_first_kg: list.length > 1 ? last.total_kg_co2e_per_year - first.total_kg_co2e_per_year : null };
  }
  if (name === "get_daily_habits") {
    const s = w.snapshot || {};
    const days = await habitDays(w.user_id, addDays(ukDay(), -60));
    return { habits: (s.habits || []).map((h: any) => ({ key: h.key, name: h.name, area: h.area, kg_saved_per_tick: h.kg })), ...habitSummary(s, days) };
  }
  if (name === "log_daily_habit") {
    const s = needSnap(w);
    const want = String((args && args.habit) || "").trim();
    if (!want) throw new ToolError("Say which habit: one of the keys or names from get_daily_habits.");
    const list = s.habits || [];
    const low = want.toLowerCase();
    const h = list.find((x: any) => x.key === want) || list.find((x: any) => String(x.name).toLowerCase() === low) ||
      (list.filter((x: any) => String(x.name).toLowerCase().includes(low)).length === 1 ? list.find((x: any) => String(x.name).toLowerCase().includes(low)) : null);
    if (!h) throw new ToolError("That isn't one of their daily habits. They are: " + list.map((x: any) => x.name + " (" + x.key + ")").join(", ") + ".");
    try {
      await db("rpc/connector_log_habit", { method: "POST", body: JSON.stringify({ p_user: w.user_id, p_key: h.key }) });
    } catch (e) {
      if (/Six habits/.test(String(e))) throw new ToolError("They've already ticked six habits today, the most that count.");
      throw e;
    }
    const days = await habitDays(w.user_id, addDays(ukDay(), -60));
    return { ticked: h.name, ...habitSummary(s, days) };
  }
  throw new ToolError("Unknown tool: " + name);
}

// ---------- JSON-RPC ----------
async function handleMessage(w: Who, m: any) {
  const isReq = m && typeof m === "object" && "id" in m && typeof m.method === "string";
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id: m.id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: m && "id" in m ? m.id : null, error: { code, message } });
  if (!m || m.jsonrpc !== "2.0" || typeof m.method !== "string") return m && "id" in m && !("result" in m || "error" in m) ? fail(-32600, "Invalid request") : null;
  if (!isReq) return null; // notifications (like notifications/initialized) need no reply
  switch (m.method) {
    case "initialize": {
      const asked = m.params && m.params.protocolVersion;
      return ok({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "co2-counter", title: "CO2 Counter", version: "1.0.0" },
        instructions: INSTRUCTIONS + (w.name ? " The person's name is " + w.name + "." : ""),
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      const name = m.params && m.params.name;
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, "Unknown tool: " + name);
      try {
        const out = await callTool(w, name, (m.params && m.params.arguments) || {});
        return ok({ content: [{ type: "text", text: JSON.stringify(out, null, 1) }], isError: false });
      } catch (e) {
        if (e instanceof ToolError) return ok({ content: [{ type: "text", text: e.message }], isError: true });
        console.log("mcp: tool error", name, String(e));
        return ok({ content: [{ type: "text", text: "Something went wrong reaching CO2 Counter. Please try again." }], isError: true });
      }
    }
    case "resources/list":
      return ok({ resources: [] });
    case "prompts/list":
      return ok({ prompts: [] });
    default:
      return fail(-32601, "Method not found: " + m.method);
  }
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  // No server-sent event stream: replies come back on each POST.
  if (req.method !== "POST") return new Response(null, { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
  const parts = new URL(req.url).pathname.split("/").filter(Boolean);
  const fromPath = parts[parts.length - 1] || "";
  const bearer = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const secret = /^[0-9a-f]{64}$/.test(fromPath) ? fromPath : /^[0-9a-f]{64}$/.test(bearer) ? bearer : "";
  let body: any;
  try { body = await req.json(); } catch (e) { return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); }
  if (!secret) return send({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "This CO2 Counter connector link isn't complete. Copy it again from " + SITE + "#/account" } }, 404);
  let who: Who | null = null;
  try {
    const rows = await db("rpc/connector_lookup", { method: "POST", body: JSON.stringify({ p_hash: await sha256(secret) }) });
    who = rows && rows[0] ? rows[0] : null;
  } catch (e) {
    console.log("mcp: lookup failed", String(e));
    return send({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "CO2 Counter is having trouble. Please try again soon." } }, 503);
  }
  if (!who) return send({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "This CO2 Counter connector link isn't valid any more (it may have been reset). Make a new one at " + SITE + "#/account" } }, 404);
  const msgs = Array.isArray(body) ? body : [body];
  const replies = (await Promise.all(msgs.map((m) => handleMessage(who as Who, m)))).filter(Boolean);
  if (!replies.length) return send(null, 202);
  return send(Array.isArray(body) ? replies : replies[0]);
}

if ((globalThis as any).Deno && (globalThis as any).Deno.serve) (globalThis as any).Deno.serve(handler);
export { habitSummary, TOOLS };
