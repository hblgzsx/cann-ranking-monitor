import test from 'node:test';import assert from 'node:assert/strict';
import {workerLiveData} from '../lib/live-data-bridge.mjs';
import {prepareDisplayData,sameDataRevision,acceptHeartbeat,heartbeatMetadata} from '../lib/display-data.mjs';
import {createFeedClient,sourceFromState} from '../lib/feed.mjs';
import {mergeSnapshot} from '../lib/scoring.mjs';
import {rankTeams} from '../lib/analytics.mjs';
import {liveData} from '../lib/live-data.mjs';
const at=n=>new Date(n*15000).toISOString();
const raw=n=>({capturedAt:at(n),testcaseIds:['a','b'],tbest:[10,20],teams:[{id:'t',name:'Team',officialRank:1,officialScore:7,submissionId:'latest',status:'Pass',latest:[30,40],submittedAt:at(0)}]});
function snapshot(){const d=mergeSnapshot(null,raw(0));d.teams[0].submissions.push({submissionId:'best',submitter:'Author',times:[10,20],submittedAt:at(0)});d.dataRevision='revision:1';return d}

test('prepared rankings and ownership preserve all modes without repeatedly selecting historical winners',()=>{
 const d=snapshot(),prepared=prepareDisplayData(d);assert.notStrictEqual(prepared,d);assert.strictEqual(prepareDisplayData(prepared),prepared);
 for(const mode of ['history','single','official']){const a=rankTeams(d,mode)[0],b=rankTeams(prepared,mode)[0];assert.equal(b.viewScore,a.viewScore);assert.deepEqual(b.times,a.times);assert.deepEqual(b.metadata,a.metadata);assert.equal(b.bestCount,a.bestCount)}
 assert.equal(rankTeams(prepared,'single')[0].metadata.submissionId,'best');assert.equal(rankTeams(prepared,'official')[0].viewScore,7);
 const updated={...prepared,dataRevision:'revision:2',tbest:[1,20]};assert.notEqual(prepareDisplayData(updated).teams[0].preparedBest.score,prepared.teams[0].preparedBest.score);
});

test('feed heartbeat reuses ledger arrays without mutating previous data or serializing full history',async()=>{
 const merged=snapshot(),source=sourceFromState(merged),before={endpoint:'https://feed.test',cursor:1,pollCount:1,merged,source};let saved;
 const feed=createFeedClient(before.endpoint,{cache:before,save:s=>saved=s,fetcher:async()=>Response.json({protocol:1,baseline_url:'https://base.test',baseline_cursor:0,baseline_poll_count:0,seq:1,poll_count:2,success_at:at(2)})});
 const next=await feed.read();assert.equal(next.capturedAt,at(2));assert.equal(merged.capturedAt,at(0));assert.strictEqual(next.teams[0].submissions,merged.teams[0].submissions);assert.strictEqual(next.teams[0].history,merged.teams[0].history);assert.strictEqual(next.tbestHistory,merged.tbestHistory);assert.equal(saved.cursor,1);
});

test('heartbeat transport is metadata only and keeps visible row identity and prepared content',async()=>{
 const d=prepareDisplayData(snapshot()),metadata=heartbeatMetadata({...d,capturedAt:at(1),snapshotCount:50,connection:{mode:'live'}});assert.equal(metadata.teams,undefined);assert.equal(metadata.tbest,undefined);assert.ok(JSON.stringify(metadata).length<1000);
 const messages=[];const worker={onmessage:null,onerror:null,postMessage(message){messages.push(message);queueMicrotask(()=>this.onmessage({data:message.action==='init'?{id:message.id,snapshot:d}:{id:message.id,heartbeat:metadata}}))},terminate(){this.terminated=true}};
 const client=await workerLiveData({workerFactory:()=>worker}),old=client.cached;const next=await client.read({force:true});assert.ok(client.background);assert.equal(next.capturedAt,at(1));assert.equal(next.snapshotCount,50);assert.strictEqual(next.teams,old.teams);assert.strictEqual(next.teams[0].history,old.teams[0].history);assert.equal(messages[1].options.force,true);assert.ok(sameDataRevision(old,next));client.close();assert.ok(worker.terminated);
});

