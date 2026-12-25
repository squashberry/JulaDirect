BEGIN;
CREATE TABLE IF NOT EXISTS public.juladirect_provider_balance_snapshots(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), payout_balance numeric(14,2) NOT NULL CHECK(payout_balance>=0),
 settling_balance numeric(14,2) NOT NULL DEFAULT 0 CHECK(settling_balance>=0), currency text NOT NULL DEFAULT 'GMD' CHECK(currency='GMD'),
 provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb, observed_at timestamptz NOT NULL DEFAULT now(),
 recorded_by uuid REFERENCES auth.users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS jd_provider_balance_observed_idx ON public.juladirect_provider_balance_snapshots(observed_at DESC);
CREATE TABLE IF NOT EXISTS public.juladirect_company_expenses(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount numeric(14,2) NOT NULL CHECK(amount>0), currency text NOT NULL DEFAULT 'GMD' CHECK(currency='GMD'),
 category text NOT NULL, description text NOT NULL, payment_source text NOT NULL DEFAULT 'modempay' CHECK(payment_source IN('modempay','external')), status text NOT NULL DEFAULT 'reserved' CHECK(status IN('reserved','paid','cancelled')),
 provider_reference text, created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
 paid_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS jd_company_expenses_status_idx ON public.juladirect_company_expenses(status,created_at DESC);
CREATE TABLE IF NOT EXISTS public.juladirect_company_withdrawals(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), amount numeric(14,2) NOT NULL CHECK(amount>0),
 fee_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK(fee_amount>=0), payout_network text NOT NULL,
 fee_quote jsonb NOT NULL DEFAULT '{}'::jsonb, total_charge numeric(14,2) GENERATED ALWAYS AS (amount+fee_amount) STORED,
 currency text NOT NULL DEFAULT 'GMD' CHECK(currency='GMD'), purpose text NOT NULL DEFAULT 'JulaDirect company withdrawal',
 status text NOT NULL DEFAULT 'requested' CHECK(status IN('requested','completed','cancelled')),
 provider_reference text, requested_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 completed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL, requested_at timestamptz NOT NULL DEFAULT now(),
 completed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS jd_company_withdrawals_status_idx ON public.juladirect_company_withdrawals(status,requested_at DESC);
CREATE TABLE IF NOT EXISTS public.juladirect_backup_runs(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), source text NOT NULL DEFAULT 'scheduled' CHECK(source IN('scheduled','manual')),
 status text NOT NULL CHECK(status IN('running','completed','failed')), cloudinary_public_id text, resource_type text NOT NULL DEFAULT 'raw',
 storage_type text NOT NULL DEFAULT 'private', bytes bigint, checksum_sha256 text, table_count integer, row_count bigint,
 started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, error_message text);
CREATE INDEX IF NOT EXISTS jd_backup_runs_started_idx ON public.juladirect_backup_runs(started_at DESC);

ALTER TABLE public.seller_wallet_ledger_entries DROP CONSTRAINT IF EXISTS seller_wallet_ledger_entries_account_code_check;
ALTER TABLE public.seller_wallet_ledger_entries ADD CONSTRAINT seller_wallet_ledger_entries_account_code_check
 CHECK(account_code=ANY(ARRAY['gateway_clearing','seller_pending','seller_available','seller_payout_in_transit','seller_reserve','seller_cod_commission_reserved','platform_commission','delivery_payable','platform_expense','company_external_funding']));
ALTER TABLE public.seller_wallet_ledger_entries DROP CONSTRAINT IF EXISTS seller_wallet_ledger_entries_check1;
ALTER TABLE public.seller_wallet_ledger_entries ADD CONSTRAINT seller_wallet_ledger_entries_check1 CHECK(
 (account_code=ANY(ARRAY['seller_pending','seller_available','seller_payout_in_transit','seller_reserve','seller_cod_commission_reserved']) AND account_owner_id IS NOT NULL)
 OR (account_code=ANY(ARRAY['gateway_clearing','platform_commission','delivery_payable','platform_expense','company_external_funding']) AND account_owner_id IS NULL));
ALTER TABLE public.seller_wallet_ledger_batches DROP CONSTRAINT IF EXISTS seller_wallet_ledger_batches_source_type_check;
ALTER TABLE public.seller_wallet_ledger_batches ADD CONSTRAINT seller_wallet_ledger_batches_source_type_check
 CHECK(source_type=ANY(ARRAY['payment','delivery_release','payout_request','payout_success','payout_failure','refund','admin_adjustment','cod_reserve_fund','cod_reserve_deposit','cod_order_reserve','cod_order_release','cod_commission_capture','company_expense','company_withdrawal']));

