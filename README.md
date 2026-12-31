# Riwayat — custom store (MVP v0.1)

A self-hosted React + TypeScript/Vite storefront and Node.js/Express API. Designed to replace the earlier WordPress/WooCommerce setup. The customer experience uses the supplied Riwayat brand logo and three AI-generated collection illustrations; replace those with your real photography if preferred.

## Included
- Responsive storefront, collections, product details, sizes, cart and guest checkout.
- INR prices in integer paise; server validates prices, available size/quantity, and shipping.
- Customer address, phone and email captured. Manual WhatsApp payment, no card/UPI secrets collected.
- Orders start in `pending_payment`; admin verifies payment and manually adjusts size inventory before confirmation. Orders are not stock reservations.
- Password-protected admin with HttpOnly, SameSite cookies and signed JWT, rate limiting and same-origin writes.
- Add/edit/hide products, per-size stock, upload JPEG/PNG/WebP up to 2 MB, order status, tracking and WhatsApp contact.
- Optional SMTP new-order alert to the owner.
- MongoDB driver repository, with explicit in-memory demo mode for local testing only. No demo products in production.
- Single Docker image for Coolify, API and compiled storefront on port 3000.

## 1. Run on your Mac

Install Node.js 22.13+ and unzip this project.

```bash
cd riwayat
cp .env.example .env
npm ci
npm run dev
```

Open **http://localhost:5173**. Admin is at **http://localhost:5173/#/admin**. The sample admin credentials are in your local .env; change them even locally. Preview-only demo products and orders are discarded when Node restarts. The images are illustrative, not actual inventory.

To start the production build locally:
```bash
npm run build
# set PUBLIC_ORIGIN=http://localhost:3000 in .env before starting
npm start
```
Open http://localhost:3000.

## 2. Connect the real database

Set DEMO_MODE=false, MONGO_URI and MONGO_DB in .env. Use the connection string provided by your database's supported MongoDB-compatible endpoint, including any required TLS parameters. Never paste secrets in chat or commit .env.

The code uses basic MongoDB driver operations (find, findOne, insertOne, updateOne, ping), not Mongoose or multi-document transactions. Compatibility with Oracle Autonomous Database's MongoDB API has **not** been tested against your database. First test a connection and CRUD using the actual RIWAYAT schema; if your Oracle Mongo-compatible API is unavailable, use a standard MongoDB instance or adapt repository.js. A normal Oracle SQL connection string is not a MongoDB URI. The application does not create or delete Oracle database users.

## 3. Deploy using Coolify

1. Create a private Git repository and push this project (do not push .env, node_modules or uploads).
2. Create a new application from that repo on the Oracle VM in Coolify and select Dockerfile build.
3. Use container port 3000 and domain https://riwayat.one-klik.online (only once the old site is stopped and domain is free).
4. Set runtime environment variables:
   - NODE_ENV=production
   - DEMO_MODE=false
   - PORT=3000
   - PUBLIC_ORIGIN=https://riwayat.one-klik.online
   - MONGO_URI and MONGO_DB from your database
   - ADMIN_EMAIL and ADMIN_PASSWORD (at least 16 characters)
   - JWT_SECRET (fresh random value, at least 32 characters)
   - WHATSAPP_NUMBER (91 + 10-digit mobile number, no plus)
   - SHIPPING_PAISE (0 for free shipping, 9900 for ₹99)
   - UPLOAD_DIR=/app/uploads
   - SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, SMTP_FROM (optional owner notification, verify actual delivery)
5. Mount persistent storage to **/app/uploads**. Ensure the mounted directory is writable by the container's node user (UID 1000). Back up the upload folder and database off-server.
6. Deploy and confirm /api/health returns {"ok":true}. Verify HTTPS, then open /#/admin and add real products.
7. For local or remote secrets, generate with `openssl rand -hex 32`.

Keep your existing Coolify, DNS records and separate Oracle database. Do not remove other application volumes.

## Ordering workflow

The customer selects a product size and places a guest order. The backend calculates the price and records the order. The customer sees a reference and can initiate a WhatsApp conversation. Owner reviews pending orders in Admin > Orders, checks stock and adjusts inventory in Admin > Products, verifies funds in their own bank/merchant account, confirms payment, then marks shipped and enters tracking. Confirm/cancel/ship/complete transitions are checked on the server; admin updates use optimistic version checks.

## Before public launch
- Test the actual database and deployment; no live Oracle/Coolify resources have been changed.
- Add accurate product media, prices, sizes and stock. The supplied collection art is AI-generated and not a representation of exact products.
- Finalize and publish shipping, return/exchange, cancellation, privacy, terms, taxes/GST, business contact information and invoicing appropriate to your business.
- The MVP uses manual stock confirmation, not atomic stock reservation. Do not confirm two orders for the same inventory; automate reservation before scaling.
- Verify owner email notifications; customer transactional emails and customer email OTP/accounts are deferred. Guest checkout and password/JWT-protected admin are implemented.
- Add database and upload backup/restore tests, log monitoring, abuse monitoring, admin MFA and security review before exposing production.
- Improve search engine discoverability with server-rendered or pre-rendered product/category routes before SEO campaigns. This MVP uses hash-based navigation.
- Run a real end-to-end checkout on mobile and desktop when deployed.

## Tests and commands
```bash
npm test
npm run build
```
Tests cover demo API login, access control, server-side pricing, duplicate request handling, stock validation, hidden products and order state transitions. They run without a database. Test credentials and orders are fabricated. The source project includes a dependency lockfile. No real credentials or live data are included.
