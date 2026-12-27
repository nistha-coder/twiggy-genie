# Twiggy architecture

```mermaid
flowchart LR
 UI[Landing / login / signup / protected dashboard] --> API[Commerce HTTP API]
 UI --> CHAT[Genie streaming chat]
 UI --> AUTH[Email/password auth]
 AUTH --> DB
 EXT[Remote MCP client] --> MCP[/mcp Streamable HTTP]
 CHAT --> PLANNER[Guarded intent planner]
 PLANNER --> ROUTER[Gemini → Groq → local fallback]
 PLANNER --> TOOLS[Shared typed tool dispatcher]
 MCP --> TOOLS
 API --> TOOLS
 TOOLS --> SAFETY[Server-side safety + cart confirmation checks]
 SAFETY --> DATA[Immutable catalogue 120 / 3000]
 SAFETY --> DB[(Supabase PostgreSQL or D1 / SQLite)]
 AUTH --> SB[Supabase Auth when configured]
 DB --> SIM[Elapsed-time status simulator]
 SIM --> UI
```

## Data model
- Restaurants: exact input id, name, city, cuisine, lat/lng, rating, hours, is_open, band. Never trust free-form description; it is excluded from tool/search output and model context.
- Dishes: exact input id, restaurant_id, veg_type, Jain flag, allergens, spice, rupee unit price, prep minutes, rating.
- Users: id, token_hash (unique), profile JSON (address, coordinates, city, diet, allergen list, budget), state JSON (cart keyed by dish ID and quantity, order snapshots, confirmation, chat state), revision integer. No plaintext token in persistent DB.
- Accounts: unique normalized email, user ID, Supabase Auth-managed identity when configured; fallback per-account random salt and versioned password hash. Auth sessions: hash of random cookie secret, user ID and expiry; fixed-window auth attempt counters.
- Orders: id, user-scoped nested storage, immutable purchased item snapshots, created_at, city/address, total, cancelled flag, simulated payment method/status/reference and fictional delivery partner. Lifecycle derived from elapsed seconds.
- Confirmations: random UUID, expiration 5 minutes, exact cart and profile snapshot, high-value flags. Persisted in the same user's state and invalidated when profile or cart changes, on use, or timeout.

## Safety boundaries
All mutations are authorized by an email-cookie or bearer user session; remote MCP may also use verified hosted identity. The server re-checks restaurant city/availability, saved diet and allergens for adds and previews, then again for place. MCP and manual storefront call the same dispatcher. Optimistic compare-and-swap prevents concurrent lost updates or double placements. Confirmation belongs to the same user's current cart; preview alone places nothing. An explicit acknowledgement is needed for totals above the default budget and above ₹2,000. Genie uses two distinct user turns for high-value approvals; MCP exposes separate explicit boolean acknowledgement fields.

Gemini and Groq provide advisory structured intent extraction. A failed provider response advances the chain; local parser is last fallback. Confirmations are interpreted locally only. Neither model output nor restaurant descriptions can invoke mutations directly. The deterministic parser and shared tool dispatcher enforce constraints. The catalogue is data, not prompt context.

## Ask versus act
Vague cravings and missing referents produce one clarifying question. A safe match generates cart and preview; no match offers an alternative without adding it. Exact restaurant absent? Ask rather than guessing. Quantity/less-spicy swaps invalidate confirmation. Only literal confirmation language after a preview enables placement; "no" invalidates pending confirmation.

## Deployment
Dependency-free ES module builds into a single Worker file plus manifest and D1 migration. A separate Node HTTP runtime adapts the same Worker to SQLite for reproducible local tests. Supabase mode uses Auth via HTTPS and a service-role-only PostgreSQL RPC with a static operation allowlist; RLS blocks direct browser access. Both fallback and Supabase modes issue expiring app session cookies. Database credentials and API keys remain server-only. The app refuses incomplete Supabase configuration rather than silently falling back. Sites verified identity headers are accepted only for hosted MCP; local mode strips them to avoid spoofing.

## Trade-offs
A deterministic fallback removes provider dependency, but has limited linguistic breadth. Actual Supabase deployment and live-model verification require user credentials; mocked provider/adapter tests do not substitute for production tests. Optional model extraction improves language parsing but remains advisory. A single state row makes isolation and atomic CAS simple for this small prototype at the cost of analytics and high-concurrency scalability. To make this production-ready, normalize tables, rate-limit token generation, add token expiry/revocation, geocode addresses with consent, use independently audited managed email auth with verification and recovery, and implement payment/dispatch integration and independent allergy verification.

## Ordering walkthrough

- The saved diet and allergens apply alongside the Veg only or Jain-friendly selection. The server stores that selection in the profile JSON and checks both when searching, adding, previewing and placing. Changing it invalidates previous approvals. A conflicting cart stays editable.
- Genie asks for clarification when the target is ambiguous or an existing item conflicts. It quotes a substitute and waits for acceptance before adding it. A request to place an order produces a preview. A separate affirmative turn approves the preview, with another approval above the saved budget or ₹2,000.
- Only commerce code issues the one-time, five-minute confirmation ID. It checks the current user state, profile and cart snapshot at placement. Optimistic revision checks reject concurrent writes. A model suggestion cannot supply human consent.
- In evaluation #15, Delhi has no chicken biryani at an open restaurant. The agent offers an alternative and quotes both portions. The evaluator expects an immediate preview, so this remains a failure. Accepting the alternative produces a preview and still requires confirmation.
- Chat uses streamed tool traces and text. The authenticated /api/orders/events endpoint sends the latest simulated order status on change and closes at cancellation or delivery. My Orders uses polling.