ALTER TABLE public.juladirect_provider_balance_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.juladirect_company_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.juladirect_company_withdrawals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.juladirect_backup_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS jd_provider_admin_read ON public.juladirect_provider_balance_snapshots;
CREATE POLICY jd_provider_admin_read ON public.juladirect_provider_balance_snapshots FOR SELECT TO authenticated USING(public.is_juladirect_admin());
DROP POLICY IF EXISTS jd_expenses_admin_read ON public.juladirect_company_expenses;
CREATE POLICY jd_expenses_admin_read ON public.juladirect_company_expenses FOR SELECT TO authenticated USING(public.is_juladirect_admin());
DROP POLICY IF EXISTS jd_withdrawals_admin_read ON public.juladirect_company_withdrawals;
CREATE POLICY jd_withdrawals_admin_read ON public.juladirect_company_withdrawals FOR SELECT TO authenticated USING(public.is_juladirect_admin());
DROP POLICY IF EXISTS jd_backups_admin_read ON public.juladirect_backup_runs;
CREATE POLICY jd_backups_admin_read ON public.juladirect_backup_runs FOR SELECT TO authenticated USING(public.is_juladirect_admin());
GRANT SELECT ON public.juladirect_provider_balance_snapshots,public.juladirect_company_expenses,public.juladirect_company_withdrawals,public.juladirect_backup_runs TO authenticated;
GRANT ALL ON public.juladirect_provider_balance_snapshots,public.juladirect_company_expenses,public.juladirect_company_withdrawals,public.juladirect_backup_runs TO service_role;

