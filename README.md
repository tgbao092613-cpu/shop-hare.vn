# SHOP HARE

Website starter for a real, server-backed SHOP HARE store.

## Run locally
1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` and change `SESSION_SECRET`.
3. Run `npm install`.
4. Run `npm start`.
5. Open `http://localhost:3000`.

The SQLite database is created in `data/shop-hare.sqlite`.

## Publish online
Deploy this project to a Node.js host that supports persistent disk storage. Set:
- `ADMIN_PIN` to a new private admin PIN.
- `SESSION_SECRET` to a long random value.
- `PORT` if your host requires it.

Make sure the host keeps the `data/` directory on persistent storage. Without persistent storage, orders and settings may be lost after redeploy/restart.

## Important
This is a deployable source project, not a hosted website. It does not have a public URL until you deploy it to a hosting provider. Change the default admin PIN before publishing. Do not share the admin PIN with customers.
