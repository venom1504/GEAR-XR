import {scheduler} from './scheduler/office.mjs';
import {api,scan,monitor as origin} from './discord-journal.mjs';
const guild='1585597294575624275';
const ids=['1585597295829979238','1585598684111048714','1588051843085242378','1588059615332143154'];
const services={Main:['srv-dbh9tq2fngtc73b26ecg','dist'],Prototype:['srv-dc30jre1egvs7382rdug','protooype/dist']};
const sha=/^[a-f0-9]{40}$/;
export function configuration(env){
 if(!env.GEAR_BOT_CONFIG)return env;
 const c=JSON.parse(env.GEAR_BOT_CONFIG);
 if(c.GEAR_JOURNAL_REPO!=='venom1504/gear-xr-journal'||!c.GEAR_JOURNAL_KEY||!c.GEAR_JOURNAL_SSH)
   throw Error('Missing encrypted journal');
 return {...env,GEAR_JOURNAL_KEY:c.GEAR_JOURNAL_KEY,GEAR_JOURNAL_SSH:c.GEAR_JOURNAL_SSH,GEAR_JOURNAL_REPO:c.GEAR_JOURNAL_REPO};
}
export function officeBots(env,journal,request=fetch,delay){
 const cfg=JSON.parse(env.GEAR_BOT_CONFIG);
 const remote=scheduler(env,request);
 const get=api(cfg.DISCORD_JOURNAL_TOKEN,request,delay);
 const channels={status:ids[2],updates:ids[3]};
 const hooks={status:cfg.DISCORD_SITES_WEBHOOK,updates:cfg.DISCORD_RELEASE_WEBHOOK};
 const receipts={},cursors={},states={},health={},known=new Set();
 let ready=false,archivedAt=0,lastCode=0,active;
 async function json(url,headers={},opts={}){
   const res=await request(url,{...opts,headers,signal:AbortSignal.timeout(12000),redirect:'error'});
   if(!res.ok) throw Error('Service unavailable');
   return res.json();
 }
 async function destination(key){
   const hook=hooks[key];
   if(!/^https:\/\/discord\.com\/api\/(v10\/)?webhooks\/\d+\/[\w-]+$/.test(hook))throw Error('Bad endpoint');
   const info=await json(hook);
   if(info.channel_id!==channels[key]||info.guild_id!==guild)throw Error('Wrong channel');
   return hook;
 }
 async function post(key,text,ping=false){
   const url=await destination(key);
   const content=(ping?'@everyone\n':'')+text.slice(0,1900);
   const ack=await json(url+'?wait=true',{'Content-Type':'application/json'},{
     method:'POST',body:JSON.stringify({content,username:key==='status'?'GEAR-XR Status':'GEAR-XR Updates',
     flags:4,allowed_mentions:{parse:ping?['everyone']:[]}})});
   if(!ack.id||ack.channel_id!==channels[key])throw Error('Missing delivery');
 }
 async function collect(includeArchived=false){
   function register(row,saved){
     if(known.has(row.id))return;
     known.add(row.id);
     const cid=row.body.match(/\n\nhttps:\/\/discord.com\/channels\/\d+\/(\d+)\/\d+/)?.[1];
     const src=origin({id:cid,guild_id:guild});
     const key=src&&row.author.startsWith(src[1]+' (')?src[0]:'journal';
     const stat=receipts[key]??={count:0,changed:0};
     stat.count++;stat.changed=Math.max(stat.changed,saved?Date.now():row.at);
   }
   if(!ready){
     for(const r of (await journal.read({all:true})).entries)if(r.source==='Discord')register(r,false);
     ready=true;
   }
   const archived=includeArchived||Date.now()-archivedAt>3600000;
   const result=await scan({get,guild,ids,cursors,archived,checkpoint:async()=>{},save:async rows=>{
     const fresh=rows.filter(r=>!known.has(r.id));
     if(!fresh.length)return 0;
     await journal.merge(fresh);
     for(const r of fresh)register(r,true);
     return fresh.length;
   }});
   if(result.denied||result.checked<4)throw Error('Incomplete scan');
   if(archived)archivedAt=Date.now();
 }
 async function deployment(service){
   const list=await json('https://api.render.com/v1/services/'+service+'/deploys?limit=20',{Authorization:'Bearer '+cfg.RENDER_DEPLOYS_READ});
   if(!list.length)throw Error('No deploys');
   return list.map(r=>r.deploy);
 }
 async function status(site,deploys){
   const st=states[site.name]??={};
   if(st.checked!==site.checkedAt){
     st.checked=site.checkedAt;
     st.bad=site.status==='down'?(st.bad||0)+1:0;
     st.unknown=site.status==='unknown'?(st.unknown||0)+1:0;
   }
   const health=site.status==='up'?'online':st.bad>=2?'offline':st.unknown>=2?'unknown':st.health;
   const d=deploys?.[0], release=d ? d.id+':'+d.status : st.release;
   if(!health)return;
   if((st.health && (st.health!==health||st.release!==release))||(!st.health&&health==='offline')){
     await post('status',site.name+' · '+health+' · '+(d ? d.status.replaceAll('_',' ') : 'deployment unconfirmed')+' · '+site.url,health==='offline'&&st.health!=='offline');
   }
   st.health=health;st.release=release;
 }
 async function updates(name,path,deploys){
   const ref=deploys?.find(d=>d.status==='live')?.commit?.id;
   if(ref && !sha.test(ref))throw Error('No live build');
   const st=states[name]??={};
   for(const [kind,branch] of [['live',ref],['github','main']]){
     if(kind==='live'&&(!ref||st.ref===ref))continue;
     const rows=await json('https://api.github.com/repos/venom1504/GEAR-XR/commits?path='+path+'&sha='+branch+'&per_page=30',{'User-Agent':'gear-office'});
     const head=rows[0]?.sha;
     if(!sha.test(head))throw Error('No commits');
     if(st[kind]&&st[kind]!==head&&(kind==='live'||head!==st.live)){
       const end=rows.findIndex(r=>r.sha===st[kind]);
       const lines=rows.slice(0,end<0?1:Math.min(end,4)).map(r=>{
         if(!sha.test(r.sha))throw Error('Bad revision');
         const caption=(r.commit.message.split('\n')[0]+' — '+(r.author?.login||r.commit.author.name)).slice(0,200)
           .replace(/https?:\/\/\S+|(?:rnd_|gh[pousr]_|github_pat_)[\w-]+/gi,'[redacted]').replaceAll('@','＠');
         return caption+' · https://github.com/venom1504/GEAR-XR/commit/'+r.sha;
       });
       await post('updates',name+(kind==='live'?' · Live update':' · GitHub change, deployment unconfirmed')+'\n'+lines.join('\n'));
     }
     st[kind]=head;
     if(kind==='live')st.ref=ref;
   }
 }
 async function check(key,work){
   let ok=true;
   try{await work()}catch{ok=false}
   health[key]={running:ok,changed:receipts[key]?.changed||0,checked:Date.now()};
 }
 async function tick(sites){
   if(remote){
     // Fail closed on an ambiguous handover. Only one process can send alerts.
     const stopped={checked:0,running:false};
     const report=await remote.report().catch(()=>({status:stopped,updates:stopped,journal:stopped}));
     if(report){
       await check('journal',collect);
       const bots={host:'Cloudflare',at:Date.now(),deployments:false};
       for(const k of ['status','updates','journal']){
         bots[k]={...report[k],changed:receipts[k]?.changed||0};
       }
       bots.journal.running &&= health.journal.running;
       return {bots,receipts};
     }
   }
   const deploys=await Promise.all(sites.map(s=>cfg.RENDER_DEPLOYS_READ ? deployment(services[s.name][0]).catch(()=>null) : null));
   const run=async(key,fn)=>{
     await destination(key);
     const results=await Promise.allSettled(sites.map(async(s,i)=>{
       const list=await deploys[i];

       await fn(s,list);
     }));
     if(results.some(r=>r.status==='rejected'))throw Error('Partial failure');
   };
   await Promise.all([check('journal',collect),check('status',()=>run('status',status)),
    Date.now()-lastCode>=300000 && check('updates',async()=>{
      await run('updates',(s,d)=>updates(s.name,services[s.name][1],d));lastCode=Date.now();
    })]);
   for(const k of Object.keys(health)) health[k].changed=receipts[k]?.changed||0;
   return {bots:{...health,host:'Render',deployments:deploys.every(Boolean),at:Date.now()},receipts};
 }
 const run=sites=>active??=(syncing ? syncing.catch(()=>{}).then(()=>tick(sites)) : tick(sites)).finally(()=>{active=null});
 // Wait for an overlapping startup scan, then scan after the signal arrived.
 let syncing;
 run.catchUp=()=>syncing??=(async()=>{
   if(active)await active;
   // A cold start may receive the wake request before the first regular scan.
   // Also cover a thread that was archived between the last scan and this wake.
   await collect(true);
   return receipts;
 })().finally(()=>{syncing=null});
 return run;
}