CREATE OR REPLACE FUNCTION public.juladirect_treasury_report() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE s public.juladirect_provider_balance_snapshots%ROWTYPE;
 seller_due numeric(14,2):=0; delivery_due numeric(14,2):=0; commission numeric(14,2):=0; expenses numeric(14,2):=0;
 fees numeric(14,2):=0; refund_hold numeric(14,2):=0; expense_hold numeric(14,2):=0; expense_hold_modempay numeric(14,2):=0; withdrawal_hold numeric(14,2):=0;
 withdrawals_paid numeric(14,2):=0; ledger_cash numeric(14,2):=0; provider_total numeric(14,2):=0; variance numeric(14,2):=0;
 profit numeric(14,2):=0; cash_left numeric(14,2):=0; profit_left numeric(14,2):=0; can_withdraw numeric(14,2):=0;
 fresh boolean:=false; seller_rows jsonb:='[]'; payment_rows jsonb:='[]'; expense_rows jsonb:='[]'; withdrawal_rows jsonb:='[]'; backup_rows jsonb:='[]';
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 SELECT * INTO s FROM public.juladirect_provider_balance_snapshots ORDER BY observed_at DESC LIMIT 1;
 SELECT COALESCE(sum(credit-debit) FILTER(WHERE account_code IN('seller_pending','seller_available','seller_payout_in_transit','seller_reserve')),0),
  COALESCE(sum(credit-debit) FILTER(WHERE account_code='delivery_payable'),0),
  COALESCE(sum(credit-debit) FILTER(WHERE account_code='platform_commission' AND payment_id IS NOT NULL),0),
  COALESCE(sum(debit-credit) FILTER(WHERE account_code='platform_expense'),0),
  COALESCE(sum(debit-credit) FILTER(WHERE account_code='gateway_clearing'),0)
 INTO seller_due,delivery_due,commission,expenses,ledger_cash FROM public.seller_wallet_ledger_entries;
 SELECT COALESCE(COALESCE(sum(round(amount*0.0125,2)),0),0) INTO fees FROM public.juladirect_payments WHERE succeeded_at IS NOT NULL;
 SELECT COALESCE(sum(round(GREATEST(o.subtotal-o.discount_amount,0)*COALESCE(fs.commission_rate,5)/100*(c.requested_amount/NULLIF(p.amount,0)),2)),0)
 INTO refund_hold FROM public.order_refund_cases c JOIN public.orders o ON o.id=c.order_id JOIN public.juladirect_payments p ON p.id=c.payment_id
 CROSS JOIN public.juladirect_finance_settings fs WHERE c.status IN('requested','under_review','approved','provider_pending','failed') AND p.amount>0 AND fs.id=1;
 SELECT COALESCE(sum(amount),0),COALESCE(sum(amount) FILTER(WHERE payment_source='modempay'),0) INTO expense_hold,expense_hold_modempay FROM public.juladirect_company_expenses WHERE status='reserved';
 SELECT COALESCE(sum(total_charge),0) INTO withdrawal_hold FROM public.juladirect_company_withdrawals WHERE status='requested';
 SELECT COALESCE(sum(amount),0) INTO withdrawals_paid FROM public.juladirect_company_withdrawals WHERE status='completed';
 profit:=commission-fees-expenses; provider_total:=COALESCE(s.payout_balance,0)+COALESCE(s.settling_balance,0);
 variance:=provider_total-(ledger_cash-fees); fresh:=s.id IS NOT NULL AND s.observed_at>=now()-interval '30 minutes';
 cash_left:=COALESCE(s.payout_balance,0)-seller_due-delivery_due-refund_hold-expense_hold_modempay-withdrawal_hold;
 profit_left:=profit-withdrawals_paid-refund_hold-expense_hold-withdrawal_hold;
 IF fresh AND abs(variance)<=2 THEN can_withdraw:=GREATEST(0,LEAST(cash_left,profit_left)); END IF;

 SELECT COALESCE(jsonb_agg(jsonb_build_object('seller_id',x.account_owner_id,
  'seller_name',COALESCE(NULLIF(trim(COALESCE(p.first_name,'')||' '||COALESCE(p.last_name,'')),''),p.email,'Seller'),
  'pending',x.pending,'available',x.available,'in_transit',x.transit,'reserve',x.reserve,'total',x.pending+x.available+x.transit+x.reserve)
  ORDER BY x.pending+x.available+x.transit+x.reserve DESC),'[]') INTO seller_rows
 FROM (SELECT account_owner_id,
  COALESCE(sum(credit-debit) FILTER(WHERE account_code='seller_pending'),0)::numeric(14,2) pending,
  COALESCE(sum(credit-debit) FILTER(WHERE account_code='seller_available'),0)::numeric(14,2) available,
  COALESCE(sum(credit-debit) FILTER(WHERE account_code='seller_payout_in_transit'),0)::numeric(14,2) transit,
  COALESCE(sum(credit-debit) FILTER(WHERE account_code='seller_reserve'),0)::numeric(14,2) reserve
  FROM public.seller_wallet_ledger_entries WHERE account_owner_id IS NOT NULL GROUP BY account_owner_id HAVING sum(credit-debit)>0)x
 LEFT JOIN public.profiles p ON p.id=x.account_owner_id;

 SELECT COALESCE(jsonb_agg(r ORDER BY r->>'created_at' DESC),'[]') INTO payment_rows FROM (
  SELECT jsonb_build_object('order_number',o.order_number,
   'buyer',COALESCE(NULLIF(trim(COALESCE(b.first_name,'')||' '||COALESCE(b.last_name,'')),''),b.email,'Buyer'),
   'seller',COALESCE(NULLIF(trim(COALESCE(sp.first_name,'')||' '||COALESCE(sp.last_name,'')),''),sp.email,'Seller'),
   'amount',p.amount,'status',p.status,'seller_owned',COALESCE(a.seller_owned,0),
   'juladirect_commission',COALESCE(a.commission,0),'delivery_owned',COALESCE(a.delivery_owned,0),'created_at',p.created_at) r
  FROM public.juladirect_payments p JOIN public.orders o ON o.id=p.order_id
  LEFT JOIN public.profiles b ON b.id=p.buyer_id LEFT JOIN public.profiles sp ON sp.id=o.seller_id
  LEFT JOIN LATERAL (SELECT
   COALESCE(sum(credit-debit) FILTER(WHERE account_code IN('seller_pending','seller_available','seller_payout_in_transit','seller_reserve')),0)::numeric(14,2) seller_owned,
   COALESCE(sum(credit-debit) FILTER(WHERE account_code='platform_commission'),0)::numeric(14,2) commission,
   COALESCE(sum(credit-debit) FILTER(WHERE account_code='delivery_payable'),0)::numeric(14,2) delivery_owned
   FROM public.seller_wallet_ledger_entries e WHERE e.payment_id=p.id)a ON true
  WHERE p.status IN('succeeded','partially_refunded','refunded') ORDER BY p.created_at DESC LIMIT 30)q;
 SELECT COALESCE(jsonb_agg(to_jsonb(e) ORDER BY e.created_at DESC),'[]') INTO expense_rows
 FROM(SELECT id,amount,category,description,payment_source,status,provider_reference,created_at,paid_at FROM public.juladirect_company_expenses ORDER BY created_at DESC LIMIT 30)e;
 SELECT COALESCE(jsonb_agg(to_jsonb(w) ORDER BY w.requested_at DESC),'[]') INTO withdrawal_rows
 FROM(SELECT id,amount,fee_amount,payout_network,total_charge,purpose,status,provider_reference,requested_at,completed_at FROM public.juladirect_company_withdrawals ORDER BY requested_at DESC LIMIT 30)w;
 SELECT COALESCE(jsonb_agg(to_jsonb(b) ORDER BY b.started_at DESC),'[]') INTO backup_rows
 FROM(SELECT id,source,status,cloudinary_public_id,bytes,checksum_sha256,table_count,row_count,started_at,finished_at,error_message FROM public.juladirect_backup_runs ORDER BY started_at DESC LIMIT 20)b;
 RETURN jsonb_build_object('currency','GMD',
  'provider',jsonb_build_object('payout_balance',s.payout_balance,'settling_balance',s.settling_balance,'observed_at',s.observed_at,'fresh',fresh,'provider_total',provider_total),
  'ownership',jsonb_build_object('seller_liabilities',seller_due,'delivery_liabilities',delivery_due,'platform_commission',commission,
   'gateway_fee_estimate',fees,'paid_company_expenses',expenses,'paid_company_withdrawals',withdrawals_paid,'net_platform_profit',profit,
   'refund_commission_reserve',refund_hold,'reserved_expenses',expense_hold,'reserved_modempay_expenses',expense_hold_modempay,'pending_company_withdrawals',withdrawal_hold),
  'reconciliation',jsonb_build_object('ledger_cash',ledger_cash,'expected_provider_total',ledger_cash-fees,'actual_provider_total',provider_total,'variance',variance,'matched',s.id IS NOT NULL AND fresh AND abs(variance)<=2),
  'withdrawable',can_withdraw,
  'withdrawal_block_reason',CASE WHEN s.id IS NULL THEN 'Refresh the ModemPay balance first.' WHEN NOT fresh THEN 'ModemPay balance snapshot is older than 30 minutes. Refresh it.'
   WHEN abs(variance)>2 THEN 'ModemPay and the internal ledger do not reconcile. Investigate before withdrawing.'
   WHEN can_withdraw<=0 THEN 'No JulaDirect-owned funds are currently safe to withdraw.' ELSE NULL END,
  'seller_balances',seller_rows,'recent_payments',payment_rows,'expenses',expense_rows,'withdrawals',withdrawal_rows,'backups',backup_rows);
