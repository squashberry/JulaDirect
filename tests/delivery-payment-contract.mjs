import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [editor, products, migration, readme] = await Promise.all([
  read("../supplier/add-product.html"),
  read("../js/seller-products.js"),
  read("../supabase/migrations/20261224130000_juladirect_delivery_payment_responsibility.sql"),
  read("../README.md"),
]);

assert.match(editor, /name="deliveryPayer" value="seller"/);
assert.match(editor, /name="deliveryPayer" value="buyer"/);
assert.match(editor, /Free delivery for buyers/);
assert.match(editor, /actual route-based delivery cost is deducted from your seller settlement/i);
assert.match(editor, /no suitable nearby station|stations are too far away/i);
assert.match(editor, /settled to you/i);
assert.match(editor, /delivery_payment_responsibility:/);
assert.match(editor, /savedDeliveryPayer/);
assert.match(products, /\.from\("products"\)/);
assert.match(migration, /delivery_payment_responsibility IN \('seller', 'buyer'\)/);
assert.match(migration, /DEFAULT 'seller'/);
assert.match(readme, /Minimum station delivery fee[\s\S]*D50/);
assert.match(readme, /Remote\/no suitable station[\s\S]*settled to the seller/i);
assert.match(readme, /one consolidated delivery fee/i);

console.log("PASS: Seller editor exposes seller-paid free delivery and buyer-paid delivery.");
console.log("PASS: Delivery payer preference is persisted with product listings and documented.");
console.log("PASS: D50 direct-to-selected-station minimum and remote seller settlement rules are documented.");
