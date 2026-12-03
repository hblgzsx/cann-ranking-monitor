import {acceptHeartbeat,sameDataRevision} from './display-data.mjs?v=20261203-smooth';
// Heavy feed replay, JSON parsing and IndexedDB writes stay outside the UI thread.
export async function workerLiveData({workerFactory=()=>new Worker(new URL('./live-data-worker.mjs?v=20261203-smooth',import.meta.url),{type:'module'})}={}){
 const worker=workerFactory(),pending=new Map();let sequence=0,failed=null,closed=false;
 const fail=error=>{failed=error;for(const task of pending.values()){clearTimeout(task.timer);task.reject(error)}pending.clear()};
 worker.onerror=event=>fail(Error(event.message||'后台数据线程加载失败'));
 worker.onmessage=event=>{const message=event.data,task=pending.get(message.id);if(!task)return;pending.delete(message.id);clearTimeout(task.timer);message.error?task.reject(Error(message.error)):task.resolve(message)};
 const request=(action,options={})=>new Promise((resolve,reject)=>{
  if(failed||closed){reject(failed??Error('后台数据线程已关闭'));return}
  const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('后台数据同步超时，保留当前快照'))},action==='init'?20000:120000);pending.set(id,{resolve,reject,timer});try{worker.postMessage({id,action,options})}catch(error){pending.delete(id);clearTimeout(timer);reject(error)}
 });
 try{
  const initial=await request('init');
  const client={cached:initial.snapshot??null,background:true,async read(options={}){const response=await request('read',{...options,knownRevision:client.cached?.dataRevision});if(response.heartbeat&&client.cached&&sameDataRevision(client.cached,response.heartbeat))client.cached=acceptHeartbeat(client.cached,response.heartbeat);else if(response.snapshot)client.cached=response.snapshot;else throw Error('后台数据版本不一致');return client.cached},close(){closed=true;worker.terminate();fail(Error('后台数据线程已关闭'))}};
  return client;
 }catch(error){worker.terminate();throw error}
}
