// Cuentas sintéticas autorizadas en almacén DPAPI; nunca imprime datos, tokens ni contraseñas.
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { readVault, ref } from './academic-private.mjs';
import { elevarAdministrador } from './validar-cuentas-academicas.mjs';

const baseline = process.argv.includes('--baseline');
const base = 'https://dent-ai-five.vercel.app';
const config = parseEnv(readFileSync('.env.vercel-production','utf8'));
const url = config.NEXT_PUBLIC_SUPABASE_URL, key = config.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
if (url !== `https://${ref}.supabase.co` || !key) throw new Error('PROJECT_MISMATCH');
const vault = readVault();
if (vault.ref !== ref || !vault.accounts.every(a => a.alias && a.id)) throw new Error('VAULT_MISMATCH');
const user = () => createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const report = { date: new Date().toISOString(), base, ref, baseline, tests: [] };
async function check(name, work) {
  try { await work(); report.tests.push({ name, ok:true }); console.log('PASS '+name); }
  catch { report.tests.push({ name, ok:false }); console.log('FAIL '+name); }
}
const sessions = {};
async function api(path, client) {
  const session = client ? (await client.auth.getSession()).data.session : null;
  const response = await fetch(base+path,{headers:session?{Authorization:`Bearer ${session.access_token}`}:{},signal:AbortSignal.timeout(20000)});
  return { status:response.status, body:await response.json().catch(()=>null) };
}
await check('sin sesión no hay acceso administrativo',async()=>{
  if ((await api('/api/administracion/acceso')).status!==401) throw new Error();
});
for (const alias of ['paciente_a','paciente_b','odontologo_a','administrador_qa']) await check('login real '+alias,async()=>{
  const account=vault.accounts.find(a=>a.alias===alias); if(!account)throw new Error();
  const client=user(), result=await client.auth.signInWithPassword({email:account.email,password:account.password});
  if(result.error||result.data.user.id!==account.id)throw new Error(); sessions[alias]=client;
});
await check('paciente sin acceso a administración',async()=>{
  if(!sessions.paciente_a||(await api('/api/administracion/acceso',sessions.paciente_a)).status!==403)throw new Error();
});
await check('superusuario AAL1 rechazado',async()=>{
  if(!sessions.administrador_qa||(await api('/api/administracion/acceso',sessions.administrador_qa)).status!==403)throw new Error();
});
await check('superusuario con MFA real AAL2 autorizado',async()=>{
  const account=vault.accounts.find(a=>a.alias==='administrador_qa');
  if(!account.factorId||!account.totpSecret)throw new Error();
  sessions.administrador_qa=await elevarAdministrador(vault,{user});
  if((await api('/api/administracion/acceso',sessions.administrador_qa)).status!==200)throw new Error();
});
for(const [alias,path] of [['paciente_a','/api/clinical/patients/me'],['paciente_a','/api/clinical/access-grants'],['odontologo_a','/api/professional/me'],['odontologo_a','/api/professional/patients'],['odontologo_a','/api/professional/requests']]) await check('BFF real '+alias+' '+path,async()=>{
  if(!sessions[alias])throw new Error(); const result=await api(path,sessions[alias]);
  if(result.status!==200||result.body?.ok!==true)throw new Error();
});
if(!baseline)await check('consulta profesional protegida en Production',async()=>{
  const result=await api('/api/administracion/profesionales',sessions.administrador_qa);
  if(result.status!==200||result.body?.ok!==true||!Array.isArray(result.body.profesionales))throw new Error();
});
mkdirSync('reports',{recursive:true});
writeFileSync(`reports/pr131-production${baseline?'-baseline':''}.json`,JSON.stringify(report,null,2)+'\n');
if(report.tests.some(t=>!t.ok))process.exitCode=1;
