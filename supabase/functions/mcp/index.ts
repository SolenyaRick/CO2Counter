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
// daily habits to read; ticking a daily habit; the big switches (bank,
// pension, energy: options, and recording the switch); writing to your MP and
// asking whoever pays the energy bills to switch (both shown in full first,
// sent only when the person says so); and comparing ways to get to work from
// two postcodes. The figures come from the summary the app saves
// (ai_snapshots), so they're as of the last time the person opened Results or
// My Habits.
//
// Deploy with "Enforce JWT verification" OFF: assistants connect with the
// link, not a Supabase sign-in. The link can also be sent as
// "Authorization: Bearer <secret>" to .../functions/v1/mcp.
// Letters go through Resend like the send-letter function, with the same
// limits (one MP letter a week, three energy messages a day): RESEND_API_KEY,
// and optionally LETTERS_FROM.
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
  { name: "get_next_steps", title: "What to do next", description: "Start here. The person's next actions, in order, each with a ready-made yes-or-no question to ask them and what to do if they say yes. Ask one question at a time; if they say yes, do it with the tools named, and if they say no, move on to the next. Use it whenever they open a chat without a specific request, or ask what to do.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "What to do next", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "get_footprint", title: "Footprint", description: "The person's yearly carbon footprint from their latest CO2 Counter survey: the total, each part of life (meals, money, commute, home, flights, pets, water), how it compares with a typical UK resident and the 1.5°C budget, and where realistic changes would take it. All figures are kg of CO₂e a year.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Footprint", ...READ } },
  { name: "get_acts", title: "The 7 Acts and the next one", description: "Real Zero's 7 Acts in CO2 Counter: which are done, waiting to be confirmed, or still to do, what each would save, and the next one to do. Use this to suggest what to do next.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "The 7 Acts", ...READ } },
  { name: "get_biggest_moves", title: "Biggest moves", description: "The person's three biggest realistic changes, with what each would save a year.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Biggest moves", ...READ } },
  { name: "get_history", title: "Survey history", description: "Their footprint each time they've taken or updated the survey, newest first, to see how it has changed.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Survey history", ...READ } },
  { name: "get_daily_habits", title: "Daily habits", description: "The small daily habits they track (with keys to log them), what's ticked today, this week day by day, points this week (10 a tick) and their streak.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Daily habits", ...READ } },
  { name: "get_switch_options", title: "Switch options", description: "For one of the big switches (bank, pension or energy): where the person is now, what switching would save, how the switch works, and the greener options with their links (partner_link marks links that may earn CO2 Counter a commission, at no cost to them). Use it to help them choose, then send them to the provider to switch.", inputSchema: { type: "object", properties: { area: { type: "string", enum: ["bank", "pension", "energy"] } }, required: ["area"], additionalProperties: false }, annotations: { title: "Switch options", ...READ } },
  { name: "record_switch", title: "Record a switch", description: "Once they've actually switched, record it in their CO2 Counter answers: their new bank (or pension provider) by name, or that they're now on a 100% renewable electricity tariff. Their footprint and Acts update the next time they open CO2 Counter. Only call this after they confirm the switch is done. If someone else chooses their energy supplier, use ask_bill_payer_to_switch instead.", inputSchema: { type: "object", properties: { area: { type: "string", enum: ["bank", "pension", "energy"] }, provider: { type: "string", description: "The new bank or pension provider's name (not needed for energy)" } }, required: ["area"], additionalProperties: false }, annotations: { title: "Record a switch", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "find_my_mp", title: "Find their MP", description: "Their MP and local area (constituency, council, ward, region) from their postcode, to write a letter about climate action that's about where they live. Before drafting, ask what matters most to them (for example buses and trains, cycle routes, home insulation and bills, flooding, air quality, green jobs, nature), then relate it to their area. The postcode isn't saved.", inputSchema: { type: "object", properties: { postcode: { type: "string" } }, required: ["postcode"], additionalProperties: false }, annotations: { title: "Find their MP", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
  { name: "write_to_mp", title: "Write to their MP", description: "Email their letter to their MP from CO2 Counter, signed with their name and address (MPs only reply to constituents), with replies going straight to them and a copy to them. Call first with send: false to get the exact email, show it to them in full, and only call again with send: true once they've read it and said to send it. One letter a week. Sending it completes Act 6.", inputSchema: { type: "object", properties: { postcode: { type: "string" }, name: { type: "string", description: "Their full name, to sign the letter" }, address: { type: "string", description: "Their street address (without the postcode)" }, letter: { type: "string", description: "The letter in their words, from 'Dear ...' to the sign-off line. Their name, address and postcode are added after it." }, send: { type: "boolean", description: "false to preview, true to send (only after they've approved the exact text)" } }, required: ["postcode", "name", "address", "letter", "send"], additionalProperties: false }, annotations: { title: "Write to their MP", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "ask_bill_payer_to_switch", title: "Ask the bill payer to switch", description: "For people who don't choose their energy supplier: email whoever does (a parent, partner, landlord or housemate) asking them to switch to a 100% renewable tariff, with a link for them to confirm once they have (which completes Act 2). Call with send: false first, show them the exact email, and send only once they approve. Three a day at most.", inputSchema: { type: "object", properties: { to_email: { type: "string" }, name: { type: "string", description: "Their own name, to sign it" }, message: { type: "string", description: "The message in their words" }, send: { type: "boolean" } }, required: ["to_email", "name", "message", "send"], additionalProperties: false }, annotations: { title: "Ask the bill payer to switch", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "plan_commute", title: "Ways to get to work", description: "Compare ways to get to work from their home and work postcodes: the distance, and for each way (walking, cycling, e-bike, bus, train, electric and petrol car...) the CO₂ a day and a year for their working week, a rough journey time and whether it's realistic at that distance, alongside their current commute. Then talk through what's feasible for them (bike storage and showers, hours, health, caring, cost, local buses and trains) and suggest a realistic mix. Postcodes aren't saved. Times are rough: check real routes and timetables.", inputSchema: { type: "object", properties: { home_postcode: { type: "string" }, work_postcode: { type: "string" } }, required: ["home_postcode", "work_postcode"], additionalProperties: false }, annotations: { title: "Ways to get to work", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
  { name: "update_answers", title: "Update their answers", description: "Change their CO2 Counter answers when something has changed, so their footprint and Acts stay right without retaking the survey. Pass only what changed: their commute (km each way, and the way they travel on each day), food (a whole diet, or the main meal on each day), home energy, pets, or money. Check get_switch_options for banks and energy tariffs (use record_switch for those). Confirm the change with them first. Their figures update the next time they open CO2 Counter.", inputSchema: { type: "object", properties: {
      commute_km_each_way: { type: "number", minimum: 0, maximum: 400 },
      commute_days: { type: "object", description: "Day (Mon to Sun) to how they get to work that day: wfh, walk_bike, train, tube, bus, ev, car_petrol, car_diesel, motorcycle, or none (no commute that day). Only the days that changed.", additionalProperties: { type: "string", enum: ["wfh", "walk_bike", "train", "tube", "bus", "ev", "car_petrol", "car_diesel", "motorcycle", "none"] } },
      diet: { type: "string", enum: ["vegan", "veggie", "pescatarian", "meat_eater"], description: "A whole diet: vegan, veggie (vegetarian) or pescatarian set every day; meat_eater keeps their days and lets you set them with meals_by_day." },
      meals_by_day: { type: "object", description: "Day (Mon to Sun) to that day's main food: vegan, veggie, fish, chicken, pork, beef or lamb. Only the days that changed.", additionalProperties: { type: "string", enum: ["vegan", "veggie", "fish", "chicken", "pork", "beef", "lamb"] } },
      electricity_kwh_month: { type: "number", minimum: 0, maximum: 10000 },
      gas_kwh_month: { type: "number", minimum: 0, maximum: 20000 },
      people_at_home: { type: "integer", minimum: 1, maximum: 20 },
      dogs: { type: "integer", minimum: 0, maximum: 20 },
      cats: { type: "integer", minimum: 0, maximum: 20 },
      savings_gbp: { type: "number", minimum: 0, maximum: 100000000 },
      pension_pot_gbp: { type: "number", minimum: 0, maximum: 100000000 },
    }, additionalProperties: false }, annotations: { title: "Update their answers", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "email_pension_scheme", title: "Ask to move their pension", description: "Email their pension scheme, or their employer's HR or pensions team, asking to move their pension into the scheme's climate-focused or ethical fund (or how to). They give the address. Sent from CO2 Counter with their name, replies to them and a copy to them. Call with send: false first, show the exact email, and send only once they approve. Three a day at most.", inputSchema: { type: "object", properties: { to_email: { type: "string" }, name: { type: "string", description: "Their full name, to sign it" }, member_number: { type: "string", description: "Their pension member or policy number, if they have it (never a National Insurance number)" }, message: { type: "string", description: "The request in their words" }, send: { type: "boolean" } }, required: ["to_email", "name", "message", "send"], additionalProperties: false }, annotations: { title: "Ask to move their pension", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "get_invite", title: "Invite friends (Act 7)", description: "Their personal invite link for Act 7 (Motivate seven other people) and how many friends have joined and finished the survey. Offer to write a short personal message for each friend, with the link, for them to send themselves by text, WhatsApp or email.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Invite friends", ...READ } },
  { name: "set_weekly_email", title: "Weekly email on or off", description: "Turn CO2 Counter's weekly email (their next Act, once a week) on or off, when they ask.", inputSchema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"], additionalProperties: false }, annotations: { title: "Weekly email on or off", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "log_daily_habit", title: "Tick a daily habit", description: "Tick one of their daily habits for today (UK time). Pass its key from get_daily_habits (like \"a3:meatfree\") or its name. Ticking twice changes nothing. To untick, they use the app.", inputSchema: { type: "object", properties: { habit: { type: "string", description: "The habit's key from get_daily_habits, or its name" } }, required: ["habit"], additionalProperties: false }, annotations: { title: "Tick a daily habit", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];
const INSTRUCTIONS =
  "CO2 Counter tracks this person's carbon footprint (kg of CO₂e a year, estimates) from their survey, Real Zero's 7 Acts, and small daily habits. " +
  "Lead the way: when they open a chat without a specific request, or ask what to do, call get_next_steps and ask its first question as a simple yes or no. Yes: do it (the step says which tools). No: ask the next one. One question at a time, short and friendly. " +
  "Use get_acts for what to do next and get_biggest_moves for the biggest cuts. To log a habit, call get_daily_habits first and pass one of its keys to log_daily_habit. " +
  "For a switch (bank, pension, energy), use get_switch_options, help them choose, send them to the provider, and record_switch once they've done it. " +
  "To write to their MP: find_my_mp, ask what matters most to them, draft a short letter in their voice that relates it to their area (don't invent local facts), then write_to_mp with send: false, show the exact email, and send only when they say so. " +
  "For their commute, plan_commute and talk through what's feasible. When something has changed (their commute, food, home, pets, money), confirm it and use update_answers. " +
  "Anything sent by email is always shown to them in full first, and sent only when they say yes. Daily habit choices and flights are changed in the app: " + SITE;

// Ready-made starts, shown in Claude's + menu under CO2 Counter.
const PROMPTS = [
  { name: "next_act", title: "Do my next Act", description: "CO2 Counter suggests your next action and asks yes or no", text: "Using CO2 Counter, help me with my next Act. Call get_next_steps, then ask me its first question as a yes or no. If I say yes, do it; if I say no, ask the next one. One at a time, please." },
  { name: "check_in", title: "Weekly check-in", description: "Tick today's habits, see your week, then your next step", text: "Using CO2 Counter, do my weekly check-in: show how my daily habits went this week, ask which I've done today and tick them, ask whether anything has changed (commute, food, home) and update my answers if so, then suggest my next Act as a yes or no." },
  { name: "write_to_mp", title: "Write to my MP", description: "A short letter about what matters to you locally", text: "Using CO2 Counter, help me write to my MP. Ask for my postcode and what matters most to me, draft a short letter that relates it to my area, show me the exact email, and send it only when I say yes." },
];

class ToolError extends Error {}
type Who = { user_id: string; allowed: boolean; name: string; email: string | null; snapshot: any; snapshot_at: string | null };

// ---------- matching names, postcodes, letters ----------
const norm = (t: string) => String(t || "").toLowerCase().replace(/^the\s+/, "").replace(/[^a-z0-9]+/g, " ").trim();
function pick(list: any[], want: string, what: string) {
  const w = norm(want);
  if (!w) throw new ToolError("Say which " + what + ".");
  const hit = list.find((x) => x.key === want) || list.find((x) => norm(x.name) === w) ||
    (list.filter((x) => norm(x.name).includes(w) || w.includes(norm(x.name))).length === 1 ? list.find((x) => norm(x.name).includes(w) || w.includes(norm(x.name))) : null);
  if (!hit) throw new ToolError("That isn't a " + what + " CO2 Counter knows. The ones it knows: " + list.map((x) => x.name).join(", ") + ".");
  return hit;
}
const POSTCODE = /^[A-Z]{1,2}[0-9][0-9A-Z]?\s*[0-9][A-Z]{2}$/;
const EMAIL = /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/;
const clean = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
const pcOf = (v: unknown) => {
  const p = clean(v, 10).toUpperCase().replace(/\s+/g, "");
  const out = p.length > 3 ? p.slice(0, -3) + " " + p.slice(-3) : p;
  if (!POSTCODE.test(out)) throw new ToolError("That doesn't look like a UK postcode: " + clean(v, 12) + ".");
  return out;
};
async function postcodeInfo(pcs: string[]) {
  const res = await fetch("https://api.postcodes.io/postcodes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ postcodes: pcs }) });
  if (!res.ok) throw new Error("postcodes.io " + res.status);
  const out = await res.json();
  return (out.result || []).map((r: any) => r.result);
}
async function findMp(postcode: string) {
  const api = "https://members-api.parliament.uk/api/";
  const found = await (await fetch(api + "Location/Constituency/Search?take=1&searchText=" + encodeURIComponent(postcode))).json();
  const c = found.items && found.items[0] && found.items[0].value;
  const m = c && c.currentRepresentation && c.currentRepresentation.member && c.currentRepresentation.member.value;
  if (!m) return null;
  const contact = await (await fetch(api + "Members/" + m.id + "/Contact")).json();
  const emails = (contact.value || []).filter((x: any) => x.email && /@parliament\.uk$/i.test(x.email));
  const email = (emails.find((x: any) => /parliament/i.test(x.type || "")) || emails[0] || {}).email;
  return { name: m.nameDisplayAs, party: (m.latestParty && m.latestParty.name) || "", constituency: c.name, email: email || "" };
}
async function sentSince(userId: string, kind: string, ms: number) {
  const since = new Date(Date.now() - ms).toISOString();
  const rows = await db("letters_sent?select=id&user_id=eq." + userId + "&kind=eq." + kind + "&sent_at=gte." + encodeURIComponent(since));
  return rows.length;
}
// The same look and sender as letters sent from the app (send-letter).
const fromFor = (name: string) => {
  const base = env("LETTERS_FROM") || "CO2 Counter <letters@co2counter.co.uk>";
  const addr = (base.match(/<([^>]+)>/) || [, base])[1];
  const who = name.replace(/["<>\\\r\n]/g, "").slice(0, 60);
  return who ? '"' + who + ' via CO2 Counter" <' + addr + ">" : base;
};
const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const htmlFor = (text: string, button?: { label: string; href: string }) =>
  '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#222">' +
  text.split(/\n{2,}/).map((p) => "<p>" + escHtml(p).replace(/\n/g, "<br>") + "</p>").join("") +
  (button ? '<p><a href="' + escHtml(button.href) + '" style="display:inline-block;padding:10px 18px;background:#3F5B3A;color:#ffffff;text-decoration:none;border-radius:8px">' + escHtml(button.label) + "</a></p>" : "") + "</div>";
async function sendEmail(mail: Record<string, unknown>, name = "") {
  if (!env("RESEND_API_KEY")) throw new ToolError("Sending isn't switched on yet. They can send it from CO2 Counter's My Habits page instead.");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + env("RESEND_API_KEY"), "Content-Type": "application/json" },
    body: JSON.stringify({ from: fromFor(name), ...mail }),
  });
  if (!res.ok) throw new Error("resend " + res.status + " " + (await res.text()));
}
async function sendCopy(userEmail: string, sentTo: string, subject: string, text: string, html: string) {
  const note = "Here's a copy of the message CO2 Counter sent for you to " + sentTo + ", from your AI assistant. Replies will come straight to you.";
  try {
    await sendEmail({ to: [userEmail], subject: "Your copy: " + subject, text: note + "\n\n----------\n\n" + text,
      html: '<p style="font-family:Arial,Helvetica,sans-serif;font-size:13px;color:#555;background:#f3efe4;padding:10px 14px;border-radius:8px">' + escHtml(note) + "</p>" + html });
  } catch (e) { console.log("mcp: copy failed", String(e)); }
}
function letterChecks(name: string, text: string) {
  if (name.length < 2) throw new ToolError("Add their name to sign it.");
  if (text.length < 20) throw new ToolError("The message is too short. Write a little more, in their words.");
  if (/\[[^\]]{2,60}\]/.test(text)) throw new ToolError("Fill in the parts in [square brackets] with their own words first.");
}

// ---------- the commute ----------
const toRad = (d: number) => (d * Math.PI) / 180;
const kmBetween = (a: any, b: any) => {
  const h = Math.sin(toRad(b.latitude - a.latitude) / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(toRad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};
// Average door-to-door speeds (km/h) and fixed extra minutes (walking to
// stops, waiting, parking), and how far each is realistic one way.
const WAYS: Record<string, { label: string; mode: string; kmh: number; extra: number; max?: number; note: string }> = {
  walk: { label: "Walking", mode: "walk_bike", kmh: 5, extra: 0, max: 4, note: "Free, and the most reliable journey time." },
  cycle: { label: "Cycling", mode: "walk_bike", kmh: 15, extra: 3, max: 10, note: "Cycle to Work schemes cut the cost of a bike by about a third." },
  ebike: { label: "E-bike", mode: "walk_bike", kmh: 20, extra: 3, max: 20, note: "Hills and longer rides without arriving tired; a few pence of electricity a day." },
  bus: { label: "Bus", mode: "bus", kmh: 18, extra: 10, note: "Depends on routes near them: check the bus operator's journey planner." },
  train: { label: "Train", mode: "train", kmh: 45, extra: 20, note: "Best when both ends are near a station; season tickets and railcards cut the cost." },
  tube: { label: "Tube", mode: "tube", kmh: 30, extra: 10, note: "London only." },
  ev: { label: "Electric car", mode: "ev", kmh: 35, extra: 5, note: "Salary-sacrifice schemes can make one affordable." },
  car_petrol: { label: "Petrol car", mode: "car_petrol", kmh: 35, extra: 5, note: "" },
  car_diesel: { label: "Diesel car", mode: "car_diesel", kmh: 35, extra: 5, note: "" },
};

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
  if (name === "get_switch_options") {
    const s = needSnap(w);
    const area = String(args.area || "");
    const sw = (s.switches || {})[area];
    if (!sw) throw new ToolError(s.switches ? "Choose bank, pension or energy." : "Open CO2 Counter's My Habits once so the switch options sync here.");
    const out: any = { area, ...sw, ...asOf(w) };
    if (area === "bank") out.all_banks = s.banks;
    if (area === "pension") out.all_providers = s.pensions;
    return out;
  }
  if (name === "record_switch") {
    const s = needSnap(w);
    const area = String(args.area || "");
    if (!["bank", "pension", "energy"].includes(area)) throw new ToolError("Choose bank, pension or energy.");
    if (area === "energy" && s.switches && s.switches.energy && s.switches.energy.bill_payer === "someone else") throw new ToolError("Someone else chooses their supplier, so Act 2 is confirmed by them: use ask_bill_payer_to_switch.");
    const rows = await db("survey_responses?select=survey_data&user_id=eq." + w.user_id);
    if (!rows || !rows.length) throw new ToolError("They haven't saved a survey yet. They can take it at " + SITE);
    const data = rows[0].survey_data || {};
    let what = "";
    const snap = JSON.parse(JSON.stringify(s));
    if (area === "bank") {
      const b = pick(s.banks || [], clean(args.provider, 80), "bank");
      data.banking = { ...(data.banking || {}), bank: b.key };
      if (snap.switches && snap.switches.bank) { snap.switches.bank.current = b; snap.switches.bank.done = b.rating === "Very good"; }
      what = "Their bank is now " + b.name + " (rated " + (b.rating || "unrated").toLowerCase() + " for fossil-fuel finance).";
    } else if (area === "pension") {
      const p = pick(s.pensions || [], clean(args.provider, 80), "pension provider");
      data.banking = { ...(data.banking || {}), pensionProvider: p.key };
      if (snap.switches && snap.switches.pension) snap.switches.pension.current = p;
      what = "Their pension provider is now " + p.name + ".";
    } else {
      data.energy = { ...(data.energy || {}), greenTariff: true };
      if (snap.switches && snap.switches.energy) { snap.switches.energy.green_tariff = true; snap.switches.energy.done = true; }
      what = "They're now on a 100% renewable electricity tariff.";
    }
    await db("survey_responses?user_id=eq." + w.user_id, { method: "PATCH", body: JSON.stringify({ survey_data: data, updated_at: new Date().toISOString() }) });
    await db("ai_snapshots?user_id=eq." + w.user_id, { method: "PATCH", body: JSON.stringify({ data: snap }) }).catch(() => null);
    return { recorded: true, what, note: "Their footprint and Acts update the next time they open CO2 Counter (" + SITE + "#/habits)." };
  }
  if (name === "find_my_mp") {
    const pc = pcOf(args.postcode);
    const [info] = await postcodeInfo([pc]);
    if (!info) throw new ToolError("Couldn't find that postcode. Check it and try again.");
    const mp = await findMp(pc).catch(() => null);
    if (!mp) throw new ToolError("Couldn't find an MP for that postcode just now. Try again, or find them at members.parliament.uk.");
    return {
      mp: { name: mp.name, party: mp.party, constituency: mp.constituency, can_email: !!mp.email },
      area: { constituency: info.parliamentary_constituency_2024 || info.parliamentary_constituency || mp.constituency, council: info.admin_district, ward: info.admin_ward, county: info.admin_county, region: info.region || info.country, country: info.country },
      already_wrote_this_week: (await sentSince(w.user_id, "mp", 7 * 86400000)) > 0,
      act_6_done: !!(w.snapshot && w.snapshot.mp_letter_sent),
      tips: "Ask what matters most to them first. Keep it short (under 300 words), personal and polite, with one clear ask, and link it to their area. Say they're a constituent. Don't state local facts you aren't sure of: ask the MP instead.",
    };
  }
  if (name === "write_to_mp") {
    const pc = pcOf(args.postcode);
    const who = clean(args.name, 80), address = clean(args.address, 300), letter = clean(args.letter, 5000);
    letterChecks(who, letter);
    if (address.length < 5) throw new ToolError("Add their street address: MPs only reply to their own constituents.");
    if (!w.email) throw new ToolError("Their account has no email address for replies. They can send it from CO2 Counter instead.");
    const mp = await findMp(pc).catch(() => null);
    if (!mp || !mp.email) throw new ToolError("Couldn't find an email address for the MP for that postcode.");
    const subject = "Climate action: a letter from a constituent";
    const footer = "\n\n--\nSent with CO2 Counter (" + SITE + ") on behalf of " + who + ". Replies go straight to them.";
    const full = letter + "\n\n" + who + "\n" + address + "\n" + pc + footer;
    if (args.send !== true) {
      return { preview: true, to: mp.name + ", MP for " + mp.constituency, subject, email: full, replies_go_to: w.email,
        next: "Show them this email exactly as it will be sent. Only call write_to_mp again with send: true once they've read it and said to send it." };
    }
    if (await sentSince(w.user_id, "mp", 7 * 86400000)) throw new ToolError("They've already sent a letter to their MP this week. They can send another after a week.");
    await sendEmail({ to: [mp.email], reply_to: w.email, subject, text: full, html: htmlFor(full) }, who);
    await sendCopy(w.email, mp.name, subject, full, htmlFor(full));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "mp" }) });
    await db("act_verifications", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ user_id: w.user_id, act: "mobilise" }) });
    return { sent: true, to: mp.name, copy_sent_to: w.email, note: "Act 6 is done. MPs usually reply within a few weeks." };
  }
  if (name === "ask_bill_payer_to_switch") {
    const s = needSnap(w);
    if (!(s.switches && s.switches.energy && s.switches.energy.bill_payer === "someone else")) throw new ToolError("They choose their own energy supplier: help them switch with get_switch_options, then record_switch.");
    const to = clean(args.to_email, 200).toLowerCase(), who = clean(args.name, 80), message = clean(args.message, 5000);
    if (!EMAIL.test(to)) throw new ToolError("Check the bill payer's email address.");
    if (w.email && to === w.email.toLowerCase()) throw new ToolError("That's their own email address: it needs to go to whoever pays the bills.");
    letterChecks(who, message);
    const first = who.split(/\s+/)[0];
    const subject = first + ": could we switch to renewable electricity?";
    const footer = "\n\n--\nSent with CO2 Counter (" + SITE + ") on behalf of " + who + ". Replies go straight to them.";
    if (args.send !== true) {
      return { preview: true, to, subject, email: message + "\n\nOnce we've switched, please tap this link to let " + who + " know (no account needed):\n[a private link]" + footer,
        next: "Show them this exactly as it will be sent. Only call again with send: true once they say to send it." };
    }
    if (!w.email) throw new ToolError("Their account has no email address for replies. They can send it from CO2 Counter instead.");
    if ((await sentSince(w.user_id, "energy", 86400000)) >= 3) throw new ToolError("They've sent three of these today. Try again tomorrow.");
    const tokRows = await db("energy_asks?select=token&user_id=eq." + w.user_id);
    let token = tokRows && tokRows[0] && tokRows[0].token;
    if (!token) {
      token = crypto.randomUUID().replace(/-/g, "");
      await db("energy_asks", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ user_id: w.user_id, token }) });
      token = (await db("energy_asks?select=token&user_id=eq." + w.user_id))[0].token;
    }
    const link = SITE + "#/confirm/energy?t=" + token;
    const text = message + "\n\nOnce we've switched, please tap this link to let " + who + " know (no account needed):\n" + link + footer;
    const html = htmlFor(message + "\n\nOnce we've switched, tap the button to let " + who + " know. No account needed.", { label: "Yes, we've switched", href: link }) +
      '<p style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#777">' + escHtml(footer.replace(/^\s*--\s*/, "")) + "</p>";
    await sendEmail({ to: [to], reply_to: w.email, subject, text, html }, who);
    await sendCopy(w.email, to, subject, message + footer, htmlFor(message + footer));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "energy" }) });
    return { sent: true, to, note: "Act 2 completes when they tap the link to confirm they've switched." };
  }
  if (name === "plan_commute") {
    const home = pcOf(args.home_postcode), work = pcOf(args.work_postcode);
    const [a, b] = await postcodeInfo([home, work]);
    if (!a || !b) throw new ToolError("Couldn't find " + (!a ? home : work) + ". Check the postcode and try again.");
    const km = Math.round(kmBetween(a, b) * 1.25 * 10) / 10;
    const c = (w.snapshot && w.snapshot.commute) || {};
    const modes: Record<string, number> = {};
    for (const m of c.modes || []) modes[m.key] = m.kg_per_km;
    const fallback: Record<string, number> = { walk_bike: 0, train: 0.03989, tube: 0.02277, bus: 0.128, ev: 0.04, car_petrol: 0.20751, car_diesel: 0.21411 };
    const f = (mode: string) => (mode in modes ? modes[mode] : fallback[mode] || 0);
    const weeks = c.weeks_a_year || 51.96;
    const days = Object.values(c.days || {}).filter((m: any) => m && m !== "wfh").length || 5;
    const london = a.region === "London" && b.region === "London";
    const ways = Object.entries(WAYS).filter(([k]) => k !== "tube" || london).map(([k, x]) => {
      const perDay = f(x.mode) * km * 2;
      const mins = Math.round((km / x.kmh) * 60 + x.extra);
      return { way: x.label, kg_per_day: Math.round(perDay * 100) / 100, kg_per_year: Math.round(perDay * days * weeks), minutes_each_way: mins,
        realistic: x.max ? km <= x.max : true, why: x.max && km > x.max ? "Over " + x.max + " km each way: a long way to do daily." : x.note };
    }).sort((p, q) => p.kg_per_year - q.kg_per_year);
    const current = Object.values(c.days || {}).filter((m: any) => m && m !== "wfh").reduce((t: number, m: any) => t + f(m) * km * 2, 0) * weeks;
    return {
      km_each_way: km, measured: "straight line plus 25% for roads", days_a_week: days,
      from: { postcode: home, area: a.admin_district, region: a.region }, to: { postcode: work, area: b.admin_district, region: b.region },
      their_current_commute: c.summary ? { as_answered: c.summary, kg_per_year_at_this_distance: Math.round(current) } : null,
      ways, helpful_links: c.options || [],
      note: "Times are rough averages, so check real routes and timetables (a journey planner, the bus operator, National Rail). A mix often works best, like two days by train or bike. Changing their commute answers happens in the app.",
    };
  }
  if (name === "get_next_steps") {
    const s = needSnap(w);
    const acts = s.acts || [];
    const a = (n: number) => acts.find((x: any) => x.n === n) || {};
    const todo = (n: number) => a(n).state === "to do";
    const kg = (n: number) => (a(n).kg_per_year ? " It could cut about " + Number(a(n).kg_per_year).toLocaleString("en-GB") + " kg of CO₂e a year." : "");
    const sw = s.switches || {}, steps: any[] = [];
    const add = (ask: string, then: string, act?: number) => steps.push({ ask, if_yes: then, ...(act ? { act } : {}) });
    if (todo(1)) {
      const bank = sw.bank && sw.bank.current && sw.bank.current.rating !== "Very good";
      if (bank || !sw.bank || !sw.bank.current) add("Shall I help you move your money to a greener bank" + (sw.bank && sw.bank.current ? ", away from " + sw.bank.current.name : "") + "?" + kg(1), "get_switch_options (bank): talk through the options, send them to the one they pick, and record_switch once they've switched.", 1);
      if (sw.pension && sw.pension.pot_gbp > 0) add("Shall I write to your pension scheme asking to move your pension into its climate-focused fund?", "Ask for the scheme's or HR's email (and member number if they have it), draft it, email_pension_scheme with send: false, show it, and send when they say yes.", 1);
    }
    if (todo(2)) {
      if (sw.energy && sw.energy.bill_payer === "someone else") add("Shall I write to whoever pays your energy bills, asking them to switch to 100% renewable electricity?", "Ask who and their email, draft it in their voice, ask_bill_payer_to_switch with send: false, show it, and send when they say yes.", 2);
      else add("Shall I help you switch to a 100% renewable electricity tariff?" + kg(2), "get_switch_options (energy): talk through the options, send them to the supplier, and record_switch once they've switched.", 2);
    }
    if (todo(3)) add("Would you like to try swapping a meat day for a plant-based one this week?" + kg(3), "Help them pick the day and a meal idea. Once it's a regular thing, update_answers (meals_by_day).", 3);
    if (todo(4)) add("Shall I compare greener ways for you to get to work?" + kg(4), "Ask for their home and work postcodes, plan_commute, talk through what's realistic, and update_answers (commute_days) if they change how they travel.", 4);
    if (todo(6)) add("Shall I help you write to your MP about something that matters to you locally?", "Ask their postcode, find_my_mp, ask what matters most, draft a short letter about their area, write_to_mp with send: false, show it, and send when they say yes.", 6);
    if (todo(7)) {
      const inv = s.invite || {};
      add("Shall I help you invite friends to CO2 Counter? " + (inv.friends_finished || 0) + " of 7 have taken the survey so far.", "get_invite, then write a short personal message for each friend they name, with their link, for them to send.", 7);
    }
    let habits: any = null;
    try { habits = habitSummary(s, await habitDays(w.user_id, addDays(ukDay(), -2))); } catch (e) { habits = null; }
    if ((s.habits || []).length && habits && !habits.ticked_today.length) add("Did you do any of your daily habits today? I can tick them for you.", "get_daily_habits, ask which, and log_daily_habit for each.");
    if (s.weekly_email_on === false) add("Would you like a short email each week with your next Act?", "set_weekly_email with on: true.");
    return {
      steps,
      all_acts_done: acts.length > 0 && acts.every((x: any) => x.state === "done"),
      how_to_use: "Ask the first question as a simple yes or no. Yes: do it. No: ask the next one. One at a time.",
      ...asOf(w),
    };
  }
  if (name === "update_answers") {
    const rows = await db("survey_responses?select=survey_data&user_id=eq." + w.user_id);
    if (!rows || !rows.length) throw new ToolError("They haven't saved a survey yet. They can take it at " + SITE);
    const data = rows[0].survey_data || {};
    const DAY = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const dayOf = (d: string) => DAY.find((x) => x.toLowerCase() === String(d).slice(0, 3).toLowerCase());
    const num = (v: any, lo: number, hi: number, what: string) => { const n = Number(v); if (!isFinite(n) || n < lo || n > hi) throw new ToolError("Check " + what + ": it should be between " + lo + " and " + hi + "."); return n; };
    const changed: string[] = [];
    if (args.commute_km_each_way != null) { data.commute = { ...(data.commute || {}), distance: Math.round(num(args.commute_km_each_way, 0, 400, "the commute distance") * 10) / 10 }; changed.push("commute " + data.commute.distance + " km each way"); }
    if (args.commute_days && typeof args.commute_days === "object") {
      const MODES = ["wfh", "walk_bike", "train", "tube", "bus", "ev", "car_petrol", "car_diesel", "motorcycle", "none"];
      const c = { ...(data.commute || {}) };
      for (const [k, v] of Object.entries(args.commute_days)) {
        const d = dayOf(k); if (!d) throw new ToolError("Days are Mon to Sun.");
        if (!MODES.includes(String(v))) throw new ToolError("Ways to work: " + MODES.join(", ") + ".");
        if (v === "none") delete c[d]; else c[d] = v;
        changed.push(d + ": " + v);
      }
      data.commute = c;
    }
    const MEALS = ["vegan", "veggie", "fish", "chicken", "pork", "beef", "lamb"];
    const DIET_MEAL: Record<string, string | null> = { vegan: "vegan", veggie: "veggie", pescatarian: "fish", meat_eater: null };
    if (args.diet != null || (args.meals_by_day && typeof args.meals_by_day === "object")) {
      const m = { ...(data.meals || {}) };
      if (args.diet != null) {
        if (!(String(args.diet) in DIET_MEAL)) throw new ToolError("Diets: vegan, veggie, pescatarian or meat_eater.");
        if (args.diet !== m.diet) m.monthly = {};
        m.diet = args.diet;
        const meal = DIET_MEAL[args.diet];
        if (meal) { DAY.forEach((d) => (m[d] = meal)); delete m.weekMix; }
        changed.push("diet: " + args.diet);
      }
      if (args.meals_by_day && typeof args.meals_by_day === "object") {
        const days = Object.entries(args.meals_by_day);
        if (m.weekMix && days.length < 7) throw new ToolError("Their food is saved as a weekly mix, so give all seven days (Mon to Sun).");
        for (const [k, v] of days) {
          const d = dayOf(k); if (!d) throw new ToolError("Days are Mon to Sun.");
          if (!MEALS.includes(String(v))) throw new ToolError("Meals: " + MEALS.join(", ") + ".");
          m[d] = v; changed.push(d + ": " + v);
        }
        delete m.weekMix;
        const all = DAY.map((d) => m[d]).filter(Boolean);
        m.diet = all.length && all.every((x) => x === "vegan") ? "vegan" : all.length && all.every((x) => x === "vegan" || x === "veggie") ? "veggie" : all.length && all.every((x) => ["vegan", "veggie", "fish"].includes(x)) ? "pescatarian" : "meat_eater";
        m.monthly = {};
      }
      data.meals = m;
    }
    const e = { ...(data.energy || {}) };
    if (args.electricity_kwh_month != null) { e.electricityKwh = Math.round(num(args.electricity_kwh_month, 0, 10000, "electricity")); changed.push("electricity " + e.electricityKwh + " kWh a month"); }
    if (args.gas_kwh_month != null) { e.gasKwh = Math.round(num(args.gas_kwh_month, 0, 20000, "gas")); changed.push("gas " + e.gasKwh + " kWh a month"); }
    if (args.people_at_home != null) { e.household = Math.round(num(args.people_at_home, 1, 20, "people at home")); changed.push(e.household + " at home"); }
    data.energy = e;
    const pets = { ...(data.pets || {}) };
    if (args.dogs != null) { pets.dogs = Math.round(num(args.dogs, 0, 20, "dogs")); changed.push(pets.dogs + " dogs"); }
    if (args.cats != null) { pets.cats = Math.round(num(args.cats, 0, 20, "cats")); changed.push(pets.cats + " cats"); }
    data.pets = pets;
    const bk = { ...(data.banking || {}) };
    if (args.savings_gbp != null) { bk.amount = Math.round(num(args.savings_gbp, 0, 1e8, "savings")); changed.push("£" + bk.amount.toLocaleString("en-GB") + " in the bank"); }
    if (args.pension_pot_gbp != null) { bk.pensionPot = Math.round(num(args.pension_pot_gbp, 0, 1e8, "the pension pot")); changed.push("£" + bk.pensionPot.toLocaleString("en-GB") + " pension pot"); }
    data.banking = bk;
    if (!changed.length) throw new ToolError("Nothing to change: pass only what's different.");
    await db("survey_responses?user_id=eq." + w.user_id, { method: "PATCH", body: JSON.stringify({ survey_data: data, updated_at: new Date().toISOString() }) });
    return { updated: changed, note: "Saved. Their footprint, Acts and Results update the next time they open CO2 Counter (" + SITE + "#/results)." };
  }
  if (name === "email_pension_scheme") {
    const to = clean(args.to_email, 200).toLowerCase(), who = clean(args.name, 80), message = clean(args.message, 5000), member = clean(args.member_number, 40);
    if (!EMAIL.test(to)) throw new ToolError("Check the pension scheme's or HR's email address.");
    if (w.email && to === w.email.toLowerCase()) throw new ToolError("That's their own email address: it needs to go to the scheme or HR.");
    if (/^[A-Z]{2}\s*\d{2}\s*\d{2}\s*\d{2}\s*[A-D]$/i.test(member)) throw new ToolError("That looks like a National Insurance number. Use their pension member or policy number instead, or leave it out.");
    letterChecks(who, message);
    const subject = "Request: moving my pension to a climate-focused fund" + (member ? " (member " + member + ")" : "");
    const footer = "\n\n--\nSent with CO2 Counter (" + SITE + ") on behalf of " + who + ". Replies go straight to them.";
    const full = message + "\n\n" + who + (member ? "\nMember number: " + member : "") + footer;
    if (args.send !== true) {
      return { preview: true, to, subject, email: full, replies_go_to: w.email, next: "Show them this exactly as it will be sent. Only call again with send: true once they say to send it." };
    }
    if (!w.email) throw new ToolError("Their account has no email address for replies. They can send it from their own email instead.");
    if ((await sentSince(w.user_id, "pension", 86400000)) >= 3) throw new ToolError("They've sent three of these today. Try again tomorrow.");
    await sendEmail({ to: [to], reply_to: w.email, subject, text: full, html: htmlFor(full) }, who);
    await sendCopy(w.email, to, subject, full, htmlFor(full));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "pension" }) });
    return { sent: true, to, note: "Replies go to them. Once they've moved, record_switch (pension) records it." };
  }
  if (name === "get_invite") {
    const s = needSnap(w);
    const inv = s.invite || {};
    // The link needs their referral code (that's how friends count towards Act 7).
    let link = inv.link && /[?&]ref=/.test(inv.link) ? inv.link : "";
    if (!link) {
      const rc = await db("referral_codes?select=code&user_id=eq." + w.user_id).catch(() => []);
      link = rc && rc[0] && rc[0].code ? SITE + "?ref=" + encodeURIComponent(rc[0].code) : "";
    }
    if (!link) throw new ToolError("Their invite link isn't ready yet. Open CO2 Counter's My Habits once, then ask again.");
    return {
      link, friends_finished: inv.friends_finished || 0, friends_joined: inv.friends_joined || 0, of: 7,
      act_7_done: !!(s.acts || []).find((a: any) => a.n === 7 && a.state === "done"),
      how: "They send it themselves (text, WhatsApp, email). Write a short personal message for each friend they name: why it matters to them, that the survey takes 5 minutes and is free, and the link. Act 7 is done when seven people have taken the survey.",
    };
  }
  if (name === "set_weekly_email") {
    const on = args.on === true;
    try {
      await db("weekly_emails?on_conflict=user_id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(on ? { user_id: w.user_id, opted_in: true, opted_at: new Date().toISOString(), updated_at: new Date().toISOString() } : { user_id: w.user_id, opted_in: false, updated_at: new Date().toISOString() }) });
    } catch (e) {
      throw new ToolError("The weekly email isn't set up yet.");
    }
    return { weekly_email: on ? "on" : "off", note: on ? "They'll get their next Act by email once a week, from CO2 Counter." : "No more weekly emails." };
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
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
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
      return ok({ prompts: PROMPTS.map(({ name, title, description }) => ({ name, title, description })) });
    case "prompts/get": {
      const p = PROMPTS.find((x) => x.name === (m.params && m.params.name));
      if (!p) return fail(-32602, "Unknown prompt");
      return ok({ description: p.description, messages: [{ role: "user", content: { type: "text", text: p.text } }] });
    }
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