END $fn$;

CREATE OR REPLACE FUNCTION public.juladirect_admin_record_provider_balance(p_payout_balance numeric,p_settling_balance numeric DEFAULT 0,p_currency text DEFAULT 'GMD',p_payload jsonb DEFAULT '{}'::jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$ DECLARE v uuid; BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF p_payout_balance IS NULL OR p_payout_balance<0 OR COALESCE(p_settling_balance,0)<0 OR upper(COALESCE(p_currency,''))<>'GMD' THEN RAISE EXCEPTION 'Invalid ModemPay balance'; END IF;
 INSERT INTO public.juladirect_provider_balance_snapshots(payout_balance,settling_balance,currency,provider_payload,recorded_by)
 VALUES(round(p_payout_balance,2),round(COALESCE(p_settling_balance,0),2),'GMD',COALESCE(p_payload,'{}'),auth.uid()) RETURNING id INTO v; RETURN v;
END $fn$;

CREATE OR REPLACE FUNCTION public.juladirect_admin_add_company_expense(p_amount numeric,p_category text,p_description text,p_payment_source text DEFAULT 'modempay')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$ DECLARE v uuid; BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF p_amount IS NULL OR p_amount<=0 OR round(p_amount,2)<>p_amount OR length(trim(COALESCE(p_category,'')))<2 OR length(trim(COALESCE(p_description,'')))<3 OR lower(COALESCE(p_payment_source,'modempay')) NOT IN('modempay','external') THEN RAISE EXCEPTION 'Valid expense details and payment source are required'; END IF;
 INSERT INTO public.juladirect_company_expenses(amount,category,description,payment_source,created_by)
 VALUES(round(p_amount,2),left(trim(p_category),80),left(trim(p_description),500),lower(COALESCE(p_payment_source,'modempay')),auth.uid()) RETURNING id INTO v; RETURN v;
END $fn$;

CREATE OR REPLACE FUNCTION public.juladirect_admin_mark_company_expense_paid(p_expense_id uuid,p_reference text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$ DECLARE e public.juladirect_company_expenses%ROWTYPE; b uuid; BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 SELECT * INTO e FROM public.juladirect_company_expenses WHERE id=p_expense_id FOR UPDATE;
 IF NOT FOUND OR e.status<>'reserved' THEN RAISE EXCEPTION 'Expense is not awaiting payment'; END IF;
 INSERT INTO public.seller_wallet_ledger_batches(idempotency_key,source_type,source_id,description,created_by)
 VALUES('company-expense:'||e.id::text,'company_expense',e.id,'Company expense: '||e.category,auth.uid())
 ON CONFLICT(idempotency_key) DO NOTHING RETURNING id INTO b;
 IF b IS NULL THEN RAISE EXCEPTION 'Expense journal already exists'; END IF;
 INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,debit,currency) VALUES(b,'platform_expense',e.amount,'GMD');
 IF e.payment_source='modempay' THEN
  INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,credit,currency) VALUES(b,'gateway_clearing',e.amount,'GMD');
 ELSE
  INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,credit,currency) VALUES(b,'company_external_funding',e.amount,'GMD');
 END IF;
 UPDATE public.juladirect_company_expenses SET status='paid',provider_reference=NULLIF(trim(p_reference),''),paid_at=now(),updated_at=now() WHERE id=e.id;
 RETURN jsonb_build_object('success',true,'expense_id',e.id,'status','paid');
