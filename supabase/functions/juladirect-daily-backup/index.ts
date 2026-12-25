import postgres from "npm:postgres@3.4.5";
const cors={"Access-Control-Allow-Origin":"https://juladirect.com","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type, x-juladirect-backup-secret","Access-Control-Allow-Methods":"POST, OPTIONS","Vary":"Origin"};
const json=(x:unknown,s=200)=>new Response(JSON.stringify(x),{status:s,headers:{...cors,"Content-Type":"application/json","Cache-Control":"no-store"}});
const env=(n:string)=>Deno.env.get(n)||"",enc=new TextEncoder();
async function read(r:Response){const t=await r.text();try{return t?JSON.parse(t):{};}catch{return{};}}
function key(){const k=env("SUPABASE_SERVICE_ROLE_KEY")||env("SUPABASE_SERVICE_KEY");if(k)return k;try{const x=JSON.parse(env("SUPABASE_SECRET_KEYS"));return x.default||Object.values(x)[0]||"";}catch{return env("SUPABASE_SECRET_KEYS");}}
function b64(s:string){return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}
function hex(a:Uint8Array){return Array.from(a,x=>x.toString(16).padStart(2,"0")).join("");}
async function sha(algo:string,a:Uint8Array){const buffer=a.buffer.slice(a.byteOffset,a.byteOffset+a.byteLength) as ArrayBuffer;return new Uint8Array(await crypto.subtle.digest(algo,buffer));}
async function isAdmin(token:string){const base=env("SUPABASE_URL").replace(/\/$/,""),k=key();const u=await fetch(base+"/auth/v1/user",{headers:{apikey:k,Authorization:"Bearer "+token}});if(!u.ok)return false;const r=await fetch(base+"/rest/v1/rpc/juladirect_treasury_report",{method:"POST",headers:{apikey:k,Authorization:"Bearer "+token,"Content-Type":"application/json"},body:"{}"});return r.ok;}
function ident(s:string){return '"'+s.replace(/"/g,'""')+'"';}
async function run(source:"manual"|"scheduled"){
 const dbUrl=env("SUPABASE_DB_URL"),cloud=env("CLOUDINARY_CLOUD_NAME"),api=env("CLOUDINARY_API_KEY"),secret=env("CLOUDINARY_API_SECRET"),rawKey=env("JULADIRECT_BACKUP_ENCRYPTION_KEY");
 if(!dbUrl||!cloud||!api||!secret||!rawKey)throw new Error("Cloudinary or backup encryption configuration is missing.");
 const keyBytes=b64(rawKey);if(keyBytes.length!==32)throw new Error("Backup encryption key is invalid.");
 const db=postgres(dbUrl,{ssl:"require",max:1,prepare:false,connect_timeout:15});let id:string|null=null,assetId:string|null=null;
 try{
  const created=await db`INSERT INTO public.juladirect_backup_runs(source,status) VALUES(${source},'running') RETURNING id`;id=created[0].id;
  const snapshot=await db.begin(async tx=>{
   await tx.unsafe("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
   const names=await tx.unsafe("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name");
   const tables:Record<string,unknown[]>={};let rows=0;
   for(const n of names){const name=String(n.table_name);const q=await tx.unsafe("SELECT COALESCE(jsonb_agg(to_jsonb(t)),'[]'::jsonb) data FROM public."+ident(name)+" t");tables[name]=q[0]?.data||[];rows+=(tables[name] as unknown[]).length;}
   return {format:"juladirect-db-json-v1",created_at:new Date().toISOString(),schema:"public",tables,metadata:{table_count:names.length,row_count:rows}};
  });
  const plain=enc.encode(JSON.stringify(snapshot));if(plain.length>90*1024*1024)throw new Error("Backup exceeds the 90 MB Cloudinary upload safety limit.");
  const zipped=new Uint8Array(await new Response(new Blob([plain.buffer as ArrayBuffer]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const iv=crypto.getRandomValues(new Uint8Array(12)),aes=await crypto.subtle.importKey("raw",keyBytes.buffer as ArrayBuffer,{name:"AES-GCM"},false,["encrypt"]);
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv:iv.buffer as ArrayBuffer},aes,zipped.buffer as ArrayBuffer)),magic=enc.encode("JDBK1");
  const file=new Uint8Array(magic.length+iv.length+cipher.length);file.set(magic);file.set(iv,magic.length);file.set(cipher,magic.length+iv.length);
  const checksum=hex(await sha("SHA-256",file)),now=new Date(),stamp=now.toISOString().replace(/[:.]/g,"-"),publicId="juladirect/daily-backups/"+stamp+".jdbak",timestamp=Math.floor(now.getTime()/1000);
  assetId=publicId;
  const signature=hex(await sha("SHA-1",enc.encode("overwrite=false&public_id="+publicId+"&timestamp="+timestamp+"&type=private"+secret)));
  const form=new FormData();form.append("file",new Blob([file.buffer as ArrayBuffer],{type:"application/octet-stream"}),stamp+".jdbak");form.append("public_id",publicId);
  form.append("timestamp",String(timestamp));form.append("type","private");form.append("overwrite","false");form.append("api_key",api);form.append("signature",signature);
  const upload=await fetch("https://api.cloudinary.com/v1_1/"+encodeURIComponent(cloud)+"/raw/upload",{method:"POST",body:form}),up=await read(upload);
  if(!upload.ok)throw new Error("Cloudinary upload failed HTTP "+upload.status+": "+String(up?.error?.message||"unknown provider error"));
  if(up.public_id!==publicId||Number(up.bytes)!==file.length)throw new Error("Cloudinary upload metadata mismatch: expected "+publicId+" ("+file.length+" bytes), received "+String(up.public_id)+" ("+String(up.bytes)+" bytes).");
  const verify=await fetch("https://api.cloudinary.com/v1_1/"+encodeURIComponent(cloud)+"/resources/raw/private/"+publicId.split("/").map(encodeURIComponent).join("/"),{headers:{Authorization:"Basic "+btoa(api+":"+secret)}});
  const check=await read(verify);if(!verify.ok||check.public_id!==publicId||Number(check.bytes)!==file.length)throw new Error("Cloudinary private backup could not be verified.");
  await db`UPDATE public.juladirect_backup_runs SET status='completed',cloudinary_public_id=${publicId},bytes=${file.length},checksum_sha256=${checksum},table_count=${snapshot.metadata.table_count},row_count=${snapshot.metadata.row_count},finished_at=now() WHERE id=${id}`;
  return {success:true,backup_id:id,public_id:publicId,bytes:file.length,table_count:snapshot.metadata.table_count,row_count:snapshot.metadata.row_count,checksum_sha256:checksum};
 }catch(e){if(id){try{await db`UPDATE public.juladirect_backup_runs SET status='failed',cloudinary_public_id=COALESCE(cloudinary_public_id,${assetId}),finished_at=now(),error_message=${String((e as Error)?.message||e).slice(0,500)} WHERE id=${id}`;}catch{}}throw e;}
 finally{await db.end({timeout:5});}
}
Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});if(req.method!=="POST")return json({error:"Method not allowed"},405);
 const expected=env("JULADIRECT_BACKUP_CRON_SECRET"),supplied=req.headers.get("x-juladirect-backup-secret")||"";
 let source:"manual"|"scheduled"="scheduled";
 if(expected&&expected.length===supplied.length&&[...expected].every((c,i)=>c===supplied[i]))source="scheduled";
 else{const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");if(!token||!await isAdmin(token))return json({error:"Administrator access required"},401);source="manual";}
 try{return json(await run(source));}catch(e){return json({success:false,error:String((e as Error)?.message||"Backup failed").slice(0,500)},500);}
});