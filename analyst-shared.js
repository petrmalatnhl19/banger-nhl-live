/* BANGER 10E: shared existing NHL data and statistics helpers.
 * Extracted verbatim from classic.html; retain original names and behavior.
 */
const bangerNhlFeedInflight=new Map();
const bangerGameDetailCache=new Map();
function bangerGameDetailCacheTtl(kind,data){
 const phase=String(data?.gameState||data?.game?.gameState||'').toUpperCase();
 return ['LIVE','CRIT'].includes(phase)?8000:['FINAL','OFF'].includes(phase)?120000:kind==='boxscore'?10000:30000;
}
function bangerRememberGameDetail(key,kind,data){
 const ttl=bangerGameDetailCacheTtl(kind,data);
 bangerGameDetailCache.delete(key);
 bangerGameDetailCache.set(key,{data,expires:Date.now()+ttl});
 while(bangerGameDetailCache.size>24)bangerGameDetailCache.delete(bangerGameDetailCache.keys().next().value);
}
async function get(url,start=0){const base="https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed";let kind,extra="";if(url.includes("/gamecenter/")){kind=url.includes("/boxscore")?"boxscore":"game";extra="&id="+encodeURIComponent(url.split("/gamecenter/")[1].split("/")[0])}else if(url.includes("/score/")){kind="score";extra="&date="+encodeURIComponent(url.split("/score/")[1])}else{kind=url.includes("/goalie/")?"goalies":"skaters";extra="&start="+start}
const requestUrl=base+"?kind="+kind+extra;
const cacheable=kind==='game'||kind==='boxscore';
const cached=cacheable?bangerGameDetailCache.get(requestUrl):null;
if(cached&&cached.expires>Date.now())return cached.data;
if(bangerNhlFeedInflight.has(requestUrl))return bangerNhlFeedInflight.get(requestUrl);
const request=(async()=>{const timeoutSignal=typeof AbortSignal!=="undefined"&&typeof AbortSignal.timeout==="function"?AbortSignal.timeout(12000):undefined;try{const r=await fetch(requestUrl,{headers:{"apikey":"sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G"},...(timeoutSignal?{signal:timeoutSignal}:{})});if(!r.ok)throw Error("Supabase NHL feed HTTP "+r.status);const data=await r.json();if(cacheable)bangerRememberGameDetail(requestUrl,kind,data);return data}catch(e){if(timeoutSignal?.aborted)throw Error("NHL feed timeout (12 s)");throw e}})();
bangerNhlFeedInflight.set(requestUrl,request);
try{return await request}catch(e){if(cached&&Date.now()-cached.expires<15000)return cached.data;throw e}finally{if(bangerNhlFeedInflight.get(requestUrl)===request)bangerNhlFeedInflight.delete(requestUrl)}
}

function normalizeGoalieSavePct(row){
 const fields=['savePctg','savePct','savePercentage','savePercentagePctg','savePctPercentage'];
 for(const field of fields){const raw=row[field];if(raw===null||raw===undefined||raw==='')continue;const n=Number(raw);if(Number.isFinite(n)&&n>=0&&n<=100)return n>1?n/100:n;}
 const shots=Number(row.shotsAgainst??row.shotsAgainstTotal??row.shotsAgainstCount);
 const saves=Number(row.saves??row.savesTotal);
 const goals=Number(row.goalsAgainst??row.goalsAgainstTotal);
 if(Number.isFinite(shots)&&shots>0){if(Number.isFinite(saves)&&saves>=0&&saves<=shots)return saves/shots;if(Number.isFinite(goals)&&goals>=0&&goals<=shots)return(shots-goals)/shots;}
 return null;
}

