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
const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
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

// ---------- the screens (MCP Apps) ----------
// In Claude (web, desktop and phone) and other assistants that support MCP
// Apps, the switch tools draw an interactive screen in the chat: view.html,
// put at the bottom of this file by scripts/build-mcp.cjs. The address
// changes with the file, so nobody is shown an old copy; older addresses
// still answer.
const APP_MIME = "text/html;profile=mcp-app";
const UI_EXT = "io.modelcontextprotocol/ui";
const viewUri = () => "ui://co2-counter/switch-" + VIEW_ID + ".html";
const VIEW_META = { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] }, availableDisplayModes: ["inline", "fullscreen"], preferredDisplayMode: "fullscreen" } };
const VIEW_TOOLS = ["choose_switch", "show_switch_path", "choose_habit", "compare_energy_tariff"];
const toolList = () => TOOLS.map((t) => !VIEW_TOOLS.includes(t.name) ? t : { ...t, _meta: {
  ui: { resourceUri: viewUri(), ...(t.name === "choose_switch" ? { entrypoints: [{ type: "global" }] } : {}) }, "ui/resourceUri": viewUri(),
  // Lets people open it themselves from Claude's Artifacts page: it starts on the question.
  ...(t.name === "choose_switch" ? { "openai/ui": { entrypoints: [{ type: "global" }] } } : {}) } });

