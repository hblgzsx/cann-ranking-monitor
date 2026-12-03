import {bestHistoricalSubmission,resolveTbestOwners} from './scoring.mjs?v=20261203-smooth';
export function prepareDisplayData(data){
 if(!data?.dataRevision)return data;
 if(data.displayRevision===data.dataRevision)return data;
 const teams=data.teams.map(team=>({...team,preparedBest:bestHistoricalSubmission(team,data.tbest)}));
 return {...data,teams,displayRevision:data.dataRevision,preparedOwners:resolveTbestOwners({...data,teams})};
}
export const sameDataRevision=(previous,next)=>!!previous?.dataRevision&&previous.dataRevision===next?.dataRevision;
export function heartbeatMetadata(data){return {capturedAt:data.capturedAt,snapshotCount:data.snapshotCount,expectedIntervalSeconds:data.expectedIntervalSeconds,collector:data.collector,connection:data.connection,dataRevision:data.dataRevision}}
export function acceptHeartbeat(previous,next){return {...previous,...heartbeatMetadata(next)}}
