# Riwayat

**Where Heritage Meets Style.**

Riwayat is a modern e-commerce platform for men's ethnic and occasion wear, bringing traditional craftsmanship together with contemporary design.

## Features

- Responsive online storefront
- Open Jodhpuri, Indo-Western and Celebrity Inspired collections
- Product browsing and size selection
- Shopping cart and verified-account checkout
- Customer registration, login, and private order history
- Private order history and delivery status updates
- Order management with verified manual payment confirmation and courier tracking
- Product and inventory administration
- Database-backed category management with cover images, editable URLs, visibility and display order
- Browser-side WebP optimization for product and category uploads, with compression previews

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express |
| Database | MongoDB-compatible data layer |
| Styling | CSS |

## Development

The application is under active development. The repository contains the storefront, backend API, and automated tests.

Customer pages: `/#/account` for sign-in or registration and `/#/orders` for order history or guest tracking. New customers verify their email before the account is created, and existing unverified customers verify on their next sign-in. Checkout requires a verified customer session; all new orders are attached to the authenticated account ID and use its verified email. Anonymous and unverified requests are rejected by the API. Previously created guest orders remain available for read-only tracking by reference, checkout email and phone, but are no longer automatically linked by email alone. Existing account-owned orders are preserved. Self-service password recovery is not yet implemented.

### Email verification

The email delivery strategy is selected by `EMAIL_PROVIDER`. In local demo mode, the default provider sends no email and uses code `123456` only. Outside demo mode the default is Brevo; the demo provider is rejected. For Brevo, configure `BREVO_API_KEY`, `EMAIL_FROM` (a verified sender address), and optionally `EMAIL_FROM_NAME` in your private environment. No secrets belong in the repository. Add future providers by implementing the same `send({to,subject,text})` method in `server/email.js` and registering them in the factory.

OTP challenges are persisted in `email_verifications` with keyed code hashes, browser-bound verification tokens, expiration, single-use consumption, a 60-second resend cooldown, five attempts per code and five sends per hour per email. Verified sessions use HTTP-only cookies, and older sessions must sign in again.

Admin order status progresses from awaiting payment → confirmed (payment received and verified) → shipped → delivered. Shipped orders require a courier name and tracking ID; both are saved with the order and shown to customers. Existing free-text tracking details remain available, and older shipped orders can still be marked delivered. Stock adjustments remain manual.

Category administration is available at `/#/admin/categories`. Existing category identifiers are seeded once without rewriting product records. Editing a slug changes the collection URL, not its product assignments. Inactive categories hide their products from browsing and checkout. Categories containing any products cannot be deleted until their products are moved elsewhere. Category and product mutations are serialized within a single API instance; use one API instance for catalog administration.

Product and category image uploads accept JPEG, PNG, or WebP originals up to 20 MB (80 megapixels). The browser preserves aspect ratio, fits within 1600 × 2400 pixels, starts at 85% WebP quality, and adapts quality and dimensions toward 400 KB where practical. Images may be smaller than 150 KB or exceed the target; the server accepts only structurally valid static WebP up to 2 MB and the dimension limits. Existing image URLs are unchanged. Review the compressed previews before uploading, then save the product or category.

The database uses a separate `customers` collection alongside products and orders; no real credentials are included in this repository. Run `npm test` for the in-memory integration tests and `npm run build` for the production frontend build.

## License

All rights reserved. Riwayat branding, imagery, and source code may not be reused or redistributed without permission.
