# JulaDirect website hosting: backend contracts

The frontend (SquashberryPro builder, JulaDirect Seller Center, JulaDirect admin) is built. **None of the operations below exist yet.** Until
they do, every screen shows "Website hosting is not available yet" (HTTP 404/502/503 or a network failure from the function). No screen ever
invents a result, and no status is shown unless the server returned it.

## Transport

One Supabase edge function: `POST https://<project>.supabase.co/functions/v1/juladirect-hosting`

```
headers: apikey: <publishable key>, Content-Type: application/json
body:    { "action": "<name>", ...fields }
```

- **JulaDirect screens** (`js/hosting-service.js`) send `Authorization: Bearer <JulaDirect session access token>`.
- **SquashberryPro** (`src/sitebuilder/julaHosting.ts`) sends `pro_access_token` (the Pro session token) and `pro_apikey` in the body, the same pattern as `juladirect-store-bridge`. Verify the token against the Pro project, then map the Pro user to the linked seller through the existing account link.
- Success: HTTP 200 + JSON object. Failure: non-2xx + `{ "error": "<message safe to show>", "code": "<code>" }`.
- **Identity is derived on the server only.** The client never sends a seller id, a Pro user id or a role. Every action re-checks ownership (seller) or `is_juladirect_admin()` (admin).
- Common codes: `unauthenticated` (401), `forbidden` (403), `not_connected` (SquashberryPro account not linked), `link_expired`, `not_found`, `invalid_state` (action not allowed from the current status), `subdomain_taken`, `subdomain_reserved`, `validation`, `terms_required`.

## Objects

```
HostingStatus = draft | submitted | under_review | changes_requested | approved | published | rejected | suspended | withdrawn

Submission {
  id, site_id /* SquashberryPro project id */, site_name, requested_subdomain /* label only */,
  status: HostingStatus, version: int, submitted_at, reviewed_at, updated_at (ISO),
  review_message: string|null,          // administrator message (changes / rejection / suspension)
  can_resubmit: bool,
  setup_confirmed: bool,                // seller accepted terms after approval
  live_domain: "<label>.juladirect.com"|null,   // ONLY set after the server confirmed publication
  published_version: int|null, published_at: ISO|null,
  description: string|null, page_count: int, preview_available: bool,
  removal_requested: bool,
  seller: SellerProfile                 // admin responses only
}
SellerProfile { business_name, category, location, whatsapp, verified: bool,
                owner?, plan?, joined_at?, products?, orders? }          // extra fields: admin only
HistoryEvent  { at, actor, action, message }
```

## Seller operations (JulaDirect Seller Center)

| action | in | out | errors |
|---|---|---|---|
| `seller_overview` | none | `{ connection: "connected"\|"not_connected"\|"expired", seller: SellerProfile, submissions: Submission[], active: Submission\|null, builder_url, terms_version }` | `unauthenticated`, `forbidden` (not a seller) |
| `seller_get_submission` | `submission_id` | `{ submission, history: HistoryEvent[] }` | `not_found` (also when it belongs to another seller) |
| `seller_check_subdomain` | `subdomain`, `submission_id?` | `{ available: bool, reason?, suggestion? }` (advisory only; re-checked at submit and at approval) | `validation` |
| `seller_update_submission` | `submission_id`, any of `site_name`, `requested_subdomain`, `description` | `{ submission }` | `invalid_state` (only draft, changes_requested, approved), `subdomain_taken`, `validation` |
| `seller_submit` | `submission_id`, `terms_version`, `terms_accepted: true` | `{ submission }` (status `submitted`) | `invalid_state`, `terms_required` |
| `seller_withdraw` | `submission_id` | `{ submission }` (status `withdrawn`) | `invalid_state` (only submitted, under_review) |
| `seller_confirm_setup` | `submission_id`, `terms_version`, `terms_accepted: true` | `{ submission }` (`setup_confirmed: true`) | `invalid_state` (only approved), `terms_required` |
| `seller_publish` | `submission_id` | `{ submission }` (status `published`, `live_domain` set) | `invalid_state` (only approved + setup_confirmed), `subdomain_taken` |
| `seller_request_removal` | `submission_id`, `reason?` | `{ submission }` (`removal_requested: true`) | `invalid_state` (only published) |
| `seller_preview` | `submission_id` | `{ preview_url, expires_at }` | `not_found` |

