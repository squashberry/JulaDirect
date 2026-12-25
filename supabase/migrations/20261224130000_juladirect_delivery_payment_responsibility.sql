-- Seller choice for who bears the delivery cost.
-- The server-side order-pricing routine must snapshot this value and calculate
-- route costs before this preference can affect a live checkout.
BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS delivery_payment_responsibility text NOT NULL DEFAULT 'seller';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'products_delivery_payment_responsibility_check'
      AND conrelid = 'public.products'::regclass
  ) THEN
    ALTER TABLE public.products
      ADD CONSTRAINT products_delivery_payment_responsibility_check
      CHECK (delivery_payment_responsibility IN ('seller', 'buyer'));
  END IF;
END $$;

COMMENT ON COLUMN public.products.delivery_payment_responsibility IS
  'Seller preference: seller means buyer sees free delivery and actual route cost is charged against seller proceeds; buyer means buyer pays the route-based delivery fee. Order creation must snapshot this value and calculate the route fee server-side.';

COMMIT;
