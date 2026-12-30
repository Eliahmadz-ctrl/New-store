# Eliah & Co.

A Vite/React storefront and owner dashboard using Upstash Redis through Vercel serverless functions.

## Production setup

1. Secure any existing Redis database first. If a token was shared, rotate/revoke it (or replace the database) and do not reuse it. Do not paste credentials in chat or commit them.
2. Deploy this version of the app **before** connecting storage. Earlier versions expose shared data and writes without authentication.
3. In the Vercel project **Settings → Environment Variables**, add the following for Production. Obtain the first two values securely from Upstash or connect an Upstash Redis integration. Use the plain REST URL, not Markdown or the `rediss://` URL.
   - `KV_REST_API_URL` — Upstash REST URL.
   - `KV_REST_API_TOKEN` — newly rotated Upstash REST token; mark sensitive.
   - `OWNER_PASSWORD` — a unique, randomly generated password of at least 32 characters; mark sensitive.
   - `OWNER_SESSION_SECRET` — a separate, randomly generated secret of at least 32 characters; mark sensitive.
4. Redeploy the protected version so it receives the variables. Never expose the token or owner secrets as `VITE_` variables. Rotating `OWNER_SESSION_SECRET` invalidates existing sessions.
5. Tap the storefront logo five times and sign in with the owner password. Verify on separate browsers that a customer can submit an order and only the signed-in owner can read or edit it.

The dashboard uses an eight-hour Secure, HttpOnly, SameSite cookie and rate-limits sign-in attempts using Redis. Public reads exclude orders, sales and stored purchase costs. Owner writes require a session and same-origin requests. Customer orders are stored using an atomic Redis operation and checked against server-side prices, delivery options and stock. This is a single-owner password system, not multi-user identity management; protect the Vercel and Upstash accounts, keep secrets private, and review security before handling real customer data. Orders do not reserve or automatically decrement stock. Review orders before fulfilling them. Only one owner should edit the same data at a time (catalog/settings/sales use whole-document saves).

## Development

```sh
npm ci
npm run dev
npm run check
```

Plain Vite does not run the serverless API. The storefront shows defaults, owner login is unavailable and orders cannot be submitted. For API development install the Vercel CLI, link a test project, and use `vercel env pull .env.local` (or copy `.env.example` to `.env.local` and fill it in securely). Run `vercel dev` with a separate test Redis database; never connect a development instance to production data. Preview deployments need the Redis URL/token and owner credentials scoped to Preview and redeployed; prefer a separate test database and password so previews cannot edit production. Customer and sales data are not persisted to browser localStorage.

The store defaults in `src/data.ts` are bundled into the public client; do not put private data in that file. Legacy starter costs were previously public and remain in repository history, so they cannot be treated as secret. Starter costs used only for owner fallback are in server code, not the client bundle. Owner changes and customer orders require Redis. API tests use a mock Redis service; a full end-to-end test requires a configured test database.

## Delivery destinations and order notifications

Each listed delivery destination can be selected independently. When an older stored group is read, its destinations are expanded using that group's existing fee; the owner can then change each destination's fee separately under **Settings → Delivery Prices**. The expansion preserves unrelated custom destinations and does not rewrite stored data until the owner saves a change.

Email and SMS notifications require provider accounts; they are **not active just because the website is deployed**. Set these Production environment variables directly in Vercel, then redeploy. Never put tokens in source code, screenshots or chat.