// ---------- the tools ----------
const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const TOOLS = [
  { name: "choose_switch", title: "What would you like to switch?", description: "Asks the person one question, what they'd like to switch right now, with the options that fit their own survey answers (bank, energy, pension, drive to work, food, flights), biggest saving first, leaving out what's done or under way. Shows as an interactive screen where supported. Use it when they open a chat without a specific request, ask what to do or what they could switch, or want another switch.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "What would you like to switch?", ...READ } },
  { name: "show_switch_path", title: "The path for a switch", description: "Shows how one switch will go, as a short step-by-step path: what they do, what happens by itself, how long each part takes, what it saves them, and what to know first. Shows as an animated screen where supported. Use it once they've picked a switch, or ask how one works. It only shows the path: start_switch opens the switch.", inputSchema: { type: "object", properties: { switch: { type: "string", enum: ["bank", "energy", "pension", "commute", "food", "flights"] }, choice: { type: "string", description: "Which way, if they've said: a bank or supplier by name, 'stay' (their current energy supplier), 'one' or 'all' (driving days)" } }, required: ["switch"], additionalProperties: false }, annotations: { title: "The path for a switch", ...READ } },
  { name: "compare_energy_tariff", title: "What a green tariff would cost", description: "Compares what their home would pay a year on a standard energy tariff and on a 100% renewable one, with the CO₂e each would cause, for their supplier, region and own usage. The standard price is Ofgem's cap for the region (the most a standard tariff can charge), or what they pay now if they're on a fixed deal (from their survey, or given here); the green one is Good Energy's published standard tariff. Shows as an animated screen where supported, which asks for the supplier and area itself if they aren't given. Use it when they ask what going green would cost, or are unsure about an energy switch because of price. Great Britain only.", inputSchema: { type: "object", properties: { supplier: { type: "string", description: "Who they're with now" }, postcode_area: { type: "string", description: "The first half of their postcode, such as M13. Used to find the energy region, not saved" }, region: { type: "string", description: "Their energy region by name, if the postcode can't be looked up" }, pays_gbp_per_month: { type: "number", minimum: 0, maximum: 3000, description: "Only for a fixed deal: what the home pays a month for energy. On a standard tariff leave it out, as the price follows the cap" }, bill_rates: { type: "object", description: "Instead of a monthly amount, the rates on a fixed-deal bill (gas can be left out if they have none)", properties: { electricity_p_per_kwh: { type: "number", minimum: 0, maximum: 300 }, electricity_p_per_day: { type: "number", minimum: 0, maximum: 300 }, gas_p_per_kwh: { type: "number", minimum: 0, maximum: 300 }, gas_p_per_day: { type: "number", minimum: 0, maximum: 300 } }, additionalProperties: false } }, additionalProperties: false }, annotations: { title: "What a green tariff would cost", ...READ, openWorldHint: true } },
  { name: "choose_habit", title: "A habit to change", description: "Offers small everyday habits that fit their answers, with what each saves, as a gentler follow-up once they don't want any more switches. Shows as an interactive screen where supported. log_daily_habit ticks one off, and update_answers records a lasting change to food or travel.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "A habit to change", ...READ } },
  { name: "get_next_steps", title: "What to do next", description: "The person's next actions, in order, starting with switches under way (overdue replies, steps waiting on them), each with a ready-made yes-or-no question to ask them and what to do if they say yes. Ask one question at a time; if they say yes, do it with the tools named, and if they say no, move on to the next. Use it to pick up where they left off, or for Acts beyond switches (their MP, inviting friends). To start a new switch, use choose_switch.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "What to do next", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "get_footprint", title: "Footprint", description: "The person's yearly carbon footprint from their latest CO2 Counter survey: the total, each part of life (meals, money, commute, home, flights, pets, water), how it compares with a typical UK resident and the 1.5°C budget, and where realistic changes would take it. All figures are kg of CO₂e a year.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Footprint", ...READ } },
  { name: "get_acts", title: "The 7 Acts and the next one", description: "Real Zero's 7 Acts in CO2 Counter: which are done, waiting to be confirmed, or still to do, what each would save, and the next one to do. Use this to suggest what to do next.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "The 7 Acts", ...READ } },
  { name: "get_biggest_moves", title: "Biggest moves", description: "The person's three biggest realistic changes, with what each would save a year.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Biggest moves", ...READ } },
  { name: "get_history", title: "Survey history", description: "Their footprint each time they've taken or updated the survey, newest first, to see how it has changed.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Survey history", ...READ } },
  { name: "get_daily_habits", title: "Daily habits", description: "The small daily habits they track (with keys to log them), what's ticked today, this week day by day, points this week (10 a tick) and their streak.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Daily habits", ...READ } },
  { name: "my_switches", title: "Their switches", description: "Every switch and request they've started (bank, energy, pension, landlord or bill payer, MP), with its status, what's next, when to check again, and whether a chase is due. Use it when they ask how things are going, and before starting a new switch.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Their switches", ...READ } },
  { name: "start_switch", title: "Start a switch", description: "Open a tracked switch and get the plan: the steps, what they'll need, links, and what CO2 Counter can send for them. Kinds: bank (a greener bank, by name), energy_new (sign up with a greener supplier, by name), energy_tariff (ask their current supplier for its 100% renewable tariff; provider is their supplier), pension (ask their scheme to move to its climate-focused fund; provider is the scheme), landlord (ask their landlord or letting agent about green energy or improvements), mp (a letter to their MP). It reuses an open switch of the same kind rather than starting a second.", inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["bank", "energy_new", "energy_tariff", "pension", "landlord", "mp"] }, provider: { type: "string", description: "The bank, supplier, pension scheme or landlord" } }, required: ["kind"], additionalProperties: false }, annotations: { title: "Start a switch", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "update_switch", title: "Update a switch", description: "Record what's happened with a switch: they've done their step, a reply came back, it's done (a bank, new supplier or green tariff is then recorded in their answers too), or they've dropped it. Optionally when to check again.", inputSchema: { type: "object", properties: { case_id: { type: "string" }, status: { type: "string", enum: ["open", "waiting_on_you", "waiting_reply", "done", "closed"] }, note: { type: "string", description: "What happened, in a few words (it becomes the next step if there is one)" }, check_again_in_days: { type: "integer", minimum: 1, maximum: 90 } }, required: ["case_id"], additionalProperties: false }, annotations: { title: "Update a switch", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "chase_switch", title: "Chase a reply", description: "Send a polite follow-up about a switch whose reply is overdue, to the same address, as a reply to the first email. Call with send: false first, show it, and send only once they approve. At most three chases a switch, at least 5 days apart (14 for an MP).", inputSchema: { type: "object", properties: { case_id: { type: "string" }, name: { type: "string", description: "Their full name, to sign it" }, message: { type: "string", description: "The follow-up in their words" }, send: { type: "boolean" } }, required: ["case_id", "name", "message", "send"], additionalProperties: false }, annotations: { title: "Chase a reply", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "get_switch_options", title: "Switch options", description: "For one of the big switches (bank, pension or energy): where the person is now, what switching would save, how the switch works, and the greener options with their links (partner_link marks links that may earn CO2 Counter a commission, at no cost to them). Use it to help them choose, then send them to the provider to switch.", inputSchema: { type: "object", properties: { area: { type: "string", enum: ["bank", "pension", "energy"] } }, required: ["area"], additionalProperties: false }, annotations: { title: "Switch options", ...READ } },
  { name: "record_switch", title: "Record a switch", description: "Once they've actually switched, record it in their CO2 Counter answers: their new bank (or pension provider) by name, or that they're now on a 100% renewable electricity tariff. Their footprint and Acts update the next time they open CO2 Counter. Only call this after they confirm the switch is done. If someone else chooses their energy supplier, use ask_bill_payer_to_switch instead.", inputSchema: { type: "object", properties: { area: { type: "string", enum: ["bank", "pension", "energy"] }, provider: { type: "string", description: "The new bank or pension provider's name (not needed for energy)" } }, required: ["area"], additionalProperties: false }, annotations: { title: "Record a switch", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "email_energy_supplier", title: "Ask their supplier for a green tariff", description: "Email their current energy supplier asking to move their account to its 100% renewable tariff (many suppliers can do this without a switch). They give the supplier's customer service address; their account number helps. Sent from CO2 Counter with their name, replies to them and a copy to them, and tracked so it can be chased. Call with send: false first, show the exact email, and send only once they approve. Three a day.", inputSchema: { type: "object", properties: { case_id: { type: "string", description: "The switch this is for, from start_switch or my_switches (optional)" }, supplier_name: { type: "string" }, to_email: { type: "string" }, name: { type: "string", description: "Their full name, as on the account" }, account_number: { type: "string" }, supply_address: { type: "string", description: "The address the account is for" }, message: { type: "string", description: "The request in their words" }, send: { type: "boolean" } }, required: ["supplier_name", "to_email", "name", "message", "send"], additionalProperties: false }, annotations: { title: "Ask their supplier for a green tariff", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "email_landlord", title: "Email their landlord", description: "Email their landlord or letting agent with a request: a renewable electricity tariff (if the landlord chooses the supplier), insulation, draught-proofing, better heating or a smart meter. Sent from CO2 Counter with their name, replies to them and a copy to them, tracked so it can be chased. Call with send: false first, show it, and send only once they approve. Three a day. (If the landlord pays the energy bills, ask_bill_payer_to_switch adds a link for them to confirm a switch.)", inputSchema: { type: "object", properties: { case_id: { type: "string", description: "The switch this is for (optional)" }, landlord_name: { type: "string" }, to_email: { type: "string" }, name: { type: "string", description: "Their full name" }, address: { type: "string", description: "The rented home's address" }, subject: { type: "string" }, message: { type: "string", description: "The request in their words" }, send: { type: "boolean" } }, required: ["to_email", "name", "message", "send"], additionalProperties: false }, annotations: { title: "Email their landlord", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "find_my_mp", title: "Find their MP", description: "Their MP and local area (constituency, council, ward, region) from their postcode, to write a letter about climate action that's about where they live. Before drafting, ask what matters most to them (for example buses and trains, cycle routes, home insulation and bills, flooding, air quality, green jobs, nature), then relate it to their area. The postcode isn't saved.", inputSchema: { type: "object", properties: { postcode: { type: "string" } }, required: ["postcode"], additionalProperties: false }, annotations: { title: "Find their MP", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } },
  { name: "write_to_mp", title: "Write to their MP", description: "Email their letter to their MP from CO2 Counter, signed with their name and address (MPs only reply to constituents), with replies going straight to them and a copy to them. Call first with send: false to get the exact email, show it to them in full, and only call again with send: true once they've read it and said to send it. One letter a week. Sending it completes Act 6.", inputSchema: { type: "object", properties: { case_id: { type: "string", description: "The switch this is for, from start_switch or my_switches (optional)" }, postcode: { type: "string" }, name: { type: "string", description: "Their full name, to sign the letter" }, address: { type: "string", description: "Their street address (without the postcode)" }, letter: { type: "string", description: "The letter in their words, from 'Dear ...' to the sign-off line. Their name, address and postcode are added after it." }, send: { type: "boolean", description: "false to preview, true to send (only after they've approved the exact text)" } }, required: ["postcode", "name", "address", "letter", "send"], additionalProperties: false }, annotations: { title: "Write to their MP", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "ask_bill_payer_to_switch", title: "Ask the bill payer to switch", description: "For people who don't choose their energy supplier: email whoever does (a parent, partner, landlord or housemate) asking them to switch to a 100% renewable tariff, with a link for them to confirm once they have (which completes Act 2). The message is stronger with real figures: compare_energy_tariff gives ready-made email_lines with the cost and CO₂e on a standard and a green tariff, for their area. Call with send: false first, show them the exact email, and send only once they approve. Three a day at most.", inputSchema: { type: "object", properties: { case_id: { type: "string", description: "The switch this is for, from start_switch or my_switches (optional)" }, to_email: { type: "string" }, name: { type: "string", description: "Their own name, to sign it" }, message: { type: "string", description: "The message in their words" }, send: { type: "boolean" } }, required: ["to_email", "name", "message", "send"], additionalProperties: false }, annotations: { title: "Ask the bill payer to switch", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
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
  { name: "email_pension_scheme", title: "Ask to move their pension", description: "Email their pension scheme, or their employer's HR or pensions team, asking to move their pension into the scheme's climate-focused or ethical fund (or how to). They give the address. Sent from CO2 Counter with their name, replies to them and a copy to them. Call with send: false first, show the exact email, and send only once they approve. Three a day at most.", inputSchema: { type: "object", properties: { case_id: { type: "string", description: "The switch this is for, from start_switch or my_switches (optional)" }, scheme_name: { type: "string", description: "The name of the pension scheme" }, to_email: { type: "string" }, name: { type: "string", description: "Their full name, to sign it" }, member_number: { type: "string", description: "Their pension member or policy number, if they have it (never a National Insurance number)" }, message: { type: "string", description: "The request in their words" }, send: { type: "boolean" } }, required: ["to_email", "name", "message", "send"], additionalProperties: false }, annotations: { title: "Ask to move their pension", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true } },
  { name: "get_invite", title: "Invite friends (Act 7)", description: "Their personal invite link for Act 7 (Motivate seven other people) and how many friends have joined and finished the survey. Offer to write a short personal message for each friend, with the link, for them to send themselves by text, WhatsApp or email.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { title: "Invite friends", ...READ } },
  { name: "set_weekly_email", title: "Weekly email on or off", description: "Turn CO2 Counter's weekly email (their next Act, once a week) on or off, when they ask.", inputSchema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"], additionalProperties: false }, annotations: { title: "Weekly email on or off", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
  { name: "log_daily_habit", title: "Tick a daily habit", description: "Tick one of their daily habits for today (UK time). Pass its key from get_daily_habits (like \"a3:meatfree\") or its name. Ticking twice changes nothing. To untick, they use the app.", inputSchema: { type: "object", properties: { habit: { type: "string", description: "The habit's key from get_daily_habits, or its name" } }, required: ["habit"], additionalProperties: false }, annotations: { title: "Tick a daily habit", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } },
];
const INSTRUCTIONS =
  "CO2 Counter's connector is this person's switching assistant. It helps them make one greener switch at a time (bank, energy, pension, travel, food), does the legwork, and follows each one up until it's done. " +
  "How a chat goes: (1) If they haven't asked for something specific, call choose_switch and ask its one question: what would you like to switch right now? (2) When they pick, call show_switch_path. (3) When they say yes, open it with start_switch and help with the first step. (4) Then ask if they'd like to switch anything else: yes, back to choose_switch. (5) No: ask once if they'd like to change a habit instead, with choose_habit. (6) If that's a no too, wrap up warmly in a sentence, with what they've started and what happens next. " +
  "These three tools show an interactive screen where the assistant supports it. If the screen is showing, keep your own message to a sentence and let it do the work. If it isn't, tell it in words, one step at a time, not as a list. " +
  "Make the strongest honest case. Lead with their own figures, show how little of the work is theirs, and answer worries straight (will I miss a bill, will the lights go out). Don't exaggerate, invent facts, figures or deadlines, use guilt, or play down a cost or a risk: say the good-to-know points before they commit. If the price of green energy is the worry, compare_energy_tariff shows both prices for their home. One no is enough, so don't ask for the same switch again unless they bring it up. " +
  "Every switch is a tracked case: start_switch opens one, my_switches shows them all, chase_switch follows up an overdue reply, and update_switch records what's happened (done also records it in their answers). If a reply is overdue or a step is waiting on them, get_next_steps says so. " +
  "Anything sent by email is shown to them in full first, and sent only when they say yes. Replies go to their own inbox, so ask what came back. " +
  "A new bank account or energy supplier needs them to sign up themselves (identity checks and payment details). If you can use a web browser, offer to fill in the form with them, with them entering their own identity, bank and payment details; never ask for passwords. " +
  "Bank and energy options are a short list CO2 Counter suggests, not the whole market or financial advice. For pensions, show how to ask and send their own request: don't recommend a particular fund. If a link is marked partner_link, tell them CO2 Counter may earn a commission. " +
  "There are also tools for their footprint, daily habits, commute and food, writing to their MP, inviting friends, and update_answers for anything else that's changed. Daily habit choices and flights are changed in the app: " + SITE;

// Ready-made starts, shown in Claude's + menu under CO2 Counter.
const PROMPTS = [
  { name: "switch_something", title: "Switch something", description: "One question, then a short film of how your switch will go", text: "Using CO2 Counter, ask me what I'd like to switch right now, then show me how it'll go." },
  { name: "next_act", title: "Do my next action", description: "Anything overdue first, then your next action, as a yes or no", text: "Using CO2 Counter, help me with my next action. Call get_next_steps, then ask me its first question as a yes or no. If I say yes, do it; if I say no, ask the next one. One at a time, please." },
  { name: "my_switches", title: "Check my switches", description: "See how each switch is going, and chase or update them", text: "Using CO2 Counter, check my switches: show how each one is going, offer to chase any that are overdue (show me the email first), and ask me about the ones waiting on me." },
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
// Where a message links to the green tariff animation, the email shows a moving
// picture that opens it.
const withGreenPicture = (html: string) => {
  const esc = SITE.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return html.replace(new RegExp("(?:See it as a short animation \\(no account needed\\):<br>)?(" + esc + "#/green-tariff\\?[a-z0-9=&;]+)"), (_m, url) =>
    '<a href="' + url + '" style="color:#3F5B3A;font-weight:bold"><img src="' + SITE + 'icons/green-switch.gif" width="480" alt="Animation: a standard tariff\'s smoking chimneys turn into wind turbines on a green tariff" style="display:block;width:100%;max-width:480px;height:auto;border:0;border-radius:12px;margin-bottom:8px">See the full animation with our figures (no account needed)</a>');
};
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

// ---------- switch cases ----------
// Each switch or request is a case (supabase/2026-12-switch-cases.sql), so
// nothing is forgotten: what's been sent, what's next, and when to look again.
const CASE_STARTS = ["bank", "energy_new", "energy_tariff", "pension", "landlord", "mp"];
const CHASE_DAYS: Record<string, number> = { energy_tariff: 7, pension: 10, landlord: 10, bill_payer: 7, mp: 21 };
const OPEN_STATUSES = ["open", "waiting_on_you", "waiting_reply"];
const CASE_COLS = "id,kind,title,provider,recipient_email,status,next_step,check_on,last_subject,last_sent_at,chases,log,created_at,updated_at";
const NO_CASES = "Switch tracking isn't set up yet (the 2026-12-switch-cases.sql step).";
async function casesOf(userId: string, extra = "") {
  return (await db("switch_cases?select=" + CASE_COLS + "&user_id=eq." + userId + extra + "&order=updated_at.desc&limit=40")) || [];
}
async function openCaseOf(userId: string, kind: string) {
  const rows = await casesOf(userId, "&kind=eq." + kind + "&status=in.(" + OPEN_STATUSES.join(",") + ")");
  return rows[0] || null;
}
const logged = (c: any, what: string) => [...(c && Array.isArray(c.log) ? c.log : []), { at: new Date().toISOString(), what }].slice(-30);
async function newCase(userId: string, f: any, what: string) {
  const rows = await db("switch_cases", { method: "POST", headers: { Prefer: "return=representation" }, body: JSON.stringify({ user_id: userId, ...f, log: logged(null, what) }) });
  return rows[0];
}
async function patchCase(c: any, f: any, what: string) {
  const rows = await db("switch_cases?id=eq." + c.id, { method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ ...f, log: logged(c, what), updated_at: new Date().toISOString() }) });
  return rows && rows[0] ? rows[0] : { ...c, ...f };
}
async function caseById(userId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ""))) throw new ToolError("That isn't a switch ID. my_switches lists them.");
  let rows: any[] = [];
  try { rows = await casesOf(userId, "&id=eq." + id); } catch (e) { throw new ToolError(NO_CASES); }
  if (!rows.length) throw new ToolError("Couldn't find that switch. my_switches lists them.");
  return rows[0];
}
const niceDay = (d: string) => new Date(d + "T12:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Europe/London" });
const daysSince = (t: string | null) => (t ? Math.floor((Date.now() - Date.parse(t)) / 86400000) : 0);
// After an email is sent for a case: waiting for a reply, and when to chase.
async function caseSent(w: Who, kind: string, pre: any, f: { title: string; provider: string; to: string; subject: string }) {
  const chaseOn = addDays(ukDay(), CHASE_DAYS[kind] || 7);
  const fields = { provider: f.provider, recipient_email: f.to, status: "waiting_reply", last_subject: f.subject, last_sent_at: new Date().toISOString(), check_on: chaseOn,
    next_step: "Wait for their reply (it goes to your inbox). If nothing by " + niceDay(chaseOn) + ", send a polite chase." };
  const what = "Sent \"" + f.subject + "\" to " + f.to;
  try {
    const c = pre || (await openCaseOf(w.user_id, kind));
    const out = c ? await patchCase(c, fields, what) : await newCase(w.user_id, { kind, title: f.title, ...fields }, what);
    return { case_id: out.id, tracked: "Tracked in my_switches; chase from " + chaseOn + " if there's no reply." };
  } catch (e) {
    console.log("mcp: case not saved", String(e)); // the email still went
    return null;
  }
}
// Record a switch in their answers (and mark the matching switches done).
async function recordSwitch(w: Who, area: string, provider: string) {
  const s = needSnap(w);
  if (area === "energy" && s.switches && s.switches.energy && s.switches.energy.bill_payer === "someone else") throw new ToolError("Someone else chooses their supplier, so Act 2 is confirmed by them: use ask_bill_payer_to_switch.");
  const rows = await db("survey_responses?select=survey_data&user_id=eq." + w.user_id);
  if (!rows || !rows.length) throw new ToolError("They haven't saved a survey yet. They can take it at " + SITE);
  const data = rows[0].survey_data || {};
  let what = "";
  const snap = JSON.parse(JSON.stringify(s));
  if (area === "bank") {
    const b = pick(s.banks || [], clean(provider, 80), "bank");
    data.banking = { ...(data.banking || {}), bank: b.key };
    if (snap.switches && snap.switches.bank) { snap.switches.bank.current = b; snap.switches.bank.done = b.rating === "Very good"; }
    what = "Their bank is now " + b.name + " (rated " + (b.rating || "unrated").toLowerCase() + " for fossil-fuel finance).";
  } else if (area === "pension") {
    const p = pick(s.pensions || [], clean(provider, 80), "pension provider");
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
  const kinds = area === "bank" ? ["bank"] : area === "energy" ? ["energy_new", "energy_tariff"] : ["pension"];
  try {
    const open = await casesOf(w.user_id, "&kind=in.(" + kinds.join(",") + ")&status=in.(" + OPEN_STATUSES.join(",") + ")");
    for (const c of open) await patchCase(c, { status: "done", check_on: null, next_step: "Done." }, "Switch recorded: " + what);
  } catch (e) { /* no switch tracking yet */ }
  return what;
}

// ---------- the switch chooser and the paths ----------
// choose_switch asks the one question (what would you like to switch right
// now?) with options ranked from the person's own survey. show_switch_path
// turns one of them into a short film of the steps, and choose_habit is the
// follow-up once they've finished switching. In Claude (and other assistants
// that support MCP Apps) all three draw view.html; everywhere else the
// assistant tells the same story in words.
//
// The case for each switch is made as strongly as the facts allow and no
// further: their own figures, how little of it is their job, straight answers
// to the usual worries, and the downsides said out loud. Facts checked
// December 2026:
//   Bank: Current Account Switch Guarantee (7 working days, payments
//     redirected for at least 3 years, interest and charges refunded if it
//     goes wrong); FSCS protects £120,000 a person, a bank.
//   Energy: Ofgem (switch within 5 working days or the new supplier pays £40;
//     14 days to change your mind).
type Scene = { who: "you" | "auto" | "claude" | "them"; time: string; title: string; text: string };
type Route = { key: string; label: string; note: string; kg: number; up_to?: boolean; from: string; to: string; opening: string; scenes: Scene[]; ending: string; good_to_know: string[]; have_ready: string[]; partner_link?: boolean; footprint?: { from_kg: number; to_kg: number };
  start: { label: string; kind?: string; provider?: string; link?: { label: string; url: string }; message?: string; after: string } };
const SWITCH_IDS = ["bank", "energy", "pension", "commute", "food", "flights"];
const gb = (n: number) => Math.round(n).toLocaleString("en-GB");
const bare = (n: string) => String(n || "").replace(/^The /, "");
const inText = (n: string) => String(n || "").replace(/^The /, "the ");
const PETROL_KM = 0.20751;
// Something to picture: the same CO₂e as driving an average petrol car.
const milesFor = (s: any, kg: number) => {
  const m = ((s.commute && s.commute.modes) || []).find((x: any) => x.key === "car_petrol");
  const miles = kg / (((m && m.kg_per_km) || PETROL_KM) * 1.609344);
  return miles < 50 ? "" : gb(miles >= 1000 ? Math.round(miles / 100) * 100 : Math.round(miles / 10) * 10);
};
const pictured = (s: any, kg: number) => { const m = milesFor(s, kg); return m ? "about the same as driving a petrol car " + m + " miles" : ""; };
const isDone = (s: any, n: number) => { const a = (s.acts || []).find((x: any) => x.n === n); return !!a && a.state === "done"; };

function pensionNow(s: any) {
  const p = (s.switches && s.switches.pension) || {};
  const pot = Number(p.pot_gbp) || 0, cur = p.current;
  // The NHS scheme is paid from government funds: there's nothing to move.
  const funded = !!pot && !(cur && (cur.key === "nhs" || Number(cur.t_co2e_per_million_gbp) === 0));
  const t = cur ? Number(cur.t_co2e_per_million_gbp) || 0 : 61.1;
  return { pot, cur, funded, kg: funded ? Math.max(0, Math.round((pot / 1e6) * (t - 21) * 1000)) : 0 };
}
function bankKg(s: any, name = "") {
  const b = (s.switches && s.switches.bank) || {};
  const o = (b.options || []).find((x: any) => norm(x.name) === norm(name));
  if (o && o.kg != null) return Math.max(0, Number(o.kg) || 0);
  return Math.max(0, (Number(b.save_kg) || 0) - pensionNow(s).kg);
}
function commuteNow(s: any) {
  const c = s.commute || {}, km = Number(c.km_each_way) || 0, weeks = Number(c.weeks_a_year) || 51.96;
  const f = (k: string, d: number) => { const m = (c.modes || []).find((x: any) => x.key === k); return m ? Number(m.kg_per_km) || 0 : d; };
  const drive = Object.entries(c.days || {}).filter(([, m]) => ["car_petrol", "car_diesel", "motorcycle"].includes(String(m)));
  const near = km <= (Number(c.active_travel_max_km) || 10);
  const alt = near ? 0 : f("train", 0.03989);
  const each = drive.map(([, m]) => Math.max(0, f(String(m), PETROL_KM) - alt) * km * 2 * weeks);
  return { km, near, days: drive.map(([d]) => d), one: Math.round(each.reduce((t, x) => t + x, 0) / Math.max(1, each.length)), all: Math.round(each.reduce((t, x) => t + x, 0)), on: km > 0 && drive.length > 0 };
}
const MEATS = ["beef", "lamb", "pork", "chicken", "fish"];
function foodNow(s: any) {
  const m = (s.answers && s.answers.meals) || {}, mix = m.week_mix || {};
  const count: Record<string, number> = {};
  for (const d of Object.values(m.by_day || {})) if (d) count[String(d)] = (count[String(d)] || 0) + 1;
  for (const [k, v] of Object.entries(mix)) count[k] = (count[k] || 0) + (Number(v) || 0);
  const top = MEATS.find((k) => count[k] > 0) || "";
  const day = Object.entries(m.by_day || {}).find(([, v]) => v === top);
  const act = (s.acts || []).find((x: any) => x.n === 3) || {};
  return { top, days: top ? count[top] : 0, day: day ? day[0] : "", kg: Number(act.kg_per_year) || 0, one: Number(s.food_swap && s.food_swap.kg_per_day_a_week) || 0 };
}
// Only flights short enough to go by train instead (the app works this out).
const flightsNow = (s: any) => Number(s.flights_by_train && s.flights_by_train.kg) || 0;
const DAY_LONG: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };

// The options for the one question, biggest saving first, leaving out
// anything already done or under way.
function switchChoices(s: any, cases: any[]) {
  const sw = s.switches || {}, busy = (...k: string[]) => cases.some((c: any) => k.includes(c.kind));
  const out: any[] = [], done: string[] = [];
  const add = (id: string, title: string, line: string, kg: number, time: string, why: string, up_to = false) => out.push({ id, title, line, kg_per_year: Math.round(kg), ...(up_to ? { up_to } : {}), time, why });
  const b = sw.bank;
  if (b) {
    if (b.done || (b.current && b.current.rating === "Very good")) done.push("Bank");
    else if (!busy("bank")) {
      const best = (b.options || [])[0] || { name: "Triodos" }, kg = bankKg(s, best.name);
      add("bank", "Your bank", (b.current ? "From " + bare(b.current.name) + " to " : "Move to ") + bare(best.name) + " or another greener bank", kg, "About 15 minutes from you",
        b.savings_gbp > 0 && kg >= 5 ? "Your £" + gb(b.savings_gbp) + " is being lent out right now. You choose to whom." : "Banks lend out the money you keep with them. You choose to whom.");
    }
  }
  const e = sw.energy;
  if (e) {
    if (e.done || e.green_tariff) done.push("Energy");
    else if (e.bill_payer === "someone else") {
      if (!busy("bill_payer") && !e.waiting_for_bill_payer) add("energy", "Your home's energy", "Ask for a 100% renewable tariff", e.save_kg || 0, "One message, written with you", "Someone else picks the supplier, so your switch is asking them.");
    } else if (!busy("energy_new", "energy_tariff")) add("energy", "Your energy", "To a 100% renewable tariff", e.save_kg || 0, "About 10 minutes from you", "Same sockets, same wires. Your bill can back renewable power instead.");
  }
  const p = pensionNow(s);
  if (p.funded && p.kg >= 5 && !cases.some((c: any) => c.kind === "pension")) add("pension", "Your pension", "To " + (p.cur && p.cur.key !== "other" ? p.cur.name + "'s climate-focused fund" : "a climate-focused fund"), p.kg, "One email, written with you", "It's invested in companies every day. You can ask which ones.", true);
  const c = commuteNow(s);
  if (c.on) add("commute", "Your drive to work", "Start with one day " + (c.near ? "on foot or by bike" : "by train or bus"), c.one, "Start with one day", c.days.length > 1 ? "You make this trip over " + gb(Math.floor((c.days.length * 46) / 10) * 10) + " times a year. Do every driving day and it's " + gb(c.all) + " kg." : "You make this trip most weeks, so one change keeps paying back.");
  else if (s.commute && isDone(s, 4)) done.push("Travel");
  const f = foodNow(s);
  if (isDone(s, 3)) done.push("Food");
  else if (f.top) add("food", "Your " + f.top + " days", "Swap one a week for something plant-based", f.one || f.kg, "One dinner to start", "One swap, repeated weekly, beats a big change that lasts a fortnight.", !f.one);
  const fl = flightsNow(s);
  if (fl >= 50) add("flights", "Your next short trip", "Go by train instead of flying", fl, "When you next book", "City centre to city centre, with no bag drop and a proper window.", true);
  out.sort((x, y) => y.kg_per_year - x.kg_per_year);
  return { options: out, done };
}

function bankRoutes(s: any): Route[] {
  const b = (s.switches && s.switches.bank) || {};
  const from = b.current ? inText(b.current.name) : "your bank", amount = Number(b.savings_gbp) || 0;
  const extra: Record<string, { why: string; know: string[] }> = {
    triodos: { why: "Only lends to social and environmental projects", know: ["Triodos charges a monthly fee (£3 when we last checked) and pays no interest on the current account.", "It's online only: there are no branches."] },
    "co operative bank": { why: "Its ethical policy, shaped by customers, rules out fossil-fuel finance", know: ["Check the account's own terms and any monthly fee before you apply."] },
    nationwide: { why: "Owned by its members, lending mainly for UK homes", know: ["Check the account's own terms and any switching offer before you apply."] },
  };
  return (b.options || []).slice(0, 3).map((o: any) => {
    const x = extra[norm(o.name)] || { why: o.note || "", know: [] }, name = inText(o.name), kg = bankKg(s, o.name), pic = pictured(s, kg);
    return {
      key: norm(o.name).replace(/ /g, "_"), label: bare(o.name), note: x.why, kg, from: bare(from), to: bare(o.name), partner_link: !!o.partner_link,
      opening: amount > 0 && kg >= 5
        ? "Your £" + gb(amount) + " doesn't sit in a vault. " + (b.current ? bare(from) : "Your bank") + " lends it out, and what it funds has a carbon footprint. Moving it to " + name + " cuts about " + gb(kg) + " kg of CO₂e a year" + (pic ? ", " + pic : "") + "."
        : "Money in a bank doesn't sit in a vault: it's lent out, and what it funds has a carbon footprint. " + x.why + ".",
      scenes: [
        { who: "you", time: "About 10 minutes", title: "Open the new account", text: "Apply on the " + bare(o.name) + " website with your ID. When it offers to switch your old account over, say yes. That one yes does most of the work." },
        { who: "you", time: "One minute", title: "Pick your switch day", text: "Any day from 7 working days away. Steer clear of payday and rent day if you like things calm." },
        { who: "auto", time: "Days 1 to 6", title: "Everything packs itself", text: "Your direct debits, standing orders and salary details move across. Keep using your old card as normal." },
        { who: "auto", time: "Day 7", title: "Switch day", text: "Your balance arrives, your old account closes, and your new card is the one in your pocket." },
        { who: "auto", time: "The next 3 years", title: "Nothing gets lost", text: "Anything sent to your old account is passed on for at least 3 years. If the switch goes wrong, your new bank refunds any interest and charges." },
      ],
      ending: "That's your money working for the world you want, every day, without you doing anything.",
      good_to_know: [...x.know, ...(amount >= 10000 ? ["Money you don't need day to day may earn more in a savings account. The greener banks have those too, so compare rates."] : []), "The Switch Service moves your current account. Move any savings across yourself, as they're part of this figure.", "Deposits are protected up to £120,000 per person at each UK-authorised bank.", "Need an overdraft? Ask before you switch, as it depends on their checks."],
      have_ready: ["Photo ID and your address history", "Your old sort code, account number and debit card, for their form (never for this chat)"],
      start: { label: "Start my switch to " + bare(o.name), kind: "bank", provider: o.name, link: o.url ? { label: "Open " + bare(o.name), url: o.url } : undefined, after: "Your switch to " + name + " is open and I'm keeping track of it. First job: open the account and say yes to switching." },
    };
  });
}
function energyRoutes(s: any): Route[] {
  const e = (s.switches && s.switches.energy) || {}, use = (s.answers && s.answers.energy) || {}, kg = Number(e.save_kg) || 0, pic = pictured(s, kg);
  const worth = kg >= 5 ? " For your home that's about " + gb(kg) + " kg of CO₂e a year off your share" + (pic ? ", " + pic : "") + "." : "";
  const socket = "The electricity in your sockets is the same grid mix as next door's. What changes is what your money pays for, and suppliers do this to different standards.";
  if (e.bill_payer === "someone else") return [{
    key: "ask", label: "Ask whoever pays", note: "One short message", kg, from: "Standard tariff", to: "Renewable tariff",
    opening: "You don't pick the supplier, but you can be the reason it changes." + worth,
    scenes: [
      { who: "you", time: "Two minutes", title: "Write one friendly message", text: "Claude drafts it in your voice. You read it, change it and say when it's right." },
      { who: "auto", time: "Straight away", title: "It lands in their inbox", text: "It comes from you, replies go to you, and it has a link for them to tap once they've switched." },
      { who: "them", time: "About 10 minutes", title: "They make the switch", text: "Same sockets, same wires, and no one visits. The new supplier has 5 working days to do it." },
      { who: "them", time: "One tap", title: "They let you know", text: "They tap the link and your Act 2 completes. If it goes quiet, there's a polite nudge ready to send." },
    ],
    ending: "One message, and a whole home changes, not just your part of it.",
    good_to_know: ["If they're on a fixed deal, they should check for exit fees first.", socket], have_ready: ["Their email address", "Why it matters to you, in a sentence"],
    start: { label: "Write the message with me", message: "Help me ask whoever pays our energy bills to switch to a renewable tariff. Ask me who it is, their email and the first half of our postcode, so you can include what a green tariff would cost and save. Draft it in my voice, and show me the exact message before anything is sent.", after: "Let's write it together in the chat." },
  }];
  const supplier = (o: any): Route => ({
    key: norm(o.name).replace(/ /g, "_"), label: o.name, note: o.note || "", kg, from: "Standard tariff", to: o.name, partner_link: !!o.partner_link,
    opening: "A new supplier, the same sockets." + worth,
    scenes: [
      { who: "you", time: "About 10 minutes", title: "Get a quote and sign up", text: "Your postcode and rough usage are enough" + (use.electricity_kwh_month ? ": you use about " + gb(use.electricity_kwh_month) + " kWh of electricity" + (use.gas_kwh_month ? " and " + gb(use.gas_kwh_month) + " kWh of gas" : "") + " a month" : "") + ". Pick a 100% renewable tariff and compare the price with what you pay now." },
      { who: "auto", time: "Up to 5 working days", title: "They sort it with your old supplier", text: "No engineer, no new pipes, no digging, and the power stays on. If it takes longer than 5 working days, your new supplier must pay you £40." },
      { who: "you", time: "Two minutes", title: "Send a meter reading", text: "They'll ask around switch day, so your old bill stops in the right place. Smart meters often do this for you." },
      { who: "auto", time: "The first 14 days", title: "Change your mind if you want to", text: "You have 14 days to cancel without paying a fee to the new supplier." },
    ],
    ending: "The kettle sounds the same. Your bill backs renewable power.",
    good_to_know: ["On a fixed deal now? Check for an exit fee before you leave.", socket], have_ready: ["A recent bill", "Bank details, for their form (never for this chat)"],
    start: { label: "Start my switch to " + o.name, kind: "energy_new", provider: o.name, link: o.url ? { label: "Open " + o.name, url: o.url } : undefined, after: "Your switch to " + o.name + " is open and I'm keeping track of it. First job: get the quote." },
  });
  const stay: Route = {
    key: "stay", label: "Stay with my supplier", note: "Ask them for their renewable tariff", kg, from: "Standard tariff", to: "Their green tariff",
    opening: "You may not need to leave at all. Some suppliers will move you to a renewable tariff if you ask." + worth,
    scenes: [
      { who: "you", time: "One minute", title: "Tell Claude who you're with", text: "Your supplier's name and an account number from a bill are enough." },
      { who: "claude", time: "A few seconds", title: "Your request gets written", text: "A clear email asking to move to their 100% renewable tariff. You read every word before it goes." },
      { who: "them", time: "About a week", title: "They reply with the details", text: "The answer comes to your own inbox. Check the price against what you pay now, then say yes or no." },
      { who: "claude", time: "If it goes quiet", title: "They get a polite nudge", text: "Your request is tracked, so it can't quietly disappear. You approve any follow-up too." },
    ],
    ending: "Same supplier, same sockets, better power behind them.",
    good_to_know: ["Not every supplier has one open to existing customers. If they say no, that's your cue to switch.", socket], have_ready: ["Your account number", "Their customer service email, from a bill"],
    start: { label: "Write the email with me", message: "Help me ask my energy supplier to move me to its 100% renewable tariff. Ask me who I'm with, draft the email, and show me exactly what it says before anything is sent.", after: "Let's write it together in the chat." },
  };
  return [...(e.options || []).slice(0, 3).map(supplier), stay];
}
// ---------- what a green tariff would cost ----------
// <prices>
const ENERGY_PRICES: any = {"from":"2027-01-01","to":"2027-03-31","checked":"2026-12-23","green":{"name":"Good Energy","tariff":"Good Energy Standard","url":"https://www.goodenergy.co.uk/tariff-information-labels/"},"capUrl":"https://www.ofgem.gov.uk/information-consumers/energy-advice-households/get-energy-price-cap-standing-charges-and-unit-rates-region","typicalKwh":{"electricity":2700,"gas":11500},"regions":{"1":{"name":"North Scotland","cap":[32.4,55.07,10.86,29.84],"green":[31.62,67.19,10.94,33.03]},"2":{"name":"South Scotland","cap":[32.57,61.33,10.86,29.86],"green":[32.58,73.24,10.94,33.03]},"3":{"name":"North West England","cap":[32.85,45.62,10.85,29.78],"green":[32.47,57.97,11.01,33.03]},"4":{"name":"North East England","cap":[31.69,61.51,10.92,29.77],"green":[32.41,73.61,11.06,33.03]},"5":{"name":"Yorkshire","cap":[32.11,61.59,10.89,29.73],"green":[31.75,73.67,10.98,33.03]},"6":{"name":"North Wales and Merseyside","cap":[34.44,67.59,10.9,30.06],"green":[33.84,79.34,11.09,33.03]},"7":{"name":"South Wales","cap":[32.92,55.35,11.08,29.94],"green":[32.01,67.44,11.3,33.03]},"8":{"name":"West Midlands","cap":[32,57.16,10.89,29.68],"green":[31.51,69.33,11.11,33.03]},"9":{"name":"East Midlands","cap":[31.65,51.38,10.81,29.37],"green":[31.31,63.81,10.83,33.03]},"10":{"name":"East England","cap":[33.05,51.76,10.9,29.28],"green":[32.25,64.37,10.95,33.03]},"11":{"name":"South West England","cap":[32.86,55.51,11.11,29.26],"green":[33.02,68.02,11.36,33.03]},"12":{"name":"South England","cap":[32.78,47.74,11.16,29.1],"green":[32.42,60.46,11.32,33.03]},"13":{"name":"London","cap":[33.08,42.88,11.14,30.19],"green":[31.53,54.99,11.25,33.03]},"14":{"name":"South East England","cap":[33.29,52.25,11.04,29.21],"green":[33.06,64.9,11.19,33.03]}}};
const KG_KWH = { standard: 0.18436, green: 0.019907759743548557 };
// </prices>
const SUPPLIERS = ["British Gas", "EDF", "E.ON Next", "Octopus Energy", "OVO Energy", "ScottishPower", "Good Energy", "Ecotricity", "Another supplier"];
const regionNames = () => Object.values(ENERGY_PRICES.regions).map((r: any) => r.name);
// The energy region for the first half of a postcode, from Britain's grid operator.
async function energyRegion(area: string): Promise<number> {
  const res = await fetch("https://api.carbonintensity.org.uk/regional/postcode/" + area, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) return 0;
  const o = await res.json(), d = Array.isArray(o.data) ? o.data[0] : o.data;
  return d && ENERGY_PRICES.regions[d.regionid] ? Number(d.regionid) : 0;
}
async function tariffView(s: any, args: any) {
  const P = ENERGY_PRICES, use = (s.answers && s.answers.energy) || {};
  const supplier = clean(args.supplier, 40), typed = clean(args.postcode_area, 10).toUpperCase().replace(/[^A-Z0-9]/g, "");
  const area = (typed.match(/^([A-Z]{1,2}\d[A-Z\d]?)\d[A-Z]{2}$/) || typed.match(/^([A-Z]{1,2}\d[A-Z\d]?)$/) || [])[1] || "";
  const known = SUPPLIERS.find((x) => norm(x) === norm(supplier)) || "";
  const ask = (message: string, regions = false) => ({ view: "tariff", needs: true, message, supplier: known, area: area || typed, suppliers: SUPPLIERS, ...(regions ? { regions: regionNames() } : {}) });
  let id = 0;
  const want = norm(clean(args.region, 40));
  if (want) id = Number(Object.keys(P.regions).find((k) => norm(P.regions[k].name) === want) || 0);
  if (!id) {
    if (!typed) return ask("", !!want);
    if (!area) return ask("Please check the postcode: the first half looks like M13 or SW1A.");
    if (/^BT/.test(area)) return ask("Northern Ireland has its own energy market, so prices there can't be compared.");
    try { id = await energyRegion(area); } catch (e) { id = 0; }
    if (!id) return ask("That area couldn't be looked up. Pick your region instead.", true);
  }
  const reg = P.regions[id], own = Math.round(12 * (Number(use.electricity_kwh_month) || 0));
  const kwh = own || P.typicalKwh.electricity, gas = own ? Math.round(12 * (Number(use.gas_kwh_month) || 0)) : 0, people = own ? Math.max(1, Number(use.people_at_home) || 1) : 1;
  const b = args.bill_rates || {}, r = [b.electricity_p_per_kwh, b.electricity_p_per_day, b.gas_p_per_kwh, b.gas_p_per_day].map((x) => Math.max(0, Math.min(300, Number(x) || 0)));
  const rated = r[0] > 0 && (!gas || r[2] > 0), live = ukDay() <= P.to;
  // A fixed deal's payment carries on; a standard tariff's follows the cap, so it isn't used.
  const saved = use.price === "fixed deal" ? Number(use.pays_gbp_month) || 0 : 0;
  const pay = rated ? 0 : Math.max(0, Math.min(3000, args.pays_gbp_per_month != null ? Number(args.pays_gbp_per_month) || 0 : saved)), bill = rated || pay > 0;
  const year = ([u, d, gu, gd]: number[]) => Math.round((u * kwh + d * 365 + (gas ? gu * gas + gd * 365 : 0)) / 100);
  const co2 = { standard: Math.round(kwh * KG_KWH.standard / people), green: Math.round(kwh * KG_KWH.green / people) };
  const cost = live ? { standard: pay ? Math.round(pay * 12) : year(rated ? r : reg.cap), green: year(reg.green) } : null;
  const pct = Math.round((1 - KG_KWH.green / KG_KWH.standard) * 100), diff = cost ? cost.green - cost.standard : 0, month = Math.round(Math.abs(diff) / 12);
  const who = !supplier || known === "Another supplier" ? "your supplier" : known || supplier;
  const already = ["Good Energy", "Ecotricity"].includes(known);
  const less = pct + "% less CO₂e from your electricity";
  return {
    view: "tariff", supplier: known || supplier, supplier_name: who, area, region: reg.name, bill, already, cost_gbp_per_year: cost, electricity_kg_co2e_per_year: co2, people,
    headline: !cost ? less : month < 1 ? "About the same price, " + less : (diff > 0 ? "About £" + gb(month) + " a month more, " : "About £" + gb(month) + " a month cheaper, ") + less,
    detail: cost ? "That's £" + gb(Math.abs(diff)) + " a year " + (diff >= 0 ? "more" : "less") + " for the home, and " + gb(co2.standard - co2.green) + " kg less CO₂e a year" + (people > 1 ? " for each of you" : "") + "." : "Energy prices change every three months and this table is being updated, so check the price with a quote.",
    // For an email to whoever pays the bills: the whole home, in plain lines.
    email_lines: "For our home, over a year (" + reg.name + "):\n" + (cost ? "• " + (gas ? "Gas and electricity" : "Electricity") + ": £" + gb(cost.standard) + " on " + (bill ? "our current deal" : "a standard tariff") + ", £" + gb(cost.green) + " on a green one (" + (month < 1 ? "about the same" : "about £" + gb(month) + " a month " + (diff > 0 ? "more" : "less")) + ")\n" : "") +
      "• Electricity's carbon footprint: " + gb(kwh * KG_KWH.standard) + " kg CO₂e now, " + gb(kwh * KG_KWH.green) + " kg on a green tariff (" + pct + "% less)" +
      (cost ? "\nThat compares " + (bill ? "what we pay now" : "Ofgem's price cap") + " with Good Energy's tariff, " + (ukDay() < P.from ? "from 1 January 2027" : "until 31 March 2027") + ". Your deal may be different, so check a quote and any exit fee first." : "") +
      "\n\nSee it as a short animation (no account needed):\n" + SITE + "#/green-tariff?r=" + id + "&e=" + kwh + (gas ? "&g=" + gas : ""),
    notes: cost ? [
      ...(already ? [known + "'s electricity is already 100% renewable, so you may be there."] : []),
      ...(pay && cost && (cost.standard < year(reg.cap) * 0.5 || cost.standard > year(reg.cap) * 1.5) ? ["What you pay is quite different from what your energy use would usually cost, so check both."] : []),
      bill ? "My deal: " + (pay ? "the £" + gb(pay) + " a month you pay now" : "the rates from your bill") + ". Leaving a fixed deal early can mean an exit fee, so check your bill." + (diff > 120 ? " It may be worth switching when your deal ends instead." : "") : "Standard: Ofgem's price cap, the most " + who + " can charge on a standard tariff. You may pay a little less, or have a fixed deal.",
      "Green: " + P.green.tariff + ", which backs all its electricity with UK renewables. Your own supplier may have a renewable tariff too, sometimes at no extra cost, so ask.",
      "Prices " + (ukDay() < P.from ? "from 1 January 2027" : "until 31 March 2027") + ", by Direct Debit, for " + (own ? "your " : "a typical home's ") + gb(kwh) + " kWh of electricity" + (gas ? " and " + gb(gas) + " kWh of gas" : "") + " a year. They can change every three months.",
      "Not the whole market: compare quotes before you switch.",
    ] : [], has_gas: !!gas, pays_gbp_per_month: pay || null, sources: [P.capUrl, P.green.url],
  };
}
function pensionRoutes(s: any): Route[] {
  const p = pensionNow(s), pic = pictured(s, p.kg), who = p.cur && p.cur.key !== "other" ? p.cur.name : "your scheme";
  return [{
    key: "climate_fund", label: "Ask " + who, note: "Your scheme's climate-focused fund", kg: p.kg, up_to: true, from: "Usual fund", to: "Climate-focused fund",
    opening: "Your £" + gb(p.pot) + " pension is invested in companies, and their emissions come with it. A climate-focused fund could cut up to about " + gb(p.kg) + " kg of CO₂e a year" + (pic ? ", " + pic : "") + ".",
    scenes: [
      { who: "you", time: "Five minutes", title: "Look at what's on offer", text: "Most schemes have a climate or ethical fund. Log in and look under investments, or let your email ask for you." },
      { who: "claude", time: "A few seconds", title: "Your request gets written", text: "It asks which climate-focused funds they offer, what they cost and how to move. You read it before it goes." },
      { who: "them", time: "A week or two", title: "They send you the choices", text: "Compare charges, risk and past performance. Take your time: this one is worth reading properly." },
      { who: "you", time: "A few minutes", title: "Choose, if it's right for you", text: "It's usually one form or a few taps. You stay in the same scheme, so your employer's contributions carry on." },
    ],
    ending: "Decades of saving, pointing at a future worth retiring into.",
    good_to_know: ["This shows you how to ask. It isn't financial advice, and I can't tell you which fund to pick.", "Funds differ in charges, risk and returns, and their value can fall as well as rise.", "MoneyHelper gives free, impartial pension guidance."], have_ready: ["Your scheme's or HR's email address", "Your member number (never your National Insurance number)"],
    start: { label: "Write the email with me", message: "Help me ask my pension scheme about its climate-focused funds. Ask me for the email address and my member number, draft it, and show me the exact email before anything is sent.", after: "Let's write it together in the chat." },
  }];
}
function commuteRoutes(s: any): Route[] {
  const c = commuteNow(s), day = DAY_LONG[c.days[Math.floor(c.days.length / 2)]] || "one day", way = c.near ? "Walking or cycling" : "Taking the train or bus";
  const km = (Math.round(c.km * 10) / 10).toString();
  const mk = (key: string, label: string, note: string, kg: number, first: string): Route => { const pic = pictured(s, kg); return {
    key, label, note, kg, from: "Driving", to: c.near ? "Walking or cycling" : "Train or bus",
    opening: "It's " + km + " km each way" + (c.near ? ", which is close enough to leave the car at home" : ", which is a decent stretch of reading, music or sleep") + ". " + first + " cuts about " + gb(kg) + " kg of CO₂e a year" + (pic ? ", " + pic : "") + ".",
    scenes: [
      { who: "you", time: "Two minutes", title: "Pick your day", text: "Choose the easiest one, not the most heroic. " + day + " is a good place to start: no big shop, no late finish." },
      { who: "claude", time: "A few seconds", title: "See your real options", text: "Give it the two postcodes and it compares every way there: time, distance and CO₂. CO2 Counter doesn't keep the postcodes." },
      { who: "you", time: "One quiet weekend", title: "Do a dry run", text: "Try it once when it doesn't matter if you're late. " + (c.near ? "You'll find the quiet streets and learn how long it takes." : "You'll find the right platform and learn how long it takes.") },
      { who: "you", time: "Your first " + day, title: c.near ? "Leave the keys on the hook" : "Let someone else drive", text: c.near ? "No parking and no traffic, and you've had your exercise by nine." : "Your hands are free for the whole journey. Answer nothing. Look out of the window." },
    ],
    ending: "Do it often enough and it stops being a decision. It's just how you get to work.",
    good_to_know: ["If shifts, caring, health or safety make this hard, a different day or a lift share still counts.", c.near ? "Many employers offer Cycle to Work, which lowers the price of a bike or e-bike." : "Season tickets aren't always cheapest for a day or two a week: check flexi seasons and railcards."], have_ready: ["Your home and work postcodes"],
    start: { label: "Plan my first " + day, message: "Help me plan my first day of getting to work without the car. Ask for my home and work postcodes, compare the ways there, and suggest the easiest one to try first.", after: "Let's plan it together in the chat." },
  }; };
  const one = mk("one", "One day a week", "The easy start", c.one, way + " just one day a week");
  return c.days.length > 1 ? [one, mk("all", "Every driving day", "The full switch", c.all, way + " on every driving day")] : [one];
}
function foodRoutes(s: any): Route[] {
  const f = foodNow(s), day = DAY_LONG[f.day] || "one evening", kg = f.one || f.kg, pic = pictured(s, kg);
  const dish: Record<string, string> = { beef: "A bean chilli or lentil bolognese keeps the big flavours and loses most of the carbon.", lamb: "A chickpea tagine or lentil shepherd's pie does what lamb does, for a fraction of the carbon.", pork: "Smoky beans, or a miso noodle bowl, hit the same salty, savoury spot.", chicken: "Paneer, tofu or chickpeas take the same marinades and cook in the same pan.", fish: "Crispy tofu or a chickpea 'tuna' sandwich keeps the lemon, the salt and the crunch." };
  return [{
    key: "one", label: "One " + f.top + " day", note: "One swap, every week", kg, up_to: !f.one, from: bare(f.top.charAt(0).toUpperCase() + f.top.slice(1)), to: "Plant-based",
    opening: "You're not giving anything up. You're swapping one " + f.top + " day a week for something you'd order anyway" + (kg >= 5 ? ", and " + (f.one ? "that alone cuts about " : "the full swap could cut up to ") + gb(kg) + " kg of CO₂e a year" + (pic ? ", " + pic : "") : "") + ".",
    scenes: [
      { who: "you", time: "One minute", title: "Pick the night", text: (f.day ? day + " is your " + f.top + " day now, so start there. " : "Choose a night when you cook at home anyway. ") + "The rest of the week stays exactly as it is." },
      { who: "you", time: "Two minutes", title: "Choose one dish you'd look forward to", text: dish[f.top] || dish.beef },
      { who: "claude", time: "A few seconds", title: "Get the list written", text: "A recipe and a shopping list, for however many you feed. Beans and lentils usually cost less than meat." },
      { who: "you", time: "Three or four weeks", title: "Repeat it until it's boring", text: "Boring is good. Boring means it's a habit, and nobody at the table is negotiating any more." },
    ],
    ending: "Fifty-two dinners a year, changed by one decision.",
    good_to_know: ["If you have a health condition, or you're feeding small children, check with your GP or dietitian before big changes."], have_ready: ["How many people you're feeding", "Anything you can't or won't eat"],
    start: { label: "Find me the first recipe", message: "Help me swap one " + f.top + " day a week for something plant-based. Ask how many I'm feeding and what we won't eat, then suggest three dinners and a shopping list for the one I pick.", after: "Let's pick dinner in the chat." },
  }];
}
function flightRoutes(s: any): Route[] {
  const kg = flightsNow(s), pic = pictured(s, kg);
  return [{
    key: "train", label: "Next trip by train", note: "For the UK and nearby Europe", kg, up_to: true, from: "Plane", to: "Train",
    opening: "The flights you could swap for a train come to about " + gb(kg) + " kg of CO₂e a year" + (pic ? ", " + pic : "") + ". The train emits a fraction as much, and the journey is part of the trip.",
    scenes: [
      { who: "you", time: "One minute", title: "Name the trip", text: "The next one you'd normally fly for. Somewhere like Paris, Brussels or Edinburgh, depending on where you start." },
      { who: "claude", time: "A few seconds", title: "Compare door to door", text: "Getting there, checking in, waiting, landing, getting into town. Counted honestly, the train is often about as quick on shorter trips." },
      { who: "you", time: "10 minutes", title: "Book early", text: "The cheapest tickets go first, so book as soon as the sale opens." },
      { who: "you", time: "Travel day", title: "Walk on, sit down, look out", text: "City centre to city centre, with your own bag and your own snacks, and a view that isn't cloud." },
    ],
    ending: "You'll remember the journey as well as the place.",
    good_to_know: ["Some trips are too far for the train. Going less often and staying longer is the switch there.", "Trains can cost more than a budget flight. Add bags, transfers and airport food before you compare."], have_ready: ["Where you're going and roughly when"],
    start: { label: "Plan my next trip", message: "Help me plan my next trip by train instead of flying. Ask where I'm going and when, compare door-to-door time, rough cost and CO₂, and tell me honestly if the train doesn't make sense.", after: "Let's plan it together in the chat." },
  }];
}
const ROUTES: Record<string, (s: any) => Route[]> = { bank: bankRoutes, energy: energyRoutes, pension: pensionRoutes, commute: commuteRoutes, food: foodRoutes, flights: flightRoutes };
function switchPath(s: any, id: string, choice: string) {
  if (!SWITCH_IDS.includes(id)) throw new ToolError("Switches with a path: " + SWITCH_IDS.join(", ") + ".");
  if (!s.switches) throw new ToolError("Open CO2 Counter's My Habits once so the switch options sync here.");
  const why: Record<string, string> = {
    pension: pensionNow(s).cur && !pensionNow(s).funded ? "Their pension isn't an invested fund (or no pot is entered), so there's nothing to switch." : "No pension pot in their answers yet. They can add it with update_answers.",
    commute: "They don't drive to work, so there's nothing to switch.", food: "They don't eat meat or fish, so there's nothing to swap here.", flights: "No flights in their answers that a train could replace. For longer trips, going less often and staying longer is the switch: help them think it through in the chat.",
  };
  if ((id === "pension" && !pensionNow(s).funded) || (id === "commute" && !commuteNow(s).on) || (id === "food" && !foodNow(s).top) || (id === "flights" && !flightsNow(s))) throw new ToolError(why[id]);
  const routes = ROUTES[id](s).filter((r) => r);
  if (!routes.length) throw new ToolError("Open CO2 Counter's My Habits once so the switch options sync here.");
  const w = norm(choice);
  let at = w ? routes.findIndex((r) => norm(r.key) === w || norm(r.label) === w || norm(r.label).includes(w) || w.includes(norm(r.label))) : 0;
  if (at < 0) at = 0;
  // What this one switch does to the whole footprint, when it's enough to see.
  const total = Number(s.total) || 0;
  for (const r of routes) if (r.kg >= 100 && total > 0 && r.kg < total * 0.9) r.footprint = { from_kg: Math.round(total), to_kg: Math.round(total - r.kg) };
  return { view: "path", switch: id, route: routes[at].key, routes };
}
const HABIT_WHEN: Record<string, string[]> = {
  Food: ["At breakfast", "At lunch", "When I plan dinner", "When I do the shop"],
  "Home energy": ["When I get up", "When I get in", "Before bed"],
  Travel: ["On my way to work", "On short trips", "At the weekend"],
  Shopping: ["Before I buy anything", "On payday", "At the weekend"],
  "Keeping track": ["With my morning coffee", "On Sunday evening"],
};
function habitChoices(s: any, ticked: string[]) {
  const seen = new Set<string>(), out: any[] = [];
  for (const h of [...(s.habit_options || []), ...(s.habits || [])]) {
    if (!h || !h.key || seen.has(h.key)) continue;
    seen.add(h.key);
    const mine = (s.habits || []).some((x: any) => x.key === h.key);
    out.push({ key: h.key, name: h.name, area: h.area || "", kg_per_tick: Number(h.kg) || 0, kg_per_year_if_weekly: Math.round((Number(h.kg) || 0) * 52), already_tracking: mine, ticked_today: ticked.includes(h.name), when: /from home/i.test(h.name) ? ["On Mondays", "On Fridays", "When I plan my week"] : /lift/i.test(h.name) ? ["When I plan my week", "On my regular trips"] : /meat-free day/i.test(h.name) ? ["On Mondays", "When I plan dinner", "When I do the shop"] : /lunch/i.test(h.name) ? ["At lunch", "When I pack my lunch", "When I do the shop"] : HABIT_WHEN[h.area] || ["In the morning", "In the evening"] });
  }
  // Biggest first, but at most two from any one part of life, so there's a real choice.
  const per: Record<string, number> = {};
  return out.sort((a, b) => b.kg_per_tick - a.kg_per_tick).filter((h) => (per[h.area] = (per[h.area] || 0) + 1) <= 2).slice(0, 5);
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
  if (name === "choose_switch") {
    const s = needSnap(w);
    let cases: any[] = [];
    try { cases = await casesOf(w.user_id); } catch (e) { cases = []; }
    const open = cases.filter((c: any) => OPEN_STATUSES.includes(c.status));
    // A pension they've asked about before counts as done; other old cases don't.
    const { options, done } = switchChoices(s, [...open, ...cases.filter((c: any) => c.kind === "pension" && c.status === "done")]);
    const first = String(w.name || "").trim().split(/\s+/)[0].slice(0, 24);
    const today = ukDay();
    const under_way = open.map((c: any) => ({ case_id: c.id, title: c.title, next_step: c.next_step, chase_due: c.status === "waiting_reply" && !!c.check_on && c.check_on <= today }));
    const question = options.length ? "What would you like to switch right now?" : "You've switched everything we can see. Want to look at a habit?";
    const view = { view: "choose", name: first, question, options, done, under_way: under_way.slice(0, 3), footprint_kg: s.total || 0 };
    return { __view: view, model: { ...view, ...asOf(w), next: options.length ? "Ask the question with these options. When they pick one, show_switch_path. If they say none, ask once about a habit (choose_habit)." : "Nothing left to switch: offer choose_habit, or their MP and inviting friends (get_next_steps)." } };
  }
  if (name === "show_switch_path") {
    const s = needSnap(w);
    const path = switchPath(s, String(args.switch || ""), clean(args.choice, 60));
    const r = path.routes.find((x: Route) => x.key === path.route) as Route;
    return { __view: path, model: {
      switch: path.switch, showing: r.label, other_ways: path.routes.filter((x: Route) => x !== r).map((x: Route) => x.label + ": " + x.note),
      kg_co2e_saved_per_year: r.kg, ...(r.up_to ? { up_to: true } : {}), ...(r.footprint ? { whole_footprint: r.footprint } : {}), opening: r.opening, steps: r.scenes.map((x) => (x.who === "you" ? "You" : x.who === "them" ? "They" : x.who === "claude" ? "Claude" : "By itself") + " (" + x.time + "): " + x.title + ". " + x.text),
      ending: r.ending, good_to_know: r.good_to_know, have_ready: r.have_ready, ...(r.partner_link ? { partner_link: true } : {}),
      next: "If the screen is showing, they can start from there: keep your message to a sentence. If not, walk them through it one step at a time and share good_to_know. When they say yes: " + (r.start.kind ? "start_switch (" + r.start.kind + ", " + r.start.provider + ")" : r.start.message || "") + " Afterwards, ask if they'd like to switch anything else.", ...asOf(w) } };
  }
  if (name === "compare_energy_tariff") {
    const s = needSnap(w), v: any = await tariffView(s, args);
    if (v.needs) return { __view: v, model: { needs: "their energy supplier and the first half of their postcode" + (v.regions ? " (or their region: " + v.regions.join(", ") + ")" : ""), ...(v.message ? { message: v.message } : {}), next: "If the screen is showing, it asks for these. If not, ask for them, then call this again." } };
    const { suppliers: _s, view: _v, ...model } = v;
    return { __view: v, model: { ...model, next: "Share the headline and the notes honestly: it's a comparison with one green supplier, not a quote. If they'd like to go ahead, show_switch_path (energy). If the price puts them off, their own supplier may have a renewable tariff at a similar price: email_energy_supplier can ask. If someone else pays the bills, put email_lines in the message for ask_bill_payer_to_switch.", ...asOf(w) } };
  }
  if (name === "choose_habit") {
    const s = needSnap(w);
    const sum = habitSummary(s, await habitDays(w.user_id, addDays(ukDay(), -60)));
    const view = { view: "habit", question: "Is there a habit you'd like to change?", habits: habitChoices(s, sum.ticked_today), streak_days: sum.streak_days };
    return { __view: view, model: { ...view, next: "Ask the question with these. If they pick one, help them choose when they'll do it, and log_daily_habit once they've done it today. For a lasting change to food or travel, update_answers. If they'd rather not, wrap up warmly in a sentence.", ...asOf(w) } };
  }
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
    const list = [...(s.habits || []), ...(s.habit_options || []).filter((x: any) => !(s.habits || []).some((h: any) => h.key === x.key))];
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
    const area = String(args.area || "");
    if (!["bank", "pension", "energy"].includes(area)) throw new ToolError("Choose bank, pension or energy.");
    const what = await recordSwitch(w, area, String(args.provider || ""));
    return { recorded: true, what, note: "Their footprint and Acts update the next time they open CO2 Counter (" + SITE + "#/habits). Any open switch for this is marked done." };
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
    const pre = args.case_id ? await caseById(w.user_id, String(args.case_id)) : null;
    await sendEmail({ to: [mp.email], reply_to: w.email, subject, text: full, html: htmlFor(full) }, who);
    await sendCopy(w.email, mp.name, subject, full, htmlFor(full));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "mp" }) });
    await db("act_verifications", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ user_id: w.user_id, act: "mobilise" }) });
    const tracked = await caseSent(w, "mp", pre, { title: "Letter to " + mp.name, provider: mp.name + " MP", to: mp.email, subject });
    return { sent: true, to: mp.name, copy_sent_to: w.email, note: "Act 6 is done. MPs usually reply within a few weeks.", ...(tracked || {}) };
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
      return { preview: true, to, subject, ...(message.includes("#/green-tariff?") ? { picture: "The animation link shows as a moving picture (chimneys turning into wind turbines) that opens it. Tell them." } : {}), email: message + "\n\nOnce we've switched, please tap this link to let " + who + " know (no account needed):\n[a private link]" + footer,
        next: "Show them this exactly as it will be sent. Only call again with send: true once they say to send it." };
    }
    if (!w.email) throw new ToolError("Their account has no email address for replies. They can send it from CO2 Counter instead.");
    if ((await sentSince(w.user_id, "energy", 86400000)) >= 3) throw new ToolError("They've sent three of these today. Try again tomorrow.");
    const pre = args.case_id ? await caseById(w.user_id, String(args.case_id)) : null;
    const tokRows = await db("energy_asks?select=token&user_id=eq." + w.user_id);
    let token = tokRows && tokRows[0] && tokRows[0].token;
    if (!token) {
      token = crypto.randomUUID().replace(/-/g, "");
      await db("energy_asks", { method: "POST", headers: { Prefer: "resolution=ignore-duplicates" }, body: JSON.stringify({ user_id: w.user_id, token }) });
      token = (await db("energy_asks?select=token&user_id=eq." + w.user_id))[0].token;
    }
    const link = SITE + "#/confirm/energy?t=" + token;
    const text = message + "\n\nOnce we've switched, please tap this link to let " + who + " know (no account needed):\n" + link + footer;
    const html = withGreenPicture(htmlFor(message + "\n\nOnce we've switched, tap the button to let " + who + " know. No account needed.", { label: "Yes, we've switched", href: link })) +
      '<p style="font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#777">' + escHtml(footer.replace(/^\s*--\s*/, "")) + "</p>";
    await sendEmail({ to: [to], reply_to: w.email, subject, text, html }, who);
    await sendCopy(w.email, to, subject, message + footer, withGreenPicture(htmlFor(message + footer)));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "energy" }) });
    const tracked = await caseSent(w, "bill_payer", pre, { title: "Ask " + to + " to switch to renewable electricity", provider: to, to, subject });
    return { sent: true, to, note: "Act 2 completes when they tap the link to confirm they've switched.", ...(tracked || {}) };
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
    const add = (ask: string, then: string, extra: any = {}) => steps.push({ ask, if_yes: then, ...extra });
    // 1. Switches under way: overdue replies to chase, and steps waiting on them.
    let all: any[] = [], tracking = true;
    try { all = await casesOf(w.user_id); } catch (e) { tracking = false; }
    const cases = all.filter((c: any) => OPEN_STATUSES.includes(c.status));
    const today = ukDay();
    const openKind = (k: string) => cases.some((c: any) => c.kind === k);
    for (const c of cases) {
      const due = !!c.check_on && c.check_on <= today;
      if (c.status === "waiting_reply" && due && c.recipient_email && (c.chases || 0) < 3) add("No reply yet from " + c.provider + " about \"" + c.title + "\" (sent " + daysSince(c.last_sent_at) + " days ago). Shall I send a polite chase?", "Ask first whether a reply came. If not: chase_switch (case " + c.id + ") with send: false, show it, and send when they say yes. If it did: update_switch with what happened.", { case_id: c.id });
      else if (c.status === "waiting_on_you" && due) add("Have you done this yet: " + (c.next_step || c.title) + "?", "If it's complete: update_switch (case " + c.id + ") status done, which records it. If they're stuck, help (with a browser you can fill in the sign-up with them). If not yet: update_switch with check_again_in_days.", { case_id: c.id });
      else if (c.status === "open") add("Shall we carry on with \"" + c.title + "\"? Next: " + (c.next_step || "the next step") + ".", "Do the next step for case " + c.id + ".", { case_id: c.id });
    }
    // 2. Switches not started yet.
    if (todo(1) && !openKind("bank") && !(sw.bank && sw.bank.current && sw.bank.current.rating === "Very good")) add("Shall I help you move your money to a greener bank" + (sw.bank && sw.bank.current ? ", away from " + sw.bank.current.name : "") + "? I'll track it until it's done." + kg(1), "get_switch_options (bank), help them choose, start_switch (bank) with their pick, then walk them through the sign-up (or fill it in with them if you can use a browser).", { act: 1 });
    if (todo(2) && sw.energy && sw.energy.bill_payer === "someone else") {
      if (!openKind("bill_payer")) add("Shall I write to whoever pays your energy bills, asking them to switch to 100% renewable electricity?", "Ask who and their email, draft it in their voice, ask_bill_payer_to_switch with send: false, show it, and send when they say yes. If it's their landlord, that's the right tool too.", { act: 2 });
    } else if (todo(2) && !openKind("energy_new") && !openKind("energy_tariff")) {
      add("Shall I get you onto 100% renewable electricity? I can ask your current supplier for its green tariff, or help you switch to a greener supplier." + kg(2), "Ask which they'd prefer. Current supplier: start_switch (energy_tariff, their supplier), then email_energy_supplier. New supplier: get_switch_options (energy), start_switch (energy_new), and help them sign up.", { act: 2 });
    }
    if (sw.pension && sw.pension.pot_gbp > 0 && !all.some((c: any) => c.kind === "pension")) add("Shall I ask your pension scheme to move your pension into its climate-focused fund?", "start_switch (pension, their scheme), ask for the scheme's or HR's email (and member number), draft it, email_pension_scheme with send: false, show it, and send when they say yes.", { act: 1 });
    if (!all.some((c: any) => c.kind === "landlord")) add("Do you rent? I can email your landlord or letting agent about insulation, draught-proofing or a green energy tariff.", "If they rent: ask what matters most, start_switch (landlord), draft it, email_landlord with send: false, show it, and send when they say yes.");
    if (todo(6) && !openKind("mp")) add("Shall I help you write to your MP about something that matters to you locally?", "Ask their postcode, find_my_mp, ask what matters most, draft a short letter about their area, write_to_mp with send: false, show it, and send when they say yes.", { act: 6 });
    // 3. Everything else.
    if (todo(4)) add("Shall I compare greener ways for you to get to work?" + kg(4), "Ask for their home and work postcodes, plan_commute, talk through what's realistic, and update_answers (commute_days) if they change how they travel.", { act: 4 });
    if (todo(3)) add("Would you like to try swapping a meat day for a plant-based one this week?" + kg(3), "Help them pick the day and a meal idea. Once it's a regular thing, update_answers (meals_by_day).", { act: 3 });
    if (todo(7)) {
      const inv = s.invite || {};
      add("Shall I help you invite friends to CO2 Counter? " + (inv.friends_finished || 0) + " of 7 have taken the survey so far.", "get_invite, then write a short personal message for each friend they name, with their link, for them to send.", { act: 7 });
    }
    let habits: any = null;
    try { habits = habitSummary(s, await habitDays(w.user_id, addDays(ukDay(), -2))); } catch (e) { habits = null; }
    if ((s.habits || []).length && habits && !habits.ticked_today.length) add("Did you do any of your daily habits today? I can tick them for you.", "get_daily_habits, ask which, and log_daily_habit for each.");
    if (s.weekly_email_on === false) add("Would you like a short email each week with your next switch?", "set_weekly_email with on: true.");
    return {
      steps,
      switches_in_progress: cases.length,
      ...(tracking ? {} : { note: NO_CASES }),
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
    const pre = args.case_id ? await caseById(w.user_id, String(args.case_id)) : null;
    await sendEmail({ to: [to], reply_to: w.email, subject, text: full, html: htmlFor(full) }, who);
    await sendCopy(w.email, to, subject, full, htmlFor(full));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "pension" }) });
    const scheme = clean(args.scheme_name, 80) || (pre && pre.provider) || to.split("@")[1] || "their scheme";
    const tracked = await caseSent(w, "pension", pre, { title: "Climate fund with " + scheme, provider: scheme, to, subject });
    return { sent: true, to, note: "Replies go to them. If they move to a different provider, record_switch (pension) records it.", ...(tracked || {}) };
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
  if (name === "my_switches") {
    let rows: any[] = [];
    try { rows = await casesOf(w.user_id); } catch (e) { throw new ToolError(NO_CASES); }
    const today = ukDay();
    const recent = rows.filter((c: any) => OPEN_STATUSES.includes(c.status) || daysSince(c.updated_at) <= 90);
    return {
      switches: recent.map((c: any) => ({
        case_id: c.id, kind: c.kind, title: c.title, with: c.provider, status: c.status, next_step: c.next_step, check_on: c.check_on,
        chase_due: c.status === "waiting_reply" && !!c.check_on && c.check_on <= today && (c.chases || 0) < 3, chases_sent: c.chases || 0,
        last_sent: c.last_sent_at ? String(c.last_sent_at).slice(0, 10) : null, history: (c.log || []).slice(-4),
      })),
      ...(recent.length ? {} : { none: "No switches yet. get_next_steps suggests where to start." }),
    };
  }
  if (name === "start_switch") {
    const s = needSnap(w);
    const kind = String(args.kind || "");
    if (!CASE_STARTS.includes(kind)) throw new ToolError("Kinds: bank, energy_new, energy_tariff, pension, landlord, mp.");
    const sw = s.switches || {};
    const prov = clean(args.provider, 80);
    const use = (s.answers && s.answers.energy) || {};
    let f: any, plan: any = {}, link = "";
    if (kind === "bank") {
      const b = pick(s.banks || [], prov, "bank");
      const opt = ((sw.bank && sw.bank.options) || []).find((o: any) => norm(o.name) === norm(b.name));
      link = opt ? opt.url : "";
      f = { title: "Move to " + b.name, provider: b.name, status: "waiting_on_you", check_on: addDays(ukDay(), 3), next_step: "Open a " + b.name + " current account and choose to switch your old one (the Current Account Switch Service)" };
      plan = { steps: ["Open a current account with " + b.name + (link ? " (" + link + ")" : "") + " and choose to switch your old account when asked.", "Pick a switch date: your balance, direct debits, standing orders and salary move automatically, in 7 working days, guaranteed.", "Your old account closes on the switch date, and payments to it are redirected for 3 years."],
        have_ready: ["Photo ID and your address history", "Your old account's sort code and account number, for the switch form (no need to share these in chat)"] };
    } else if (kind === "energy_new") {
      if (sw.energy && sw.energy.bill_payer === "someone else") throw new ToolError("Someone else chooses their supplier: use ask_bill_payer_to_switch.");
      const opts = ((sw.energy && sw.energy.options) || []).map((o: any) => ({ ...o, key: o.name }));
      const o = pick(opts, prov, "supplier CO2 Counter suggests");
      link = o.url;
      f = { title: "Switch to " + o.name, provider: o.name, status: "waiting_on_you", check_on: addDays(ukDay(), 4), next_step: "Sign up with " + o.name + " on a 100% renewable tariff" };
      plan = { steps: ["Get a quote and sign up at " + o.url + " on a 100% renewable tariff.", "The new supplier arranges everything with the old one. It usually takes about 5 working days, and the power never goes off.", "Give a meter reading when they ask, around switch day."],
        have_ready: ["Address and postcode", "Roughly what they use: CO2 Counter has " + (use.electricity_kwh_month || "?") + " kWh electricity and " + (use.gas_kwh_month || "?") + " kWh gas a month", "Bank details for the direct debit"] };
    } else if (kind === "energy_tariff") {
      if (sw.energy && sw.energy.bill_payer === "someone else") throw new ToolError("Someone else chooses their supplier: use ask_bill_payer_to_switch.");
      if (!prov) throw new ToolError("Say who their current energy supplier is.");
      f = { title: "Green tariff with " + prov, provider: prov, status: "open", next_step: "Email " + prov + " asking to move to its 100% renewable tariff (email_energy_supplier)" };
      plan = { steps: ["Many suppliers can move them to a renewable tariff without switching supplier: sometimes in their app or online account in a minute, otherwise by asking.", "CO2 Counter can email them for you (email_energy_supplier) and chase if there's no reply."], have_ready: ["Their account number (on a bill)", prov + "'s customer service email (on its website or a bill)"] };
    } else if (kind === "pension") {
      const p = prov || (sw.pension && sw.pension.current && sw.pension.current.name) || "";
      if (!p) throw new ToolError("Say which pension scheme (or which employer's scheme).");
      f = { title: "Climate fund with " + p, provider: p, status: "open", next_step: "Email " + p + " (or HR) asking to move to its climate-focused fund (email_pension_scheme)" };
      plan = { steps: ["Most schemes have a climate-focused or ethical fund. Some let you switch online in minutes; otherwise ask them.", "CO2 Counter can email the scheme or HR for you (email_pension_scheme) and chase."], have_ready: ["The scheme's or HR's email address", "Their member or policy number (never a National Insurance number)"],
        note: "CO2 Counter shows options and sends their own request, but can't advise which fund is right for them." };
    } else if (kind === "landlord") {
      f = { title: "Ask " + (prov || "the landlord") + " about green improvements", provider: prov || "Landlord", status: "open", next_step: "Email the landlord or letting agent (email_landlord)" };
      plan = { steps: ["Ask what matters most: a renewable tariff, insulation, draught-proofing, better heating or a smart meter.", "CO2 Counter emails the landlord or agent for them (email_landlord) and chases if there's no reply."], have_ready: ["The landlord's or letting agent's email address"] };
    } else {
      f = { title: "Letter to their MP", provider: "MP", status: "open", next_step: "Find the MP (find_my_mp), ask what matters most, then write_to_mp" };
      plan = { steps: ["find_my_mp with their postcode", "Ask what matters most to them locally and draft a short letter", "write_to_mp: show it, and send when they say yes"] };
    }
    let c: any;
    try {
      c = await openCaseOf(w.user_id, kind);
      if (c && norm(c.provider || "") !== norm(f.provider || "")) c = await patchCase(c, f, "Changed to " + f.title);
      if (!c) c = await newCase(w.user_id, { kind, ...f }, "Started: " + f.title);
    } catch (e) { throw new ToolError(NO_CASES); }
    return {
      case_id: c.id, title: c.title, status: c.status, next_step: c.next_step, ...plan, ...(link ? { link } : {}),
      ...(kind === "bank" || kind === "energy_new" ? { browser_help: "If you can use a web browser, offer to fill in the sign-up with them" + (link ? " at " + link : "") + ": they enter their own identity, bank and payment details. Never ask for passwords. Afterwards, update_switch with check_again_in_days, then done once it's complete." } : {}),
    };
  }
  if (name === "update_switch") {
    const c = await caseById(w.user_id, String(args.case_id || ""));
    const st = args.status != null ? String(args.status) : "";
    if (st && ![...OPEN_STATUSES, "done", "closed"].includes(st)) throw new ToolError("Statuses: open, waiting_on_you, waiting_reply, done, closed.");
    const note = clean(args.note, 300);
    const days = args.check_again_in_days != null ? Math.max(1, Math.min(90, Math.round(Number(args.check_again_in_days) || 7))) : 0;
    const fields: any = {};
    if (st) fields.status = st;
    if (note && st !== "done" && st !== "closed") fields.next_step = note;
    if (st === "done" || st === "closed") { fields.check_on = null; fields.next_step = st === "done" ? "Done." : "Closed."; }
    else if (days) fields.check_on = addDays(ukDay(), days);
    else if (st === "waiting_on_you" || st === "waiting_reply") fields.check_on = addDays(ukDay(), 7);
    if (!Object.keys(fields).length) throw new ToolError("Say what changed: a status, a note or when to check again.");
    const out = await patchCase(c, fields, note || "Status: " + st);
    let recorded = "";
    if (st === "done") {
      try {
        if (c.kind === "bank") recorded = await recordSwitch(w, "bank", c.provider || "");
        else if (c.kind === "energy_new" || c.kind === "energy_tariff") recorded = await recordSwitch(w, "energy", "");
      } catch (e) { recorded = e instanceof ToolError ? "Not recorded in their answers: " + e.message : ""; }
    }
    return { case_id: out.id, title: out.title, status: out.status, next_step: out.next_step, check_on: out.check_on, ...(recorded ? { recorded } : {}) };
  }
  if (name === "chase_switch") {
    const c = await caseById(w.user_id, String(args.case_id || ""));
    if (!c.recipient_email || !c.last_subject) throw new ToolError("Nothing has been emailed for this switch yet, so there's nothing to chase.");
    if (c.status === "done" || c.status === "closed") throw new ToolError("This switch is " + c.status + ".");
    const wait = c.kind === "mp" ? 14 : 5, since = daysSince(c.last_sent_at);
    if (since < wait) throw new ToolError("It's only been " + since + " days since the last email. Chase from " + addDays(String(c.last_sent_at).slice(0, 10), wait) + ".");
    if ((c.chases || 0) >= 3) throw new ToolError("They've chased three times already. Suggest phoning or writing to them, or another route.");
    const who = clean(args.name, 80), message = clean(args.message, 3000);
    letterChecks(who, message);
    const subject = "Re: " + String(c.last_subject).replace(/^(Re:\s*)+/i, "");
    const footer = "\n\n--\nSent with CO2 Counter (" + SITE + ") on behalf of " + who + ". Replies go straight to them.";
    let full = message + "\n\n" + who + footer;
    if (c.kind === "bill_payer") {
      const tok = await db("energy_asks?select=token&user_id=eq." + w.user_id).catch(() => []);
      if (tok && tok[0]) full = message + "\n\nOnce we've switched, please tap this link to let " + who + " know (no account needed):\n" + SITE + "#/confirm/energy?t=" + tok[0].token + "\n\n" + who + footer;
    }
    if (args.send !== true) return { preview: true, to: c.recipient_email, subject, email: full, next: "Show them this exactly as it will be sent. Only call again with send: true once they say to send it." };
    if (!w.email) throw new ToolError("Their account has no email address for replies.");
    if ((await sentSince(w.user_id, "chase", 86400000)) >= 5) throw new ToolError("They've sent five chasers today. Try again tomorrow.");
    await sendEmail({ to: [c.recipient_email], reply_to: w.email, subject, text: full, html: htmlFor(full) }, who);
    await sendCopy(w.email, c.recipient_email, subject, full, htmlFor(full));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "chase" }) });
    const next = addDays(ukDay(), CHASE_DAYS[c.kind] || 7);
    const out = await patchCase(c, { chases: (c.chases || 0) + 1, last_sent_at: new Date().toISOString(), status: "waiting_reply", check_on: next, next_step: "Wait for their reply. Chase again from " + niceDay(next) + " if needed." }, "Chased " + c.recipient_email);
    return { sent: true, to: c.recipient_email, chases_sent: out.chases, check_again: next };
  }
  if (name === "email_energy_supplier") {
    const s = needSnap(w);
    if (s.switches && s.switches.energy && s.switches.energy.bill_payer === "someone else") throw new ToolError("Someone else chooses their supplier: use ask_bill_payer_to_switch.");
    const supplier = clean(args.supplier_name, 80), to = clean(args.to_email, 200).toLowerCase(), who = clean(args.name, 80), message = clean(args.message, 5000);
    const acct = clean(args.account_number, 30).replace(/[^A-Za-z0-9 -]/g, ""), addr = clean(args.supply_address, 200);
    if (!supplier) throw new ToolError("Say which supplier.");
    if (!EMAIL.test(to)) throw new ToolError("Check the supplier's email address.");
    if (w.email && to === w.email.toLowerCase()) throw new ToolError("That's their own email address: it needs to go to the supplier.");
    letterChecks(who, message);
    const subject = "Request: moving my account to your 100% renewable tariff" + (acct ? " (account " + acct + ")" : "");
    const footer = "\n\n--\nSent with CO2 Counter (" + SITE + ") on behalf of " + who + ", the account holder. Please reply to them directly.";
    const full = message + "\n\n" + who + (addr ? "\n" + addr : "") + (acct ? "\nAccount number: " + acct : "") + footer;
    if (args.send !== true) return { preview: true, to, subject, email: full, replies_go_to: w.email, next: "Show them this exactly as it will be sent. Only call again with send: true once they say to send it." };
    if (!w.email) throw new ToolError("Their account has no email address for replies.");
    if ((await sentSince(w.user_id, "supplier", 86400000)) >= 3) throw new ToolError("They've sent three of these today. Try again tomorrow.");
    const pre = args.case_id ? await caseById(w.user_id, String(args.case_id)) : null;
    await sendEmail({ to: [to], reply_to: w.email, subject, text: full, html: htmlFor(full) }, who);
    await sendCopy(w.email, to, subject, full, htmlFor(full));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "supplier" }) });
    const tracked = await caseSent(w, "energy_tariff", pre, { title: "Green tariff with " + supplier, provider: supplier, to, subject });
    return { sent: true, to, note: "Replies go to them. Once the tariff has changed, update_switch (done) records it.", ...(tracked || {}) };
  }
  if (name === "email_landlord") {
    const to = clean(args.to_email, 200).toLowerCase(), who = clean(args.name, 80), message = clean(args.message, 5000);
    const landlord = clean(args.landlord_name, 80) || "the landlord", addr = clean(args.address, 200);
    if (!EMAIL.test(to)) throw new ToolError("Check the landlord's or letting agent's email address.");
    if (w.email && to === w.email.toLowerCase()) throw new ToolError("That's their own email address: it needs to go to the landlord or agent.");
    letterChecks(who, message);
    const subject = clean(args.subject, 120) || "A request about energy at " + (addr || "the property");
    const footer = "\n\n--\nSent with CO2 Counter (" + SITE + ") on behalf of " + who + ". Replies go straight to them.";
    const full = message + "\n\n" + who + (addr ? "\n" + addr : "") + footer;
    if (args.send !== true) return { preview: true, to, subject, email: full, replies_go_to: w.email, next: "Show them this exactly as it will be sent. Only call again with send: true once they say to send it." };
    if (!w.email) throw new ToolError("Their account has no email address for replies.");
    if ((await sentSince(w.user_id, "landlord", 86400000)) >= 3) throw new ToolError("They've sent three of these today. Try again tomorrow.");
    const pre = args.case_id ? await caseById(w.user_id, String(args.case_id)) : null;
    await sendEmail({ to: [to], reply_to: w.email, subject, text: full, html: htmlFor(full) }, who);
    await sendCopy(w.email, to, subject, full, htmlFor(full));
    await db("letters_sent", { method: "POST", body: JSON.stringify({ user_id: w.user_id, kind: "landlord" }) });
    const tracked = await caseSent(w, "landlord", pre, { title: "Ask " + landlord + " about green improvements", provider: landlord, to, subject });
    return { sent: true, to, note: "Replies go to them.", ...(tracked || {}) };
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
        capabilities: { tools: { listChanged: false }, prompts: { listChanged: false }, resources: { listChanged: false }, extensions: { [UI_EXT]: { mimeTypes: [APP_MIME] } } },
        serverInfo: { name: "co2-counter", title: "CO2 Counter", version: "2.0.0", websiteUrl: SITE, icons: [{ src: SITE + "icons/icon-512.png", mimeType: "image/png", sizes: ["512x512"] }] },
        instructions: INSTRUCTIONS + (w.name ? " The person's name is " + w.name + "." : ""),
      });
    }
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: toolList() });
    case "tools/call": {
      const name = m.params && m.params.name;
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, "Unknown tool: " + name);
      try {
        const out = await callTool(w, name, (m.params && m.params.arguments) || {});
        const shown = out && (out as any).__view;
        if (shown) return ok({ content: [{ type: "text", text: JSON.stringify((out as any).model, null, 1) }], structuredContent: shown, _meta: { ui: { resourceUri: viewUri() } }, isError: false });
        return ok({ content: [{ type: "text", text: JSON.stringify(out, null, 1) }], isError: false });
      } catch (e) {
        if (e instanceof ToolError) return ok({ content: [{ type: "text", text: e.message }], isError: true });
        console.log("mcp: tool error", name, String(e));
        return ok({ content: [{ type: "text", text: "Something went wrong reaching CO2 Counter. Please try again." }], isError: true });
      }
    }
    case "resources/list":
      return ok({ resources: [{ uri: viewUri(), name: "switch", title: "CO2 Counter: switches", description: "The screens for choosing a switch, seeing how it goes and picking a habit.", mimeType: APP_MIME, _meta: VIEW_META }] });
    case "resources/templates/list":
      return ok({ resourceTemplates: [] });
    case "resources/read": {
      const uri = String((m.params && m.params.uri) || "");
      if (!/^ui:\/\/co2-counter\/switch-[0-9a-z]+\.html$/.test(uri)) return fail(-32002, "Resource not found: " + uri);
      return ok({ contents: [{ uri, mimeType: APP_MIME, text: VIEW, _meta: VIEW_META }] });
    }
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