END $fn$;

CREATE OR REPLACE FUNCTION public.juladirect_admin_cancel_company_expense(p_expense_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$ BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 UPDATE public.juladirect_company_expenses SET status='cancelled',updated_at=now() WHERE id=p_expense_id AND status='reserved'; RETURN FOUND;
END $fn$;

CREATE OR REPLACE FUNCTION public.juladirect_admin_request_company_withdrawal(
 p_amount numeric,p_network text,p_fee_amount numeric,p_purpose text DEFAULT NULL,p_fee_quote jsonb DEFAULT '{}'::jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE r jsonb; available numeric(14,2); v uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF p_amount IS NULL OR p_amount<=0 OR round(p_amount,2)<>p_amount OR p_fee_amount IS NULL OR p_fee_amount<0
   OR round(p_fee_amount,2)<>p_fee_amount OR length(trim(COALESCE(p_network,'')))<2 THEN
  RAISE EXCEPTION 'Invalid withdrawal amount, network or fee quote';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('juladirect-company-withdrawal',0));
 r:=public.juladirect_treasury_report(); available:=COALESCE((r->>'withdrawable')::numeric,0);
 IF p_amount+p_fee_amount>available THEN
  RAISE EXCEPTION 'Withdrawal plus provider fee exceeds JulaDirect withdrawable budget: D %',to_char(available,'FM999999999990.00');
 END IF;
 INSERT INTO public.juladirect_company_withdrawals(amount,fee_amount,payout_network,fee_quote,purpose,requested_by)
 VALUES(round(p_amount,2),round(p_fee_amount,2),left(trim(p_network),40),COALESCE(p_fee_quote,'{}'::jsonb),
  COALESCE(NULLIF(trim(p_purpose),''),'JulaDirect company withdrawal'),auth.uid()) RETURNING id INTO v;
 RETURN v;
END $fn$;

CREATE OR REPLACE FUNCTION public.juladirect_admin_complete_company_withdrawal(
 p_withdrawal_id uuid,p_reference text,p_actual_fee numeric
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE w public.juladirect_company_withdrawals%ROWTYPE; b uuid;
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 IF length(trim(COALESCE(p_reference,'')))<3 OR p_actual_fee IS NULL OR p_actual_fee<0 OR round(p_actual_fee,2)<>p_actual_fee THEN
  RAISE EXCEPTION 'ModemPay reference and actual fee are required';
 END IF;
 SELECT * INTO w FROM public.juladirect_company_withdrawals WHERE id=p_withdrawal_id FOR UPDATE;
 IF NOT FOUND OR w.status<>'requested' THEN RAISE EXCEPTION 'Withdrawal is not awaiting completion'; END IF;
 w.fee_amount:=round(p_actual_fee,2);
 INSERT INTO public.seller_wallet_ledger_batches(idempotency_key,source_type,source_id,description,created_by)
 VALUES('company-withdrawal:'||w.id::text,'company_withdrawal',w.id,'JulaDirect company withdrawal',auth.uid())
 ON CONFLICT(idempotency_key) DO NOTHING RETURNING id INTO b;
 IF b IS NULL THEN RAISE EXCEPTION 'Withdrawal journal already exists'; END IF;
 INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,debit,currency) VALUES(b,'platform_commission',w.amount,'GMD');
 IF w.fee_amount>0 THEN INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,debit,currency) VALUES(b,'platform_expense',w.fee_amount,'GMD'); END IF;
 INSERT INTO public.seller_wallet_ledger_entries(batch_id,account_code,credit,currency) VALUES(b,'gateway_clearing',w.amount+w.fee_amount,'GMD');
 UPDATE public.juladirect_company_withdrawals SET status='completed',fee_amount=w.fee_amount,
  provider_reference=trim(p_reference),completed_by=auth.uid(),completed_at=now(),updated_at=now() WHERE id=w.id;
 RETURN jsonb_build_object('success',true,'withdrawal_id',w.id,'status','completed','actual_fee',w.fee_amount,'total_charge',w.amount+w.fee_amount);
