import { issuer, publishableKey } from './clerk.js'
import { randomBytes } from 'node:crypto'
import type { Context } from 'hono'

export function docs(c:Context) {
  const nonce = randomBytes(18).toString('base64')
  const clerk = new URL(issuer).origin
  const key = /^pk_(test|live)_[A-Za-z0-9_-]+$/.test(publishableKey) ? publishableKey : ''
  c.header('Cache-Control','no-store')
  c.header('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}' ${clerk} https://challenges.cloudflare.com; style-src 'unsafe-inline'; connect-src 'self' ${clerk}; img-src 'self' data: https://img.clerk.com ${clerk}; frame-src ${clerk} https://challenges.cloudflare.com; font-src 'self' data:; worker-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`)
  return c.html(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>API explorer · Jinwookie Golf</title>
<style nonce="${nonce}">
[hidden]{display:none!important}*{box-sizing:border-box}body{margin:0;background:#f5f7f2;color:#183c32;font:15px/1.5 system-ui}main{max-width:1150px;margin:auto;padding:32px 4%}
header{display:flex;gap:12px;align-items:center;border-bottom:1px solid #cad8cf;padding-bottom:20px}
svg{width:38px}small,strong{font-weight:700;letter-spacing:.07em;font-size:12px}
h1{font-size:clamp(26px,4vw,40px);letter-spacing:-.045em;margin:22px 0}
section{display:grid;grid-template-columns:235px minmax(0,1fr);gap:28px}
nav{display:flex;flex-direction:column;gap:4px}strong{display:block;margin:14px 0 6px;color:#51685e}
main button,main input,main textarea{font:inherit;color:inherit;border-radius:9px;padding:10px 12px;border:1px solid #c4d2ca;background:white;max-width:100%}
button{cursor:pointer;font-weight:600}nav button{text-align:left;background:transparent;border:0}nav button[aria-pressed=true]{background:#d9eddd}button:hover{filter:brightness(.95)}button:disabled{opacity:.55}b{display:inline-block;width:44px;font: bold 12px monospace;color:#11704d}b.write{color:#93411a}
article{min-width:0;background:white;border:1px solid #dbe3dc;border-radius:16px;padding:clamp(15px,3vw,28px)}
h2,textarea,pre,code{font:14px/1.6 monospace;overflow-wrap:anywhere}h2{font-weight:bold;font-size:17px;margin:0}p{color:#4c635c}main label{display:block;font-weight:600;margin:12px 0}main input,main textarea{display:block;width:100%;margin-top:6px;font-weight:400}
#fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
#send{background:#126149;color:white;padding:12px 22px;border:0;margin:10px 0}
pre{background:#102f29;color:#d6f4dd;padding:18px;border-radius:10px;white-space:pre-wrap;max-height:520px;overflow:auto}
#status{float:right;letter-spacing:0}code{display:block;background:#f0f4ef;padding:10px;border-radius:7px}
@media(max-width:680px){section{display:block}nav{display:grid;grid-template-columns:1fr 1fr;margin-bottom:20px}nav strong{grid-column:1/-1}nav button{font-size:13px;padding:8px 3px}}
</style></head><body><main>
<header><svg viewBox="0 0 40 40" aria-hidden="true"><ellipse cx="19" cy="33" rx="17" ry="5" fill="#99c85a"/><path d="M16 33V3" stroke="#183c32" stroke-width="2"/><path d="M17 3L35 9L17 16Z" fill="#126149"/></svg><small>JINWOOKIE GOLF &nbsp; / &nbsp; DEVELOPER TOOLS</small></header>
<h1>API explorer</h1>
<section><nav aria-label="Endpoints"></nav>
<article><h2 id="route"></h2><p id="help"></p><div id="fields"></div>
<div id="auth" hidden><p id="account" role="status">Loading Clerk…</p>
<button id="login" disabled>Sign in with Clerk</button>
<button id="logout" hidden>Sign out</button></div>
<label id="bodyLabel" hidden>JSON body<textarea rows="9" spellcheck="false" id="body"></textarea></label>
<p id="warning" hidden>Writes change the connected database, including production if configured.</p>
<code id="url"></code><button id="send">Send request</button>
<div><strong id="status" role="status"></strong><strong>RESPONSE</strong></div>
<pre id="output" tabindex="0"></pre>
</article></section></main>
<script nonce="${nonce}">
const el=id=>document.getElementById(id)
const endpoints=[
['GET','Health','/health','Reports the configured source. Use Courses to verify a database read.'],
['GET','Courses','/courses','List Bergen County 18-hole courses. Use a returned id in Course details.'],
['GET','Playable courses','/courses/catalog','List playable courses with complete tee scorecards, including pars and yards in hole order.'],
['GET','Course details','/courses/{courseId}','Get the address and contact details for one course.'],
['GET','Tee boxes','/courses/{courseId}/tees','Compare total yards, pars, ratings and slopes. Missing ratings are null.'],
['GET','Scorecard','/courses/{courseId}/scorecard','Leave tee blank for all tees. The pars and yards arrays start at hole 1.','tee'],
['GET','Round history','/rounds','Lists up to 50 of your rounds. Use the returned before cursor for the next page.','before'],
['GET','Round details','/rounds/{roundId}','Read saved holes and round statistics. Copy an id from Round history or start a round.'],
['PUT','Create or replace round','/rounds/{roundId}','Use a new UUID and expected null to create. To replace, send the complete data from Round details plus its current version as expected.',null,{courseId:'overpeck',color:'white',playedOn:new Date().toISOString().slice(0,10),expected:null,finished:false,scores:[],tracks:[]}],
['PATCH','Edit scorecard','/rounds/{roundId}','Copy scoreVersion from Round details into expected. Replace a hole or set change to {"finished":true}. Reload on 409.',null,{expected:'',change:{number:1,score:{strokes:4}}}],
['POST','Start round','/rounds','Creates a new round each time. Use a course ID, tee color and date played (YYYY-MM-DD).',null,{courseId:'overpeck',color:'white',playedOn:new Date().toISOString().slice(0,10)}],
['PUT','Finish round','/rounds/{roundId}/finish','Mark a round finished with any number of saved holes.'],
['PUT','Save hole','/rounds/{roundId}/holes/{number}','Replaces this hole. Strokes include penalties. Omitted stats are cleared. Drive accepts hit, left, right, short, long or miss. Omit drive on par 3s. Set gir to true or false for green in regulation. When false, girMiss can be left, right, short or long.',null,{strokes:6,putts:2,drive:'right',gir:false,chips:1,greensideBunkerShots:0,penalties:1}]
]
let current,params={},roundId=''
function reset(){el('status').textContent='';el('output').textContent='Send a request to see the response.'}
let sessionId, generation=0
function clearSession(){
 generation++; roundId=''
 if(params.roundId)params.roundId.value=''
 if(current[2].startsWith('/rounds'))select(current)
}
function updateAccount({session,user}){
 if(sessionId!==session?.id) clearSession()
 sessionId=session?.id
 el('account').textContent=sessionId?'Signed in as '+(user?.primaryEmailAddress?.emailAddress||user?.id):'Sign in to use scoring endpoints.'
 el('login').hidden=!!sessionId
 el('login').disabled=false
 el('logout').hidden=!sessionId
}
function unavailable(){el('account').textContent='Clerk unavailable. Reload to retry.'}
el('login').onclick=()=>window.Clerk.openSignIn({forceRedirectUrl:location.origin+'/docs',signUpForceRedirectUrl:location.origin+'/docs'})
el('logout').onclick=async()=>{
 clearSession()
 try{await window.Clerk.signOut()}catch{el('account').textContent='Sign out failed. Please retry.'}
}
window.addEventListener('pagehide',clearSession)
function initClerk(){
 const sdk=document.createElement('script')
 sdk.src='${clerk}/npm/@clerk/clerk-js@5/dist/clerk.browser.js'
 sdk.dataset.clerkPublishableKey='${key}'
 sdk.crossOrigin='anonymous'
 sdk.onerror=unavailable
 sdk.onload=async()=>{
   try{
     await window.Clerk.load({telemetry:{disabled:true}})
     window.Clerk.addListener(updateAccount)
     updateAccount(window.Clerk)
   }catch{unavailable()}
 }
 document.head.append(sdk)
}
function url(){
 const [method,,path,,query]=current
 let target='/api'+path.replace(/[{]([a-zA-Z]+)[}]/g,(key,name)=>encodeURIComponent(params[name].value.trim())||key)
 if(query && params[query].value.trim()) target+='?'+query+'='+encodeURIComponent(params[query].value.trim())
 el('url').textContent=method+' '+location.origin+target
 return target
}
function select(row){
 current=row
 const [method,,path,help,query,body]=row
 document.querySelectorAll('nav button').forEach((b,i)=>b.setAttribute('aria-pressed',String(endpoints[i]===row)))
 el('route').textContent=method+' /api'+path
 el('help').textContent=help
 el('fields').replaceChildren()
 params={}
 const names=Array.from(path.matchAll(/[{]([a-zA-Z]+)[}]/g),m=>m[1])
 if(query)names.push(query)
 for(const name of names){
   const label=document.createElement('label')
   label.textContent=name+(name===query?' (optional)':'')
   const input=params[name]=document.createElement('input')
   input.value=({courseId:'overpeck',roundId,number:'1'})[name]||''
   input.oninput=url
   label.append(input);el('fields').append(label)
 }
 el('auth').hidden=!path.startsWith('/rounds')
 el('bodyLabel').hidden=el('warning').hidden=!body
 el('body').value=body?JSON.stringify(body,null,2):''
 reset();url()
}
endpoints.forEach((row,i)=>{
 const nav=document.querySelector('nav')
 if(i===0||row[2].startsWith('/rounds')&&!endpoints[i-1][2].startsWith('/rounds')){const title=document.createElement('strong');title.textContent=i?'PRIVATE · CLERK':'PUBLIC';nav.append(title)}
 const btn=document.createElement('button'),verb=document.createElement('b')
 verb.textContent=row[0];if(row[0]!=='GET')verb.className='write'
 btn.append(verb,row[1]);btn.onclick=()=>select(row);nav.append(btn)
})
select(endpoints[0])
initClerk()
el('send').onclick=async()=>{
 const [method,,path,,,write]=current
 const target=url(),headers={},started=generation,session=window.Clerk?.session
 reset()
 try{
   if(target.includes('{')||Object.values(params).some(p=>/^\\.{1,2}$/.test(p.value.trim())))throw Error('Enter valid path parameters.')
   if(params.number&&!/^(?:[1-9]|1[0-8])$/.test(params.number.value))throw Error('Enter a hole from 1 to 18.')
   if(path.startsWith('/rounds')){
     if(!session)throw Error('Sign in with Clerk first.')
   }
   let body
   if(write){
     body=JSON.stringify(JSON.parse(el('body').value))
     headers['Content-Type']='application/json'
     if(!confirm((method==='POST'?'Create a real round on ':'Replace the saved stats at ')+location.origin+target+'?'))return
   }
   document.querySelectorAll('main button:not(#login):not(#logout),main input,main textarea').forEach(b=>b.disabled=true)
   el('status').textContent='Sending…'
   if(path.startsWith('/rounds')){
     const token=await session.getToken()
     if(started!==generation)return
     if(!token)throw Error('Session expired. Please sign in again.')
     headers.Authorization='Bearer '+token
   }
   const res=await fetch(target,{method,body,headers,credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)})
   const text=await res.text()
   if(started!==generation)return
   el('status').textContent='HTTP '+res.status
   el('output').textContent=text
   if(res.headers.get('content-type')?.includes('application/json')){
     const data=JSON.parse(text)
     if(method==='POST'&&res.ok)roundId=data.id
     el('output').textContent=JSON.stringify(data,null,2)
   }
 }catch(e){el('status').textContent='Request error';el('output').textContent=e.message}
 finally{document.querySelectorAll('main button:not(#login):not(#logout),main input,main textarea').forEach(b=>b.disabled=false)}
}
</script></body></html>`)
}
