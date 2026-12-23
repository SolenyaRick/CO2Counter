// CO2 Counter: a home energy estimate from its energy certificate (EPC).
// Supabase Edge Function. An optional extra on the Home step of the survey.
//
// Uses the government's "Get energy performance of buildings data" API
// (England and Wales). Nothing is stored: not the postcode, address or
// certificate number.
//
// Secret: EPC_API_TOKEN, the bearer token from "My account" on
//   https://get-energy-performance-data.communities.gov.uk
// Until it's set, the app hides the lookup ({ enabled: false }).
// Deploy with --no-verify-jwt: people do the survey before they sign up.

const env = (k: string) => (globalThis as any).Deno.env.get(k);
const API = "https://api.get-energy-performance-data.communities.gov.uk/api";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

// A light brake on bulk use: 20 lookups per address per 10 minutes, kept in
// memory only.
const hits = new Map<string, { n: number; until: number }>();
function tooMany(req: Request) {
  const who = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const h = hits.get(who);
  if (!h || h.until < now) { hits.set(who, { n: 1, until: now + 600000 }); return false; }
  return ++h.n > 20;
}

const words = (d: any): string => (d && typeof d === "object" ? String(d.value || "") : String(d || ""));

// Certificates overstate real use, more so in worse bands. Metered homes
// used 8% less than modelled in band C and 48% less in F and G, with no
// clear gap in A and B (Few et al. 2023, doi 10.1016/j.enbuild.2023.113024).
// D and E are evenly spaced between those. Electrically heated homes used
// 31.4% less (EPC Accuracy Research Project, DESNZ).
const REAL_USE: Record<string, number> = { A: 1, B: 1, C: 0.92, D: 0.79, E: 0.65, F: 0.52, G: 0.52 };
const REAL_USE_ELECTRIC = 0.69;
const BOILER = 0.85; // typical gas boiler efficiency
const HEAT_PUMP = 2.8; // heat out per unit of electricity in

export function estimate(c: any) {
  const main = Array.isArray(c.main_heating) ? c.main_heating[0] : c.main_heating;
  const label = words(main && main.description);
  const r = c.renewable_heat_incentive || {};
  const n = r.rhi_new_dwelling || {};
  const space = Number(r.space_heating_existing_dwelling ?? n.space_heating);
  const water = Number(r.water_heating ?? n.water_heating);
  const heat = (space > 0 ? space : 0) + (water > 0 ? water : 0);
  const band = String(c.current_energy_efficiency_band || "").toUpperCase().slice(0, 1);
  // Welsh certificates: pwmp gwres, trydan, nwy prif gyflenwad.
  const heating = /heat pump|pwmp gwres/i.test(label) ? "heatpump"
    : /community|cymunedol/i.test(label) ? "other"
    : /mains gas|nwy prif/i.test(label) ? "gas"
    : /electric|trydan/i.test(label) ? "electric" : "other";
  const out = { heating, label, band, date: String(c.registration_date || c.inspection_date || "").slice(0, 10), gasKwhMonth: 0, heatElecKwhMonth: 0 };
  // Nothing to go on, or not a normal home.
  if (!(heat > 300) || heat > 80000 || heating === "other") return { ...out, usable: false };
  if (heating === "gas") out.gasKwhMonth = Math.round((heat / BOILER) * (REAL_USE[band] ?? 0.8) / 12 / 10) * 10;
  else out.heatElecKwhMonth = Math.round(((heat / (heating === "heatpump" ? HEAT_PUMP : 1)) * REAL_USE_ELECTRIC) / 12 / 10) * 10;
  return { ...out, usable: true };
}

// The newest certificate for each address.
export function homes(rows: any[]) {
  const seen = new Map<string, any>();
  for (const r of rows || []) {
    const address = [r.addressLine1, r.addressLine2].filter(Boolean).join(", ");
    if (!address || !r.certificateNumber) continue;
    const row = { id: String(r.certificateNumber), address, date: String(r.registrationDate || "").slice(0, 10) };
    // "2 Spring Road" and "2, Spring Road" are the same home.
    const key = address.toLowerCase().replace(/[^a-z0-9/]+/g, " ").trim();
    if (!seen.has(key) || seen.get(key).date < row.date) seen.set(key, row);
  }
  return [...seen.values()].sort((a, b) => a.address.localeCompare(b.address, "en", { numeric: true })).slice(0, 500);
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    const token = env("EPC_API_TOKEN");
    if (body.ping) return json({ enabled: !!token });
    if (!token) return json({ enabled: false, error: "The certificate lookup isn't switched on yet." }, 503);
    if (tooMany(req)) return json({ error: "That's a lot of lookups. Please try again in ten minutes." }, 429);
    const get = (path: string) => fetch(API + path, { headers: { Authorization: "Bearer " + token, Accept: "application/json" } });
    if (body.id) {
      if (!/^\d{4}-?\d{4}-?\d{4}-?\d{4}-?\d{4}$/.test(String(body.id))) return json({ error: "Please pick an address." }, 400);
      const res = await get("/certificate?certificate_number=" + encodeURIComponent(body.id));
      if (res.status === 404) return json({ error: "That certificate isn't available any more." }, 404);
      if (!res.ok) throw new Error("certificate " + res.status);
      return json({ ok: true, ...estimate((await res.json()).data || {}) });
    }
    const pc = String(body.postcode || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!/^[A-Z]{1,2}\d[A-Z\d]?\d[A-Z]{2}$/.test(pc)) return json({ error: "Please enter a full postcode, like M13 9PL." }, 400);
    const res = await get("/domestic/search?page_size=1000&postcode=" + encodeURIComponent(pc.slice(0, -3) + " " + pc.slice(-3)));
    if (!res.ok && res.status !== 404) throw new Error("search " + res.status);
    const list = res.status === 404 ? [] : homes((await res.json()).data);
    if (!list.length) return json({ error: "No certificates found there. They cover England and Wales, and not every home has one." }, 404);
    return json({ ok: true, homes: list });
  } catch (e) {
    console.error(e);
    return json({ error: "Couldn't look that up just now. Please use your bill or the typical figures instead." }, 500);
  }
}

if ((globalThis as any).Deno && (globalThis as any).Deno.serve) (globalThis as any).Deno.serve(handler);