END $fn$;

CREATE OR REPLACE FUNCTION public.juladirect_admin_cancel_company_withdrawal(p_withdrawal_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$ BEGIN
 IF auth.uid() IS NULL OR NOT public.is_juladirect_admin() THEN RAISE EXCEPTION 'Administrator access required'; END IF;
 UPDATE public.juladirect_company_withdrawals SET status='cancelled',updated_at=now() WHERE id=p_withdrawal_id AND status='requested'; RETURN FOUND;
END $fn$;

REVOKE ALL ON FUNCTION public.juladirect_treasury_report(),public.juladirect_admin_record_provider_balance(numeric,numeric,text,jsonb),
 public.juladirect_admin_add_company_expense(numeric,text,text,text),public.juladirect_admin_mark_company_expense_paid(uuid,text),public.juladirect_admin_cancel_company_expense(uuid),
 public.juladirect_admin_request_company_withdrawal(numeric,text,numeric,text,jsonb),public.juladirect_admin_complete_company_withdrawal(uuid,text,numeric),
 public.juladirect_admin_cancel_company_withdrawal(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.juladirect_treasury_report(),public.juladirect_admin_record_provider_balance(numeric,numeric,text,jsonb),
 public.juladirect_admin_add_company_expense(numeric,text,text,text),public.juladirect_admin_mark_company_expense_paid(uuid,text),public.juladirect_admin_cancel_company_expense(uuid),
 public.juladirect_admin_request_company_withdrawal(numeric,text,numeric,text,jsonb),public.juladirect_admin_complete_company_withdrawal(uuid,text,numeric),
 public.juladirect_admin_cancel_company_withdrawal(uuid) TO authenticated;

DO $cron$ DECLARE j bigint; BEGIN
 IF NOT EXISTS(SELECT 1 FROM vault.decrypted_secrets WHERE name='juladirect_daily_backup_cron_secret') THEN RAISE EXCEPTION 'Missing Vault secret juladirect_daily_backup_cron_secret'; END IF;
 FOR j IN SELECT jobid FROM cron.job WHERE jobname='juladirect-daily-cloudinary-backup' LOOP PERFORM cron.unschedule(j); END LOOP;
 PERFORM cron.schedule('juladirect-daily-cloudinary-backup','0 3 * * *',$cmd$
  SELECT net.http_post(url:='https://iwxcepbwmnnkxocskopx.supabase.co/functions/v1/juladirect-daily-backup',
   headers:=jsonb_build_object('Content-Type','application/json','x-juladirect-backup-secret',
   (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='juladirect_daily_backup_cron_secret')),
   body:='{"source":"scheduled"}'::jsonb);
 $cmd$);
END $cron$;
COMMIT;