test('worker errors reject waiting operations instead of hanging, and content revision changes replace the snapshot',async()=>{
 const d=prepareDisplayData(snapshot()),changed={...d,dataRevision:'revision:2'},worker={postMessage(message){queueMicrotask(()=>this.onmessage({data:message.action==='init'?{id:message.id,snapshot:d}:{id:message.id,snapshot:changed}}))},terminate(){}};
 const client=await workerLiveData({workerFactory:()=>worker});assert.strictEqual(await client.read(),changed);assert.equal(sameDataRevision(d,changed),false);client.close();
 await assert.rejects(workerLiveData({workerFactory:()=>({postMessage(){queueMicrotask(()=>this.onerror({message:'Worker unavailable'}))},terminate(){}})}),/Worker unavailable/);
 const heartbeat=acceptHeartbeat(d,{...d,capturedAt:at(4)});assert.strictEqual(heartbeat.teams,d.teams);assert.equal(heartbeat.capturedAt,at(4));
});

test('background startup displays the website snapshot before contacting the live endpoint',async()=>{
 const seed=snapshot(),requests=[];
 const client=await liveData({useWorker:false,deferPersistence:true,store:{load:async()=>null,save:async()=>true},fetcher:async url=>{requests.push(String(url));if(String(url)==='./data/latest.json')return Response.json(seed);throw Error('Live sync should not run during startup')}});
 assert.equal(client.cached.capturedAt,seed.capturedAt);assert.equal(client.cached.connection.mode,'backup');assert.equal(client.cached.displayRevision,seed.dataRevision);assert.deepEqual(requests,['./data/latest.json']);
});

test('an expired worker reply cannot advance the acknowledged UI revision or prevent the next full snapshot',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const d=prepareDisplayData(snapshot()),changed={...d,dataRevision:'revision:2'},messages=[];
 const worker={postMessage(message){messages.push(message);if(message.action==='init')queueMicrotask(()=>this.onmessage({data:{id:message.id,snapshot:d}}))},terminate(){}};
 const client=await workerLiveData({workerFactory:()=>worker});
 try{
  const pending=client.read(),rejected=assert.rejects(pending,/同步超时/);t.mock.timers.tick(120001);await rejected;
  worker.onmessage({data:{id:messages.at(-1).id,snapshot:changed}});assert.equal(client.cached.dataRevision,d.dataRevision);
  const retry=client.read();assert.equal(messages.at(-1).options.knownRevision,d.dataRevision);
  worker.onmessage({data:{id:messages.at(-1).id,snapshot:changed}});assert.equal((await retry).dataRevision,changed.dataRevision);
 }finally{client.close();t.mock.timers.reset()}
});

test('background refresh returns new data before a slow persistence operation finishes',async()=>{
 const merged=snapshot(),endpoint='https://cache.workers.dev';let finishSave,started=false,finished=false;
 const saveGate=new Promise(resolve=>finishSave=resolve),state={endpoint,cursor:1,pollCount:1,merged,source:sourceFromState(merged)};
 const store={load:async()=>({state,snapshot:merged}),save:async()=>{started=true;await saveGate;finished=true;return true}};
 const fetcher=async url=>String(url).includes('data-source')?Response.json({cloudflareEndpoint:endpoint}):Response.json({protocol:1,baseline_url:'https://base.test',baseline_cursor:0,baseline_poll_count:0,seq:1,poll_count:2,success_at:at(2)});
 const client=await liveData({store,fetcher,useWorker:false,deferPersistence:true});
 try{assert.equal((await client.read()).capturedAt,at(2));await new Promise(resolve=>setTimeout(resolve,10));assert.equal(started,true);assert.equal(finished,false)}finally{finishSave()}
});