- Email via Resend: `RESEND_API_KEY` (sensitive), `ORDER_EMAIL_FROM` (a Resend-verified sender), `ORDER_EMAIL_TO` (the owner's recipient address).
- SMS via Twilio: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (sensitive), `TWILIO_FROM_NUMBER` (an approved SMS-capable sender), `ORDER_SMS_TO` (the owner's mobile in E.164 format, such as `+260...`). Check Twilio's Zambia coverage, sender eligibility, trial restrictions and pricing before enabling SMS.

Once an order is saved, the server immediately attempts both configured channels in parallel. Notifications contain the order number and total, not customer contact details. The owner dashboard shows **accepted** (the provider accepted the request, not guaranteed delivery), **failed** (provider rejected it), **unknown** (network failure or timeout; delivery is uncertain), **pending**, or **unconfigured**. Orders remain saved if an alert fails; there is no automatic retry, so monitor the dashboard. To verify, place a test order, check email and SMS, and then delete the test order in the dashboard. Provider availability, account verification, rate limits and charges are outside the app's control.

## Product photos and videos

Customers can open a dedicated product details page to see its description, additional information and photo/video gallery. Existing products without a gallery get a clearly labelled, generic category example image and starter information; these are illustrative, not pictures or specifications of the actual item. The owner can replace or remove the example image and edit the starter text; removing all gallery items and saving keeps the gallery empty (a labelled close-up of the main photo is then shown). In the owner dashboard, use **Products → Edit** (or **Phones → Edit** for iPhones) to add the description, optional product information, and gallery items. Paste HTTPS image links or direct video file links (for example MP4). Photos up to 20 MB can be uploaded; the browser resizes them to at most 1,600 pixels on the longest side and compresses them before uploading (to at most 300 KB). The originals stay on your device. Uploaded photos are stored separately in Redis so they do not inflate catalog saves; storage quotas still apply, and removing an image from a product does not delete the stored file because it may be shared by other products. Dashboard exports include image references, not the image files themselves. Large animated GIFs must be linked by URL to preserve animation. Videos must be hosted elsewhere and linked directly, not as YouTube page URLs. The first image follows the selected colour as before.

### Initial storefront snapshot

Set the server-side build variable `STOREFRONT_SNAPSHOT_URL` to the public HTTPS catalog endpoint of the existing store before a production build (for example, its `/api/load-data?view=public` URL). It must not contain credentials. Builds capture only public catalog, settings and delivery fields for the initial preview; owner records and costs are excluded. The variable is required on Vercel Production and should also be set for production builds on other hosts. A configured snapshot that cannot be fetched fails the build rather than silently replacing the preview with defaults. Without the variable, non-Vercel builds use local starter data; do not deploy that configuration as a production catalog. Embedded snapshot images become separate deduplicated assets. Shared data replaces the preview after loading; ordering stays disabled until that succeeds. The snapshot is not used for dashboard resets or written back to storage. The initial HTML includes contact details saved in the page; update these if the business contact details change.

The initial page and public catalog can remain visible without waiting for owner-session requests. Catalog requests have a nine-second deadline and a manual retry; a timed-out order submission has an uncertain outcome and must not be automatically resubmitted with a new retry key. External product images or videos configured by the owner may still be fetched from their original hosts. The current API handlers remain Vercel-specific and need adapters and host-specific testing before the backend can be deployed elsewhere.

## Operating limits and safeguards

- Export the dashboard before resetting: the confirmation resets products, phones, settings, delivery prices and sales. Orders are retained. Exports reference image files but do not include them.
- New phone records can define colours and quantities in the owner editor. Legacy phone records retain their previous four default colours until edited. Stock is not reserved or automatically decremented by orders.
- Orders are stored in one Redis JSON value and are loaded in full by the dashboard. Plan archival and a migration to per-order storage before significant growth; no automatic archival is provided.
- Uploaded images are content-addressed, deduplicated and rate-limited, but have no automatic deletion. Monitor Redis usage. Do not delete images without checking all references and backups.
- Checkout retries for identical new-browser submissions are deduplicated for seven days. Providers are still contacted synchronously and may take several seconds; accepted notification does not mean delivered. Older browser versions may not send retry keys.
- API tests mock Redis requests. The Lua and concurrent retry integration test runs against a disposable local Redis server when `redis-server` and `redis-cli` are on PATH (and is skipped otherwise); CI installs Redis for this test. Test end-to-end against an isolated configured database before promoting a deployment.
