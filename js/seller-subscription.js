/* JulaDirect seller subscription and promotional entitlement */
(() => {
"use strict";
const $=id=>document.getElementById(id), money=v=>"D "+Number(v||0).toLocaleString();
function fail(message){$("subscriptionLoading").hidden=true;$("subscriptionError").hidden=false;$("subscriptionError").textContent=message||"We couldn’t load your subscription. Please refresh.";}
async function init(){
if(window.GamBasketGuard?.gatePage&&!await window.GamBasketGuard.gatePage("seller"))return;
const client=window.supabaseClient||window.GamBasketAuth?.getClient?.();if(!client)return fail("Your seller account could not be connected. Please sign in again.");
try{
const {data,error}=await client.rpc("get_my_seller_entitlement");if(error)throw error;if(!data)throw new Error("Your seller plan is not available.");
const free=data.free_promotion===true,name=data.name||(free?"Max":"Starter"),limit=Number(data.active_listing_limit||0);
$("subscriptionPlanName").textContent=free?"Max Plan — Free Access":name+" Plan";
$("subscriptionDescription").textContent=free?"You have full Max seller access at no cost while JulaDirect’s free seller promotion is active. No subscription payment is required.":(data.description||"Your current seller plan and billing status.");
$("subscriptionBadge").textContent=free?"MAX ACCESS INCLUDED":"CURRENT PLAN";
$("subscriptionStats").innerHTML=[["Monthly subscription",free?"FREE":money(data.monthly_fee)],["Marketplace commission",free?"0%":Number(data.commission_rate||0)+"%"],["Active product limit",limit.toLocaleString()],["Payment due",free?"D 0":money(data.monthly_fee)]].map(([a,b])=>'<div class="sub-stat"><small>'+a+'</small><strong>'+b+'</strong></div>').join("");
$("subscriptionNotice").textContent=free?"No subscription payment or renewal is due while this promotion is active. Max access is applied automatically to eligible seller accounts. When the promotion is switched off, normal seller plan and pricing rules resume. Your orders, payment records and seller balances are not changed.":"The free seller promotion is currently off. Standard seller plan pricing applies. Subscription billing and plan changes are managed by JulaDirect.";
$("subscriptionLoading").hidden=true;$("subscriptionContent").hidden=false;
if(window.GamBasketSeller){const seller=window.GamBasketSeller;seller.freeSellerPromotion=free;seller.effectivePlan=data;if(free){seller.plans.max={id:"max",name:"Max",monthlyFee:0,commissionRate:0,maxActiveProducts:limit,description:data.description};const getPlan=seller.getCurrentPlan.bind(seller),getRate=seller.getCommissionRate.bind(seller),getStatus=seller.getPlanStatusText.bind(seller);seller.getCurrentPlan=s=>s&&seller.freeSellerPromotion?seller.plans.max:getPlan(s);seller.getCommissionRate=s=>s&&seller.freeSellerPromotion?0:getRate(s);seller.getPlanStatusText=s=>s&&seller.freeSellerPromotion?"Max Plan — Free Access":getStatus(s);}}
}catch(e){console.error("Seller subscription:",e);fail(e.message);}
}
document.addEventListener("DOMContentLoaded",init);
})();