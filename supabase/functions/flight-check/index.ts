// CO2 Counter: Google's emissions estimate for a flight route, to compare
// with ours. Supabase Edge Function. Never changes anyone's footprint.
//
// Uses the Travel Impact Model API's typical flight emissions (free). Only
// two airport codes are sent. Google's figures are CC BY-SA 4.0, include
// fuel production and leave out contrail warming, which ours counts.
//
// Secret: TIM_API_KEY, a Google Cloud API key limited to the "Travel Impact
//   Model API". Until it's set, the app hides the button ({ enabled: false }).
// Deploy with --no-verify-jwt: people do the survey before they sign up.

const env = (k: string) => (globalThis as any).Deno.env.get(k);
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const DAY = 86400000;
const cache = new Map<string, { at: number; out: any }>();

// Kilograms for one person, there and back, by cabin. Null where Google has
// no figure for either direction.
export function bothWays(res: any, from: string, to: string) {
  const list = (res && res.typicalFlightEmissions) || [];
  const find = (o: string, d: string) => (list.find((x: any) => x.market && x.market.origin === o && x.market.destination === d) || {}).emissionsGramsPerPax || {};
  const there = find(from, to), back = find(to, from);
  const out: Record<string, { there: number; back: number } | null> = {};
  for (const [cabin, key] of [["economy", "economy"], ["premium", "premiumEconomy"], ["business", "business"], ["first", "first"]]) {
    const a = Number(there[key]), b = Number(back[key]);
    out[cabin] = a > 0 || b > 0 ? { there: Math.round((a > 0 ? a : b) / 1000), back: Math.round((b > 0 ? b : a) / 1000) } : null;
  }
  return out;
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const key = env("TIM_API_KEY");
    if (body.ping) return json({ enabled: !!key });
    if (!key) return json({ enabled: false, error: "The flight comparison isn't switched on yet." }, 503);
    const from = String(body.from || "").toUpperCase(), to = String(body.to || "").toUpperCase();
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to) || from === to) return json({ error: "Please pick two airports." }, 400);
    const route = from + to, had = cache.get(route);
    if (had && Date.now() - had.at < 7 * DAY) return json(had.out);
    const res = await fetch("https://travelimpactmodel.googleapis.com/v1/flights:computeTypicalFlightEmissions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Goog-Api-Key": key },
      body: JSON.stringify({ markets: [{ origin: from, destination: to }, { origin: to, destination: from }] }),
    });
    if (!res.ok) throw new Error("tim " + res.status);
    const out = { ok: true, cabins: bothWays(await res.json(), from, to) };
    if (cache.size > 2000) cache.clear();
    cache.set(route, { at: Date.now(), out });
    return json(out);
  } catch (e) {
    console.error(e);
    return json({ error: "Couldn't get Google's figure just now." }, 500);
  }
}

if ((globalThis as any).Deno && (globalThis as any).Deno.serve) (globalThis as any).Deno.serve(handler);
