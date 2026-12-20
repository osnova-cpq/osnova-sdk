# CRM receiver: Osnova webhooks to KeyCRM and Telegram

A Cloudflare Worker you deploy to your own account. It receives the signed [webhooks](https://docs.osnovacpq.com/docs/build/guides/webhooks) of Osnova CPQ and turns them into a **Telegram message** to your manager and a **KeyCRM order**. It is example code, Apache-2.0, that you own and change; it is not an Osnova component, and no CRM or Telegram credential ever reaches Osnova. The full guide is [CRM and messengers](https://docs.osnovacpq.com/docs/build/guides/crm-and-messengers).

| Event from Osnova | What the receiver does |
|---|---|
| `quote_request.created` | One Telegram message: catalog, total, the buyer's contact (only if the endpoint sends it), a link to the Admin UI. |
| `quote.responded` | One Telegram message: accepted or asked for changes, quote number, customer and total, the buyer's comment. |
| `approval.requested` | One Telegram message: amount, who may decide, until when, a link to the request. |
| `quote.issued` | One KeyCRM order, made from the quote's canonical JSON. |
| `webhook.test` | Acknowledged, nothing else. |

Every request is checked before anything happens: the signature of the raw body (`verifyWebhook` of `@osnova-cpq/api-types`), a timestamp no older than five minutes, and the event id (`webhook-id`), which is remembered in **your** KV namespace so a repeat is acknowledged and never handled twice.

## Deploy

You need Node 22, a Cloudflare account, and `npx wrangler login` done once. Work in a clone of the whole repository: there this folder is a workspace, `npm install` takes `@osnova-cpq/api-types` from the packages beside it, and the tests read its examples. The folder's own `package-lock.json` is for a copy of this folder alone: `npm ci` there installs the versions it names, from npm.

```bash
cd examples/crm-receiver
npm install
npx wrangler kv namespace create DEDUPE
```

Paste the namespace id into `wrangler.jsonc` (`kv_namespaces`), set `QUOTE_API_URL` (your Osnova quote service), `ADMIN_UI_URL`, `LANGUAGE` (`en` or `uk`) and `KEYCRM_SOURCE_ID` there, then:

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
```

Press **Send test event** on the endpoint (or call `send_test_webhook`): the delivery log shows `delivered`. Leave out the Telegram or the KeyCRM secrets and that part is skipped, so you can start with one.

## A daily list of quotes to call about

Off by default. Uncomment `triggers` in `wrangler.jsonc` and deploy again: at that time (UTC) the Worker reads `GET /v1/quotes/follow-up` with your secret key and sends **one** Telegram message with the quotes a buyer opened without answering and the ones that expire within `FOLLOW_UP_DAYS` days. Osnova decides which quotes those are; they are the ones of the **Follow up** view in the Admin UI. When nobody needs a call, nothing is sent. It needs the Telegram secrets and `OSNOVA_SECRET_KEY`; without them it does nothing.

Try it without waiting for the clock: `npx wrangler dev --test-scheduled`, then open `http://localhost:8787/__scheduled`.

## The KeyCRM order

`source_uuid` is the quote number, so a revision (a new quote that names the old one) is a new record. Each position becomes one line with no `sku` (a non-catalogue line): its chosen options and numbers are `properties`, the position's quantity is one more property, and the price is the position's list amount with its discount as a fixed `discount_amount`. The quote's own order lines (delivery, installation) are separate lines, so the CRM never discounts them. An order discount is the order's `discount_amount`, and VAT is the order's `taxes`. `purchased_price` is never sent: cost and margin do not leave Osnova.

After the write, the receiver compares the `grand_total` KeyCRM answers with the quote's total (gross when the seller pays VAT) and logs a `keycrm_total_mismatch` line when they differ, or `keycrm_total_excludes_tax` when KeyCRM left the tax out. Look for them with `npx wrangler tail`.

KeyCRM allows about 20 requests per minute for one API key. One order is one request; a `429` is answered `503` with the `Retry-After` KeyCRM gave, and Osnova retries with growing waits for 24 hours.

## Test it

```bash
npm test          # typecheck separately with: npx tsc --noEmit
npm run smoke     # runs the Worker in wrangler dev and sends it signed events
```

The tests use the webhook examples of `packages/api-types/examples`, which the repository holds beside this folder.

## What it does not do

It writes no pricing: every amount is copied from the quote and converted from minor units. It does not queue (a rate limit is answered, not absorbed), does not update an order that already exists, and covers neither WooCommerce nor SalesDrive.
