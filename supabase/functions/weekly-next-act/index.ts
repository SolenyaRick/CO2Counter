// CO2 Counter: the weekly "your next Act" email (Supabase Edge Function).
//
// For people on the website who switch it on (Account, or the offer on My
// Habits); the iPhone app has its own reminders. Opt-in only, and every
// email has a one-click unsubscribe.
//
// Calls (POST, JSON):
//  - {"action":"run"}  Once a day from pg_cron (supabase/2026-12-weekly-email.sql).
//      Emails everyone due (switched on, confirmed email, nothing in the last
//      week), at most WEEKLY_DAILY_CAP a day (default 50), so sign-up emails
//      keep room in Resend's free 100 a day; the rest go the next day. The run
//      claims the day, so calling it again the same day sends nothing.
//  - {"action":"now"}  With a sign-in token: that person's first email straight
//      after they switch it on (only if they're due).
//  - Unsubscribe: {"action":"unsub","t":token}, or the one-click POST that mail
//      apps send to the List-Unsubscribe address (...?t=token). A GET of that
//      address (a link checker, say) only redirects to the website's confirm
//      step, so nobody is unsubscribed by accident.
//
// Deploy with "Enforce JWT verification" OFF: pg_cron and mail apps call it
// without a sign-in. Nothing it returns is personal.
//
// Secrets: RESEND_API_KEY (already set for letters). Optional:
//   WEEKLY_FROM        default "CO2 Counter <hello@co2counter.co.uk>"
//   WEEKLY_DAILY_CAP   default 50 (at most 95)
//   WEEKLY_APPLE_RELAY "1" to email Sign in with Apple's private relay
//                      addresses (only once co2counter.co.uk is registered
//                      with Apple's private email relay service).
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

const env = (k: string) => { const v = (globalThis as any).Deno.env.get(k); return typeof v === "string" ? v.trim() : v; };
const SITE = "https://co2counter.co.uk/";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Supabase REST with the service role (bypasses RLS; this code is the only door).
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

const ACTS: Record<number, { name: string; how: string }> = {
  1: { name: "Move your money", how: "Move your current account and savings to a bank that doesn't fund fossil fuels, and your pension to a climate-focused fund. For most people it's the biggest single cut, and it takes an afternoon." },
  2: { name: "Move your energy", how: "Switch to a 100% renewable electricity supplier, then look at electrifying your heating and cooking." },
  3: { name: "More plant-based food", how: "Swap your highest-impact meals for plant-based ones, seasonal and local where you can. Start with the meals you have most often." },
  4: { name: "More green travel", how: "Walk, cycle or take the train where you can, and fly less. Your commute is a good place to start." },
  5: { name: "Monitor your CO₂ footprint", how: "Retake the survey to see how your footprint has changed." },
  6: { name: "Mobilise: use your vote", how: "Write to your MP. CO2 Counter drafts the letter, you add a line in your own words, and it's sent for you." },
  7: { name: "Motivate seven other people", how: "Share your invite link. When seven people have taken the survey, this Act is done." },
};
const kgFmt = (n: number) => Math.round(n).toLocaleString("en-GB");
const esc = (s: string) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" } as any)[c]);

type Row = { user_id: string; email: string; name: string; next_act: number | null; next_act_kg: number | null; acts_done: number[]; token: string };

// The Act to name: the one the app saved, else the first not done.
// 0 from the app means everything left is waiting to be confirmed.
function nextOf(r: Row): number {
  if (r.next_act != null) return r.next_act;
  const done = new Set((r.acts_done || []).map(Number));
  for (let n = 1; n <= 7; n++) if (!done.has(n)) return n;
  return 0;
}

// Switches the person's AI assistant is handling (switch_cases), if any.
type Case = { title: string; status: string; next_step: string | null; check_on: string | null };
async function openCases(userId: string): Promise<Case[]> {
  try {
    return (await db("switch_cases?select=title,status,next_step,check_on&user_id=eq." + userId + "&status=in.(open,waiting_on_you,waiting_reply)&order=check_on.asc.nullslast&limit=4")) || [];
  } catch (e) {
    return []; // no switch tracking yet
  }
}
const CASE_WORDS: Record<string, string> = { open: "In progress", waiting_on_you: "Your turn", waiting_reply: "Waiting for a reply" };

