# CO2 Counter (Prototype 2)

A carbon-footprint survey and habit tracker. Answer six short sections
about your week and it estimates your yearly footprint, shows where it
comes from, and points you at your biggest opportunity to cut it.

Anyone can take the survey and see their yearly total compared with the
UK average, with no account. Everything else (the breakdown, tips, guides,
habits, check-ins and saving across devices) needs an account with a
£2/year membership (Stripe). The owner account (jack.s.brown@outlook.com)
is free. Answers given as a guest stay on the device and are uploaded to
the account when the person joins.

Prototype 2 was designed in Base44 and ported here as a plain static web
app (no build step), replacing Prototype 1 (the weekly CO2 Tracker). Prototype 1
is still in this repository's git history, and its Supabase tables are left
untouched.

## Pages

- **Survey** (`#/`): six steps: Weekly Meals (diet, or each day's main
  meal, eating out, food waste), Daily Commute (distance + mode per day),
  Flight Checklist (airport-to-airport flights with cabin class), Home &
  Water (electricity, gas, green tariff, water, household size), Pets and
  Banking & Pension (savings and bank, pension pot and provider). Answers save as you go.
  Finishing the survey records that month's total for the progress list.
- **Results** (`#/results`): free for everyone, guests included. Your
  yearly total, one like-for-like comparison with a typical UK resident
  (money left out, as there's no UK figure for it), where it comes from,
  and one next step. On a computer it adds what's in the number (shopping
  and the shared UK footprint aren't counted), a typical-UK bar per
  category, the 1.5°C target, your plan and the total in trees.
- **Explainers** (`#/explainer/<category>`): why the category matters,
  your potential saving, and numbered guidance cards. The Meals guidance
  adapts to your diet. The Flights cards open pop-ups with your flight
  tier, tree/phone/driving equivalents, and a flight-vs-train comparison.
  Committing to habits is shown as "Coming Soon", as in the Base44 version.
- **Actions** (`#/habits`): the 7 Acts as a to-do list, with your level
  shown as a plant that grows (Seed, Sprout, Sapling...). Everyday habits
  and the weekly race appear on a phone once you've done an act yourself.
  Finishing an act opens a full-screen celebration once; the first look
  after the survey is quiet. On a computer, your level, badges and daily
  habits sit in a side column.
- **Account** (`#/account`): sign out, membership status (with a link to
  Stripe to manage or cancel), a summary of saved data, and options to clear
  habits or everything.
- **How we calculate** (`#/how-we-calculate`): a free public page linked
  from results and the footer. It explains the sources and approach in
  plain English, but deliberately leaves out the exact factors and
  formulas (those live in `data.js`/`app.js`, which are still public to
  anyone who reads the code).
- **Sign-in and membership screens**: guests see the free results (total
  and UK-average comparison) with a "Create an account and join" prompt;
  the members-only pages ask guests to sign in and non-members to join.

## Where data lives

Survey answers are saved to Supabase (`survey_responses`, one JSON row per
user) and cached in the browser's localStorage (`ecoimpact_*` keys), so they
follow you between devices. Habits, streaks, goals and monthly snapshots stay on the
device, as they did in the Base44 version. So do the guess, the plan, the goal
for the year, the weekly step, Today's Five and the tracks. Existing Prototype 1 accounts
sign in unchanged; only their survey starts fresh.

## Files

- `index.html`: page shell, header and navigation.
- `data.js`: survey options, emission factors, airports, banks, and all
  explainer and habit text, copied exactly from the Base44 prototype.
  Results are shown per year (12× Base44's monthly figures); the energy and
  water questions still ask for monthly amounts, as bills show them.
- `app.js`: calculations, hash routing, rendering, and Supabase auth and sync.
- `footprint.js`: the footprint itself, a print in sand drawn with WebGL (see
  "The footprint, your plan and Today's Five").
- `style.css`: styles (neutral greys with an emerald accent, matching
  Base44).
- `vendor/supabase.js`: the Supabase client.
- `supabase/schema.sql`: database schema. The "EcoImpact (Prototype 2)"
  section at the end is what Prototype 2 needs.
- `supabase/functions/stripe-webhook/index.ts`: Edge Function that Stripe
  calls on payments, renewals and cancellations; it updates `memberships`.

## Running it

No build step. Serve the folder with any static file server, for example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000.

**One-time database step:** in Supabase, open **SQL Editor** and run the
"EcoImpact (Prototype 2)" section at the end of `supabase/schema.sql`
(the `survey_responses` and `memberships` parts). It's safe to re-run.

## UK average comparison

Results compare the person with a typical UK resident like for like: the
typical resident's answers (`UK_TYPICAL_SURVEY` in `data.js`, each input
sourced there: Ofgem, ONS, Consumer Council for Water, DfT National Travel
Survey, ONS Travel trends, UK Pet Food) are run through the same factors,
and both sides cover only food, commuting, flights, home energy, water and
pets. Shopping, services, coffee, alcohol and the like aren't counted
because the survey doesn't measure them, and banking and pensions are left
out of the comparison because there is no reliable UK per-person figure.
The typical diet comes from Defra's Family Food survey (average
purchases of each meat and fish per person per week); eating out once a
week and "some" food waste are assumptions.

## Friends