The existing `juladirect-store-bridge` actions (`seller_status`, `start_link`, store sites) are **unchanged** and still drive the connection card and the store-checkout sites list.

## SquashberryPro operations (builder, called by the logged-in Pro user)

| action | in | out |
|---|---|---|
| `pro_hosting_overview` | `site_id` | `{ connection, seller: SellerProfile\|null, submission: Submission\|null }`. `not_connected` / `link_expired` may be returned as an error code instead. |
| `pro_hosting_check_subdomain` | `subdomain`, `site_id` | `{ available, reason?, suggestion? }` |
| `pro_hosting_create_submission` | `site_id`, `site_name`, `requested_subdomain`, `description`, `page_count`, `document_bytes`, `media: [{ref,name,type,bytes}]`, `terms_version`, `terms_accepted: true` | `{ submission, uploads: { document: {url,method?,headers?}, media: [{ref,url,method?,headers?}] } }`. Creates the submission as `draft`/pending-upload and returns **private, short-lived upload targets**. New version of an existing submission for the same site and seller. |
| (client uploads) | the full site document JSON (`application/json`) and every media blob to the returned targets | |
| `pro_hosting_finalize_submission` | `submission_id` | `{ submission }`. The server verifies the uploads (hash, size, every `ref` in the document has a blob), then sets `submitted`. |
| `pro_hosting_withdraw` | `submission_id` | `{ submission }` |

The client sends the **document and its assets**, never only a URL. The document is the SquashberryPro site document (`SiteDoc`); media refs inside it (for example `sbx-media:...`) are matched to uploaded blobs by `ref`. Store both in a **private** bucket. A submission must never create a `pro_site_publications` row and is never readable anonymously.

## Admin operations (JulaDirect admin console)

| action | in | out |
|---|---|---|
| `admin_list` | `status`: `pending`(= submitted + under_review) `\|` any HostingStatus `\|` `all`, `search?` | `{ items: Submission[] /* with seller */, counts: { all, pending, <status>: n } }` |
| `admin_get` | `submission_id` | `{ submission, seller: SellerProfile (full), site: { name, description, page_titles[], detected_category, keywords[], page_count, media_count }, eligibility: { level: match\|partial\|mismatch\|unknown, signals: [{label, ok}], notes }, history }` |
| `admin_preview` | `submission_id` | `{ preview_url, expires_at }` |
| `admin_review` | `submission_id`, `decision`: `request_changes\|approve\|reject\|suspend\|restore`, `message?`, `override_reason?`, `allow_resubmit?` | `{ submission, history }` |

Rules the server must enforce: `message` required for `request_changes`, `reject`, `suspend` (min 10 chars); `override_reason` required to `approve` when `eligibility.level` is not `match`; a seller can never review their own submission; every decision is written to the history and the audit log; `suspend` takes the site offline before returning; `restore` brings it back.

## Preview safety

`preview_url` must be **https on a different origin** from `juladirect.pages.dev` (the frontend refuses same-origin and non-https addresses). It is shown in a sandboxed frame (`allow-scripts allow-forms allow-popups`, no same-origin, no top navigation, no referrer), so submitted website code can never read the admin or seller session. This is the only frame in the product: it exists because the content is untrusted. Addresses must be short-lived and signed.

## Demo mode (development only)

`http://localhost:8123/supplier/website.html?hosting_demo=1&demo_status=<status>` and `.../admin/hosting.html?hosting_demo=1` use in-browser sample data, with a visible "Demo data" banner. It is disabled on every host except `localhost` / `127.0.0.1`.
