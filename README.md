# Riwayat

**Where Heritage Meets Style.**

Riwayat is a modern e-commerce platform for men's ethnic and occasion wear, bringing traditional craftsmanship together with contemporary design.

## Features

- Responsive online storefront
- Open Jodhpuri, Indo-Western and Celebrity Inspired collections
- Product browsing and size selection
- Shopping cart and guest or signed-in checkout
- Customer registration, login, and private order history
- Guest order tracking and delivery status updates
- Order management with manual payment confirmation
- Product and inventory administration

## Tech Stack

| Layer | Technology |
| --- | --- |
| Frontend | React, TypeScript, Vite |
| Backend | Node.js, Express |
| Database | MongoDB-compatible data layer |
| Styling | CSS |

## Development

The application is under active development. The repository contains the storefront, backend API, and automated tests.

Customer pages: `/#/account` for sign-in or registration and `/#/orders` for order history or guest tracking. Signed-in orders are attached to the account; guest orders require the order reference, checkout email and phone. Existing guest orders are not linked automatically by email. Customer accounts currently use email and password, without email verification or self-service password recovery.

The database uses a separate `customers` collection alongside products and orders; no real credentials are included in this repository. Run `npm test` for the in-memory integration tests and `npm run build` for the production frontend build.

## License

All rights reserved. Riwayat branding, imagery, and source code may not be reused or redistributed without permission.
