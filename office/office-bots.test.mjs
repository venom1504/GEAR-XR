import test from 'node:test';
import assert from 'node:assert/strict';
import {officeBots} from './office-bots.mjs';
import {createJournal} from './journal.mjs';
import {journalStore} from './journal-store.mjs';
test('host checks both destinations, handles outage and release and replays without duplicates',async t=>{
 const guild='1585597294575624275',ids=['1585597295829979238','1585598684111048714','1588051843085242378','1588059615332143154'];
 const env={GEAR_BOT_CONFIG:JSON.stringify({RENDER_DEPLOYS_READ:'fixture',DISCORD_JOURNAL_TOKEN:'x'.repeat(40),DISCORD_SITES_WEBHOOK:'https://discord.com/api/webhooks/1/x',DISCORD_RELEASE_WEBHOOK:'https://discord.com/api/webhooks/2/x'})};
 const journal=createJournal(journalStore({})),posts=[];
 let ref='a'.repeat(40),wrong=false;
 async function request(path,opt){
   const url=new URL(path),p=url.pathname;
   const send=Response.json.bind(Response);
   if(p.includes('/webhooks/')){
     const cid=wrong?'wrong':ids[p.endsWith('/1/x')?2:3];
     if(opt.method==='POST')posts.push(JSON.parse(opt.body));
     return send({id:'1',guild_id:guild,channel_id:cid});
   }
   if(p.includes('/deploys'))return send([{deploy:{id:'1',status:'live',commit:{id:ref}}}]);
   if(p.endsWith('/commits'))return send([{sha:ref,commit:{message:'test',author:{name:'Sam'}}}]);
   if(p.endsWith('/@me'))return send({flags:1<<18});
   if(p.endsWith(guild))return send({id:guild});
   if(p.endsWith('/channels'))return send(ids.map(id=>({id,guild_id:guild,name:'example',type:0})));
   if(p.includes('/threads/'))return send({threads:[]});
   if(p.endsWith('/messages'))return send(p.includes(ids[0])?[{id:'123456789012345678',channel_id:ids[0],author:{username:'user',id:ids[1]},timestamp:new Date().toISOString(),content:'test',type:0}]:[]);
   throw Error('unexpected URL');
 }
 let now=Date.now();t.mock.method(Date,'now',()=>now);
 const start=()=>officeBots(env,journal,request,async()=>{});
 let run=start();
 const cycle=(status='up')=>run([{name:'Main',status,checkedAt:++now,url:'https://example.org'},{name:'Prototype',status:'up',checkedAt:now,url:'https://example.org'}]);
 assert.equal((await cycle()).receipts.journal.count,1);
 await cycle('down');assert.equal(posts.length,0);
 await cycle('down');await cycle('down');assert.equal(posts.length,1);
 assert.deepEqual(posts[0].allowed_mentions.parse,['everyone']);
 await cycle();assert.equal(posts.length,2);
 ref='b'.repeat(40);now+=301000;await cycle();
 assert.equal(posts.length,4);
 run=start();assert.equal((await cycle()).receipts.journal.count,1);
 assert.equal((await journal.read({all:true})).entries.length,1);
 const config=JSON.parse(env.GEAR_BOT_CONFIG);delete config.RENDER_DEPLOYS_READ;
 env.GEAR_BOT_CONFIG=JSON.stringify(config);run=start();
 const fallback=await cycle();
 assert.equal(fallback.bots.deployments,false);
 assert.ok(fallback.bots.updates.running && fallback.bots.status.running);
 wrong=true;now+=301000;assert.equal((await cycle()).bots.status.running,false);
 assert.equal(posts.length,4);
});