`#/friends` (members only) reuses Prototype 1's `friendships` table,
`profiles.display_name` and `find_user_by_email()`, so existing friendships
carry over. People add friends by email, accept or decline requests, and
see a leaderboard of yearly totals for themselves and accepted friends.
The app saves each member's yearly total in `survey_responses.total_yearly`,
and `friends_footprints()` returns only names and totals, never answers.
Run the "Friends (Prototype 2)" section of `supabase/schema.sql` once.

## Giving people free access

Add their email address to the `free_access` table in Supabase (Table
Editor → free_access → Insert row). `note` is for your own reference, and
`expires_at` is optional (leave empty for no end date). They get full
access as soon as they sign in with that email; delete the row to remove
it. Run the "Free access list" section of `supabase/schema.sql` once first.

## Privacy policy and terms

`#/privacy` and `#/terms`, linked from the footer and the sign-up and join
screens. Set `OPERATOR_NAME` and `CONTACT_EMAIL` near the top of `app.js`;
until then the pages show placeholders. This isn't legal advice, so have
them checked if you can.

## Inputs (changing the figures live)

Every figure the footprint is worked out with (107 of them: food, travel,
flights, energy, pets, each bank and pension provider, the shared and
assumed lines, the savings assumptions and the UK-average profile used for
the comparison) is listed in `INPUT_DEFS` in `data.js`, with its source.
Admins can change any of them on the Inputs page (`#/inputs`, linked from
the Account page): new figure, new source, Save. The change reaches every
visitor the next time they load the site, with no deploy.

- The built-in values stay in `data.js`; edits are stored in the `inputs`
  table and override them. Every edit is logged in `input_changes`, with
  Undo on the Inputs page and a public "Figure updates" list on How we
  calculate.
- A finished survey keeps the figures it was worked out with
  (`survey.factors`), so past totals and history never move. Results show
  a "New figures since your survey" note with a Quick update button; the
  next survey uses the latest figures.
- The app owner is always an admin; add others with the snippet at the end
  of the "Inputs" section of `supabase/schema.sql` (run that section once).
- Export CSV on the Inputs page downloads every figure with its source,
  for the emission factors spreadsheet.

## Analytics (owner)

`#/analytics` (admins only, linked from the Account page) shows:

- The average footprint across everyone's latest survey, with standard
  deviation, median and counts. Each survey is worked out with the
  figures it was taken with.
- The average and standard deviation for each area, as a bar chart with
  ±1 SD lines.
- Each partner link's click-throughs (once per person), affiliate uses
  (people who used the referral version, once a `ref` link is added), and
  survey switches: people who clicked the link and in a later survey made
  that change (renewable tariff, moving to that bank, fewer meat days,
  fewer car commute days, fewer flights), with everyone who made the
  change in brackets.

- **Where people stop**: how many people open each step of their first
  survey and finish it (last 30 days). One number per step per day.
- **Website errors**: grouped errors from the live site, with a Clear
  button. Messages are scrubbed of emails, postcodes, links and quoted
  text before they're sent.

Those two run only on co2counter.co.uk, not in the phone apps (so the store
privacy labels stay as they are) or locally. They need
`supabase/2026-12-site-health.sql`, run once.

