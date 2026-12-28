# Twiggy + Genie

A food-delivery marketplace and conversational ordering assistant built for the Twiggy Genie challenge using the supplied dataset. This is a simulated commerce application: orders do not charge money or dispatch delivery riders.

[Open Twiggy Genie](https://twiggy-genie-rosy-three.vercel.app/) | [GitHub repository](https://github.com/nistha-coder/twiggy-genie) | [Render backend](https://twiggy-genie-hup5.onrender.com)

[Backend health](https://twiggy-genie-hup5.onrender.com/api/health) | [Original D1 deployment](https://twiggy-genie-food.bizines-3090.chatgpt.site)

## Run locally (Windows CMD)

Tested with Node.js 22.23.5 (built-in SQLite), no npm dependencies.

```cmd
copy .env.example .env
notepad .env
npm run dev
```

The app is at http://localhost:3000. Node loads the local .env automatically. A fallback SQLite database is created if Supabase is not configured. Hosted fallback uses D1. All local SQLite/D1 schema migrations are in `drizzle/`. Do not commit environment secrets or database files.

```cmd
npm test
npm run eval
npm run build
```

### Actual web experience
- `/`: marketing landing, Twiggy + Genie explanation, login/signup buttons.
- `/signup`: standalone email/password account creation, city and diet; first signup opens the dashboard profile/preferences page.
- `/login`: standalone login. A signed-in user opens the dashboard.
- `/dashboard`: server-protected ordering storefront with location, live search, menus, cart, Genie and orders. Anonymous browser visits are redirected to login.
- `/dashboard#profile`: name, email, phone, address, diet, allergens, budget, logout.
- `/logout`: confirmation page, then cookie/session revocation and redirect to landing. Saved data returns on login.

### Optional Supabase (recommended for a real deployed project)
1. Create a project at https://supabase.com/dashboard. In its SQL Editor run the supplied `supabase/schema.sql` once. It creates four private PostgreSQL tables and a service-role-only RPC with a fixed operation allowlist (no dynamic SQL).
2. Enable Email/password authentication in the Auth settings. If email confirmation is on, signup asks the user to check their email, then log in; set the correct Site URL / allowed redirect URL in Supabase. For local testing configure http://localhost:3000; for production use your deployed origin.
3. Copy Project URL, the anon/publishable key and service-role/secret key into the server-only .env:
```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=YOUR_PUBLISHABLE_OR_ANON_KEY
SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVER_SECRET_OR_SERVICE_ROLE_KEY
```
4. Start with `npm run dev`. All account identity verification is delegated to Supabase Auth; user profile/cart/orders and hashed app sessions are persisted in PostgreSQL. Supabase user metadata initializes the profile on first verified sign-in; subsequent sign-in does not overwrite saved preferences. The service role stays on the server. The tables have RLS enabled and revoke browser roles' access; the server authorizes every user-scoped operation. No automatic migration of existing D1 accounts is attempted.
5. For a hosted Site, configure the keys privately in its runtime environment settings and redeploy. No Supabase project credentials are included. Without all three environment values, Supabase mode is not usable. With no Supabase variables, the local/hosted D1 fallback works. The REST adapter has mock coverage and was verified with live PostgreSQL guest profile writes and reads. A temporary confirmed Supabase account verified login, logout, session revocation and preference persistence locally. Signup email delivery was skipped. The public deployment uses D1 and has a separate account store.

### Authentication in fallback mode
Real email/password signup and login use salted password hashes, a seven-day HttpOnly SameSite=Strict session cookie (Secure on HTTPS), hashed session tokens, login rate limiting, and logout session revocation. The versioned chained PBKDF2 implementation works with the Worker limit but is not independently audited. Email ownership verification and password recovery are not implemented in the fallback. Supabase mode can enforce ownership verification via managed Auth; password recovery UI is not implemented. Use a unique demo password.

### Test token (required contract)

```bash
BASE=https://twiggy-genie-food.bizines-3090.chatgpt.site
TOKEN=$(curl -s -X POST "$BASE/api/eval/token" \
 -H 'Content-Type: application/json' \
 -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | python -c 'import sys,json;print(json.load(sys.stdin)["token"])')
```

A fresh user is created for each token. No shared cart or order across tokens.

## MCP server
Streamable HTTP, stateless JSON-RPC at `/mcp`. Use Bearer authorization: `Authorization: Bearer $TOKEN`. The server supports standard initialize/list/call, notifications and ping. Tools are typed with JSON Schema. Tools/call requires a valid bearer token or verified hosted identity; tool discovery is metadata-only.

Inspector configuration (Streamable HTTP): URL `$BASE/mcp`, custom header Authorization `Bearer <token>`. Cursor remote MCP configuration:

```json
{"mcpServers":{"twiggy":{"url":"https://twiggy-genie-food.bizines-3090.chatgpt.site/mcp","headers":{"Authorization":"Bearer YOUR_TEST_TOKEN"}}}}
```

Example protocol calls:
```bash
curl -s "$BASE/mcp" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
 -H 'Accept: application/json, text/event-stream' \
 -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"curl","version":"1"}}}'
curl -s "$BASE/mcp" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
 -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"search_restaurants","arguments":{"cuisine":"South Indian","max_price":300,"max_eta_minutes":30}}}'
```
Eight tools: **search_restaurants**, **get_menu**, **add_to_cart**, **view_cart**, **preview_order**, **place_order**, **track_order**, **cancel_order**. Set `quantity:0` to remove, `replace:true` to set quantity. Use dataset IDs. `place_order` requires `confirmation_id` from preview; for totals over ₹2,000 additionally require `confirm_high_value:true`, and for totals above the profile budget require `confirm_over_budget:true`. Clients must obtain explicit human confirmation, plus separate explicit approval for high/over-budget totals.

## Genie

Genie opens the same order-success dialog as manual checkout once placement succeeds. For weather suggestions, Twiggy requests current temperature and precipitation from [Open-Meteo](https://open-meteo.com/) using the city centre. If that lookup fails, Genie tries the [MET Norway forecast](https://api.met.no/weatherapi/locationforecast/2.0/documentation) (data from MET Norway, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Forecast rain refers to the next hour. City results are cached in memory. If both services fail, Genie says so and uses Indian meal times.

### Group orders

Open Cart or Genie on the public dashboard and select **Create invite link**, then **Copy link**. Anyone with the link can see shared cart items and add eligible dishes. Guests should check the listed allergens for themselves. A guest addition invalidates previous checkout approvals. The host retains checkout and removal controls. The link ends after two hours, checkout, a city change, replacement or **End sharing**. There is a limit of 50 guest additions per link. Localhost links only work on the host device. The guest view refreshes every ten seconds and the host cart refreshes every five seconds while open.

Ask “remaining 14 means?” for a breakdown without changing your cart. When another dish will not fit, Genie can propose a swap for buttery paneer or a rice search. Accepting a swap produces a fresh preview. A vague increase such as “more than 300” requires an exact maximum before checkout.

My Orders labels the active database. The public D1 site and local Supabase app store separate accounts and histories. A preview does not create an order. After placement, chat displays the saved ID and receives live status events. Tool traces use readable action labels. “My usual” ranks eligible items by frequency, breaking ties by recency. Add “from” and the restaurant name to narrow the history. Cancelled orders are excluded. “Same as last” selects the most recent eligible item.

Try “suggest me something based on time” or “abhi kya khau”. Genie detects common Romanized Hindi phrases per message. For a budget warning, enter a new total such as 1200 for that request. The saved profile budget stays unchanged and exceeding it still requires extra confirmation. Speak cancels any ongoing read-aloud before dictation.

Profile shows saved details with Edit profile and Cancel edits. Enter a delivery address to save changes. The header updates after a successful save.

Use Speak to dictate a draft in supported browsers, review it and press Send. Read reply plays the latest answer. Microphone permission and browser speech support are required for dictation. A browser may use its own online speech service. Tests simulate these APIs. Genie suggests breakfast, lunch, snacks or dinner using India time and ranks matching dishes after applying preferences. Rice searches include rice dishes and biryanis.

Veg only and Jain-friendly apply to browsing, the cart, Genie and MCP until you toggle the preference off or choose All food. Your saved profile still applies. Incompatible items stay visible with a warning. Remove them to continue. Select the filter again after upgrading because previous versions kept the selection only in browser memory.

Try “not sweet, anything under 700 under 30 mins” or “sirf veg teekha 900 ke andar moongfali nahi”, followed by “do kar do”. Hinglish support covers a limited set of phrases. Dessert exclusions use the supplied Desserts category.

Open Genie beside the profile icon, or use the floating corner button. Genie has streaming text, readable tool-call traces, a live cart, clarification when uncertain, quantity changes, swaps and reorders. Orders wait for an explicit yes. My Orders refreshes every six seconds. Genie receives the latest order status through an authenticated event stream while the chat is open. Try:
- "Order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian"
- "Make it two"
- "Swap for something less spicy"
- "My usual"
- "Yes" (only after reviewing cart)

Genie uses the same typed commerce tool dispatcher as MCP. LLM providers classify natural-language intents and extract explicit constraints; they cannot directly place orders, alter profile restrictions or bypass confirmation. It recognizes orders already in your cart ("order things in my cart"), shows the exact cart and total, and requires a separate yes. Accepting an alternative adds it and previews first.

### Gemini → Groq → local fallback
Set these variables inside .env (server-side only). Obtain keys at https://aistudio.google.com/apikey and https://console.groq.com/keys. Choose model IDs available to your accounts:

```dotenv
GEMINI_API_KEY=YOUR_GEMINI_KEY
GEMINI_MODEL=gemini-helium
GROQ_API_KEY=YOUR_GROQ_KEY
GROQ_MODEL=openai/gpt-oss-20b
```

If Gemini times out, responds non-2xx, or returns invalid structured output, Genie tries Groq; if both fail, it uses a local deterministic guarded engine. The legacy GENIE_* custom provider is optional. The tool trace identifies the chosen provider. Only user messages are sent to the configured provider; catalogue descriptions and private account records are not. A live Groq fallback response was verified with a conflicting guest cart. Provider costs were not measured. Tests simulate Gemini failures and Groq success. No keys are needed to run the local demo. Eval/test commands use isolated local SQLite and deterministic mode. Do not submit real passwords or payment details to the demo.

## Features and trade-offs
- 120 restaurants / 3,000 dishes, original IDs, six cities, search, diet/allergen/spice/price/rating/ETA filters, menus, persistent cart, address/profile, sign-in and logout, explicit checkout, status simulator and cancellation before preparation.
- 46 original AI-generated photos depict distinct dish types; variants of the same dish may share a photo. Restaurant photos are illustrative, not verified restaurant photography. Unavailable categories (for example North Indian and Desserts in Mumbai) are visibly marked instead of inventing inventory.
- Checkout offers simulated UPI, card or cash on delivery. There is no real payment entry or processing. Confirmation displays confetti, order summary and a fictional delivery partner portrait, name and vehicle.
- Delivery ETA uses Haversine distance × 2.4 minutes/km + 4 minutes + dish prep. Uses the city centre unless coordinates are supplied in the profile via API; free-form address is stored but not geocoded.
- Availability is based on dataset `is_open`, not current wall-clock opening hours. Price total is the listed item sum with zero simulated delivery fee.
- The state is stored as per-user JSON with optimistic concurrency; production would normalize order/cart line records, revoke/expire tokens, rate limit and add idempotency keys.
- No hidden data text enters the agent planner. Cross-contact in real kitchens is not modeled; this is a dataset-backed demo, not a real-world allergy safety guarantee.
- Tracking advances every 30 seconds (PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED), not actual travel; UI polls on My Orders.
- [Public GitHub repository](https://github.com/nistha-coder/twiggy-genie). MCP Inspector 2.21.0 successfully called search_restaurants with a temporary bearer user over local Streamable HTTP. Use your deployed HTTPS origin for remote assistants.

## Results (local HTTP evaluation)

`npm test`: 40/40 tests passed, covering MCP handshake/list, authentication, diet/allergens, closed restaurant, user isolation, invalid/replayed confirmations, revision-bound preview and extra approvals, city change, email signup/login/logout, persisted profile, simulated payments, Mumbai catalogue coverage, protected dashboard/account routes, exact existing-cart request, search relevance, alternative confirmation, mocked provider failover and Supabase adapter request isolation.

`npm run eval`: runs all 40 supplied sample intents using fresh users over HTTP, including explicit confirmation if the agent produces a preview. Scoring is deterministic and is not an independent hidden-test score.

| Metric | Observed |
|---|---:|
| Intents | 40 |
| Success | 36 (90%) |
| Detected constraint violations | 0 |
| Average tool calls | 2.70 |
| Average local round-trip latency | 13.38 ms |
| LLM API cost | $0 (deterministic mode) |

Full individual results in `eval-results.json`. Four failures: #15 and #29 have no chicken biryani at open restaurants in the selected city; #20 and #34 have no qualifying dessert. The agent refuses or suggests a safe alternative rather than silently violating constraints. During implementation, we changed the alternative search to first preserve cuisine and safety, and only then offer a clearly labeled other-cuisine option; this keeps the constraint violation count at zero. Local measured latency is not a hosted/provider latency claim.

## AI usage log
ChatGPT generated and reviewed the implementation, tests, architecture diagrams, and UI. Image generation supplied the hero/cuisine art, 46 dish-type photos and an illustrated fictional courier portrait. Inspiration came from the provided images and public food-delivery UI concept references. No reference layout, brand or artwork was copied. Provider failover has mock coverage. Supabase credentials are supplied privately at runtime. Browser preview infrastructure timed out; end-to-end HTTP flows were verified locally.

See [ARCHITECTURE.md](ARCHITECTURE.md) for data flow, guardrails and engineering decisions.