function mailFor(r: Row, oneClick: string, cases: Case[] = []) {
  const n = nextOf(r);
  if (!n || !ACTS[n]) return null;
  const act = ACTS[n];
  const kg = r.next_act != null && n <= 4 && (r.next_act_kg || 0) >= 1 ? Number(r.next_act_kg) : 0;
  const done = Math.min(7, (r.acts_done || []).length);
  const first = String(r.name || "").trim().split(/\s+/)[0] || "";
  const unsub = SITE + "?weekly=unsub&t=" + r.token;
  const habits = SITE + "#/habits";
  const account = SITE + "#/account";
  const subject = "Your next Act: " + act.name + (kg ? " (−" + kgFmt(kg) + " kg a year)" : "");
  const kgLine = kg ? "It would cut about " + kgFmt(kg) + " kg of CO₂e a year." : "";
  const text = [
    first ? "Hi " + first + "," : "Hi,",
    "",
    "Your next Act is " + act.name + ". " + kgLine,
    "",
    act.how,
    "",
    "Open it in CO2 Counter: " + habits,
    "",
    "You've done " + done + " of the 7 Acts.",
    "",
    ...(cases.length ? ["Your switches:", ...cases.map((c) => "- " + c.title + ": " + (CASE_WORDS[c.status] || c.status) + (c.next_step ? ". " + c.next_step : "")), "", "See them on My Habits: " + habits, ""] : []),
    "--",
    "You're getting this weekly email because you switched it on in CO2 Counter.",
    "Unsubscribe: " + unsub,
    "Email settings: " + account,
  ].join("\n");
  const dots = Array.from({ length: 7 }, (_, i) =>
    '<td style="padding:0 3px"><div style="width:12px;height:12px;border-radius:6px;background:' + (i < done ? "#3F5B3A" : "#E4DCCB") + '"></div></td>').join("");
  const html =
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + esc(subject) + "</title></head>" +
    '<body style="margin:0;padding:0;background:#F6F1E6;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Helvetica,Arial,sans-serif;color:#2E2A22">' +
    '<div style="display:none;max-height:0;overflow:hidden">' + esc(act.name + (kg ? ": about " + kgFmt(kg) + " kg of CO₂e a year" : "") + ". Your one thing to do this week.") + "</div>" +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F6F1E6"><tr><td align="center" style="padding:28px 16px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px">' +
    '<tr><td style="padding:0 4px 14px;font-size:16px;font-weight:800;color:#2B3F28">CO2 Counter</td></tr>' +
    '<tr><td style="background:#17241A;border-radius:20px;padding:26px 24px">' +
    '<div style="font-size:12px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#C4E57D">Your next Act · Act ' + n + " of 7</div>" +
    '<div style="margin:8px 0 0;font-size:26px;line-height:1.15;font-weight:800;color:#FFFFFF">' + esc(act.name) + "</div>" +
    (kg ? '<div style="margin-top:8px;font-size:16px;font-weight:700;color:#E8C88A">−' + kgFmt(kg) + " kg CO₂e a year</div>" : "") +
    "</td></tr>" +
    '<tr><td style="padding:22px 4px 0;font-size:15px;line-height:1.55">' + (first ? "Hi " + esc(first) + "," : "Hi,") + "<br><br>" + esc(act.how) + "</td></tr>" +
    '<tr><td style="padding:22px 4px"><a href="' + habits + '" style="display:inline-block;background:#2B3F28;color:#F6F1E6;text-decoration:none;font-weight:800;font-size:15px;padding:14px 22px;border-radius:14px">Open your next Act &rarr;</a></td></tr>' +
    '<tr><td style="padding:0 4px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="padding-right:10px;font-size:14px;color:#5C5649">You\'ve done ' + done + " of the 7 Acts</td>" + dots + "</tr></table></td></tr>" +
    (cases.length
      ? '<tr><td style="padding:24px 4px 0"><div style="font-size:13px;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:#3F5B3A">Your switches</div>' +
        cases.map((c) => '<div style="margin-top:10px;padding:10px 12px;border-radius:12px;background:#FFFCF5;border-left:3px solid ' + (c.status === "waiting_on_you" ? "#D9A21F" : "#B9C6B0") + '"><div style="font-size:14px;font-weight:700">' + esc(c.title) + '</div><div style="font-size:12px;font-weight:700;color:#5C5649;margin-top:2px">' + esc(CASE_WORDS[c.status] || c.status) + "</div>" + (c.next_step ? '<div style="font-size:13px;color:#8A8273;margin-top:2px">' + esc(c.next_step) + "</div>" : "") + "</div>").join("") +
        "</td></tr>"
      : "") +
    '<tr><td style="padding:28px 4px 0"><div style="border-top:1px solid #E4DCCB;padding-top:14px;font-size:12px;line-height:1.5;color:#8A8273">' +
    "You're getting this weekly email because you switched it on in CO2 Counter. " +
    '<a href="' + unsub + '" style="color:#5C5649">Unsubscribe</a> · <a href="' + account + '" style="color:#5C5649">Email settings</a></div></td></tr>' +
    "</table></td></tr></table></body></html>";
  return {
    subject, text, html,
    headers: { "List-Unsubscribe": "<" + oneClick + "?t=" + r.token + ">", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
}

// "sent", "skip" (nothing to say, or an address we don't send to), "bad"
// (Resend refused this address), or throws when Resend itself is unavailable.
async function sendOne(r: Row, oneClick: string): Promise<string> {
  if (/@privaterelay\.appleid\.com$/i.test(r.email) && env("WEEKLY_APPLE_RELAY") !== "1") return "skip";
  const mail = mailFor(r, oneClick, await openCases(r.user_id));
  if (!mail) return "skip";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ from: env("WEEKLY_FROM") || "CO2 Counter <hello@co2counter.co.uk>", to: [r.email], ...mail }),
  });
  if (res.ok) return "sent";
  const detail = (await res.text()).slice(0, 200);
  // 429 (rate or daily limit) and 5xx: stop and try again tomorrow.
  if (res.status === 429 || res.status >= 500) throw new Error("resend " + res.status + " " + detail);
  console.log("weekly: resend refused", res.status, detail);
  return "bad";
}