Data comes from `owner_analytics()` in `supabase/schema.sql` ("Owner
analytics" section, run once). People appear only as a scrambled id.

## Real page addresses (SEO)

The app's own routes use `#/…`, which search engines treat as one page.
The public pages also live at real addresses so they can be found:
`/about/`, `/greener-switches/`, `/how-we-calculate/`, `/example/`,
`/privacy/` and `/terms/`. Each is a generated copy of `index.html` with
its own title, description, canonical URL and a pre-rendered snapshot of
the page; the app then starts on that page (`PAGE_PATHS` in `app.js`).
`sitemap.xml` lists them and `robots.txt` points to it.

Rebuild them after changing `index.html` (including the `?v=` asset
version) or a public page: `node scripts/build-pages.cjs` (needs
Playwright: `npm i --no-save playwright && npx playwright install chromium`).

## Groups, role and research consent

- **Groups** (Friends page): anyone can start a group (team, ward, class)
  and share its 6-character code or invite link (`#/friends?join=CODE`).
  Members see each other's display names and yearly totals, the group
  average and its change since members' first surveys, never answers.
  The creator can delete a group; it's removed when the last member leaves.
- **About you** (Account page, optional): what best describes your work,
  and consent to share answers for research (`profiles.role`,
  `profiles.research_opt_in`).
- **Analytics** shows anonymous averages, standard deviations and change
  by role and by group (rows with fewer than 3 people with results are
  hidden), and a CSV of opted-in people's answers and footprints with a
  scrambled id.

Run the "Groups, role and research consent" section of
`supabase/schema.sql` once. Until then the group sections stay hidden.

## Bank figures

The per-bank figures (`BANKS` in `data.js`, kg CO2e financed per £ held
per year) come from MotherTree's 2021 analysis of UK banks.

## Pension figures

The Banking & Pension step multiplies the pension pot by the provider's
default-fund carbon footprint (Scope 1+2 tonnes CO2e per £1m invested,
from each scheme's own TCFD climate report). The figures and their sources
are in `PENSION_PROVIDERS` in `data.js`. "Other / not sure" uses the
average of 20 major UK workplace schemes (Corporate Adviser, 2024). The
saving assumes a switch to a climate-focused fund like Nest's Ethical Fund
(21 t per £1m). Providers publish new reports every year, so refresh the
figures yearly. Not yet included, because no usable current figure could
be retrieved: Scottish Widows (its site blocks automated downloads),
Prudential/M&G (report link removed), Cushon and SEI (only 2023 data),
Mercer, LifeSight, Hargreaves Lansdown, Zurich, Atlas and PensionBee (no
default-fund figure published or found). The People's Pension figure is
worked out from its reported reduction, and NOW: Pensions' comes from its
announcement, because neither report could be downloaded.

## Payments (£2/year via Stripe)

How it fits together:

1. The membership screen sends people to a Stripe **Payment Link**, adding
   their Supabase user ID as `client_reference_id`.
2. Stripe calls the `stripe-webhook` Edge Function, which records the
   subscription in `memberships` (status and paid-until date).
3. `has_access()` in the database is true for the owner's email or an active,
   paid-up membership. The app checks it via `membership_status()`, and the
   `survey_responses` policy uses it, so the paywall holds on the server too.
4. Renewals, failed cards and cancellations arrive as
   `customer.subscription.*` events and update the same row.

The iOS app never shows a purchase button or link to Stripe (App Store rules
require Apple's own in-app purchase for that). People who haven't paid are
told to join on the website, then sign in on the app.

Setup (Stripe dashboard, then Supabase dashboard):

1. **Product:** Product catalogue → **Add product** → "EcoImpact
   membership", **Recurring**, **£2.00 GBP**, billing period **Yearly**.
2. **Payment Link:** on that product, **Create payment link**. Under
   **After payment**, choose "Don't show confirmation page" and redirect to
   `https://co2counter.co.uk/?checkout=success`. Copy the link
   (`https://buy.stripe.com/...`) into `STRIPE_PAYMENT_LINK` in `app.js`.
3. **Customer portal:** Settings → Billing → **Customer portal** → activate,
   allow cancelling, and copy the **login link** into `STRIPE_PORTAL_URL` in
   `app.js`.
4. **Edge Function:** Supabase → **Edge Functions** → **Deploy a new
   function** → **Via editor**, name it `stripe-webhook`, paste in
   `supabase/functions/stripe-webhook/index.ts` and deploy. Then open its
   settings and turn **Enforce JWT verification** off. (CLI alternative:
   `supabase functions deploy stripe-webhook --no-verify-jwt`.)
5. **Webhook:** Stripe → Developers → **Webhooks** → **Add endpoint**:
   `https://fbgfylfnbtxzbwgilktt.supabase.co/functions/v1/stripe-webhook`,
   with events `checkout.session.completed`,
   `customer.subscription.updated` and `customer.subscription.deleted`.
   Copy its **Signing secret** (`whsec_...`).
6. **Secrets:** Supabase → Edge Functions → **Secrets**: add
   `STRIPE_SECRET_KEY` (Stripe → Developers → API keys → Secret key) and
   `STRIPE_WEBHOOK_SECRET` (from step 5).

Do all of this in Stripe's **test mode** first and pay with card
`4242 4242 4242 4242`. Then repeat steps 1–3, 5 and 6 in live mode,
update the two links in `app.js`, and replace both secrets with their live
values.

## iOS app (Capacitor)

The `ios/` folder is a [Capacitor](https://capacitorjs.com) wrapper around
this exact web app — same `index.html`/`app.js`/`data.js`/`style.css`/
`vendor`/`icons`, unchanged, running inside a
native WKWebView shell, producing a real app you
can install on a device or submit to the App Store. No rewrite: fetch calls
to Supabase work the same way from inside the native app as they do in a
browser.

**This part needs a Mac with Xcode installed** (and, for real-device
installs or App Store submission, a free or paid Apple ID — the $99/yr
Apple Developer Program is only required for App Store distribution, not
for running on your own device via Xcode). None of the steps below can be
done from this environment.

On your Mac:

1. Clone the repo and run `npm install` (installs the Capacitor CLI/core/iOS
   packages - see `package.json`).
2. Run `npm run sync:ios`. This copies the real web files into `www/` (a
   build artifact, regenerated from scratch each run - see
   `scripts/sync-web.sh` - never edit `www/` directly, edit the real files
   at the repo root) and then into `ios/App/App/public`, which is what
   Xcode actually builds from.
3. Run `npm run open:ios`, or just open `ios/App/App.xcodeproj` directly in
   Xcode. (Capacitor 8's iOS platform uses Swift Package Manager, not
   CocoaPods - no `.xcworkspace` or `pod install` needed. Xcode will
   resolve the Capacitor Swift package automatically the first time it
   opens, which needs an internet connection.)
4. In Xcode, select the `App` target → **Signing & Capabilities** → pick
   your team under **Team** (add your Apple ID first via **Xcode → Settings
   → Accounts** if you haven't). Xcode will auto-generate a free
   development signing certificate.
5. Pick a simulator or a connected iPhone as the run destination and hit
   **Run** (▶). That's a working native build.

6. For the App Store: first create the app's record in [App Store
   Connect](https://appstoreconnect.apple.com) using the same bundle ID as
   `capacitor.config.json`'s `appId` (currently `com.solenyarick.co2tracker`
   — a placeholder; change it in `capacitor.config.json` and re-run `npm run
   sync:ios` before registering anything if you want a different one, since
   a registered bundle ID is effectively permanent). Then in Xcode:
   **Product → Archive**, and once it finishes, **Distribute App** from the
   Organizer window that opens, following Apple's App Store submission flow
   (screenshots, description, privacy details, etc. are filled in on App
   Store Connect's website, not in Xcode).

**Whenever you change the web app** (`index.html`/`app.js`/`style.css`/
`vendor`/`icons`), re-run `npm run sync:ios` before rebuilding in Xcode —
Xcode builds from the copied snapshot in `ios/App/App/public`, not live
from the repo root, so a plain Xcode rebuild without re-syncing first will
still show the old version.

**Dark mode** follows the phone or computer's setting. It's generated from
`style.css` by `python3 scripts/build-dark-css.py` (run it after changing
colours in `style.css`); hand-tuned dark rules sit under `DARK_TUNING` at the
end of `style.css`.

**After pulling changes that add a native plugin** (for example
`@capacitor/haptics`, which gives the iPhone app its light taps on
selections and badge unlocks), run `npm install` first, then
`npm run sync:ios`. On the website the haptics simply do nothing.

On an iPhone the app behaves like a native app: a title bar with Back on
inner screens, screens that slide in and out, tabs that keep their place,
pull-down-to-close sheets, and (in the app or from the Home Screen) swipe
in from the left edge to go back. The iPhone app is portrait only; iPad
keeps every orientation.

**Custom domain**: the site is served from **`co2counter.co.uk`** via
GitHub Pages (see the `CNAME` file). Sign-up and password-reset emails sent
from inside the iOS app link to that website, where they complete in the
browser. The remaining setup needs your domain registrar, GitHub's website
and Xcode:

1. **Buy `co2counter.co.uk`** at a registrar, if you haven't already.
2. **Point DNS at GitHub Pages**: since this is a subdomain-free root
   domain, use GitHub's recommended `ALIAS`/`ANAME` record if your
   registrar supports one, otherwise four **A** records to
   `185.199.108.153`, `185.199.109.153`, `185.199.110.153`,
   `185.199.111.153`.
3. In the repo's **Settings → Pages** on GitHub's website, confirm the
   custom domain shows as `co2counter.co.uk` (the `CNAME` file usually
   makes this automatic once DNS resolves) and enable **Enforce HTTPS**
   once that option becomes available.
4. Fill in `ios-universal-links/apple-app-site-association.template.json`
   - replace `TEAMID` with your Apple Developer Team ID (Xcode →
   Settings → Accounts, or developer.apple.com/account → Membership) -
   and host the resulting file at
   `https://co2counter.co.uk/.well-known/apple-app-site-association`
   (add it to this repo, since that's what's now serving the domain; no
   file extension, needs to be served as `application/json`, which
   GitHub Pages does automatically for a `.json`-free filename like
   this one as long as it doesn't misdetect the content type - verify
   this once it's live, e.g. `curl -I` and check the `Content-Type`
   header).
5. In Xcode: App target → Signing & Capabilities → **+ Capability** →
   **Associated Domains** → add `applinks:co2counter.co.uk`.
6. Add `https://co2counter.co.uk/` to Supabase's Authentication → URL
   Configuration → Site URL and Redirect URLs (see `supabase/README.md`).

Safe-area padding (`env(safe-area-inset-*)` in `style.css`)
and `apple-mobile-web-app-*` meta tags in `index.html` are already in place
so content clears the notch/Dynamic Island and home indicator, and so
"Add to Home Screen" from Safari (a separate, App-Store-free path to a
home-screen icon - see `manifest.json`) looks reasonable too.

## App notifications

Two kinds, both only in the app and both offered once (and switchable on the
Account page):

- **Sunday reminder.** Scheduled on the phone (`@capacitor/local-notifications`),
  every Sunday at 10am, naming the next big switch, until Acts 1 to 4 are all
  done. No server or setup needed.
- **Friends' activity (iOS).** Apple push (`@capacitor/push-notifications`),
  sent by the `push-notify` Edge Function when a friend finishes a survey,
  cheers you on, or accepts your request. Android needs Firebase first, so the
  app only offers this on iPhone for now.

One-off setup for friends' activity:

1. Run the push SQL (the `push_tokens` and `push_sent` tables at the end of
   `supabase/schema.sql`) in the Supabase SQL Editor.
2. Apple Developer → Certificates, IDs & Profiles → **Keys** → **+**, tick
   **Apple Push Notifications service (APNs)**, continue and download the `.p8`
   file (you can only download it once). Note the **Key ID**, and your **Team ID**
   (top right of the developer site).
3. Supabase → Edge Functions → Secrets: add `APNS_KEY_ID`, `APNS_TEAM_ID` and
   `APNS_PRIVATE_KEY` (paste the whole `.p8` file, including the BEGIN/END lines).
4. Deploy the function: Edge Functions → **Deploy a new function** → name it
   `push-notify` and paste `supabase/functions/push-notify/index.ts`, or
   `npx supabase functions deploy push-notify --project-ref fbgfylfnbtxzbwgilktt`.
5. The Push Notifications entitlement is already in the project
   (`ios/App/App/App.entitlements`). In Xcode, check App target → **Signing &
   Capabilities** shows **Push Notifications** (with automatic signing Xcode
   turns it on for the App ID). Then archive and upload as usual.
6. Test it: in the app, Account → **Send a test notification**. It sends a
   Sunday-style reminder from the phone and a real push from the server, and
   says which step failed if the push doesn't arrive.

Until the secrets are set the function quietly sends nothing, so the app keeps
working.

## Weekly "next Act" email (website)

People on the website can switch on a short weekly email naming their next
Act and what it would save (Account → Emails, or the one-time offer on My
Habits). The iPhone app has its own reminders, so it doesn't offer this.

- **Opt-in only.** Every email has an unsubscribe link (it asks to confirm on
  the website, so email link-checkers can't unsubscribe anyone) and a
  one-click unsubscribe header for Gmail and Apple Mail.
- **Which Act:** the app saves each person's next Act and its saving
  (`save_next_act`) whenever it changes. Anyone with only Acts waiting to be
  confirmed, or all seven done, is skipped that week.
- **Free-plan limits:** the `weekly-next-act` Edge Function runs once a day
  (pg_cron, 9.17am UTC) and sends at most 50 a day (`WEEKLY_DAILY_CAP`), so
  sign-up emails keep room in Resend's free 100 a day. Anyone over the cap
  gets theirs the next day; at 50 a day that covers about 350 people a week.
  Sign in with Apple's private relay addresses are skipped until
  co2counter.co.uk is registered with Apple's relay (then set
  `WEEKLY_APPLE_RELAY` to `1`).

One-off setup:

1. Deploy the function: Supabase → Edge Functions → **Deploy a new function**
   → name it `weekly-next-act` and paste
   `supabase/functions/weekly-next-act/index.ts`. Then open its **Details** and
   switch **Enforce JWT verification** off (the daily schedule and mail apps'
   one-click unsubscribe call it without a sign-in). Or:
   `npx supabase functions deploy weekly-next-act --no-verify-jwt --project-ref fbgfylfnbtxzbwgilktt`.
2. Run `supabase/2026-12-weekly-email.sql` in the SQL Editor. It adds the
   table and functions and schedules the daily run.
3. `RESEND_API_KEY` is already set for letters. Optional secrets:
   `WEEKLY_FROM` (default `CO2 Counter <hello@co2counter.co.uk>`),
   `WEEKLY_DAILY_CAP` (default 50).
4. Test it: on the website, Account → Emails → switch on **Weekly next Act**.
   The first email is sent straight away. The daily run shows under
   Integrations → Cron (`weekly-next-act`), and its replies under Edge
   Functions → `weekly-next-act` → Logs.

Until the SQL is run, the switch and the offer don't appear.

## AI connector (MCP, paid, website)

### The switch screens

`choose_switch` ("what would you like to switch right now?"), `show_switch_path`
(a step-by-step film of that switch) and `choose_habit` open an interactive
screen in assistants that support MCP Apps (Claude on web, desktop and mobile).
Elsewhere the assistant tells the same thing in words.

- The screen lives in `supabase/functions/mcp/view.html`. After changing it, run
  `node scripts/build-mcp.cjs`, which packs it into `index.ts` between the
  `// <view>` markers. Never edit that packed line by hand.
- The words and figures of each path are in `index.ts` (`bankRoutes`,
  `energyRoutes` and so on). Bank fees, deposit protection and Ofgem amounts were
  checked in December 2026: recheck them now and then.
- To release: paste `index.ts` into the `mcp` function in Supabase and deploy
  ("Enforce JWT verification" stays off), then refresh the connector's tools in
  Claude.

**It's a switching assistant first.** Each switch or request (a greener
bank, a new supplier or green tariff, a pension fund, a landlord or bill
payer, an MP) is a tracked case in `switch_cases`: `start_switch` opens one
with a plan, the email tools send requests for the person (always previewed,
sent only on a yes) and tie them to the case, `chase_switch` follows up an
overdue reply ("Re:" to the same address, up to three times),
`update_switch` records what's happened (done also records a bank or green
tariff in their answers), and `my_switches` lists them. `get_next_steps`
leads with switches under way (overdue replies, steps waiting on them), then
switches not started, then everything else. My Habits shows the switches
with Done and Close, and the weekly email lists them.

What it can't do: open a new bank account or sign someone up with a new
supplier. Those need the person (identity checks and payment). The case
gives their assistant the link, steps and what to have ready, so an
assistant that can use a browser (Claude in Chrome, ChatGPT's agent) can fill
in the form with them. Completing energy switches for people would need a
partnership with an auto-switching service.

Setup for switching: run `supabase/2026-12-switch-cases.sql` (after
`2026-12-ai-connector.sql`), redeploy `mcp`, and redeploy `weekly-next-act`
if it's deployed (so the weekly email lists switches).

A paid extra: people connect CO2 Counter to Claude, ChatGPT, Cursor or another
AI assistant through an MCP server (the `mcp` Edge Function). Its tools:

- **Read:** footprint, the 7 Acts and the next one, biggest moves, survey
  history, daily habits.
- **Big switches:** `get_switch_options` (bank, pension or energy: where
  they are, the greener options with links, how the switch works) and
  `record_switch` (saves the new bank, pension provider or green tariff in
  their answers once they've switched).
- **Writing to their MP:** `find_my_mp` (the MP and their constituency,
  council and ward from a postcode, for a letter about their area) and
  `write_to_mp` (previews the exact email, sends only when called again with
  `send: true`; one a week; completes Act 6). `ask_bill_payer_to_switch` does
  the same for whoever pays the energy bills (Act 2's confirm link).
- **Commute:** `plan_commute` compares ways to work from two postcodes:
  distance, CO₂ a day and a year, rough journey times and what's realistic.
- **Habits:** `log_daily_habit` ticks a habit for today.
- **What to do next:** `get_next_steps` gives the person's next actions in
  Act order, each as a ready-made yes-or-no question with what to do on a
  yes. The server's instructions tell the assistant to lead with these, one
  at a time, whenever a chat starts without a specific request.
- **Keeping answers current:** `update_answers` changes their commute (km
  and how they travel each day), food (a whole diet or each day), home
  energy, pets or money. Daily habit choices and flights stay in the app
  (habit choices are stored on each device).
- **Pension:** `email_pension_scheme` asks their scheme or HR to move them to
  the climate-focused fund (preview first, three a day).
- **Act 7 and the weekly email:** `get_invite` (their invite link and
  progress, for personal messages they send themselves) and
  `set_weekly_email`.

Ready-made prompts (in Claude's + menu under CO2 Counter): **Do my next
Act**, **Weekly check-in** and **Write to my MP**. The Account card also has
a **Start in Claude** button that opens Claude with a starter message.

Letters use the same sender, limits and copy-to-you as `send-letter`, so the
`mcp` function also needs `RESEND_API_KEY` (already set). Postcodes aren't
saved.

- **Paying:** its own Stripe subscription (a second Payment Link), kept apart
  from the £2 supporter one. The `stripe-webhook` function tells them apart by
  price (`STRIPE_CONNECTOR_PRICE`) and records it in `connector_access`.
  Sold on the website only: the iPhone app doesn't show it (App Store rules).
  The app's owner and admins can use it free, to test.
- **Connecting:** after paying, Account → AI connector → **Make my link**
  gives a private link (`.../functions/v1/mcp/<secret>`), shown once and
  stored only as a hash. Making a new link stops the old one; removing it
  also deletes the summary below.
- **The figures:** worked out in the app, so for people with a link the app
  saves a small summary (`ai_snapshots`) whenever Results or My Habits shows
  something new. The assistant sees them as of then.

One-off setup:

1. Run `supabase/2026-12-ai-connector.sql` in the SQL Editor.
2. Deploy the `mcp` function: Edge Functions → **Deploy a new function** →
   name it `mcp` and paste `supabase/functions/mcp/index.ts`, then switch
   **Enforce JWT verification** off in its Details (assistants connect with
   the link, not a Supabase sign-in). Or:
   `npx supabase functions deploy mcp --no-verify-jwt --project-ref fbgfylfnbtxzbwgilktt`.
3. Redeploy `stripe-webhook` with the updated
   `supabase/functions/stripe-webhook/index.ts` (it now routes connector
   payments separately).
4. Test it before selling it: as the owner, Account → AI connector → **Make
   my link**, and add the link to Claude (Settings → Connectors → Add custom
   connector).
5. To sell it: in Stripe, create a product with a **recurring** price (a
   subscription), then a Payment Link for it, with the confirmation page set
   to redirect to `https://co2counter.co.uk/?checkout=connector`. Add the price's
   ID (`price_...`) as the Edge Function secret `STRIPE_CONNECTOR_PRICE`, and
   put the Payment Link and the price to show into `CONNECTOR_PAYMENT_LINK`
   and `CONNECTOR_PRICE_TEXT` at the top of `app.js`. Until the link is set,
   only the owner and admins see the card.

## Sign in with Apple (iPhone app)

In the app, the account page has a **Continue with Apple** button above the
email form. Apple's own sheet opens (Face ID, no password), then Supabase signs
the person in with Apple's identity token (`AppleSignInPlugin.swift`, and
`appleSignIn()` in `app.js`). New people then pick a username as usual. The
line under the button covers the terms and privacy policy, so they aren't asked
again. If someone hides their email, their account gets Apple's relay address.

Apple requires that deleting an account also revokes Apple's token (App Store
rule 5.1.1(v)). Straight after signing in, the app sends Apple's one-time code
to the `apple-token` Edge Function, which swaps it for Apple's refresh token and
keeps it in `apple_tokens` (only the server can read it). Deleting the account
revokes it with Apple first. Until the secrets below are set, signing in still
works and the token step quietly does nothing.

One-off setup:

1. Run `supabase/2026-11-sign-in-with-apple.sql` in the Supabase SQL Editor
   (safe to run more than once).
2. Apple Developer → Certificates, IDs & Profiles → **Identifiers** → the app
   (`com.solenyarick.co2tracker`): tick **Sign in with Apple** and **App
   Groups**, then Save. (Xcode's automatic signing usually does this when you
   build. Check it's ticked.)
3. Apple Developer → **Keys** → **+**: name it "CO2 Counter Sign in with
   Apple" and tick **Sign in with Apple** → **Configure** → primary App ID
   `com.solenyarick.co2tracker` → Save → Continue → Register. Download the
   `.p8` file (you can only download it once) and note the **Key ID**.
4. Supabase → Authentication → Sign In / Providers → **Apple**: turn it on and
   put `com.solenyarick.co2tracker` in **Client IDs**. Leave the secret key
   empty (that's only for the website). Save.
5. Supabase → Edge Functions → Secrets: add `APPLE_TEAM_ID` (your Team ID, top
   right of the developer site), `APPLE_KEY_ID` and `APPLE_PRIVATE_KEY` (paste
   the whole `.p8` file, including the BEGIN/END lines).
6. Deploy the function: Edge Functions → **Deploy a new function** → name it
   `apple-token` and paste `supabase/functions/apple-token/index.ts`, or
   `npx supabase functions deploy apple-token --project-ref fbgfylfnbtxzbwgilktt`.
7. Emails to hidden addresses: Apple Developer → **Services** → **Sign in with
   Apple for Email Communication** → Configure: add the domain
   `co2counter.co.uk` and the address `letters@co2counter.co.uk`. Without this,
   Apple's relay drops the copy of a letter sent to someone who hid their email.
8. In Xcode, App target → **Signing & Capabilities**: check **Sign in with
   Apple** and **App Groups** (`group.com.solenyarick.co2tracker`) are listed.
   They come from `App/App.entitlements`. If the group shows red, click it to
   register it.

On the website the same button goes through Apple's own page and back
(`signInWithOAuth`). Apple's token comes back in the link, and the app hands
it to `apple-token` (as the website client) so deleting the account revokes it
there too. The Android app doesn't show the button. Setup for the website, on
top of the steps above:

1. Apple Developer → Identifiers → **+** → **Services IDs**:
   `com.solenyarick.co2tracker.web`. Tick **Sign in with Apple** →
   **Configure**: primary App ID `com.solenyarick.co2tracker`, domain
   `fbgfylfnbtxzbwgilktt.supabase.co`, return URL
   `https://fbgfylfnbtxzbwgilktt.supabase.co/auth/v1/callback`. Save.
2. Make the client secret from the same `.p8` key (Team ID, Key ID and the
   Services ID): an ES256 JWT that Apple lets last at most 6 months.
3. Supabase → Authentication → Sign In / Providers → **Apple**: **Client IDs**
   `com.solenyarick.co2tracker.web,com.solenyarick.co2tracker`, and the client
   secret in **Secret Key (for OAuth)**.
4. Edge Function secrets: `APPLE_WEB_CLIENT_ID` = `com.solenyarick.co2tracker.web`.

**Renew the secret key every 6 months.** When it expires, Apple sign-in on the
website stops (the app keeps working) until a new one is pasted into Supabase.
The one made on 21 November 2026 lasts until 22 May 2027. To turn the website
button off, set `APPLE_ON_WEB = false` in `app.js`.

## Home-screen widget (iPhone app)

The `CO2Widget` target (`ios/App/CO2Widget/`) puts the daily habits on the home
and lock screen, on iOS 16 and later:

- **Small:** your streak, today's ring (ticks out of 5) and what you've saved
  this week.
- **Medium:** the same, plus today's five habits with ticks.
- **Lock screen:** a streak gauge, and a line with streak, habits and kilos.

Tapping it opens My Habits (`co2counter://habits`). The app writes a small
summary to the shared App Group whenever a habit is ticked, a plan changes or
the app is opened (`WidgetBridgePlugin.swift`, `syncWidget()` in `app.js`). The
widget resets "today" at midnight and "this week" on Monday by itself, and a
streak stays alive until the end of the day after the last tick.

Setup in Xcode (once): select the **CO2Widget** target → **Signing &
Capabilities** → pick the same **Team** as the App target. With automatic
signing, Xcode registers the widget's App ID
(`com.solenyarick.co2tracker.CO2Widget`) and the App Group. Check **App
Groups** shows `group.com.solenyarick.co2tracker` ticked. Then build the
**App** scheme as usual: the widget is built and embedded with it. To add it
on a phone, long-press the home screen → **+** → CO2 Counter.

The widget's build and version numbers are kept the same as the app's, which
App Store Connect expects.

## Android app (Capacitor)

The `android/` folder is the same Capacitor wrapper for Android, made with
`npx cap add android`. Icons and splash screens use the Leaf Ledger icon on the
app's cream background. You need [Android Studio](https://developer.android.com/studio)
to build it:

1. `npm install`
2. `npm run open:android` (copies the web app into `www/`, syncs it into
   `android/`, and opens Android Studio).
3. Build → Generate Signed Bundle / APK → Android App Bundle. Create an upload
   key when asked and back it up: you need the same key for every update.
4. Upload the `.aab` in the Google Play Console.

As with iOS, re-run `npm run sync:android` after changing the web app.
In both apps the optional £2 support is hidden (store payment rules); the
website still offers it.

Store listings, screenshots, privacy answers and review notes: see
[`store/README.md`](store/README.md).

## Energy certificate, flight comparison and cleaner electricity times

- **Cleaner electricity times** (Actions): Britain's grid forecast, straight
  from NESO's free API. No key. An area (first half of a postcode) is kept
  on the device. It says so when waiting isn't worth it, hides itself if the
  forecast is down, and never changes a footprint.
- **Home energy certificate** (survey, Home step): a closed, optional link
  under the electricity and gas questions. Needs the `epc-lookup` Edge
  Function and its `EPC_API_TOKEN` secret (free, from "My account" on
  get-energy-performance-data.communities.gov.uk). England and Wales. The
  estimate is corrected for certificates overstating real use; the sums and
  sources are in the function. D and E corrections are our own midpoints.
- **Compare with Google's figure** (survey, Flights step): needs the
  `flight-check` Edge Function and its `TIM_API_KEY` secret (a Google Cloud
  key limited to the Travel Impact Model API). Shown beside our figure only.

Both functions are deployed with `--no-verify-jwt`, because people do the
survey before signing up. Until a secret is set, that feature stays hidden.


## Energy prices (update every three months)

"What would a green tariff cost you?" (Home energy, and Act 2 on Actions)
compares Ofgem's price cap with Good Energy's standard tariff by region, from
`ENERGY_PRICES` in `data.js`. The prices there run to its `to` date. After that
the card stops showing pounds, and shows only the CO₂e, until the table is
updated from Ofgem's regional rates and Good Energy's tariff information label.
Ofgem announces new caps about five weeks before each quarter starts.

The connector uses the same table (`compare_energy_tariff`). After updating
`data.js`, run `node scripts/build-mcp.cjs` and deploy `index.ts` again.

## Cheap and clean times

The electricity card on Actions matches a tariff's cheaper hours with NESO's
carbon forecast. The tariffs and their hours are `CHEAP_TARIFFS` in `data.js`
(checked December 2026; people can correct their own). Agile Octopus uses
Octopus's public half-hourly prices: if Octopus replaces that version of Agile,
change its product code there. Washing is only ever suggested between 7am and
10pm, on fire service advice.

## Home energy's four steps

Each step in Results > Home energy has one animation, one main number and one
thing to do next (`tariffCard`, `useLessSheet`, `insulateSheet`,
`heatPumpSheet` in `app.js`). Insulation costs and savings are `HOME_FIXES`, and
the heat pump's efficiency is `HEAT_PUMP`, in `data.js`, with their sources.
Recheck the insulation figures and the heat pump grant once a year.

Only answers change results. A tick or a habit that doesn't change an answer must
say so (`billNote`), with a way to update the answer that would.

## The footprint, your plan and Today's Five

**The footprint.** `footprint.js` draws five toes (meals, commute, flights, home
with water and pets, money) and a sole, with areas that follow the tonnes and a
ring on a toe for every half tonne. There is one live print for the whole site:
pages are redrawn from scratch, so `mountFootprint()` puts it back into the new
page's `[data-fp]` slot after each `render()`, and `fpView()` says what it shows
there. It forms in the survey (toe by toe, as each step is reached), sits beside
the total on Results, and shrinks inside today's outline on Actions. Without
WebGL the same shapes are drawn as SVG. Colours are the `--fp-*` tokens in
`style.css`. `build-pages.cjs` leaves it out of the snapshots.

Toes run from biggest to smallest, by today's figures, so the big toe is always
the biggest source. The survey is the exception: there they stay in step order,
so they don't swap places while someone answers, and they walk to their places
on Results. `order` (from `CO2_PRINT.bySize()`) sets it; a plan or a switch
never changes it.

**The pages behind Actions.** A category (`renderExplainer`), an act
(`renderActPage`), Greener switches, the green tariff page, the bill payer's
page and the level page on a phone share the parts of the Actions page:
`subHero()` for the top, with the print or a `sandCard()` beside the words,
`.a4-way` and `.a4-link` rows, and one honey card. `sandPic()` presses any SVG
shape into the same sand (a vote, a bolt, seven people walking, one toe with
today's outline round it).

**Sharing.** One sheet (`dhShareSheet()`) for the two things people can share,
for now: the footprint (`drawPrint()`, from Results) and the 7 Acts passport
(`drawPassport()`, from the badges). The footprint can go out on its own or with
the UK average as a second, shallow print in the same sand (`over` in
`picture()`, and `uUnder` in the shader). Money has no UK average, so that
picture's totals leave it out, and it says so. The daily habits picture, the
before and after and the Today's Five score are still in the code, switched off
in `SHARE_ALSO`. Inviting friends is separate: it sends the link.

**Guess first.** A skippable question before the survey, compared with the
answer on Results. Shown once, to people who haven't answered anything.

**Trying the acts.** The top of Actions starts from today's footprint. Tapping an
act still to do takes its saving off the print, the number and the bar
(`planNow()` works it out, `paintTry()` shows it without redrawing the page, so
the buttons stay put). "Try them all" switches them on one after another. Acts 6
and 7 don't change your own total, so they press a vote and seven small
footprints into the sand instead. What's tapped is kept in `co2_try_acts` on the
device; it only affects this panel and the note under the year's goal. The
order of the acts, the next step and Results always go by the biggest saving.

**One small step a week.** `WEEK_STEPS` in `app.js`: a new one each Monday,
matched to the survey answers (`on`).

**Today's Five.** `#/five`, and a section on Actions. Five questions a day, the
same for everyone (seeded by the date), each one a reason to do a good habit:
which is bigger, a year of the habit or something heavy (`FIVE_WHICH`); how long
or how far the habit would last on the same footprint (`FIVE_SPAN`); how many
times heavier the other way is (`FIVE_TIMES`); and which of two habits saves
more in a year (`FIVE_SAVE`). Each answer links to its act. Every figure comes
from `data.js` through `fiveItems()`, so a change on the Inputs page carries
through; a pair that a new figure turns round, or brings too close to call, is
left out by itself. To add one, add an item to `fiveItems()` and a pair to its
list.

**Tracks.** `TRACKS` in `app.js`: animals for the everyday things, beside the
badges for the acts.
