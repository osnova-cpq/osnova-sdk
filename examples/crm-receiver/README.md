# CRM receiver: Osnova webhooks to KeyCRM, SalesDrive and Telegram

A Cloudflare Worker you deploy to your own account. It receives the signed [webhooks](https://docs.osnovacpq.com/docs/build/guides/webhooks) of Osnova CPQ and turns them into a **Telegram message** to your manager and a **KeyCRM** and/or **SalesDrive order**. It is example code, Apache-2.0, that you own and change; it is not an Osnova component, and no CRM or Telegram credential ever reaches Osnova. The full guide is [CRM and messengers](https://docs.osnovacpq.com/docs/build/guides/crm-and-messengers).

| Event from Osnova | What the receiver does |
|---|---|
| `quote_request.created` | One Telegram message: catalog, total, the buyer's contact (only if the endpoint sends it), a link to the Admin UI. |
| `quote.responded` | One Telegram message: accepted or asked for changes, quote number, customer and total, the buyer's comment. |
| `approval.requested` | One Telegram message: amount, who may decide, until when, a link to the request. |
| `quote.issued` | One KeyCRM order and/or one SalesDrive order, made from the quote's canonical JSON. |
| `webhook.test` | Acknowledged, nothing else. |

**SalesDrive support is a beta template**: it follows SalesDrive's documentation and passes our tests, but has not been checked against a live SalesDrive account. Send one test quote before you rely on it.

Every request is checked before anything happens: the signature of the raw body (`verifyWebhook` of `@osnova-cpq/api-types`), a timestamp no older than five minutes, and the event id (`webhook-id`), which is remembered in **your** KV namespace so a repeat is acknowledged and never handled twice.

## Deploy

You need Node 22, a Cloudflare account, and `npx wrangler login` done once. Work in a clone of the whole repository: there this folder is a workspace, `npm install` takes `@osnova-cpq/api-types` from the packages beside it, and the tests read its examples. The folder's own `package-lock.json` is for a copy of this folder alone: `npm ci` there installs the versions it names, from npm.

```bash
cd examples/crm-receiver
npm install
npx wrangler kv namespace create DEDUPE
```

Paste the namespace id into `wrangler.jsonc` (`kv_namespaces`), set `QUOTE_API_URL` (your Osnova quote service), `ADMIN_UI_URL`, `LANGUAGE` (`en` or `uk`), `KEYCRM_SOURCE_ID` (for KeyCRM), and `SALESDRIVE_API_URL` (for SalesDrive) there, then:

```bash
npx wrangler deploy
```

`wrangler` prints the Worker's address. Add it as a webhook endpoint of your organization (Admin UI, **Webhooks**, or the `create_webhook_endpoint` MCP tool) with the events `quote_request.created`, `quote.responded`, `quote.issued` and `approval.requested`, in the environment that matches `OSNOVA_ENVIRONMENT` (`live` by default). The signing secret is shown once; put it and the other secrets in place:

```bash
npx wrangler secret put OSNOVA_WEBHOOK_SECRET   # the signing secret of the endpoint
npx wrangler secret put OSNOVA_SECRET_KEY       # an osn_sk_ key of your organization
npx wrangler secret put TELEGRAM_BOT_TOKEN      # from @BotFather
npx wrangler secret put TELEGRAM_CHAT_ID        # the manager chat (add the bot to it first)
npx wrangler secret put KEYCRM_API_KEY          # KeyCRM, Settings, API
npx wrangler secret put SALESDRIVE_API_KEY      # SalesDrive, Settings, API (optional)
```

Press **Send test event** on the endpoint (or call `send_test_webhook`): the delivery log shows `delivered`. Leave out the Telegram, KeyCRM, or SalesDrive settings and that part is skipped, so you can start with one.

## A daily list of quotes to call about

Off by default. Uncomment `triggers` in `wrangler.jsonc` and deploy again: at that time (UTC) the Worker reads `GET /v1/quotes/follow-up` with your secret key and sends **one** Telegram message with the quotes a buyer opened without answering and the ones that expire within `FOLLOW_UP_DAYS` days. Osnova decides which quotes those are; they are the ones of the **Follow up** view in the Admin UI. When nobody needs a call, nothing is sent. It needs the Telegram secrets and `OSNOVA_SECRET_KEY`; without them it does nothing.

Try it without waiting for the clock: `npx wrangler dev --test-scheduled`, then open `http://localhost:8787/__scheduled`.

## The KeyCRM order

`source_uuid` is the quote number, so a revision (a new quote that names the old one) is a new record. Each position becomes one line with no `sku` (a non-catalogue line): its chosen options and numbers are `properties`, the position's quantity is one more property, and the price is the position's list amount with its discount as a fixed `discount_amount`. The quote's own order lines (delivery, installation) are separate lines, so the CRM never discounts them. An order discount is the order's `discount_amount`, and VAT is the order's `taxes`. When the catalog prices include VAT (`totals.prices_include_vat`), the line amounts already hold it, so no `taxes` is sent and the order comment names the VAT instead. `purchased_price` is never sent: cost and margin do not leave Osnova.

After the write, the receiver compares the `grand_total` KeyCRM answers with the quote's total (gross when the seller pays VAT) and logs a `keycrm_total_mismatch` line when they differ, or `keycrm_total_excludes_tax` when KeyCRM left the tax out. Look for them with `npx wrangler tail`.

KeyCRM allows about 20 requests per minute for one API key. One order is one request; a `429` is answered `503` with the `Retry-After` KeyCRM gave, and Osnova retries with growing waits for 72 hours.

## The SalesDrive order

Set both `SALESDRIVE_API_URL` (for example `https://<account>.salesdrive.me/api/orders`) and `SALESDRIVE_API_KEY` to enable SalesDrive. Each CRM has its own KV idempotency key (`order:<number>` for KeyCRM, `salesdrive:<number>` for SalesDrive), so if both are enabled and one fails, a retry only sends to the one that failed.

`externalId` is the quote number, so a revision is a new record. Each position becomes one non-catalog product line (no `sku` or `id`) with its options, numbers, and quantity in `description`, list amount as `price`, and fixed `discount`. Order lines (delivery, installation) and VAT (when the seller pays VAT) are separate lines, so SalesDrive never discounts them. When the catalog prices include VAT, there is no VAT line (the tax would count twice) and the order comment names it. An order discount is sent as the fixed order-level `discount`. Cost and margin fields (`costPrice`, `purchased_price`) are never sent.

When SalesDrive returns `paymentAmount`, the receiver compares it with the quote total (gross when the seller pays VAT) and logs `salesdrive_total_mismatch` if they differ. A `429` is answered `503` with `Retry-After`, and errors never include `SALESDRIVE_API_KEY`.

## Test it

```bash
npm test          # typecheck separately with: npx tsc --noEmit
npm run smoke     # runs the Worker in wrangler dev and sends it signed events
```

The tests use the webhook examples of `packages/api-types/examples`, which the repository holds beside this folder.

## What it does not do

It writes no pricing: every amount is copied from the quote and converted from minor units. It does not queue (a rate limit is answered, not absorbed), does not update an order that already exists, and does not cover WooCommerce cart checkout.