const NHL_TEAMS=[['ANA','Anaheim Ducks'],['BOS','Boston Bruins'],['BUF','Buffalo Sabres'],['CGY','Calgary Flames'],['CAR','Carolina Hurricanes'],['CHI','Chicago Blackhawks'],['COL','Colorado Avalanche'],['CBJ','Columbus Blue Jackets'],['DAL','Dallas Stars'],['DET','Detroit Red Wings'],['EDM','Edmonton Oilers'],['FLA','Florida Panthers'],['LAK','Los Angeles Kings'],['MIN','Minnesota Wild'],['MTL','Montréal Canadiens'],['NSH','Nashville Predators'],['NJD','New Jersey Devils'],['NYI','New York Islanders'],['NYR','New York Rangers'],['OTT','Ottawa Senators'],['PHI','Philadelphia Flyers'],['PIT','Pittsburgh Penguins'],['SJS','San Jose Sharks'],['SEA','Seattle Kraken'],['STL','St. Louis Blues'],['TBL','Tampa Bay Lightning'],['TOR','Toronto Maple Leafs'],['UTA','Utah Mammoth'],['VAN','Vancouver Canucks'],['VGK','Vegas Golden Knights'],['WSH','Washington Capitals'],['WPG','Winnipeg Jets']];
const teamLogo=code=>'https://assets.nhle.com/logos/nhl/svg/'+encodeURIComponent(code)+'_light.svg';
async function teamApi(kind,code){const url='https://xxwqeiuyislnoxsmjuul.supabase.co/functions/v1/nhl-feed?kind='+kind+'&team='+encodeURIComponent(code);const r=await fetch(url,{headers:{apikey:'sb_publishable_SfeHMIvUkYTuD3jCrWub8w_fPIY0B-G'}});if(!r.ok)throw Error('NHL API '+r.status);return r.json()}

const mpAliases={I_F_xGoals:['I_F_xGoals','xGoals'],I_F_goals:['I_F_goals','goals'],onIce_xGoalsPercentage:['onIce_xGoalsPercentage','onIce_xGoalsPct'],onIce_corsiPercentage:['onIce_corsiPercentage','onIce_corsiPct'],onIce_fenwickPercentage:['onIce_fenwickPercentage','onIce_fenwickPct'],xGoalsFor:['xGoalsFor','xGoals'],xGoalsAgainst:['xGoalsAgainst'],corsiPercentage:['corsiPercentage','corsiForPercentage'],fenwickPercentage:['fenwickPercentage','fenwickForPercentage']};
function mpParseCSV(csv){const records=[];let row=[],cell='',quoted=false;for(let i=0;i<csv.length;i++){const c=csv[i];if(c==='"'){if(quoted&&csv[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(c===','&&!quoted){row.push(cell);cell=''}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&csv[i+1]==='\n')i++;row.push(cell);if(row.length>1)records.push(row);row=[];cell=''}else cell+=c}if(cell||row.length){row.push(cell);records.push(row)}const keys=records.shift()||[];return records.map(r=>Object.fromEntries(keys.map((k,i)=>[k.replace(/^\uFEFF/,'').trim(),r[i]??''])));}
function mpName(x){return x.name||x.playerName||x.team||x.teamName||'—'}
function mpKey(metric,cols){if(metric==='gsax')return cols.includes('xGoals')&&cols.includes('goals')?'gsax':null;return (mpAliases[metric]||[metric]).find(k=>cols.includes(k))||null}
function mpValue(row,metric,cols){const key=mpKey(metric,cols);if(!key)return NaN;const raw=key==='gsax'?Number(row.xGoals)-Number(row.goals):row[key];if(raw===''||raw===null||raw===undefined)return NaN;return Number(raw)}


// PostgREST can cap the returned range below the requested page size.
async function bangerFetchCompleteArchive(endpoint,{headers,signal,sortKeys}){
 const url=new URL(endpoint);
 url.searchParams.set('order',sortKeys.map(column=>column+'.asc').join(','));
 url.searchParams.set('limit','1000');
 const rows=[],seen=new Set();
 let total;
 do{
  const offset=rows.length;
  url.searchParams.set('offset',String(offset));
  const response=await fetch(url.href,{headers:{...headers,Prefer:'count=exact'},signal,cache:'no-store'});
  if(!response.ok)throw Error('HTTP '+response.status);
  const page=await response.json();
  const range=/^(?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(response.headers.get('Content-Range')||'');
  if(!Array.isArray(page)||!range)throw Error('archive_range_unavailable');
  const count=Number(range[3]);
  if(!Number.isSafeInteger(count)||(total!==undefined&&count!==total)||
     (page.length===0 ? count!==0 : Number(range[1])!==offset||
      Number(range[2])!==offset+page.length-1||count<offset+page.length)){
   throw Error('archive_changed_during_pagination');
  }
  total=count;
  for(const row of page){
   const identity=sortKeys.map(key=>row?.[key]);
   const key=JSON.stringify(identity);
   if(identity.some(value=>value==null)||seen.has(key))throw Error('archive_invalid_identity');
   seen.add(key);
   rows.push(row);
  }
 }while(rows.length<total);
 return rows;
}
