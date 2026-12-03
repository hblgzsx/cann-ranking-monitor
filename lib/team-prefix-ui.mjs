import {withDefaultRegions,withTeamPrefixes,readDefaultRegions,regionMatches} from './team-prefixes.mjs?v=20261127-insights';
import {initRegionManager} from './region-manager.mjs?v=20261127-insights';
let refreshRegionFilter=()=>{};
let savedConfig,savedRaw,savedTeams='';
export function readPrefixes(teams=[]){try{const raw=localStorage.getItem('cann-monitor:team-prefixes'),signature=teams.length?teams.map(t=>t.id+':'+(t.originalName??t.name)).join('|'):savedTeams;if(savedConfig&&raw===savedRaw&&signature===savedTeams)return savedConfig;savedConfig=readDefaultRegions(localStorage,teams);savedRaw=localStorage.getItem('cann-monitor:team-prefixes');savedTeams=signature;return savedConfig}catch{return withDefaultRegions(null,teams)}}
export const currentRegionFilter=()=>document.querySelector('#region-filter')?.value??'';
export const teamInSelectedRegion=id=>regionMatches(readPrefixes(),id,currentRegionFilter());
export function prefixData(data){const result=withTeamPrefixes(data,readPrefixes(data?.teams??[]));refreshRegionFilter(result);return result}
export function initTeamPrefixes({getData,onChange}){
 const manager=initRegionManager({getData,getConfig:readPrefixes,onChange:()=>{onChange();decorate(document.body)}});refreshRegionFilter=manager.refreshFilter;
 function decorate(root){
  // Convert only configured prefix tokens in rendered text; options and editable fields stay plain text.
 const config=readPrefixes(),tokens=new Map(Object.values(config.entries).map(row=>[`〔${row.prefix}〕`,row]));
  const named=(getData()?.teams??[]).flatMap(t=>{const row=config.entries[t.id];return row?[{text:`〔${row.prefix}〕${t.originalName??t.name}`,row}]:[]}).sort((a,b)=>b.text.length-a.text.length);
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT),nodes=root.nodeType===Node.TEXT_NODE?[root]:[];while(walker.nextNode())nodes.push(walker.currentNode);
  for(const node of nodes){const parent=node.parentElement;if(!parent||parent.closest('script,style,option,textarea,input,.prefix-editor,.team-region-badge,svg'))continue;const source=node.textContent;if(!source.includes('〔'))continue;const regex=/〔[^〕]{1,24}〕/g;let match,last=0,changed=false;const fragment=document.createDocumentFragment();while((match=regex.exec(source))){const row=named.find(item=>source.slice(match.index).startsWith(item.text))?.row??tokens.get(match[0]);if(!row)continue;fragment.append(document.createTextNode(source.slice(last,match.index)));const badge=document.createElement('span');badge.className='team-region-badge';badge.dataset.regionColor=row.color;badge.textContent=row.prefix;badge.title='赛区标签 · 默认名单，可在赛区管理中修改';fragment.append(badge);last=regex.lastIndex;changed=true}if(changed){fragment.append(document.createTextNode(source.slice(last)));node.replaceWith(fragment)}}
 }
 let pending=false;const roots=new Set();const observer=new MutationObserver(records=>{for(const record of records){const added=record.type==='characterData'?[record.target]:record.addedNodes;for(const node of added)if(node.textContent?.includes('〔')&&!node.parentElement?.closest('.team-region-badge'))roots.add(node)}if(pending||!roots.size)return;pending=true;requestAnimationFrame(()=>{pending=false;const added=[...roots];roots.clear();for(const node of added)if(node.isConnected)decorate(node)})});observer.observe(document.body,{childList:true,subtree:true,characterData:true});decorate(document.body);
}
