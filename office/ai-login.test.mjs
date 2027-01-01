import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { office } from './server.mjs';
import { extensionOrigin } from './browser-session.mjs';
import { projectGraph } from './public/network.js';
import { firingSources } from './public/achievements.js';

const key = () => randomBytes(32).toString('hex');
const hash = (x, encoding = 'hex') => createHash('sha256').update(x).digest(encoding);
const origin = 'https://example.org';
const redirect_uri = 'https://chatgpt.com/connector_platform_oauth_redirect';
const ui = { 'X-Gear-Browser': 'discover', 'X-Office-Visible': '1' };
const ext = { origin: extensionOrigin, 'X-Gear-Extension': '1' };
const bearer = token => ({authorization:'Bearer ' + token});
async function fixture(t) {
  const owner = key();
  const server = office({GEAR_ADMIN_HASH:hash(owner), GEAR_WORKER_HASH:hash(key()),
    GEAR_OWNER_NAME:'Ritvik', GEAR_OFFICE_URL:origin}, async () => {throw Error('offline');});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>{server.close(); server.closeAllConnections();});
  const base = 'http://127.0.0.1:' + server.address().port;
  async function req(path, headers={}, body, expected=200) {
    const form = body instanceof URLSearchParams;
    const r = await fetch(base+path, {
      method:body?'POST':'GET', redirect:'manual',
      headers:{origin,'Content-Type':form?'application/x-www-form-urlencoded':'application/json',...headers},
      body:form?body:JSON.stringify(body),
    });
    assert.equal(r.status,expected,path);
    return r;
  }
  async function authorize(write=true) {
    const {client_id} = await (await req('/oauth/register',{},
      {redirect_uris:[redirect_uri],token_endpoint_auth_method:'none'},201)).json();
    const verifier=key();
    const page=await req('/oauth/authorize?'+new URLSearchParams({
      client_id,redirect_uri,state:'test',response_type:'code',scope:'journal offline_access',
      code_challenge_method:'S256',code_challenge:hash(verifier,'base64url'),
    }));
    const cookie=page.headers.get('set-cookie').split(';')[0];
    const ticket=(await page.text()).match(/name="ticket" value="([^"]+)"/)[1];
    const approved=await req('/oauth/authorize',{cookie},new URLSearchParams({
      ticket,decision:'allow',key:owner,realName:'Ritvik',github:'venom1504',write:write?'yes':'no',
    }),303);
    const code=new URL(approved.headers.get('location')).searchParams.get('code');
    const exchange=(ok=true)=>req('/oauth/token',{},new URLSearchParams({
      grant_type:'authorization_code',client_id,code,redirect_uri,code_verifier:ok?verifier:key(),
    }),ok?200:400);
    return {cookie,exchange};
  }
  return {req,authorize,owner};
}

test('AI sign-in requires completed OAuth, never exposes owner tools and welcomes once',async t=>{
  const {req,authorize,owner}=await fixture(t);
  const {cookie,exchange}=await authorize();
  const view={...ui,cookie};
  assert.equal((await (await req('/api/state',view)).json()).role,'visitor');
  await exchange();
  const res=await req('/api/state',view);
  const session=res.headers.get('set-cookie');
  assert.match(session,/HttpOnly; SameSite=Lax.*Secure/);
  const data=await res.json();
  assert.equal(data.connection,'ChatGPT');
  assert.equal(data.role,'member');
  assert.equal(data.browser.name,'Ritvik');
  assert.equal(data.invites,undefined);
  assert.ok(!JSON.stringify(data).includes(owner));
  const headers={cookie:session.split(';')[0],'X-Gear-Browser':data.browser.tag};
  assert.equal((await (await req('/api/state',headers)).json()).connection,undefined);
  assert.equal((await (await req('/api/state',{cookie})).json()).role,'visitor');
  await req('/api/state',{...view,origin:'https://other.example'},undefined,403);
  await req('/api/invite',headers,{role:'member'},403);
  await req('/api/journal/search',{'X-Gear-Browser':data.browser.tag},{},401);
  const search=await (await req('/api/journal/search',headers,{})).json();
  assert.equal(search.chat,false);
  assert.equal(search.connections,undefined);
  const failed=await authorize();
  await failed.exchange(false);
  assert.equal((await (await req('/api/state',headers)).json()).browser.tag,data.browser.tag);
  const out=await req('/api/leave',headers,{id:'synthetic-browser',signOut:true});
  assert.equal(out.headers.getSetCookie().length, 2);
  assert.ok(out.headers.getSetCookie().every(s=>s.includes('Max-Age=0')));
  await req('/api/journal/search',headers,{},401);
  assert.equal((await (await req('/api/state',view)).json()).role,'visitor');
});

test('selected chat → saved once → matching AI signal only, reconnect invalidates old browser and upload',async t=>{
  const {req,authorize}=await fixture(t);
  const {cookie,exchange}=await authorize();
  await exchange();
  const data=await (await req('/api/state',{...ui,cookie})).json();
  const headers={cookie:'__Host-gear-view='+cookie.split('=')[1],'X-Gear-Browser':data.browser.tag};
  const provider='ChatGPT',nonce=randomUUID();
  const pair='/api/ai-upload-code',upload='/api/chat-journal';
  await req(pair,{cookie,...ext,origin:'https://other.example'},{provider},403);
  await req(pair,ext,{provider},401);
  await req(pair,{cookie,...ext},{provider:'Claude'},401);
  const {code}=await (await req(pair,{cookie,...ext},{provider})).json();
  await req(upload,bearer(code),{provider:'Claude',nonce},403);
  await req(upload,bearer(code),{provider,nonce});
  const message={nonce,turn:key(),role:'User',text:'Harmless test marker GXexample592'};
  const one=await (await req(upload,bearer(code),message)).json();
  assert.equal((await (await req(upload,bearer(code),message)).json()).id,one.id);
  const saved=await (await req('/api/journal/search',headers,{q:'GXexample592'})).json();
  assert.equal(saved.total,1);
  assert.equal(saved.entries[0].author,'Ritvik · ChatGPT · '+data.browser.tag);
  const map=await (await req('/api/connections',headers)).json();
  assert.ok(!JSON.stringify(map).includes(message.text));
  const row=map.find(r=>r.id===one.id);
  assert.equal(row.connectionId,'run:office:ai:'+data.browser.tag);
  assert.deepEqual([...firingSources(projectGraph(map),[row])],[row.connectionId]);
  const next=await authorize(false);
  await next.exchange();
  await req(upload,bearer(code),{...message,turn:key()},401);
  await req('/api/journal/search',headers,{},401);
  await req(pair,{cookie:next.cookie,...ext},{provider},403);
  const state=await (await req('/api/state',{...ui,cookie:next.cookie})).json();
  assert.equal(state.agents.length,1);
  assert.notEqual(state.browser.tag,data.browser.tag);
});
