"use strict";
// Identity alone is never confirmation of a starter.
const validTime=x=>typeof x==="string"&&Number.isFinite(Date.parse(x));
const normalize=x=>typeof x==="string"?x.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z]/g,""):"";
const validId=x=>/^[1-9][0-9]*$/.test(String(x??""))&&Number.isSafeInteger(Number(x));
function buildIdentityResolver(identities=[]){
 const byName=new Map();
 for(const row of identities){
  if(!row||!/^[A-Z]{3}$/.test(row.team_code||"")||!validId(row.goalie_id)||!validTime(row.observed_at))continue;
  const name=normalize(row.goalie_name||row.normalized_name);
  if(!name)continue;
  // Do not trust a conflicting precomputed name.
  if(row.goalie_name&&row.normalized_name&&normalize(row.normalized_name)!==name)continue;
  const key=row.team_code+"|"+name;
  if(!byName.has(key))byName.set(key,[]);
  byName.get(key).push(row);
 }
 return ({teamCode,goalieName,asOf}={})=>{
  const cutoff=typeof asOf==="number"?asOf:validTime(asOf)?Date.parse(asOf):NaN;
  if(!Number.isFinite(cutoff)||!/^[A-Z]{3}$/.test(teamCode||"")||!normalize(goalieName))return {goalieId:null,reason:"invalid_identity_context"};
  const possible=(byName.get(teamCode+"|"+normalize(goalieName))||[]).filter(x=>Date.parse(x.observed_at)<=cutoff);
  const ids=new Set(possible.map(x=>String(x.goalie_id)));
  return {goalieId:ids.size===1?[...ids][0]:null,reason:ids.size===0?"identity_missing_asof":ids.size>1?"identity_ambiguous":null};
 };
}
module.exports={buildIdentityResolver,normalizeGoalieName:normalize,validGoalieId:validId};
