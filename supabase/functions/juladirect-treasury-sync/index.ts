const cors={"Access-Control-Allow-Origin":"https://juladirect.com","Access-Control-Allow-Headers":"authorization, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const env=(n:string)=>Deno.env.get(n)||"";
async function body(r:Response){const t=await r.text();try{return t?JSON.parse(t):{};}catch{return{};}}
function key(){const k=env("SUPABASE_SERVICE_ROLE_KEY")||env("SUPABASE_SERVICE_KEY");if(k)return k;try{const x=JSON.parse(env("SUPABASE_SECRET_KEYS"));return x.default||Object.values(x)[0]||"";}catch{return env("SUPABASE_SECRET_KEYS");}}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 try{
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\\s+/i,""),k=key(),base=env("SUPABASE_URL").replace(/\\/$/,"");
  if(!token)return json({error:"Authentication required"},401);
  const u=await fetch(base+"/auth/v1/user",{headers:{apikey:k,Authorization:"Bearer "+token}});if(!u.ok)return json({error:"Invalid session"},401);
  const auth=await fetch(base+"/rest/v1/rpc/juladirect_treasury_report",{method:"POST",headers:{apikey:k,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}"});
  if(!auth.ok)return json({error:"Administrator access required"},403);
  const api=env("MODEMPAY_API_KEY");if(!api)return json({error:"ModemPay API key is not configured"},503);
  const res=await fetch((env("MODEMPAY_BASE_URL")||"https://api.modempay.com").replace(/\\/$/,"")+"/v1/balances",{headers:{Authorization:"Bearer "+api,Accept:"application/json"},signal:AbortSignal.timeout(12000)});
  const raw=await body(res),d=raw?.data?.data||raw?.data||raw;
  if(!res.ok)return json({error:"ModemPay balance request failed",provider_status:res.status},502);
  const available=Number(d?.available_balance??d?.payout_balance),pending=Number(d?.pending_balance??d?.settlement_balance??d?.pending_settlement_balance??0),currency=String(d?.currency||"GMD").toUpperCase();
  if(!Number.isFinite(available)||available<0||!Number.isFinite(pending)||pending<0||currency!=="GMD")return json({error:"Unrecognised ModemPay GMD balance response; no snapshot saved."},502);
  const saved=await fetch(base+"/rest/v1/rpc/juladirect_admin_record_provider_balance",{method:"POST",headers:{apikey:k,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify({p_available:available,p_pending:pending,p_currency:currency,p_payload:{provider:"ModemPay",currency,available_balance:available,pending_balance:pending}})});
  if(!saved.ok)return json({error:"Balance fetched but snapshot could not be saved"},500);
  return json({success:true,available_balance:available,pending_balance:pending,currency,observed_at:new Date().toISOString()});
 }catch(e){return json({error:String((e as Error)?.message||"Balance refresh failed").slice(0,300)},502);}
});