import {liveData} from './live-data.mjs?v=20261203-smooth';
import {heartbeatMetadata} from './display-data.mjs?v=20261203-smooth';
let client;
const siteRoot=new URL('../',import.meta.url),siteFetch=(input,options)=>fetch(new URL(input,siteRoot),options);
self.onmessage=async event=>{
 const {id,action,options}=event.data;
 try{
  if(action==='init'){client=await liveData({useWorker:false,deferPersistence:true,fetcher:siteFetch});self.postMessage({id,snapshot:client.cached});return}
  if(action==='read'){
   const snapshot=await client.read(options),unchanged=options.knownRevision&&snapshot.dataRevision===options.knownRevision;
   self.postMessage(unchanged?{id,heartbeat:heartbeatMetadata(snapshot)}:{id,snapshot});
  }
 }catch(error){self.postMessage({id,error:error.message||String(error)})}
};
