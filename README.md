# 🍜 Twiggy + Genie

**What’s for dinner? Give Genie a budget and a craving.**

[Open Twiggy](https://twiggy-genie-rosy-three.vercel.app/) · [Quick start](#quick-start) · [Pages](#pages) · [API guide](#api-guide) · [Architecture](ARCHITECTURE.md)

> 💬 “Find me vegetarian biryani in Bengaluru under ₹350.”

- **Browse** restaurants and menus by city or ask Genie for suggestions.
- **Order together** with one invite link. Friends add dishes and the host checks out.
- **Review the total** before confirming, then follow the order status.

**Demo only.** Orders simulate checkout and delivery. No money changes hands.

## Try a group order

1. **Pick a dish.** Ask Genie for suggestions or browse a restaurant’s menu. Add your choice to the cart.
2. **Invite friends.** In Cart or Genie, select **Create invite link** and copy the link. Guests can see the cart and add dishes for up to two hours.
3. **Check the final total.** If someone adds a dish after you preview the order, review the updated cart before confirming.
4. **Track the order.** The host confirms checkout. Open Orders on the dashboard to follow its progress.

Use the hosted app to share across devices. A localhost invite works only on the device running Twiggy.

## Quick start

Use Git and Node.js 22.23.5. Local mode needs no API keys or npm install.

```sh
git clone https://github.com/nistha-coder/twiggy-genie.git
cd twiggy-genie
npm run dev
```

1. Open [localhost:3000](http://localhost:3000). SQLite starts automatically.
2. Sign up with a demo password and choose your city and diet.
3. Open Genie and try the request above.

Run `npm test` for tests or `npm run eval` for ordering scenarios.

For optional Supabase, Gemini or Groq support, copy [.env.example](.env.example) to `.env`, follow the [configuration guide](GUIDE.md) and restart the server.

### What runs where

| Component | How it works |
| --- | --- |
| [Web app](client/) | The browser handles menus, cart controls and the Genie chat panel. |
| [Backend](worker/) | The server checks preferences, calculates totals and validates checkout. |
| Storage | SQLite stores local data. Hosted deployments can use D1 or Supabase Postgres. |
| Genie | Genie can use Gemini or Groq and falls back to local rules when neither is available. |

To change the local port or database location, set `PORT` or `DB_PATH` in `.env` and restart with `npm run dev`. Keep API keys out of Git.

## Pages

| Page | Route | What you can do |
| --- | --- | --- |
| Home | `/` | Explore Twiggy and Genie |
| Sign up | `/signup` | Create an account and set preferences |
| Log in | `/login` | Return to your saved cart and orders |
| Dashboard | `/dashboard` | Search menus, chat, share a cart and track orders |
| Profile | `/dashboard#profile` | Edit your address, diet, allergens and budget |
| Log out | `/logout` | Confirm sign-out and end the session |

The dashboard and profile require sign-in. Opening either while signed out takes you to the login page.

## API guide

Start with [local API health](http://localhost:3000/api/health). For personal data and orders, use a signed-in session or a [test bearer token](GUIDE.md#test-token-required-contract).

| Action | Method | Endpoint |
| --- | --- | --- |
| Browse by city | GET | `/api/catalog?city=Bengaluru` |
| Create an account or sign in | POST | `/api/auth/signup`, `/api/auth/login` |
| Read your profile | GET | `/api/me` |
| Save preferences | POST | `/api/profile` |
| Search restaurants and read menus | GET | `/api/search`, `/api/menu` |
| Ask Genie | POST | `/api/chat` with `{"message":"Show me veg biryani"}` |
| Add a dish or start a group cart | POST | `/api/cart/add`, `/api/group` |
| Review the cart | GET | `/api/cart` |
| Preview and confirm checkout | POST | `/api/order/preview` → `/api/order/place` |
| View history or stream updates | GET | `/api/orders`, `/api/orders/events` |
| Cancel an order | POST | `/api/order/cancel` |

### Try the API locally

With the dev server running, open a second terminal and request the Bengaluru catalog. This public endpoint returns cities, restaurants, dishes and profile data without a token.

```sh
curl "http://localhost:3000/api/catalog?city=Bengaluru"
```

For checkout, send JSON with `Content-Type: application/json`.

- **Preview** returns a `confirmation_id` valid for five minutes. Request a new preview if the cart or profile changes.
- **Place** the order with that ID only after the user confirms. Orders above ₹2,000 require `confirm_high_value`. Orders above the saved budget require `confirm_over_budget`.

[Connect an MCP client](GUIDE.md#mcp-server) · [Explore the routes](worker/index.js) · [View evaluation results](eval-results.json)