// Done for this week (sent, nothing to say, or refused), so the queue moves on.
const markSent = (id: string) =>
  db("weekly_emails?user_id=eq." + id, { method: "PATCH", body: JSON.stringify({ sent_at: new Date().toISOString() }) });

async function unsubscribe(t: string) {
  if (!UUID.test(t)) return false;
  return !!(await db("rpc/weekly_unsubscribe", { method: "POST", body: JSON.stringify({ p_token: t }) }));
}

async function handler(req: Request) {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const url = new URL(req.url);
  const oneClick = env("SUPABASE_URL") + "/functions/v1/weekly-next-act";
  const t = url.searchParams.get("t") || "";
  try {
    // A plain visit to the unsubscribe address: the website asks to confirm.
    if (req.method === "GET") {
      return new Response(null, { status: 302, headers: { Location: SITE + (t && UUID.test(t) ? "?weekly=unsub&t=" + t : "") } });
    }
    if (req.method !== "POST") return json({ error: "POST only" }, 405);
    // One-click unsubscribe from a mail app (RFC 8058): the token is in the address.
    if (t) return json({ ok: await unsubscribe(t) });

    const body = await req.json().catch(() => ({}));
    if (body.action === "unsub") return json({ ok: await unsubscribe(String(body.t || "")) });
    if (!env("RESEND_API_KEY")) return json({ ok: false, error: "RESEND_API_KEY isn't set" }, 500);

    if (body.action === "now") {
      const ures = await fetch(env("SUPABASE_URL") + "/auth/v1/user", { headers: { apikey: env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: req.headers.get("Authorization") || "" } });
      if (!ures.ok) return json({ ok: false, error: "Please sign in again." }, 401);
      const user = await ures.json();
      const rows: Row[] = await db("rpc/weekly_email_due", { method: "POST", body: JSON.stringify({ p_limit: 1, p_user: user.id }) });
      if (!rows.length) return json({ ok: true, sent: false });
      const out = await sendOne(rows[0], oneClick);
      await markSent(rows[0].user_id);
      return json({ ok: true, sent: out === "sent" });
    }

    if (body.action === "run") {
      const claimed = await db("weekly_runs", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates,return=representation" }, body: "{}" });
      if (!Array.isArray(claimed) || !claimed.length) return json({ ok: true, already: true });
      const cap = Math.max(1, Math.min(95, Number(env("WEEKLY_DAILY_CAP")) || 50));
      const rows: Row[] = await db("rpc/weekly_email_due", { method: "POST", body: JSON.stringify({ p_limit: cap }) });
      const tally: Record<string, number> = { sent: 0, skip: 0, bad: 0 };
      for (const r of rows) {
        let out: string;
        try { out = await sendOne(r, oneClick); } catch (e) {
          console.log("weekly: stopping,", String(e));
          return json({ ok: true, ...tally, stopped: String(e).slice(0, 120) });
        }
        tally[out] = (tally[out] || 0) + 1;
        await markSent(r.user_id);
        await sleep(600); // Resend's free plan allows 2 requests a second
      }
      return json({ ok: true, ...tally });
    }
    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.log("weekly: error", String(e));
    return json({ ok: false, error: "Something went wrong" }, 500);
  }
}
if ((globalThis as any).Deno && (globalThis as any).Deno.serve) (globalThis as any).Deno.serve(handler);
export { handler, mailFor };
