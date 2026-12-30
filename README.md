# 🍜 Twiggy + Genie

**What’s for dinner? Give Genie a budget and a craving.**

[Open Twiggy](https://twiggy-genie-rosy-three.vercel.app/) · [Quick start](#quick-start) · [Pages](#pages) · [API guide](#api-guide) · [Architecture](ARCHITECTURE.md)

> 💬 “Find me vegetarian biryani in Bengaluru under ₹350.”

- **Browse** restaurants and menus by city or ask Genie for suggestions.
- **Order together** with one invite link. Friends add dishes and the host checks out.
- **Review the total** before confirming, then follow the order status.

**Demo only.** Orders simulate checkout and delivery. No money changes hands.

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

## Pages

| Page | Route | What you can do |
| --- | --- | --- |
| Home | `/` | Explore Twiggy and Genie |
| Sign up | `/signup` | Create an account and set preferences |
| Log in | `/login` | Return to your saved cart and orders |
| Dashboard | `/dashboard` | Search menus, chat, share a cart and track orders |
| Profile | `/dashboard#profile` | Edit your address, diet, allergens and budget |
| Log out | `/logout` | Confirm sign-out and end the session |

## API guide

Start with [local API health](http://localhost:3000/api/health). For personal data and orders, use a signed-in session or a [test bearer token](GUIDE.md#test-token-required-contract).

| Action | Method | Endpoint |
| --- | --- | --- |
| Browse by city | GET | `/api/catalog?city=Bengaluru` |
| Create an account or sign in | POST | `/api/auth/signup`, `/api/auth/login` |
| Search restaurants and read menus | GET | `/api/search`, `/api/menu` |
| Ask Genie | POST | `/api/chat` with `{"message":"Show me veg biryani"}` |
| Add a dish or start a group cart | POST | `/api/cart/add`, `/api/group` |
| Review the cart | GET | `/api/cart` |
| Preview and confirm checkout | POST | `/api/order/preview` → `/api/order/place` |
| View history or stream updates | GET | `/api/orders`, `/api/orders/events` |
| Cancel an order | POST | `/api/order/cancel` |

[Connect an MCP client](GUIDE.md#mcp-server) · [Explore the routes](worker/index.js) · [View evaluation results](eval-results.json)
