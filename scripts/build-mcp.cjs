// Puts supabase/functions/mcp/view.html (the screens the connector draws in
// Claude) inside supabase/functions/mcp/index.ts, so there's still only one
// file to paste into Supabase. Run after changing view.html:
//   node scripts/build-mcp.cjs
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const dir = path.join(__dirname, "..", "supabase", "functions", "mcp");
const html = fs.readFileSync(path.join(dir, "view.html"), "utf8")
  .replace(/<!--(?!\[)[\s\S]*?-->/g, "").replace(/^\s+/gm, "").replace(/\n{2,}/g, "\n").trim();
const id = crypto.createHash("sha256").update(html).digest("hex").slice(0, 10);
const file = path.join(dir, "index.ts"), src = fs.readFileSync(file, "utf8");
const block = "// <view>\nconst VIEW_ID = " + JSON.stringify(id) + ";\nconst VIEW = " + JSON.stringify(html).replace(/\u2028|\u2029/g, "") + ";\n// </view>";
const out = src.replace(/\/\/ <view>[\s\S]*?\/\/ <\/view>/, () => block);
if (out === src && !src.includes(id)) throw new Error("Couldn't find the // <view> markers in index.ts");
fs.writeFileSync(file, out);
console.log("view " + id + ", " + Math.round(html.length / 1024) + " KB, index.ts " + Math.round(out.length / 1024) + " KB");
