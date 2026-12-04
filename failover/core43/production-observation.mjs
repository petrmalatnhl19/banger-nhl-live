// Read-only observation; never authorizes dispatch.
const URL = 'https://xxwqeiuyislnoxsmjuul.supabase.co/rest/v1/core43_rotowire_freshness_monitor?select=latest_snapshot,latest_source_snapshot,monitoring_status,snapshot_count&limit=2';
export async function observeFreshness(fetcher, {apiKey, accessToken, now=Date.now(), maxAgeMs, timeoutMs=5000}={}) {
  const unknown = reason => ({supabase_ok:false,source_fresh:null,import_current:null,evidence_trusted:false,reason,dispatch:false});
  if (!apiKey || !accessToken || !Number.isSafeInteger(now) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs<=0) return unknown('configuration');
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try {
    const response=await fetcher(URL,{method:'GET',redirect:'error',headers:{apikey:apiKey,Authorization:'Bearer '+accessToken,Accept:'application/json'},signal:controller.signal});
    if (!response.ok) return unknown('http_error');
    const rows=await response.json();
    if (!Array.isArray(rows)||rows.length!==1) return unknown('invalid_rows');
    const row=rows[0];
    const parse=v=>typeof v==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(v)?Date.parse(v):NaN;
    const snapshot=parse(row?.latest_snapshot), source=parse(row?.latest_source_snapshot);
    if (!Number.isFinite(snapshot)||!Number.isFinite(source)||source>snapshot||snapshot>now||!Number.isInteger(row.snapshot_count)||row.snapshot_count<1) return unknown('invalid_evidence');
    return {supabase_ok:true,supabase_checked_ms:now,source_fresh:now-source<=maxAgeMs,import_current:null,observation_current:now-snapshot<=maxAgeMs,source_age_ms:now-source,observation_age_ms:now-snapshot,evidence_trusted:false,reason:'observation_only',dispatch:false};
  } catch {return unknown('read_failed');}
  finally {clearTimeout(timer);}
}
