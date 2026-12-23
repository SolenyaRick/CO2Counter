// Puts supabase/functions/mcp/view.html (the screens the connector draws in
// Claude) inside supabase/functions/mcp/index.ts, so there's still only one
// file to paste into Supabase. Run after changing view.html:
//   node scripts/build-mcp.cjs
// It also copies the energy prices from data.js: run it after changing those.
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const dir = path.join(__dirname, "..", "supabase", "functions", "mcp");
const html = fs.readFileSync(path.join(dir, "view.html"), "utf8")
  .replace(/<!--(?!\[)[\s\S]*?-->/g, "").replace(/^\s+/gm, "").replace(/\n{2,}/g, "\n").trim();
const id = crypto.createHash("sha256").update(html).digest("hex").slice(0, 10);
const file = path.join(dir, "index.ts"), src = fs.readFileSync(file, "utf8");
const block = "// <view>\nconst VIEW_ID = " + JSON.stringify(id) + ";\nconst VIEW = " + JSON.stringify(html).replace(/\u2028|\u2029/g, "") + ";\n// </view>";
// The energy prices and electricity factors come from the website's data.js,
// so there's one table to keep up to date.
const win = {}; require("vm").runInNewContext(fs.readFileSync(path.join(__dirname, "..", "data.js"), "utf8"), { window: win, console });
const D = win.ECO_DATA;
const prices = "// <prices>\nconst ENERGY_PRICES: any = " + JSON.stringify(D.ENERGY_PRICES) + ";\nconst KG_KWH = { standard: " + D.ELECTRICITY_FACTOR + ", green: " + D.GREEN_ELECTRICITY_FACTOR + " };\n// </prices>";
const priced = src.replace(/\/\/ <prices>[\s\S]*?\/\/ <\/prices>/, () => prices);
if (!/\/\/ <prices>/.test(src)) throw new Error("Couldn't find the // <prices> markers in index.ts");
const out = priced.replace(/\/\/ <view>[\s\S]*?\/\/ <\/view>/, () => block);
if (out === src && !src.includes(id)) throw new Error("Couldn't find the // <view> markers in index.ts");
fs.writeFileSync(file, out);
console.log("view " + id + ", " + Math.round(html.length / 1024) + " KB, index.ts " + Math.round(out.length / 1024) + " KB");
