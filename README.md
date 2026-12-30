# Gather — Good food. Closer to you.

A complete local food ordering application inspired by the restaurant discovery, menu, cart, checkout and partner flows in [Food-Delivery-App](https://github.com/Harshith6928/Food-Delivery-App). This is a fresh implementation with its own Gather identity, responsive design and different food photography.

## Run locally

Requires Node.js **22.13 or later** (Node 22 LTS recommended) and npm. SQLite support is included in Node; no separate database installation is needed. Node may print an experimental SQLite warning.

```powershell
npm install
npm run dev
```

Open **http://127.0.0.1:5173**. The frontend runs on 5173 and proxies `/api` to the backend on 5001.

For a production build served by Express:

```powershell
npm run build
npm start
```

Open **http://127.0.0.1:5001**. The server binds to localhost by default.

## Three tiers

1. **Presentation:** React + Vite in `frontend/`. Restaurant discovery, cuisine search, filters, sorting, favourites, menu browsing, a persistent bag, delivery details, checkout and order history.
2. **Application:** Express in `backend/`. Validates quantities and delivery information, loads current prices, calculates discounts and taxes, creates orders, and authorizes partner actions.
3. **Data:** Persistent SQLite database at `database/gather.sqlite`. The schema and catalogue are in `database/schema.sql` and `database/catalog.js`. Eight kitchens and 32 dishes are seeded automatically once. The browser never accesses the database directly.

SQLite is the actual persistent database, not a mock JSON response. This version does not require PostgreSQL. To move to a separate database server later, replace the repository queries in `backend/db.js` and `backend/app.js` with a database driver and migrations.

## Features

- Responsive desktop and mobile views, restaurant menus, loading/error/empty states.
- Search by restaurant/cuisine; vegetarian, fast delivery, rating and free-delivery filters; cost, speed and rating sorting.
- Saved favourites, delivery details and cart across reloads on the same browser.
- One restaurant per order, quantity controls, server-authoritative checkout totals.
- `GATHER20`: 20% off subtotal, capped at ₹120. Free delivery at ₹499 subtotal. Tax is an illustrative 5% of the discounted subtotal.
- Cash-on-delivery demo checkout, persisted order history, status refreshed every 15 seconds while viewing orders.
- Protected partner dashboard to view orders, update statuses, add dishes and edit menu prices.

## Partner dashboard

Set a management key **before starting the backend**:

```powershell
$env:ADMIN_TOKEN = 'replace-with-your-own-long-random-management-key'
npm run dev
```

Click **Restaurant partners** in the footer and enter that key. Without it, management endpoints remain disabled. The key is kept only in React memory and cleared on sign out/reload. This is a single-owner dashboard; multi-restaurant roles are not implemented.

Optional environment variables (set in your shell): `PORT` (default `5001`), `DATABASE_PATH` (default `database/gather.sqlite`), `ADMIN_TOKEN`. If you change the API port, update the Vite proxy too. No dotenv file is automatically loaded.

## API

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Health check |
| GET | `/api/restaurants` | Browse kitchens |
| GET | `/api/restaurants/:id/menu` | Kitchen and menu |
| POST | `/api/quote` | Calculate current prices, discount and total |
| POST | `/api/orders` | Place a validated order |
| GET | `/api/orders` | Read this browser session's orders |
| GET | `/api/admin/orders` | Partner order list |
| POST | `/api/admin/menu` | Add a dish to a kitchen |
| PATCH | `/api/admin/orders/:id` | Change order status |
| PATCH | `/api/admin/menu/:id` | Update a dish price |

Customer order endpoints use an opaque random `X-Session-Id` browser token. Partner endpoints require `Authorization: Bearer <ADMIN_TOKEN>`. Possession of a session token grants access to that session's orders: this is a guest checkout model, not a registered-account identity system.

## Verification

```powershell
npm test
npm run build
```

API integration tests use an isolated in-memory database. They verify catalogue loading, server pricing, capped promotions, input rejection, order creation, session isolation and protected partner updates.

With Google Chrome installed, start the built app and run `node scripts/browser-check.js` for a desktop/mobile checkout smoke test. It places sample orders in the running app's database and writes screenshots to `test-results/`. Set `APP_URL` if the app runs on another port.

If Windows prevents npm or Node from writing inside Documents, use a development folder where those tools have write access. During creation in this environment, build and browser verification were run in a separate writable copy because native tools could not create files in the selected Documents folder.

## Demo boundaries

Restaurant names, ratings, review counts and estimated delivery times are sample content. Orders are real local database records, but no restaurant is contacted, food dispatched or payment collected. Delivery status is updated manually in the partner dashboard. Promo eligibility is a demonstration, not a one-time first-order restriction.

Food photography is loaded from Unsplash, avatar images from Pravatar, and fonts from Google Fonts, requiring internet access. Customer data is stored locally in your browser and database; use sample personal information for testing. Before a public launch, add real identity and partner roles, service-area checks, payment and dispatch integrations, privacy policies, rate limits, backups and HTTPS.

No Dockerfile, Jenkinsfile, Kubernetes, CI/CD or deployment configuration is included.
