-- Treasury recipient-level delivery ownership breakdown.
-- Keeps delivery liabilities separate from seller merchandise balances and company profit.
CREATE OR REPLACE FUNCTION public.juladirect_treasury_report() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $fn$
DECLARE s public.juladirect_provider_balance_snapshots%ROWTYPE;
 seller_due numeric(14,2):=0; delivery_due numeric(14,2):=0; commission numeric(14,2):=0; expenses numeric(14,2):=0;
 fees numeric(14,2):=0; refund_hold numeric(14,2):=0; expense_hold numeric(14,2):=0; expense_hold_modempay numeric(14,2):=0; withdrawal_hold numeric(14,2):=0;
 withdrawals_paid numeric(14,2):=0; ledger_cash numeric(14,2):=0; provider_total numeric(14,2):=0; variance numeric(14,2):=0;
 profit numeric(14,2):=0; cash_left numeric(14,2):=0; profit_left numeric(14,2):=0; can_withdraw numeric(14,2):=0;
 fresh boolean:=false; seller_rows jsonb:='[]'; delivery_rows jsonb:='[]'; payment_rows jsonb:='[]'; expense_rows jsonb:='[]'; withdrawal_rows jsonb:='[]'; backup_rows jsonb:='[]';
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

 SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'recipient_id',x.account_owner_id,
  'recipient_name',COALESCE(NULLIF(trim(COALESCE(p.first_name,'')||' '||COALESCE(p.last_name,'')),''),p.email,'Unassigned delivery obligation'),
  'amount',x.amount
 ) ORDER BY x.amount DESC),'[]') INTO delivery_rows
 FROM (SELECT account_owner_id,COALESCE(sum(credit-debit),0)::numeric(14,2) amount
  FROM public.seller_wallet_ledger_entries WHERE account_code='delivery_payable'
  GROUP BY account_owner_id HAVING sum(credit-debit)>0)x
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
  'seller_balances',seller_rows,'delivery_balances',delivery_rows,'recent_payments',payment_rows,'expenses',expense_rows,'withdrawals',withdrawal_rows,'backups',backup_rows);
END $fn$;
