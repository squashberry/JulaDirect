/* JulaDirect Ads: sign in / create account (same JulaDirect accounts; session is shared across juladirect.com subdomains). */
(function(){
  var A=window.Ads, q=new URLSearchParams(location.search), next=A.safeNext(q.get("next"),A.base+"app/"), mode="in";
  var $=function(i){return document.getElementById(i)};
  function show(msg,ok){var e=$("e"),k=$("ok");e.hidden=true;k.hidden=true;if(!msg)return;(ok?k:e).textContent=msg;(ok?k:e).hidden=false;}
  function setMode(m){mode=m;$("tabIn").setAttribute("aria-selected",m==="in");$("tabUp").setAttribute("aria-selected",m==="up");$("nameF").hidden=m==="in";$("pwH").hidden=m==="in";
    $("ttl").textContent=m==="in"?"Sign in":"Create your account";$("go").textContent=m==="in"?"Sign in":"Create account";$("pw").autocomplete=m==="in"?"current-password":"new-password";show("");}
  $("tabIn").onclick=function(){setMode("in")};$("tabUp").onclick=function(){setMode("up")};
  if(q.get("mode")==="signup")setMode("up");
  A.session().then(function(s){if(s)location.replace(next)}).catch(function(){});
  $("google").onclick=async function(){try{var c=await A.client();var r=await c.auth.signInWithOAuth({provider:"google",options:{redirectTo:location.origin+A.base+"login.html?next="+encodeURIComponent(next)}});if(r.error)throw r.error;}catch(e){show(A.friendly(e));}};
  $("f").onsubmit=async function(ev){ev.preventDefault();show("");var em=$("em").value.trim(),pw=$("pw").value;
    if(!/^\S+@\S+\.\S+$/.test(em))return show("Enter a valid email address.");
    if(pw.length<8)return show(mode==="up"?"Use a password with at least 8 characters.":"Enter your password.");
    var b=$("go");b.disabled=true;var t=b.textContent;b.textContent="Please wait…";
    try{var c=await A.client();
      if(mode==="in"){var r=await c.auth.signInWithPassword({email:em,password:pw});if(r.error)throw r.error;location.replace(next);return;}
      var r2=await c.auth.signUp({email:em,password:pw,options:{data:{full_name:$("nm").value.trim()},emailRedirectTo:location.origin+A.base+"login.html?next="+encodeURIComponent(next)}});
      if(r2.error)throw r2.error;
      if(r2.data&&r2.data.session){location.replace(next);return;}
      show("Check your email to confirm your account, then sign in.",true);
    }catch(e){var m=String(e&&e.message||"");show(/Invalid login/i.test(m)?"That email and password don't match.":/already registered/i.test(m)?"That email already has an account. Sign in instead.":A.friendly(e));}
    b.disabled=false;b.textContent=t;};
})();
