# Connecting AI to the Operations listing workbench

The UI is finished. The model is yours to connect. Everything goes through `js/ops-ai.js` → `JDOpsAI.enhance(request)`.

**Option A (default):** deploy a Supabase edge function named `juladirect-listing-ai`. The browser sends the request as the JSON body and expects the result as JSON.

**Option B:** assign your own function in the page: `JDOpsAI.provider = async req => ({ ... })`.

## Request
```json
{ "mode": "field", "field": "description",
  "fields": { "title": "...", "description": "...", "category_id": "Phones", "condition": "Used - Good", "attributes": {"brand":"Samsung"} },
  "listing": { "title": "...", "description": "...", "price": 9000, "currency": "GMD", "stock": 3, "location": "Serrekunda", "photos": ["https://..."], "seller": {"name":"...","verified":true} },
  "language": "en", "tone": "clear", "instructions": "" }
```
`mode: "all"` rewrites every field in one go.

## Result
- one field: `{ "text": "improved text", "notes": ["Fixed spelling", "Added storage size"] }` (for `attributes`, `text` is a JSON string of an object)
- all fields: `{ "fields": { "title": "...", "description": "...", "condition": "New", "category_id": "Phones", "attributes": {} }, "notes": [] }`
- not enough information: `{ "insufficient": true, "missing": ["brand", "model", "photos"] }`. The workbench then tells the worker to reject the listing and ask the seller for those details.

## Rules the UI already enforces (keep your prompt consistent with them)
- AI is only offered once the seller gave enough: title, 40+ characters of description, a photo, price, condition and category. Otherwise the worker is told to reject and the reason box is pre-filled.
- Never invent facts (specs, warranty, brand). Only rephrase and organise what the seller wrote or what the photos show.
- The worker sees a before/after for every field and accepts or rejects each one. Nothing is saved until they press Save.
- Price, stock and photos are never changed by AI or by workers.
- Edits are saved with `ops_edit_listing(..., p_ai_assisted)` and appear in the listing's edit history and the seller's notification.