// ---------- view.html (written here by scripts/build-mcp.cjs: edit view.html, not this) ----------
// <view>
const VIEW_ID = "bf0aa98874";
const VIEW = "<!doctype html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\">\n<meta name=\"color-scheme\" content=\"light dark\">\n<title>CO2 Counter</title>\n<style>\n:root {\n--bg: var(--color-background-primary, #fff); --bg2: var(--color-background-secondary, #f5f4ed);\n--ink: var(--color-text-primary, #141413); --ink2: var(--color-text-secondary, #3d3d3a); --ink3: var(--color-text-tertiary, #73726c);\n--line: var(--color-border-tertiary, rgba(31, 30, 29, .15)); --ring: var(--color-ring-primary, rgba(20, 20, 19, .7));\n--green: #22382a; --on-green: #f6f1e6; --leaf: #2f6b3c; --leaf-bg: #e6efd9; --soft: #f3ecdc; --warm: #8a4a16;\n--font: var(--font-sans, ui-sans-serif, system-ui, -apple-system, \"Segoe UI\", sans-serif);\n--out: cubic-bezier(.2, .8, .2, 1);\n}\n:root[data-theme=\"dark\"] {\n--bg: var(--color-background-primary, #30302e); --bg2: var(--color-background-secondary, #262624);\n--ink: var(--color-text-primary, #faf9f5); --ink2: var(--color-text-secondary, #c2c0b6); --ink3: var(--color-text-tertiary, #9c9a92);\n--line: var(--color-border-tertiary, rgba(222, 220, 209, .15)); --ring: var(--color-ring-primary, rgba(250, 249, 245, .7));\n--green: #c4e57d; --on-green: #17241a; --leaf: #a9cf7a; --leaf-bg: #2c3d2a; --soft: #3a3831; --warm: #f0b98a;\n}\n* { box-sizing: border-box; }\nhtml, body { margin: 0; background: transparent; }\nbody { font: 400 16px/1.45 var(--font); color: var(--ink); -webkit-font-smoothing: antialiased; -webkit-text-size-adjust: 100%; }\n#app { padding: var(--st, 0) var(--sr, 0) var(--sb, 0) var(--sl, 0); }\nh1, h2, p, ul, ol { margin: 0; padding: 0; }\nh1, h2 { font-weight: 600; letter-spacing: -.015em; text-wrap: balance; outline: none; }\nh1 { font-size: 24px; line-height: 1.2; } h2 { font-size: 20px; line-height: 1.25; }\np { text-wrap: pretty; }\nsmall, .sm { font-size: 14px; line-height: 1.4; }\n.dim { color: var(--ink2); } .faint { color: var(--ink3); }\n.num { font-variant-numeric: tabular-nums; }\nbutton { font: inherit; color: inherit; cursor: pointer; -webkit-tap-highlight-color: transparent; }\nbutton:focus-visible, summary:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }\nbutton:disabled { cursor: default; opacity: .6; }\n.btn { min-height: 46px; padding: 0 20px; border: 0; border-radius: 12px; background: var(--green); color: var(--on-green); font-weight: 600; transition: scale .12s ease-out, opacity .2s; }\n.btn.alt { background: transparent; color: var(--ink); box-shadow: inset 0 0 0 1px var(--line); }\n.btn:active:not(:disabled), .opt:active, .chip:active { scale: .98; }\n.acts { display: flex; flex-wrap: wrap; gap: 8px; }\n.acts .grow { flex: 1 1 auto; }\n.picked .opts li:not(.mine) { display: none; } .picked .opts li.mine { grid-column: 1 / -1; }\n/* The scene */\n.scene { position: relative; overflow: hidden; border-radius: 16px; background: #cfd8cf; isolation: isolate; }\n.scene canvas { display: block; width: 100%; height: 100%; }\n.wrap { padding: 4px; }\n.full .wrap { padding: 0; min-height: 100vh; min-height: 100dvh; }\n/* The question */\n.choose .scene { height: clamp(104px, 24vw, 168px); }\n.ask { padding: 18px 12px 4px; }\n.ask p { margin-top: 4px; }\n.opts { list-style: none; display: grid; gap: 8px; padding: 14px 8px 8px; }\n@media (min-width: 620px) { .opts { grid-template-columns: 1fr 1fr; } .choose:not(.habit) .opts li:first-child, .choose:not(.habit) .opts li:last-child:nth-child(even), .habit .opts li:last-child:nth-child(odd) { grid-column: 1 / -1; } }\n.opt { display: grid; grid-template-columns: 44px minmax(0, 1fr) auto; align-items: center; gap: 4px 12px; width: 100%; min-height: 72px; padding: 12px 14px; border: 0; border-radius: 16px; background: var(--bg); text-align: left; box-shadow: 0 0 0 1px var(--line); transition: box-shadow .18s ease-out, background-color .18s ease-out, scale .12s ease-out; }\n.opt .ic { width: 44px; height: 44px; border-radius: 12px; display: grid; place-items: center; background: var(--leaf-bg); color: var(--leaf); }\n.opt .ic svg { width: 24px; height: 24px; }\n.opt b { display: block; font-weight: 600; }\n.opt .to { display: block; font-size: 14px; line-height: 1.35; color: var(--ink2); }\n.opt .kg { text-align: right; font-weight: 600; color: var(--leaf); white-space: nowrap; }\n.opt .kg small { display: block; font-weight: 400; font-size: 12px; color: var(--ink3); }\n.opt .why { grid-column: 1 / -1; font-size: 14px; line-height: 1.4; color: var(--ink2); }\n@media (hover: hover) { .opt:hover:not(:disabled) { box-shadow: 0 0 0 1.5px var(--leaf); } }\n.opt.on { box-shadow: 0 0 0 2px var(--leaf); background: var(--leaf-bg); }\n.opt.busy { animation: pulse 1.1s ease-in-out infinite alternate; }\n@keyframes pulse { to { opacity: .55; } }\n.foot { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 4px 16px; padding: 0 12px 8px; }\n.link { min-height: 44px; padding: 0; border: 0; background: none; font-size: 14px; color: var(--ink2); text-decoration: underline; text-underline-offset: 3px; }\n/* The film */\n.film .scene { height: clamp(190px, 44vw, 320px); }\n.card { padding: 14px 12px 8px; }\n.stack { display: grid; }\n.shot { grid-area: 1 / 1; visibility: hidden; opacity: 0; translate: 0 10px; transition: opacity .28s ease-out, translate .5s var(--out), visibility 0s .28s; }\n.shot.on { visibility: visible; opacity: 1; translate: 0 0; transition-delay: .06s, .06s, 0s; }\n.shot > * + * { margin-top: 8px; }\n/* The steps share a height so the buttons stay put; the first and last cards have their own. */\n.shot.own { display: none; } .shot.own.on { display: block; animation: rise .5s var(--out); }\n.stack.solo .shot:not(.own) { display: none; }\n@keyframes rise { from { opacity: 0; translate: 0 10px; } }\n.shot .tag { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; font-size: 14px; color: var(--ink2); }\n.who { display: inline-flex; align-items: center; min-height: 26px; padding: 0 10px; border-radius: 99px; font-weight: 600; background: var(--soft); color: var(--warm); }\n.who.auto, .who.claude { background: var(--leaf-bg); color: var(--leaf); }\n.who.them { background: var(--bg2); color: var(--ink2); }\n.chips { display: flex; flex-wrap: wrap; gap: 8px; }\n.chip { min-height: 44px; padding: 0 16px; border: 0; border-radius: 99px; background: transparent; box-shadow: inset 0 0 0 1px var(--line); font-size: 15px; font-weight: 600; transition: background-color .18s, color .18s, scale .12s; }\n.chip[aria-pressed=\"true\"] { background: var(--green); color: var(--on-green); box-shadow: none; }\n.bar.last { flex-wrap: wrap; } .bar.last .acts { display: contents; } .bar.last .btn.grow { order: -1; flex: 1 1 100%; }\n.bar { display: flex; align-items: center; gap: 10px; margin-top: 14px; }\n.dots { display: flex; flex: 1; gap: 5px; }\n.dots i { flex: 1; max-width: 44px; height: 5px; border-radius: 9px; background: var(--line); overflow: hidden; }\n.dots i::after { content: \"\"; display: block; height: 100%; border-radius: 9px; background: var(--leaf); scale: 0 1; transform-origin: 0 50%; transition: scale .9s var(--out); }\n.dots i.on::after { scale: 1 1; }\n.icon { flex: none; width: 46px; height: 46px; display: grid; place-items: center; padding: 0; border: 0; border-radius: 12px; background: transparent; box-shadow: inset 0 0 0 1px var(--line); }\n.icon svg { width: 20px; height: 20px; }\n.icon[hidden] { display: none; }\n.big { font-size: 44px; line-height: 1; font-weight: 600; letter-spacing: -.03em; color: var(--leaf); }\n.big small { display: inline-block; line-height: 1.4; font-size: 16px; letter-spacing: 0; font-weight: 600; }\n.whole > i { display: block; height: 10px; border-radius: 9px; background: repeating-linear-gradient(115deg, var(--leaf-bg) 0 6px, transparent 6px 10px), var(--bg2); overflow: hidden; }\n.whole > i > i { display: block; height: 100%; border-radius: 9px; background: var(--leaf); transform-origin: 0 50%; scale: var(--k) 1; }\n.shot.on .whole > i > i { animation: shrink 1.4s .5s var(--out) backwards; }\n@keyframes shrink { from { scale: 1 1; } }\n.whole p { margin-top: 6px; color: var(--ink2); } .whole b { color: var(--leaf); }\n.know { list-style: none; display: grid; gap: 6px; }\n.know li { position: relative; padding-left: 16px; font-size: 14px; line-height: 1.4; color: var(--ink2); }\n.know li::before { content: \"\"; position: absolute; left: 2px; top: .55em; width: 5px; height: 5px; border-radius: 9px; background: var(--ink3); }\n.k { font-size: 14px; font-weight: 600; }\n.after > * + * { margin-top: 12px; }\n.after .note { padding: 14px; border-radius: 14px; background: var(--leaf-bg); }\n.after .note p + p { margin-top: 4px; }\n.done { list-style: none; display: grid; gap: 8px; }\n.done li { display: flex; justify-content: space-between; gap: 12px; padding: 12px 14px; border-radius: 12px; background: var(--leaf-bg); }\n.done b { font-weight: 600; } .done span { color: var(--leaf); font-weight: 600; white-space: nowrap; }\n.err { color: var(--color-text-danger, #9b2f29); font-size: 14px; }\n.sk { height: 72px; border-radius: 16px; background: var(--bg2); animation: pulse 1.1s ease-in-out infinite alternate; }\n.expand { position: absolute; z-index: 2; top: 10px; right: 10px; background: rgba(23, 36, 26, .72); color: #fff; box-shadow: none; }\n/* Standard against green */\n.form { display: grid; gap: 6px; } .form[hidden] { display: none; }\n.form label { font-size: 14px; font-weight: 600; margin-top: 6px; }\n.form select, .form input { width: 100%; max-width: 420px; min-height: 46px; padding: 0 12px; border: 1px solid var(--ink3); border-radius: 12px; background: var(--bg); color: var(--ink); font: 400 16px/1.2 var(--font); }\n.form select:focus-visible, .form input:focus-visible { outline: 2px solid var(--ring); outline-offset: 2px; }\n.form .acts { margin-top: 8px; }\n.tariff .card > * + * { margin-top: 10px; }\n.tariff .card .link { min-height: 40px; }\n.seg { display: flex; gap: 4px; padding: 4px; border-radius: 99px; background: var(--bg2); }\n.seg button { flex: 1; min-height: 44px; border: 0; border-radius: 99px; background: transparent; font-weight: 600; transition: background-color .2s, color .2s; }\n.seg button[aria-pressed=\"true\"] { background: var(--green); color: var(--on-green); }\n.meter { display: grid; grid-template-columns: 1fr auto; align-items: baseline; gap: 6px 12px; }\n.meter b { font-size: 26px; line-height: 1.1; font-weight: 600; letter-spacing: -.02em; }\n.meter i { grid-column: 1 / -1; height: 10px; border-radius: 99px; background: var(--bg2); overflow: hidden; }\n.meter i::after { content: \"\"; display: block; height: 100%; border-radius: 99px; background: var(--leaf); transform-origin: 0 50%; transform: scaleX(var(--a)); transition: transform 1.5s var(--out); }\n.meter.cost i::after { background: var(--warm); }\n.green .meter i::after { transform: scaleX(var(--b)); }\n/* Full screen and side panel: the scene fills it, the words sit on a card */\n.full.film .wrap, .film.full .wrap { position: relative; display: flex; flex-direction: column; }\n.film.full .scene { flex: 1; min-height: 240px; height: auto; border-radius: 0; }\n.film.full .scene canvas { position: absolute; inset: 0; }\n.film.full .card { padding: 18px 20px calc(18px + var(--sb, 0px)); }\n.film.full #app, .choose.full #app { padding-bottom: 0; }\n.choose.full .wrap { display: flex; flex-direction: column; }\n.choose.full .scene { height: clamp(140px, 30vh, 320px); border-radius: 0; }\n.choose.full .ask, .choose.full .opts, .choose.full .foot { width: 100%; max-width: 820px; margin-inline: auto; padding-inline: 20px; }\n.choose.full h1 { font-size: 28px; }\n@media (min-width: 720px) {\n.film.full .scene { position: absolute; inset: 0; }\n.film.full .card { position: relative; z-index: 1; width: min(460px, calc(100% - 48px)); margin: auto auto calc(28px + var(--sb, 0px)) 28px; padding: 22px; border-radius: 20px; background: var(--bg); box-shadow: 0 1px 2px rgba(0, 0, 0, .1), 0 18px 50px rgba(0, 0, 0, .22); }\n.film.full h1 { font-size: 28px; }\n}\n.sr { position: absolute; top: 0; left: 0; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }\n@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } }\n</style>\n</head>\n<body>\n<div id=\"app\"><div class=\"wrap\"><div class=\"ask\"><div class=\"sk\"></div></div></div></div>\n<div id=\"say\" class=\"sr\" role=\"status\" aria-live=\"polite\"></div>\n<script>\n(function () {\n\"use strict\";\nvar app = document.getElementById(\"app\"), root = document.documentElement;\nvar still = matchMedia(\"(prefers-reduced-motion: reduce)\");\nvar esc = function (t) { return String(t == null ? \"\" : t).replace(/[&<>\"']/g, function (c) { return \"&#\" + c.charCodeAt(0) + \";\"; }); };\nvar gb = function (n) { return Math.round(n || 0).toLocaleString(\"en-GB\"); };\nvar $ = function (s) { return app.querySelector(s); };\n/* ---------- talking to Claude (MCP Apps, over postMessage) ---------- */\nvar seq = 0, waits = {}, host = { caps: {}, ctx: {} };\nfunction post(m) { m.jsonrpc = \"2.0\"; window.parent.postMessage(m, \"*\"); }\nfunction ask(method, params, ms) {\nreturn new Promise(function (ok, no) {\nvar id = ++seq, t = setTimeout(function () { delete waits[id]; no(new Error(\"timeout\")); }, ms || 60000);\nwaits[id] = function (m) { clearTimeout(t); delete waits[id]; if (m.error) no(new Error(m.error.message || \"error\")); else ok(m.result || {}); };\npost({ id: id, method: method, params: params || {} });\n});\n}\nwindow.addEventListener(\"message\", function (e) {\nvar m = e.data;\nif (e.source !== window.parent || !m || m.jsonrpc !== \"2.0\") return;\nif (m.id != null && !m.method) { if (waits[m.id]) waits[m.id](m); return; }\nif (m.method === \"ui/notifications/tool-result\") return gotResult(m.params);\nif (m.method === \"ui/notifications/tool-cancelled\") return render({ view: \"note\", title: \"Stopped\", text: \"Ask again in the chat whenever you like.\" });\nif (m.method === \"ui/notifications/host-context-changed\") return context(m.params);\nif (m.id != null) {\nif (m.method === \"ui/resource-teardown\") film.stop();\nif (m.method === \"ping\" || m.method === \"ui/resource-teardown\") return post({ id: m.id, result: {} });\npost({ id: m.id, error: { code: -32601, message: \"Method not found\" } });\n}\n});\nfunction context(c) {\nc = c || {};\nfor (var k in c) host.ctx[k] = c[k];\nif (c.theme) root.dataset.theme = c.theme;\nvar v = c.styles && c.styles.variables;\nif (v) for (var n in v) if (v[n]) root.style.setProperty(n, v[n]);\nvar css = c.styles && c.styles.css && c.styles.css.fonts;\nif (css && !document.getElementById(\"hf\")) { var s = document.createElement(\"style\"); s.id = \"hf\"; s.textContent = css; document.head.appendChild(s); }\nvar i = c.safeAreaInsets;\nif (i) [[\"t\", \"top\"], [\"r\", \"right\"], [\"b\", \"bottom\"], [\"l\", \"left\"]].forEach(function (p) { root.style.setProperty(\"--s\" + p[0], (i[p[1]] || 0) + \"px\"); });\nif (c.displayMode) document.body.classList.toggle(\"full\", c.displayMode === \"fullscreen\");\nvar ex = $(\".expand\"); if (ex) ex.hidden = !canExpand();\nfilm.size(); film.poke(); size();\n}\nvar canExpand = function () { return (host.ctx.availableDisplayModes || []).indexOf(\"fullscreen\") >= 0 && host.ctx.displayMode !== \"fullscreen\"; };\nfunction callTool(name, args) {\nreturn ask(\"tools/call\", { name: name, arguments: args || {} }).then(function (r) {\nif (r.isError) { var t = (r.content || [])[0]; throw new Error((t && t.text) || \"error\"); }\nreturn r;\n});\n}\n/* Said to Claude as the person: only ever from a tap. */\nfunction say(text) {\nreturn ask(\"ui/message\", { role: \"user\", content: [{ type: \"text\", text: text }] }).then(function (r) { if (r.isError) throw new Error(\"not sent\"); });\n}\n/* So Claude knows where they've got to, without a new message in the chat. */\nfunction tell(text) { if (host.caps.updateModelContext) ask(\"ui/update-model-context\", { content: [{ type: \"text\", text: \"CO2 Counter screen: \" + text }] }).catch(function () {}); }\nfunction keep(state) { var v = host.caps.viewState; if (v && !v.readOnly) ask(\"ui/set-view-state\", { state: state }).catch(function () {}); }\nfunction openLink(url) { ask(\"ui/open-link\", { url: url }).catch(function () {}); }\nvar lastH = 0;\nfunction size() {\nif (host.ctx.displayMode === \"fullscreen\") return;\nvar h = Math.ceil(app.getBoundingClientRect().height);\nif (h && h !== lastH) { lastH = h; post({ method: \"ui/notifications/size-changed\", params: { height: h } }); }\n}\nif (window.ResizeObserver) new ResizeObserver(function () { size(); film.size(); }).observe(app);\n/* ---------- what's on screen ---------- */\nvar now = null, step = 0, made = [], habit = null, busy = false, playing = 0;\nvar ICON = {\nbank: \"M3 10 12 4l9 6M5 10v8M10 10v8M14 10v8M19 10v8M3 20.5h18\", energy: \"M13 2 4.5 13.5H11L10 22l8.5-11.5H13Z\",\npension: \"M12 21v-9M12 12c0-4 3-7 8-7 0 5-3 8-8 7ZM12 15c0-3-2.500-5.500-7-5.500 0 4 2.500 6.500 7 5.500Z\", commute: \"M5.500 19a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM18.500 19a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM5.500 15.500 9 8.500h6l3.500 7M9 8.500 12.500 15.500 15 8.500M14 6h2.500\",\nfood: \"M3 12h18a9 9 0 0 1-18 0ZM9 3.500c-1 1.200 1 2.300 0 3.500M13 3.500c-1 1.200 1 2.300 0 3.500\", flights: \"M6 4h12a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V6a2 2 0 0 1 2-2ZM4 11h16M8 21l2-3M16 21l-2-3\",\n\"Food\": \"M3 12h18a9 9 0 0 1-18 0ZM9 3.500c-1 1.200 1 2.300 0 3.500M13 3.500c-1 1.200 1 2.300 0 3.500\", \"Home energy\": \"M13 2 4.500 13.500H11L10 22l8.500-11.500H13Z\", \"Travel\": \"M5.500 19a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM18.500 19a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM5.500 15.500 9 8.500h6l3.500 7M9 8.500 12.500 15.500 15 8.500\",\n\"Shopping\": \"M6 8h12l1 12.500H5ZM9 8a3 3 0 0 1 6 0\", back: \"M15 5l-7 7 7 7\", play: \"M8 5.500v13l10.500-6.500Z\", pause: \"M8.500 5.500v13M15.500 5.500v13\", expand: \"M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7\", tick: \"M5 12.500 10 17.500 19.500 7\"\n};\nfunction icon(k) { return '<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"' + (ICON[k] || ICON.tick) + '\"/></svg>'; }\nfunction gotResult(r) {\nvar d = r && r.structuredContent;\nif (r && r.isError) { var t = (r.content || [])[0]; return render(sorry((t && t.text) || \"\"), true); }\nif (d && d.view) return render(d, true);\nrender({ view: \"note\", title: \"Carry on in the chat\", text: \"Claude has the details.\" });\n}\n/* Tool errors are worded for Claude; these are the ones a person might meet. */\nfunction sorry(t) {\nif (/subscription has ended/i.test(t)) return { view: \"note\", title: \"Your connector has ended\", text: \"Your survey and results are still free on CO2 Counter. You can renew the connector from your account.\", link: { label: \"Open my account\", url: \"https://co2counter.co.uk/#/account\" } };\nif (/no figures yet|sync here/i.test(t)) return { view: \"note\", title: \"One quick thing first\", text: \"Open CO2 Counter while you're signed in and look at your Results once. Your figures then show up here.\", link: { label: \"Open CO2 Counter\", url: \"https://co2counter.co.uk/\" } };\nreturn { view: \"note\", title: \"We can't show that yet\", text: t || \"Please try again in the chat.\" };\n}\nfunction page(kind, html) {\ndocument.body.className = kind + (host.ctx.displayMode === \"fullscreen\" ? \" full\" : \"\");\napp.innerHTML = '<div class=\"wrap\">' + html + \"</div>\";\nif (busy !== \"load\") window.scrollTo(0, 0);\n}\nfunction focusTitle() { var h = $(\"h1, .shot.on h2\"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }\nvar expandBtn = function () { return '<button type=\"button\" class=\"icon expand\" data-do=\"expand\" aria-label=\"Open full screen\"' + (canExpand() ? \"\" : \" hidden\") + \">\" + icon(\"expand\") + \"</button>\"; };\nfunction render(d, first) {\nclearTimeout(playing); playing = 0; busy = false; now = d;\nif (d.view === \"choose\") choose(d);\nelse if (d.view === \"path\") path(d, first);\nelse if (d.view === \"habit\") habits(d);\nelse if (d.view === \"tariff\") tariff(d);\nelse { page(\"plain\", '<div class=\"ask\"><h1>' + esc(d.title) + '</h1><p class=\"dim\">' + esc(d.text) + \"</p>\" + (d.link ? '<div class=\"acts\" style=\"margin:14px 0 10px\"><button type=\"button\" class=\"btn\" data-do=\"link\" data-url=\"' + esc(d.link.url) + '\">' + esc(d.link.label) + \"</button></div>\" : \"\") + \"</div>\"); film.stop(); }\nif (!first) focusTitle();\nsize();\n}\n/* The one question. */\nfunction choose(d) {\n// Anything already chosen in this sitting isn't offered twice.\nd.options = d.options.filter(function (o) { return !made.some(function (m) { return m.id === o.id; }); });\nvar n = d.options.length, again = made.length > 0, hi = d.name && !again ? d.name + \", what\" : \"What\", who = hi + (again ? \" else\" : \"\");\npage(\"choose\", '<div class=\"scene\"><canvas></canvas>' + expandBtn() + '</div><div class=\"ask\"><h1>' + (n ? esc(who) + \" would you like to switch\" + (again ? \"?\" : \" right now?\") : again ? \"That's every switch on your list.\" : esc(d.question)) + \"</h1>\" +\n'<p class=\"sm dim\">' + (n ? \"Picked from your survey, biggest saving first.\" : \"Nice work\" + (d.name ? \", \" + esc(d.name) : \"\") + \".\") + \"</p></div>\" +\n'<ul class=\"opts\">' + d.options.map(function (o, i) {\nreturn '<li><button type=\"button\" class=\"opt\" data-do=\"pick\" data-id=\"' + o.id + '\"><span class=\"ic\">' + icon(o.id === \"commute\" && /train/.test(o.line) ? \"flights\" : o.id) + '</span><span><b>' + esc(o.title) + '</b><span class=\"to\">' + esc(o.line) + \"</span></span>\" +\n(o.kg_per_year >= 5 ? '<span class=\"kg num\">' + (o.up_to ? \"up to \" : \"\") + \"−\" + gb(o.kg_per_year) + \" kg<small>a year</small></span>\" : \"<span></span>\") +\n(i === 0 ? '<span class=\"why\">' + esc(o.why) + \" \" + esc(o.time) + \".</span>\" : \"\") + \"</button></li>\";\n}).join(\"\") + \"</ul>\" +\n'<div class=\"foot\">' + (d.done && d.done.length ? '<span class=\"sm faint\">Already switched: ' + esc(d.done.join(\", \").toLowerCase()) + \"</span>\" : \"<span></span>\") +\n'<button type=\"button\" class=\"link\" data-do=\"tohabit\">' + (n ? \"Not a switch today\" : \"Look at a habit\") + \"</button></div>\" +\n(d.under_way && d.under_way.length ? '<div class=\"foot\"><span class=\"sm faint\">Under way: ' + esc(d.under_way.map(function (u) { return u.title; }).join(\", \")) + '</span><button type=\"button\" class=\"link\" data-do=\"underway\">Carry on with ' + (d.under_way.length > 1 ? \"these\" : \"this\") + \"</button></div>\" : \"\"));\nfilm.set(\"choose\", 3, 3.4);\ntell(\"the person is choosing what to switch.\");\n}\n/* The film of one switch. */\nvar route = null;\nfunction path(d, first) {\nroute = d.routes.filter(function (r) { return r.key === d.route; })[0] || d.routes[0];\nvar saved = first && host.ctx.viewState;\nstep = saved && saved.s === d.switch && saved.r === route.key ? Math.min(saved.i || 0, route.scenes.length + 1) : 0;\ndraw(true);\n}\nvar WHO = { you: \"You\", auto: \"Happens by itself\", claude: \"Claude does this\", them: \"Them\" };\nfunction last() { return route.scenes.length + 1; }\n/* What this one switch does to everything. */\nfunction whole(R) {\nvar f = R.footprint; if (!f) return \"\";\nvar t = function (kg) { return (kg / 1000).toLocaleString(\"en-GB\", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + \" t\"; };\nif (t(f.from_kg) === t(f.to_kg)) return \"\";\nreturn '<div class=\"whole\"><i aria-hidden=\"true\"><i style=\"--k:' + (f.to_kg / f.from_kg).toFixed(4) + '\"></i></i><p class=\"sm num\">Your whole footprint: ' + t(f.from_kg) + \" to \" + (R.up_to ? \"as low as \" : \"\") + \"<b>\" + t(f.to_kg) + \"</b> a year</p></div>\";\n}\nvar named = function (R) { return R.from + \" to \" + (R.start.kind ? R.to : R.to.charAt(0).toLowerCase() + R.to.slice(1)); };\nfunction draw(fresh) {\nvar d = now, R = route, N = R.scenes.length, mine = R.scenes.filter(function (s) { return s.who === \"you\"; }).length;\nvar shots = ['<div class=\"shot own\"><h1>' + esc(named(R)) + \"</h1><p>\" + esc(R.opening) + \"</p>\" +\n(d.routes.length > 1 ? '<div class=\"chips\" role=\"group\" aria-label=\"Which way?\">' + d.routes.map(function (r) { return '<button type=\"button\" class=\"chip\" data-do=\"route\" data-k=\"' + r.key + '\" aria-pressed=\"' + (r === R) + '\">' + esc(r.label) + \"</button>\"; }).join(\"\") + \"</div>\" + '<p class=\"sm dim\">' + esc(String(R.note).replace(/\\.$/, \"\")) + (R.partner_link ? \". This is a partner link: CO2 Counter may earn a commission, at no cost to you\" : \"\") + \".</p>\" : \"\") +\n(d.switch === \"energy\" ? '<button type=\"button\" class=\"link\" data-do=\"price\">See what it would cost</button>' : \"\") +\n'<p class=\"sm\"><b class=\"k\">' + (mine === 1 ? \"Only one of these \" + N + \" steps is yours.\" : mine <= N / 2 ? \"Only \" + mine + \" of these \" + N + \" steps are yours.\" : [\"\", \"\", \"Two\", \"Three\", \"Four\", \"Five\", \"Six\"][N] + \" small steps, one at a time.\") + \"</b></p></div>\"]\n.concat(R.scenes.map(function (s, i) {\nreturn '<div class=\"shot\"><p class=\"tag\"><span class=\"who ' + s.who + '\">' + WHO[s.who] + \"</span><span>\" + esc(s.time) + \"</span></p><h2>\" + esc(s.title) + \"</h2><p>\" + esc(s.text) + \"</p></div>\";\n}))\n.concat(['<div class=\"shot own\">' + (R.kg >= 5 ? '<p class=\"big num\"><small>' + (R.up_to ? \"up to \" : \"\") + \"</small><span data-kg>−\" + gb(R.kg) + \"</span> <small>kg CO₂e a year</small></p>\" : \"\") + whole(R) + \"<h2>\" + esc(R.ending) + '</h2><p class=\"k\">Good to know first</p><ul class=\"know\">' + R.good_to_know.map(function (g) { return \"<li>\" + esc(g) + \"</li>\"; }).join(\"\") + \"</ul>\" +\n(R.have_ready.length ? '<p class=\"sm dim\"><b class=\"k\">Have ready:</b> ' + esc(R.have_ready.map(function (x, i) { return i ? x.charAt(0).toLowerCase() + x.slice(1) : x; }).join(\"; \")) + \".</p>\" : \"\") + \"</div>\"]);\nif (fresh || !$(\".film-card\")) page(\"film\", '<div class=\"scene\"><canvas></canvas>' + expandBtn() + '</div><div class=\"card film-card\"><div class=\"stack\"></div><div class=\"bar\"></div></div>');\n$(\".stack\").innerHTML = shots.join(\"\");\nif (fresh) film.set(d.switch === \"commute\" && /train/i.test(R.to) ? \"rail\" : d.switch, R.scenes.length, step); else film.stops(R.scenes.length);\nshow(step, true);\n}\nfunction show(i, cut) {\nstep = i;\nvar L = last(), all = app.querySelectorAll(\".shot\"), R = route;\nfor (var j = 0; j < all.length; j++) { all[j].classList.toggle(\"on\", j === i); all[j].inert = j !== i; }\n$(\".stack\").classList.toggle(\"solo\", i === 0 || i === L);\nvar dots = \"\"; for (var k = 1; k <= L; k++) dots += '<i class=\"' + (k <= i ? \"on\" : \"\") + '\"></i>';\nvar bar = $(\".bar\"), had = bar.querySelector(\".dots\");\nvar acts = i === L\n? '<button type=\"button\" class=\"btn grow\" data-do=\"start\">' + esc(R.start.label) + '</button><button type=\"button\" class=\"btn alt\" data-do=\"later\">Not now</button>'\n: '<button type=\"button\" class=\"btn\" data-do=\"next\">' + (i === 0 ? \"Show me how\" : i === L - 1 ? \"And then?\" : \"Next\") + \"</button>\";\nbar.classList.toggle(\"last\", i === L);\nbar.innerHTML = (i ? '<button type=\"button\" class=\"icon\" data-do=\"back\" aria-label=\"Back\">' + icon(\"back\") + \"</button>\" : \"\") +\n(i === L ? '<div class=\"acts grow\">' + acts + \"</div>\" : '<div class=\"dots\" aria-hidden=\"true\">' + (had && !cut ? had.innerHTML : dots) + \"</div>\" +\n(still.matches ? \"\" : '<button type=\"button\" class=\"icon\" data-do=\"play\" aria-label=\"' + (playing ? \"Pause\" : \"Play it for me\") + '\">' + icon(playing ? \"pause\" : \"play\") + \"</button>\") + acts);\nif (had && !cut && i !== L) requestAnimationFrame(function () { var x = $(\".dots\"); if (x) x.innerHTML && [].forEach.call(x.children, function (el, n) { el.classList.toggle(\"on\", n < i); }); });\nfilm.go(i, cut);\nif (i === L && !cut) count();\nkeep({ s: now.switch, r: R.key, i: i });\nif (i === L) tell(\"the person has watched how switching their \" + now.switch + \" (\" + R.label + \") works and seen the good-to-know points. They haven't started it yet.\");\nsize();\n}\nfunction count() {\nvar el = $(\"[data-kg]\"); if (!el || still.matches) return;\nvar end = route.kg, pre = \"−\", t0 = performance.now() + 500;\nel.textContent = pre + \"0\";\n(function tick(t) {\nif (!el.isConnected) return;\nvar k = Math.min(1, Math.max(0, (t - t0) / 1300));\nel.textContent = pre + gb(end * (1 - Math.pow(1 - k, 4)));\nif (k < 1) requestAnimationFrame(tick);\n})(performance.now());\n}\nfunction autoplay() {\nclearTimeout(playing);\nif (step >= last()) { playing = 0; return; }\nvar words = (app.querySelectorAll(\".shot\")[step].textContent || \"\").split(/\\s+/).length;\nplaying = setTimeout(function () { show(step + 1); if (step < last()) autoplay(); else playing = 0; }, 1500 + words * 300);\n}\nfunction stopPlay() { if (playing) { clearTimeout(playing); playing = 0; var b = $('[data-do=\"play\"]'); if (b) { b.innerHTML = icon(\"play\"); b.setAttribute(\"aria-label\", \"Play it for me\"); } } }\n/* Afterwards: any more switches? */\nfunction after(note, link) {\nvar c = $(\".film-card\"); if (!c) return;\n[].forEach.call(app.querySelectorAll(\".err\"), function (e) { e.remove(); });\nc.innerHTML = '<div class=\"after\"><div class=\"note\">' + note + \"</div>\" +\n(link ? '<div class=\"acts\"><button type=\"button\" class=\"btn grow\" data-do=\"link\" data-url=\"' + esc(link.url) + '\">' + esc(link.label) + \"</button></div>\" : \"\") +\n'<h2 tabindex=\"-1\">Any more switches while you\\'re here?</h2><div class=\"acts\"><button type=\"button\" class=\"btn ' + (link ? \"alt\" : \"\") + '\" data-do=\"more\">Yes, show me</button><button type=\"button\" class=\"btn alt\" data-do=\"tohabit\">No, that\\'s it</button></div><p class=\"err\" role=\"alert\"></p></div>';\nfilm.cheer(); size();\nvar h = c.querySelector(\"h2\"); if (h) h.focus({ preventScroll: true });\n}\n/* What a green tariff would cost: standard first, then green. */\nvar SUPPLIERS = [\"British Gas\", \"EDF\", \"E.ON Next\", \"Octopus Energy\", \"OVO Energy\", \"ScottishPower\", \"Good Energy\", \"Ecotricity\", \"Another supplier\"];\nvar side = \"\", sideT = 0;\nfunction tariff(d) {\nclearTimeout(sideT); side = \"\";\nif (d.needs) {\nvar opts = function (list, on) { return '<option value=\"\">Choose…</option>' + list.map(function (x) { return \"<option\" + (x === on ? \" selected\" : \"\") + \">\" + esc(x) + \"</option>\"; }).join(\"\"); };\npage(\"choose\", '<div class=\"scene\"><canvas></canvas>' + expandBtn() + '</div><div class=\"ask\"><h1>What would a green tariff cost you?</h1><p class=\"sm dim\">Tell us who you\\'re with and roughly where.</p></div>' +\n'<div class=\"ask form\"><label for=\"sup\">Your supplier</label><select id=\"sup\">' + opts(d.suppliers, d.supplier) + \"</select>\" +\n(d.regions ? '<label for=\"reg\">Your region</label><select id=\"reg\">' + opts(d.regions, \"\") + \"</select>\" : '<label for=\"pc\">First half of your postcode</label><input id=\"pc\" maxlength=\"8\" autocomplete=\"off\" autocapitalize=\"characters\" spellcheck=\"false\" placeholder=\"M13\" value=\"' + esc(d.area || \"\") + '\">') +\n'<p class=\"err\" role=\"alert\">' + esc(d.message || \"\") + '</p><div class=\"acts\"><button type=\"button\" class=\"btn\" data-do=\"compare\">Compare prices</button></div><p class=\"sm faint\">Only used to find your energy region. Not saved.</p></div>');\nfilm.set(\"energy\", 1, 0); return;\n}\nvar cost = d.cost_gbp_per_year, co = d.electricity_kg_co2e_per_year;\nvar meter = function (id, label, a, b) { var m = Math.max(a, b, 1); return '<div class=\"meter ' + id + '\" style=\"--a:' + (a / m).toFixed(4) + \";--b:\" + (b / m).toFixed(4) + '\"><span class=\"sm dim\">' + label + '</span><b class=\"num\" data-m=\"' + id + '\" data-a=\"' + a + '\" data-b=\"' + b + '\">' + money(id, a) + \"</b><i></i></div>\"; };\npage(\"film tariff\", '<div class=\"scene\"><canvas></canvas>' + expandBtn() + '</div><div class=\"card\"><p class=\"sm dim\">' + esc((d.supplier_name === \"your supplier\" ? \"Your supplier\" : d.supplier_name) + \" · \" + d.region) + ' <button type=\"button\" class=\"link\" data-do=\"retariff\">Change</button></p>' +\n'<div class=\"seg\" role=\"group\" aria-label=\"Compare\"><button type=\"button\" data-do=\"side\" data-side=\"a\" aria-pressed=\"true\">' + (d.bill ? \"My deal\" : \"Standard\") + '</button><button type=\"button\" data-do=\"side\" data-side=\"b\" aria-pressed=\"false\">Green tariff</button></div>' +\n(cost ? meter(\"cost\", d.has_gas ? \"Gas and electricity, a year\" : \"Electricity, a year\", cost.standard, cost.green) : \"\") + meter(\"co2\", d.people > 1 ? \"Your share of electricity CO₂e\" : \"Electricity CO₂e, a year\", co.standard, co.green) +\n'<h2 tabindex=\"-1\">' + esc(d.headline) + \"</h2><p>\" + esc(d.detail) + \"</p>\" +\n(d.notes.length ? '<ul class=\"know\">' + d.notes.map(function (x) { return \"<li>\" + esc(x) + \"</li>\"; }).join(\"\") + \"</ul>\" : \"\") +\n(cost ? '<button type=\"button\" class=\"link\" data-do=\"bill\" aria-expanded=\"false\">' + (d.bill ? \"Change what I pay\" : \"On a fixed deal? Add what you pay\") + '</button><div class=\"form rates\" hidden><label for=\"pay\">' + (d.has_gas ? \"Gas and electricity\" : \"Electricity\") + ', £ a month</label><input id=\"pay\" type=\"number\" inputmode=\"decimal\" min=\"1\" max=\"3000\" step=\"any\" value=\"' + (d.pays_gbp_per_month || \"\") + '\"><div class=\"acts\"><button type=\"button\" class=\"btn alt\" data-do=\"rates\">Compare with this</button>' + (d.bill ? '<button type=\"button\" class=\"btn alt\" data-do=\"nofix\">I\\'m not on a fixed deal</button>' : \"\") + \"</div></div>\" : \"\") +\n'<p class=\"err\" role=\"alert\"></p><div class=\"acts\"><button type=\"button\" class=\"btn grow\" data-do=\"switchenergy\">Show me how to switch</button><button type=\"button\" class=\"btn alt\" data-do=\"priceno\">Not for me</button></div></div>');\nfilm.set(\"energy\", 1, 0);\nif (still.matches) turn(\"b\", true); else sideT = setTimeout(function () { turn(\"b\"); }, 1700);\ntell(\"the person is comparing a standard and a green energy tariff for \" + d.region + \". \" + d.headline + \".\");\n}\nfunction money(id, x) { return id === \"cost\" ? \"£\" + gb(x) : gb(x) + \" kg\"; }\nfunction turn(s, cut) {\nside = s; $(\".wrap\").classList.toggle(\"green\", s === \"b\");\n[].forEach.call(app.querySelectorAll(\".seg button\"), function (b) { b.setAttribute(\"aria-pressed\", b.dataset.side === s); });\nfilm.go(s === \"b\" ? 2 : 0, cut);\n[].forEach.call(app.querySelectorAll(\"[data-m]\"), function (el) {\nvar to = +el.dataset[s], from = +(el.dataset.at || el.dataset.a), t0 = performance.now(), id = el._r = (el._r || 0) + 1;\nvar put = function (x) { el.dataset.at = x; el.textContent = money(el.dataset.m, x); };\nif (cut || still.matches) return put(to);\n(function tick(t) { if (el._r !== id || !el.isConnected) return; var k = Math.min(1, Math.max(0, (t - t0) / 1500)); put(from + (to - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(tick); })(t0);\n});\n}\nfunction askPrice(b, extra) {\nvar v = function (id) { var e = document.getElementById(id); return e ? e.value.trim() : \"\"; };\nvar a = { supplier: v(\"sup\") || now.supplier || \"\" };\nif (now.needs) { if (v(\"reg\")) a.region = v(\"reg\"); else a.postcode_area = v(\"pc\"); } else a.region = now.region;\nfor (var k in extra || {}) a[k] = extra[k];\nload(\"compare_energy_tariff\", a, b, \"What would a green energy tariff cost me? I'm with \" + (a.supplier || \"another supplier\") + (a.postcode_area ? \", in \" + a.postcode_area : a.region ? \", in \" + a.region : \"\") + \".\");\n}\n/* A gentler follow-up: one habit. */\nfunction habits(d) {\npage(\"choose habit\", '<div class=\"scene\"><canvas></canvas>' + expandBtn() + '</div><div class=\"ask\"><h1>Is there a habit you\\'d like to change?</h1><p class=\"sm dim\">' + (d.habits.length ? \"Small ones that fit your answers. Pick one, not all of them.\" : \"Your habits will show here once you've opened Actions in CO2 Counter.\") + \"</p></div>\" +\n'<ul class=\"opts\">' + d.habits.map(function (h, i) {\nreturn '<li><button type=\"button\" class=\"opt\" data-do=\"habit\" data-i=\"' + i + '\" aria-pressed=\"false\"><span class=\"ic\">' + icon(ICON[h.area] ? h.area : \"tick\") + \"</span><span><b>\" + esc(h.name) + '</b><span class=\"to\">' + (h.ticked_today ? \"Done today\" : h.already_tracking ? \"On your list\" : esc(h.area)) + \"</span></span>\" +\n(h.kg_per_year_if_weekly >= 1 ? '<span class=\"kg num\">−' + gb(h.kg_per_year_if_weekly) + \" kg<small>a year, if weekly</small></span>\" : \"<span></span>\") + \"</button></li>\";\n}).join(\"\") + '</ul><div class=\"ask when\" hidden></div><div class=\"foot\"><span></span><button type=\"button\" class=\"link\" data-do=\"finish\">No thanks, I\\'m done</button></div>');\nfilm.set(\"habit\", 3, 1.4);\ntell(\"the person doesn't want another switch right now and is looking at habits.\");\n}\nfunction when(i) {\nhabit = now.habits[i]; habit.at = \"\";\n[].forEach.call(app.querySelectorAll(\".opt\"), function (b) { var on = +b.dataset.i === i; b.classList.toggle(\"on\", on); b.setAttribute(\"aria-pressed\", on); b.parentNode.classList.toggle(\"mine\", on); });\n$(\".wrap\").classList.add(\"picked\");\nvar w = $(\".when\"); w.hidden = false;\nw.innerHTML = \"<h2 tabindex=\\\"-1\\\">When will it fit best?</h2><p class=\\\"sm dim\\\">Tying it to something you already do makes it much easier to remember.</p>\" +\n'<div class=\"chips\" style=\"margin-top:10px\" role=\"group\" aria-label=\"When\">' + habit.when.map(function (x) { return '<button type=\"button\" class=\"chip\" data-do=\"at\" data-at=\"' + esc(x) + '\" aria-pressed=\"false\">' + esc(x) + \"</button>\"; }).join(\"\") + '</div><div class=\"plan\"></div>';\n$(\".habit .foot span\").innerHTML = '<button type=\"button\" class=\"link\" data-do=\"rechoose\">Pick a different one</button>';\nfilm.go(2.4); size(); w.querySelector(\"h2\").focus({ preventScroll: true });\n}\nfunction at(x) {\nhabit.at = x;\n[].forEach.call(app.querySelectorAll(\".when .chip\"), function (b) { b.setAttribute(\"aria-pressed\", b.dataset.at === x); });\n$(\".plan\").innerHTML = '<p style=\"margin:14px 0 12px\"><b>' + esc(x) + \":</b> \" + esc(habit.name.charAt(0).toLowerCase() + habit.name.slice(1)) + '.</p><div class=\"acts\">' +\n(habit.ticked_today ? \"\" : '<button type=\"button\" class=\"btn\" data-do=\"tick\">I\\'ve done it today</button>') + '<button type=\"button\" class=\"btn ' + (habit.ticked_today ? \"\" : \"alt\") + '\" data-do=\"plan\">That\\'s my plan</button></div><p class=\"err\" role=\"alert\"></p>';\nsize();\n}\n/* The end card. */\nfunction finish() {\nvar kg = made.reduce(function (t, m) { return t + m.kg; }, 0), hkg = habit && habit.at ? habit.kg_per_year_if_weekly : 0, any = made.length || (habit && habit.at);\npage(\"choose end\", '<div class=\"scene\"><canvas></canvas></div><div class=\"ask\"><h1>' + (made.length || (habit && habit.done) ? \"That's a good day's work.\" : any ? \"That's a plan.\" : \"No problem at all.\") + '</h1><p class=\"dim\">' + (any ? (kg >= 5 ? \"Finish \" + (made.length > 1 ? \"these\" : \"this\") + \" and it's \" + (made.some(function (m) { return m.up; }) ? \"up to \" : \"about \") + gb(kg) + \" kg of CO₂e a year.\" : hkg >= 5 ? \"Once a week, that's about \" + gb(hkg) + \" kg of CO₂e a year.\" : \"Small steps count.\") : \"Your switches will be here whenever you want them.\") + \"</p></div>\" +\n(any ? '<div class=\"ask\"><ul class=\"done\">' + made.map(function (m) { return \"<li><b>\" + esc(m.name) + \"</b><span class=\\\"num\\\">\" + (m.kg >= 5 ? \"−\" + gb(m.kg) + \" kg\" : \"Started\") + \"</span></li>\"; }).join(\"\") +\n(habit && habit.at ? \"<li><b>\" + esc(habit.name) + \"</b><span>\" + (habit.done ? \"Done today\" : esc(habit.at)) + \"</span></li>\" : \"\") + \"</ul></div>\" : \"\") +\n(function () {\nvar t = made.filter(function (m) { return m.tracked; }).length, c = made.filter(function (m) { return !m.tracked && !m.own; }).length;\nreturn t || c ? '<div class=\"ask\"><p class=\"sm dim\">' + (t ? \"I'm keeping track of \" + (t > 1 ? \"each switch\" : c ? \"the one with a provider\" : \"your switch\") + \". Ask me how it's going any time, or see it in Actions on CO2 Counter.\" : \"\") + (c ? (t ? \" \" : \"\") + \"The next bit is waiting in the chat.\" : \"\") + \"</p></div>\" : \"\";\n})() + '<div class=\"ask\"></div>');\nfilm.set(\"end\", 3, 3); film.cheer();\ntell(\"the person has finished.\" + (made.length ? \" Started: \" + made.map(function (m) { return m.name; }).join(\", \") + \".\" : \" They didn't start a switch.\") + (habit && habit.at ? \" Habit: \" + habit.name + \", \" + habit.at.toLowerCase() + (habit.done ? \" (ticked today)\" : \"\") + \".\" : \"\") + \" Wrap up in a sentence; don't ask again.\");\nfocusTitle(); size();\n}\nfunction load(name, args, btn, fallback) {\nif (busy) return; busy = true;\nif (btn) { btn.classList.add(\"busy\"); }\nvar go = host.caps.serverTools ? callTool(name, args).then(function (r) { busy = false; if (!r.structuredContent) throw new Error(\"empty\"); render(r.structuredContent); })\n: say(fallback).then(function () { busy = false; if (btn) btn.classList.remove(\"busy\"); });\ngo.catch(function () {\nbusy = false; if (btn) btn.classList.remove(\"busy\");\n// Couldn't load it here: ask Claude for it in the chat instead.\nsay(fallback).catch(function () { oops(); });\n});\n}\nfunction oops(t) {\nvar e = $(\".err\"); if (!e) { e = document.createElement(\"p\"); e.className = \"err\"; e.setAttribute(\"role\", \"alert\"); e.style.padding = \"0 12px 10px\"; $(\".wrap\").appendChild(e); }\ne.textContent = t || \"That didn't go through. Please try again, or ask in the chat.\"; size();\n}\nvar DO = {\nexpand: function () { ask(\"ui/request-display-mode\", { mode: \"fullscreen\" }).then(function (r) { if (r.mode) context({ displayMode: r.mode }); }).catch(function () {}); },\npick: function (b) { load(\"show_switch_path\", { switch: b.dataset.id }, b, \"I'd like to switch \" + { bank: \"my bank\", energy: \"my energy\", pension: \"my pension\", commute: \"how I get to work\", food: \"some of what I eat\", flights: \"my next flight to a train\" }[b.dataset.id] + \". Show me how it'll go.\"); },\nroute: function (b) { route = now.routes.filter(function (r) { return r.key === b.dataset.k; })[0] || route; draw(); var c = $('.chip[aria-pressed=\"true\"]'); if (c) c.focus({ preventScroll: true }); },\nnext: function () { stopPlay(); show(Math.min(last(), step + 1)); focusShot(); },\nback: function () { stopPlay(); show(Math.max(0, step - 1)); focusShot(); },\nplay: function (b) { if (playing) return stopPlay(); b.innerHTML = icon(\"pause\"); b.setAttribute(\"aria-label\", \"Pause\"); playing = 1; show(step + 1); autoplay(); },\nlater: function () { after(\"<p><b>No rush.</b></p><p class=\\\"sm\\\">It'll be here when you want it.</p>\"); tell(\"the person said not now to switching their \" + now.switch + \". Don't push it.\"); },\nstart: function (b) {\nif (busy) return; var R = route, S = R.start, name = S.kind ? \"Switch to \" + S.provider.replace(/^The /, \"\") : named(R);\nvar ok = function () { busy = false; if (!made.some(function (m) { return m.id === now.switch; })) made.push({ id: now.switch, name: name, kg: R.kg, up: R.up_to, tracked: !!S.kind }); after(\"<p><b>\" + (S.kind ? \"You've started.\" : \"Good choice.\") + \"</b></p><p class=\\\"sm\\\">\" + esc(S.after) + \"</p>\", S.link); if (S.kind) tell(\"the person has started a tracked switch to \" + S.provider + \". \" + S.after); };\nbusy = true; b.disabled = true; b.textContent = \"One moment…\";\nvar go = S.kind && host.caps.serverTools ? callTool(\"start_switch\", { kind: S.kind, provider: S.provider }) : say(S.message || \"Yes, start my switch to \" + S.provider + \".\");\ngo.then(ok).catch(function (e) {\nbusy = false;\n// Tracking isn't switched on for this site: they can still get going.\nif (e && /isn't set up yet/.test(e.message) && S.link) { made.push({ id: now.switch, name: name, kg: R.kg, up: R.up_to, own: true }); return after(\"<p><b>Over to you.</b></p><p class=\\\"sm\\\">I can't keep track of this one yet, but everything you need is on their site.</p>\", S.link); }\nb.disabled = false; b.textContent = S.label; oops(e && e.message && e.message.length > 12 && e.message.length < 200 && e.message !== \"timeout\" ? e.message : \"\"); });\n},\nlink: function (b) { openLink(b.dataset.url); },\nprice: function (b) { stopPlay(); load(\"compare_energy_tariff\", {}, b, \"What would a green energy tariff cost me?\"); },\ncompare: function (b) {\nvar s = document.getElementById(\"sup\"), o = document.getElementById(\"reg\") || document.getElementById(\"pc\");\nif (!s.value || !o.value.trim()) { var e = $(\".err\"); e.textContent = !s.value ? \"Choose your supplier first.\" : o.id === \"reg\" ? \"Choose your region first.\" : \"Add the first half of your postcode.\"; (s.value ? o : s).focus(); return size(); }\naskPrice(b);\n},\nretariff: function () { clearTimeout(sideT); render({ view: \"tariff\", needs: true, supplier: now.supplier, area: now.area, suppliers: SUPPLIERS }); },\nside: function (b) { clearTimeout(sideT); turn(b.dataset.side); },\nbill: function (b) { var f = $(\".rates\"); f.hidden = !f.hidden; b.setAttribute(\"aria-expanded\", !f.hidden); if (!f.hidden) document.getElementById(\"pay\").focus({ preventScroll: true }); size(); },\nrates: function (b) {\nvar x = +document.getElementById(\"pay\").value || 0;\nif (x < 1) { $(\".err\").textContent = \"Add what your home pays a month, in pounds.\"; return size(); }\naskPrice(b, { pays_gbp_per_month: x });\n},\nnofix: function (b) { askPrice(b, { pays_gbp_per_month: 0 }); },\nswitchenergy: function (b) { load(\"show_switch_path\", { switch: \"energy\" }, b, \"Show me how switching my energy would go.\"); },\npriceno: function (b) { tell(\"the person looked at the price of a green tariff and said it's not for them. Don't push it.\"); load(\"choose_switch\", {}, b, \"Not for me. What else could I switch?\"); },\nmore: function (b) { load(\"choose_switch\", {}, b, \"Yes, what else could I switch?\"); },\ntohabit: function (b) { load(\"choose_habit\", {}, b, \"No more switches for now. Is there a habit I could change?\"); },\nunderway: function (b) { b.disabled = true; say(\"Let's carry on with the switches I've already started. What's next?\").catch(function () { b.disabled = false; oops(); }); },\nhabit: function (b) { when(+b.dataset.i); },\nrechoose: function () { var o = $(\".opt.on\"); habit = null; $(\".wrap\").classList.remove(\"picked\"); $(\".when\").hidden = true; $(\".habit .foot span\").innerHTML = \"\"; if (o) { o.classList.remove(\"on\"); o.setAttribute(\"aria-pressed\", \"false\"); o.focus({ preventScroll: true }); } size(); },\nat: function (b) { at(b.dataset.at); },\ntick: function (b) { if (busy) return; busy = true; b.disabled = true; var f = function () { busy = false; habit.done = true; finish(); };\n(host.caps.serverTools ? callTool(\"log_daily_habit\", { habit: habit.key }) : say(\"I've done this habit today: \" + habit.name + \". Please tick it.\")).then(f).catch(function (e) { busy = false; b.disabled = false; oops(e && e.message && e.message.length < 160 && e.message !== \"timeout\" ? e.message : \"\"); }); },\nplan: function () { finish(); },\nfinish: function () { habit = null; finish(); }\n};\nfunction focusShot() { var h = $(\".shot.on h1, .shot.on h2\"); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } }\napp.addEventListener(\"click\", function (e) { var b = e.target.closest(\"[data-do]\"); if (b && !b.disabled && DO[b.dataset.do]) DO[b.dataset.do](b); });\ndocument.addEventListener(\"keydown\", function (e) {\nif (e.key === \"Enter\" && e.target.id === \"pc\") return DO.compare($('[data-do=\"compare\"]'));\nif (!now || now.view !== \"path\" || !$(\".bar\")) return;\nif (e.key === \"ArrowRight\" && step < last()) DO.next(); else if (e.key === \"ArrowLeft\" && step > 0) DO.back();\n});\n/* ---------- the scene ---------- */\n/* A path through a landscape. It starts under smoke; the land turns green\nbehind you as each step is done, and the sun comes up. Drawn by hand on a\ncanvas, asleep when nobody's looking. */\nvar film = (function () {\nvar cv, c, W = 0, H = 0, kind = \"choose\", n = 3, cam = 0, to = 0, from = 0, t0 = 0, dur = 0, raf = 0, seen = true, eye = null, cheerAt = -1e9, lastT = 0, T = 0;\nvar mix = function (a, b, k) { return a + (b - a) * k; }, cl = function (x) { return x < 0 ? 0 : x > 1 ? 1 : x; };\nvar hex = function (h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; };\nvar blend = function (a, b, k, al) { a = hex(a); b = hex(b); k = cl(k); return \"rgba(\" + Math.round(mix(a[0], b[0], k)) + \",\" + Math.round(mix(a[1], b[1], k)) + \",\" + Math.round(mix(a[2], b[2], k)) + \",\" + (al == null ? 1 : al) + \")\"; };\nvar rnd = function (i) { var x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };\nvar ease = function (k) { return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };\nvar spring = function (k) { k = cl(k); return k === 0 || k === 1 ? k : 1 - Math.pow(2, -9 * k) * Math.cos(k * 9); };\nvar L = { skyA: [\"#c9c2b2\", \"#cfe6ea\"], skyB: [\"#e2d3bb\", \"#fdf3d6\"], far: [\"#a9a898\", \"#a8c8a2\"], mid: [\"#948f7b\", \"#7fb07a\"], dry: \"#b9ab8b\", lush: \"#5f9a52\", dryD: \"#9c8f70\", lushD: \"#3f7a40\", path: \"#efe4cb\", lit: \"#fff6dc\", tree: [\"#4f8a4a\", \"#3d7440\", \"#6ba45a\"], trunk: \"#6b5238\", sun: \"#ffd98a\", smoke: \"#8b8678\", build: \"#7d786c\", buildD: \"#68645a\", good: \"#f4ead2\", goodD: \"#dccfb0\", roof: \"#2f5d3a\", win: \"#ffe6a6\", ink: \"#22382a\" };\nvar N = { skyA: [\"#1b2230\", \"#31566a\"], skyB: [\"#3a3742\", \"#e9a978\"], far: [\"#2a303a\", \"#33565a\"], mid: [\"#262b30\", \"#2b5346\"], dry: \"#3a3830\", lush: \"#2f6340\", dryD: \"#2e2c26\", lushD: \"#214a30\", path: \"#8d8468\", lit: \"#ffe9b0\", tree: [\"#2f6f45\", \"#275c3a\", \"#3f8552\"], trunk: \"#4a3b2c\", sun: \"#ffc67a\", smoke: \"#55555c\", build: \"#4a4a52\", buildD: \"#3c3c44\", good: \"#d9cba6\", goodD: \"#b7a985\", roof: \"#4f8a55\", win: \"#ffd98a\", ink: \"#17241a\" };\nfunction S() { return Math.min(620, Math.max(230, W * .62)); }\nfunction gy(x) { var s = S(); return H * .74 + Math.sin(x / s * 2.3 + .7) * H * .045 + Math.sin(x / s * 5.1) * H * .012; }\nfunction set(k, stops, at) { kind = k; n = stops; cam = from = to = at || 0; attach(); size(); poke(); }\nfunction attach() {\nvar el = $(\".scene canvas\"); if (el === cv) return;\nif (eye) eye.disconnect();\ncv = el; c = cv ? cv.getContext(\"2d\") : null; W = H = 0; seen = true; eye = null;\nif (cv && window.IntersectionObserver) { eye = new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; if (seen) poke(); }); eye.observe(cv); }\n}\nfunction size() {\nif (!cv || !cv.isConnected) return;\nvar r = cv.parentNode.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1), w = Math.round(r.width), h = Math.round(r.height);\nif (!w || !h || (w === W && h === H)) return;\nW = w; H = h; cv.width = w * d; cv.height = h * d; c.setTransform(d, 0, 0, d, 0, 0); frame(performance.now(), true);\n}\nfunction go(i, cut) { from = cam; to = i; t0 = performance.now(); dur = cut || still.matches ? 0 : 1100 + Math.min(1200, Math.abs(i - cam) * 500); if (!dur) { cam = to; } poke(); }\nfunction poke() { if (!raf && cv && cv.isConnected) raf = requestAnimationFrame(loop); }\nfunction loop(t) {\nraf = 0;\nif (!cv || !cv.isConnected || !seen || document.hidden) return;\nvar moving = dur && t - t0 < dur;\nif (dur) { cam = moving ? mix(from, to, ease((t - t0) / dur)) : to; if (!moving) dur = 0; }\n// Full speed on the move, a gentle 24 frames a second at rest.\nif (moving || t - lastT > 41 || t - cheerAt < 4000) { lastT = t; frame(t); }\nif (!still.matches || moving) raf = requestAnimationFrame(loop);\n}\nfunction hills(P, k, col, base, amp, seed) {\nc.fillStyle = col; c.beginPath(); c.moveTo(0, H);\nfor (var x = 0; x <= W + 12; x += 12) { var u = (x + cam * S() * k) / S(); c.lineTo(x, H * base + (Math.sin(u * 1.7 + seed) + .5 * Math.sin(u * 3.9 + seed * 2)) * H * amp); }\nc.lineTo(W, H); c.closePath(); c.fill();\n}\nfunction tree(P, x, y, h, i) {\nif (h < 1) return;\nvar sway = still.matches ? 0 : Math.sin(T / 1400 + i) * h * .02;\nc.fillStyle = P.trunk; c.fillRect(x - h * .035, y - h * .4, h * .07, h * .42);\nc.fillStyle = P.tree[i % 3];\nif (i % 4 === 1) { for (var j = 0; j < 3; j++) { var w = h * (.3 - j * .07), b = y - h * (.28 + j * .22); c.beginPath(); c.moveTo(x - w, b); c.lineTo(x + w, b); c.lineTo(x + sway * (j + 1) * .5, b - h * .34); c.closePath(); c.fill(); } }\nelse [[0, .72, .28, 1], [-.2, .54, .2, .6], [.2, .54, .2, .6]].forEach(function (b) { c.beginPath(); c.arc(x + h * b[0] + sway * b[3], y - h * b[1], h * b[2], 0, 7); c.fill(); });\n}\nfunction turbine(x, y, h, col, i) {\nc.strokeStyle = c.fillStyle = col; c.lineWidth = Math.max(1.5, h * .035); c.lineCap = \"round\";\nc.beginPath(); c.moveTo(x, y); c.lineTo(x, y - h); c.stroke();\nvar a = still.matches ? i : T / 1500 + i * 2;\nfor (var k = 0; k < 3; k++) { c.beginPath(); c.moveTo(x, y - h); c.lineTo(x + Math.cos(a + k * 2.094) * h * .48, y - h + Math.sin(a + k * 2.094) * h * .48); c.stroke(); }\nc.beginPath(); c.arc(x, y - h, h * .045, 0, 7); c.fill();\n}\nfunction smoke(P, x, y, s, amt) {\nif (amt <= 0) return;\nfor (var i = 0; i < 6; i++) { var k = ((still.matches ? .4 : T / 5200) + i / 6) % 1; c.fillStyle = blend(P.smoke, P.smoke, 0, (1 - k) * .42 * amt); c.beginPath(); c.arc(x + k * s * .9 + Math.sin(k * 6 + i) * s * .06, y - k * s * .95, s * (.09 + k * .2), 0, 7); c.fill(); }\n}\nfunction box(x, y, w, h, col) { c.fillStyle = col; c.fillRect(x, y - h, w, h); }\n/* Where they are now. */\nfunction before(P, x, y, s, p) {\nvar B = P.build, D = P.buildD, k;\nif (kind === \"energy\") {\nfor (k = 0; k < 2; k++) { var X = x - s * (.52 - k * .5), w = s * .2; c.fillStyle = k ? B : D; c.beginPath(); c.moveTo(X - w, y); c.quadraticCurveTo(X - w * .45, y - s * .5, X - w * .72, y - s * .86); c.lineTo(X + w * .72, y - s * .86); c.quadraticCurveTo(X + w * .45, y - s * .5, X + w, y); c.closePath(); c.fill(); smoke(P, X, y - s * .88, s * .8, 1 - p * .8); }\n} else if (kind === \"commute\" || kind === \"rail\") {\nbox(x - s * .5, y - s * .1, s * .7, s * .18, B); c.fillStyle = B; c.beginPath(); c.moveTo(x - s * .36, y - s * .27); c.lineTo(x - s * .26, y - s * .43); c.lineTo(x + s * .02, y - s * .43); c.lineTo(x + s * .13, y - s * .27); c.closePath(); c.fill();\nc.fillStyle = D; [-.33, .04].forEach(function (d) { c.beginPath(); c.arc(x + s * d, y - s * .08, s * .085, 0, 7); c.fill(); }); smoke(P, x - s * .52, y - s * .14, s * .5, 1 - p);\n} else if (kind === \"flights\") {\nbox(x - s * .6, y, s * .75, s * .26, B); box(x - s * .1, y, s * .12, s * .72, D); box(x - s * .18, y - s * .72, s * .28, s * .14, B); smoke(P, x - s * .4, y - s * .5, s * .5, 1 - p);\n} else if (kind === \"food\") {\n// A cattle shed, its silo and two of the herd.\nbox(x - s * .62, y, s * .16, s * .66, D); c.fillStyle = D; c.beginPath(); c.arc(x - s * .54, y - s * .66, s * .08, Math.PI, 0); c.fill();\nbox(x - s * .4, y, s * .5, s * .34, B); c.fillStyle = B; c.beginPath(); c.moveTo(x - s * .45, y - s * .33); c.lineTo(x - s * .34, y - s * .5); c.lineTo(x - s * .15, y - s * .6); c.lineTo(x + s * .04, y - s * .5); c.lineTo(x + s * .15, y - s * .33); c.closePath(); c.fill(); box(x - s * .24, y, s * .18, s * .22, D);\n[[.3, 1], [.62, .8]].forEach(function (q) { var X = x + s * q[0], z = s * q[1]; c.fillStyle = D; c.beginPath(); c.roundRect(X - z * .1, y - z * .19, z * .21, z * .11, z * .03); c.fill(); box(X - z * .08, y, z * .025, z * .1, D); box(X + z * .065, y, z * .025, z * .1, D); c.beginPath(); c.roundRect(X + z * .09, y - z * .21, z * .09, z * .07, z * .02); c.fill(); });\nsmoke(P, x - s * .1, y - s * .58, s * .55, .6 * (1 - p));\n} else if (kind === \"bank\") {\nbox(x - s * .62, y, s * .84, s * .09, D); for (k = 0; k < 5; k++) box(x - s * (.54 - k * .165), y - s * .09, s * .075, s * .38, B); box(x - s * .62, y - s * .47, s * .84, s * .08, D);\nc.fillStyle = B; c.beginPath(); c.moveTo(x - s * .66, y - s * .55); c.lineTo(x - s * .2, y - s * .8); c.lineTo(x + s * .26, y - s * .55); c.closePath(); c.fill(); smoke(P, x - s * .46, y - s * .72, s * .7, 1 - p * .8);\n} else {\n[[-.6, .46, .22], [-.36, .74, .2], [-.12, .56, .24]].forEach(function (b, i) { box(x + s * b[0], y, s * b[2], s * b[1], i % 2 ? B : D); }); box(x - s * .52, y - s * .46, s * .06, s * .22, D); smoke(P, x - s * .49, y - s * .7, s * .7, 1 - p * .8);\n}\n}\n/* Where they're going. */\nfunction arrived(P, x, y, s, p) {\nvar lit = cl(p * 3 - 2);\nif (kind === \"pension\") { tree(P, x, y, s * mix(.7, 1.35, lit), 0); box(x + s * .3, y - s * .12, s * .34, s * .05, P.trunk); box(x + s * .33, y, s * .03, s * .14, P.trunk); box(x + s * .58, y, s * .03, s * .14, P.trunk); return; }\nif (kind === \"flights\" || kind === \"rail\") {\nbox(x - s * .1, y, s * 1.1, s * .06, P.goodD); box(x + s * .66, y - s * .06, s * .3, s * .42, P.good); c.fillStyle = P.roof; c.beginPath(); c.moveTo(x + s * .58, y - s * .48); c.lineTo(x + s * .81, y - s * .68); c.lineTo(x + s * 1.04, y - s * .48); c.closePath(); c.fill();\nc.fillStyle = P.roof; c.beginPath(); c.roundRect(x - s * .34, y - s * .36, s * .84, s * .27, s * .07); c.fill(); for (var i = 0; i < 4; i++) box(x - s * (.24 - i * .18), y - s * .2, s * .12, s * .1, blend(P.goodD, P.win, lit)); return;\n}\nif (kind === \"energy\" || kind === \"habit\" || kind === \"end\" || kind === \"choose\") { turbine(x + s * .85, y, s * 1.35, P.good, 1); turbine(x + s * 1.25, y, s * 1.05, P.goodD, 2); }\nvar w = kind === \"bank\" ? s * .86 : s * .62, h = kind === \"bank\" ? s * .46 : s * .4;\nbox(x - w * .2, y, w, h, P.good); c.fillStyle = P.roof; c.beginPath(); c.moveTo(x - w * .28, y - h); c.lineTo(x + w * .3, y - h - s * .28); c.lineTo(x + w * .88, y - h); c.closePath(); c.fill();\nvar glow = blend(P.goodD, P.win, lit); box(x - w * .08, y - h * .38, w * .17, h * .36, glow); box(x + w * .52, y - h * .38, w * .17, h * .36, glow); box(x + w * .2, y, w * .2, h * .64, P.roof);\ntree(P, x - w * .45, y, s * .6 * mix(.4, 1, lit), 2);\nif (kind === \"commute\") { c.strokeStyle = P.ink; c.lineWidth = Math.max(1.5, s * .025); [0, .2].forEach(function (d) { c.beginPath(); c.arc(x + w + s * (.1 + d), y - s * .09, s * .08, 0, 7); c.stroke(); }); c.beginPath(); c.moveTo(x + w + s * .1, y - s * .09); c.lineTo(x + w + s * .17, y - s * .23); c.lineTo(x + w + s * .27, y - s * .23); c.lineTo(x + w + s * .3, y - s * .09); c.stroke(); }\nif (kind === \"food\") for (var g = 0; g < 5; g++) { c.fillStyle = P.tree[g % 3]; c.beginPath(); c.arc(x + w + s * (.05 + g * .13), y - s * .04, s * .06, Math.PI, 0); c.fill(); }\n}\nfunction frame(t, force) {\nif (!c || !W) return;\nT = t;\nvar P = root.dataset.theme === \"dark\" ? N : L, end = n + 1, p = kind === \"choose\" ? .55 : cl(cam / end), s = S(), a = W < 560 ? .4 : document.body.classList.contains(\"film\") && document.body.classList.contains(\"full\") ? .62 : .42, ox = cam * s - W * a, u = Math.min(H * .5, s * .62, 230);\nvar g = c.createLinearGradient(0, 0, 0, H * .8); g.addColorStop(0, blend(P.skyA[0], P.skyA[1], p)); g.addColorStop(1, blend(P.skyB[0], P.skyB[1], p)); c.fillStyle = g; c.fillRect(0, 0, W, H);\nif (P === N) for (var i = 0; i < 50; i++) { c.fillStyle = \"rgba(255,255,255,\" + (.55 * (1 - p) * rnd(i + 9)).toFixed(2) + \")\"; c.fillRect(rnd(i) * W, rnd(i + 60) * H * .5, 1.6, 1.6); }\nvar sx = W * mix(.86, .78, p), sy = H * mix(.7, .24, ease(p)), sr = u * .3, sg = c.createRadialGradient(sx, sy, 0, sx, sy, sr * 5.5);\nsg.addColorStop(0, blend(P.sun, P.sun, 0, .25 + .5 * p)); sg.addColorStop(1, blend(P.sun, P.sun, 0, 0)); c.fillStyle = sg; c.fillRect(0, 0, W, H);\nc.fillStyle = blend(P.sun, P.lit, p, .5 + .5 * p); c.beginPath(); c.arc(sx, sy, sr, 0, 7); c.fill();\nfor (i = 0; i < 4; i++) { var cx = ((rnd(i + 3) * 1.4 * W + (still.matches ? 0 : T * .006 * (1 + i * .3)) - cam * s * .08) % (W * 1.4) + W * 1.4) % (W * 1.4) - W * .2, cy = H * (.1 + rnd(i + 20) * .22), cr = u * (.1 + rnd(i + 5) * .08); c.fillStyle = blend(P.smoke, \"#ffffff\", p, P === N ? .16 : .3 + .3 * p); c.beginPath(); c.ellipse(cx, cy, cr * 2.4, cr * .62, 0, 0, 7); c.ellipse(cx + cr * .5, cy - cr * .4, cr * 1.2, cr * .7, 0, 0, 7); c.fill(); }\nhills(P, .14, blend(P.far[0], P.far[1], p), .56, .045, 1);\nif (kind === \"energy\" || kind === \"end\") for (i = 0; i < 5; i++) { var tx = i * s * .5 + s * .6 - cam * s * .3; if (tx > -40 && tx < W + 40) turbine(tx, H * .64, u * .5 * spring(cam - i * .5), blend(P.goodD, P.good, .5, .75), i); }\nhills(P, .34, blend(P.mid[0], P.mid[1], p), .66, .035, 3.2);\n// The ground: green behind the traveller, dry ahead.\nvar head = kind === \"choose\" ? W * 2 : cam * s - ox + s * 2.2 * ease(cl((cam - end + .7) / .7));\ng = c.createLinearGradient(head - s * .1, 0, head + s * .55, 0); g.addColorStop(0, P.lush); g.addColorStop(1, P.dry); c.fillStyle = g;\nc.beginPath(); c.moveTo(0, H); for (var x = 0; x <= W + 8; x += 8) c.lineTo(x, gy(x + ox)); c.lineTo(W, H); c.closePath(); c.fill();\ng = c.createLinearGradient(0, H * .78, 0, H); g.addColorStop(0, \"rgba(0,0,0,0)\"); g.addColorStop(1, P === N ? \"rgba(0,0,0,.35)\" : \"rgba(50,40,10,.16)\"); c.fillStyle = g; c.fillRect(0, H * .7, W, H * .3);\nvar green = function (wx) { return kind === \"choose\" ? 1 : cl((cam - wx / s + .45) / .5); };\n// Trees grow as you pass, more of them the further you get.\nvar A = Math.floor((ox - 60) / (s * .16)), Z = Math.ceil((ox + W + 60) / (s * .16));\nfor (i = A; i <= Z; i++) {\nvar wx = (i + rnd(i) * .7) * s * .16, f = wx / s, near = Math.abs(f - Math.round(f)) < .13;\nif (f < .42 || f > end - .4 && f < end + 1.1 || near && f < end || rnd(i + 7) > .35 + .5 * cl(f / end)) continue;\ntree(P, wx - ox, gy(wx) - H * .004, u * (.34 + rnd(i + 31) * .34) * spring(green(wx)), Math.abs(i));\n}\nif (kind !== \"choose\" && kind !== \"habit\" && kind !== \"end\") before(P, -s * .04 - ox, gy(0) + H * .01, u * .95, p);\narrived(P, end * s + s * .06 - ox, gy(end * s) + H * .01, u * .9, kind === \"choose\" ? 1 : p);\n// The path itself, winding towards you.\nvar py = function (X) { return gy(X) + H * .105 + Math.sin(X / s * 3.1416) * H * .035; }, wide = Math.max(9, H * .05), first = kind === \"choose\" ? -1e6 : -s * .1;\nc.lineCap = c.lineJoin = \"round\"; c.lineWidth = wide; c.strokeStyle = blend(P.dryD, P.dryD, 0, .55); line(first, (end + .1) * s, 3); c.strokeStyle = P.path; line(first, (end + .1) * s, 0);\nif (kind !== \"choose\") { c.lineWidth = wide * .34; c.strokeStyle = blend(P.lushD, P.lushD, 0, .9); if (cam > .02) line(0, cam * s, 0); }\nc.setLineDash([2, wide * .8]); c.lineWidth = wide * .16; c.strokeStyle = blend(P.dryD, P.dryD, 0, .8); line(kind === \"choose\" ? -1e6 : Math.max(0, cam * s), end * s, 0); c.setLineDash([]);\nfunction line(a0, b0, dy) { c.beginPath(); var st = Math.max(a0, ox - 40), en = Math.min(b0, ox + W + 40), X = st; if (en <= st) return; c.moveTo(X - ox, py(X) + dy); while (X < en) { X = Math.min(en, X + 10); c.lineTo(X - ox, py(X) + dy); } c.stroke(); }\n// Lanterns: one for each step, lit once you've been.\nif (kind !== \"choose\" && kind !== \"habit\" && kind !== \"end\" && n > 1) for (i = 1; i <= n; i++) {\nvar X = i * s - ox, y = py(i * s), on = spring((cam - i + .12) * 6), h = u * .42;\nif (X < -60 || X > W + 60) continue;\nc.strokeStyle = P === N ? \"#6f6a58\" : \"#7d6f52\"; c.lineWidth = Math.max(2, u * .018); c.beginPath(); c.moveTo(X + wide * 1.1, y - wide * .3); c.lineTo(X + wide * 1.1, y - h); c.stroke();\nif (on > 0) { var lg = c.createRadialGradient(X + wide * 1.1, y - h, 0, X + wide * 1.1, y - h, u * .42); lg.addColorStop(0, blend(P.sun, P.sun, 0, .75 * cl(on))); lg.addColorStop(1, blend(P.sun, P.sun, 0, 0)); c.fillStyle = lg; c.fillRect(X - u, y - h - u, u * 2.4, u * 2); }\nvar r = u * .1 * (1 + .12 * (on > 0 ? Math.max(0, 1 - on) : 0)); c.fillStyle = on > 0 ? P.lushD : P.path; c.beginPath(); c.arc(X + wide * 1.1, y - h, r, 0, 7); c.fill(); c.lineWidth = Math.max(1.5, u * .014); c.strokeStyle = on > 0 ? P.lit : P.dryD; c.stroke();\nc.fillStyle = on > 0 ? P.lit : P.dryD; c.font = \"600 \" + Math.round(r * 1.15) + \"px system-ui, sans-serif\"; c.textAlign = \"center\"; c.textBaseline = \"middle\";\nif (cam > i + .5) { c.strokeStyle = P.lit; c.lineWidth = r * .22; c.beginPath(); c.moveTo(X + wide * 1.1 - r * .42, y - h + r * .04); c.lineTo(X + wide * 1.1 - r * .1, y - h + r * .36); c.lineTo(X + wide * 1.1 + r * .46, y - h - r * .32); c.stroke(); } else c.fillText(String(i), X + wide * 1.1, y - h + r * .06);\n}\n// You.\nif (kind !== \"choose\" && kind !== \"end\") {\nvar mx = cam * s - ox, my = py(cam * s) - wide * .9 - (still.matches ? 0 : Math.abs(Math.sin(cam * 9)) * u * .06 + Math.sin(T / 900) * u * .012), R = Math.max(15, u * .125);\nvar yg = c.createRadialGradient(mx, my, 0, mx, my, R * 2.6); yg.addColorStop(0, blend(P.lit, P.lit, 0, .8)); yg.addColorStop(1, blend(P.lit, P.lit, 0, 0)); c.fillStyle = yg; c.beginPath(); c.arc(mx, my, R * 2.6, 0, 7); c.fill();\nc.fillStyle = P.lit; c.beginPath(); c.arc(mx, my, R, 0, 7); c.fill(); c.save(); c.translate(mx - R * .62, my - R * .62); c.scale(R * 1.24 / 24, R * 1.24 / 24); c.strokeStyle = \"#22382a\"; c.lineWidth = 2; c.stroke(new Path2D(ICON[kind === \"rail\" ? \"flights\" : kind] || ICON.pension)); c.restore();\n}\n// Birds once the air's clear, and leaves when you arrive.\nif (p > .55 && !still.matches) for (i = 0; i < 4; i++) { var bx = ((T * .02 * (1 + i * .12) + i * 90) % (W + 200)) - 100, by = H * (.16 + i * .045) + Math.sin(T / 700 + i) * 5, fl = Math.sin(T / 170 + i * 1.7) * 3.5; c.strokeStyle = blend(P.ink, P.ink, 0, .55 * cl((p - .55) * 4)); if (P === N) c.strokeStyle = \"rgba(255,240,210,.5)\"; c.lineWidth = 1.5; c.beginPath(); c.moveTo(bx - 7, by - fl); c.quadraticCurveTo(bx - 3, by - 3, bx, by); c.quadraticCurveTo(bx + 3, by - 3, bx + 7, by - fl); c.stroke(); }\nvar ck = (t - cheerAt) / 4000;\nif (ck >= 0 && ck < 1) for (i = 0; i < 46; i++) { var q = cl(ck * 1.25 - rnd(i) * .25); if (q <= 0 || q >= 1) continue; c.save(); c.translate(W * rnd(i + 40) + Math.sin(q * 7 + i) * 24, mix(-20, H + 20, q)); c.rotate(q * 8 + i); c.globalAlpha = 1 - q * .6; c.fillStyle = [P.tree[0], P.tree[2], P.sun, P.lit][i % 4]; c.beginPath(); c.ellipse(0, 0, 7, 3.2, 0, 0, 7); c.fill(); c.restore(); }\n}\ndocument.addEventListener(\"visibilitychange\", poke);\nreturn { set: set, stops: function (k) { n = k; poke(); }, go: go, size: size, poke: poke, stop: function () { cancelAnimationFrame(raf); raf = 0; }, cheer: function () { if (!still.matches) { cheerAt = performance.now(); poke(); } } };\n})();\n/* ---------- hello ---------- */\nif (matchMedia(\"(prefers-color-scheme: dark)\").matches) root.dataset.theme = \"dark\";\nvar hello = function () { post({ method: \"ui/notifications/initialized\", params: {} }); size(); };\nask(\"ui/initialize\", { appInfo: { name: \"co2-counter\", title: \"CO2 Counter\", version: \"2.0.0\" }, appCapabilities: { availableDisplayModes: [\"inline\", \"fullscreen\"] }, protocolVersion: \"2026-01-26\" }, 8000)\n.then(function (r) { host.caps = r.hostCapabilities || {}; context(r.hostContext); hello(); }, hello);\n})();\n</script>\n</body>\n</html>";
// </view>

if ((globalThis as any).Deno && (globalThis as any).Deno.serve) (globalThis as any).Deno.serve(handler);
export { habitSummary, TOOLS };
