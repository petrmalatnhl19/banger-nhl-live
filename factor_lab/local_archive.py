"""Explicit local append-only research archive. No network or production client."""
import json
import sqlite3
from .planner import digest,utc,valid_value
from .registry import REGISTRY,REGISTRY_VERSION

KEY=('snapshot_id','factor_id','factor_version','team_id','side','data_category')
ALLOWED={'RECONSTRUCTED','SIMULATED'}
SCHEMA='factor-lab-local-v1'

def canonical(row):
    return json.dumps(row,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False)

def record_key(row): return digest([row[k] for k in KEY])
def evidence_hash(row): return digest({k:v for k,v in row.items() if k!='captured_at'})

def validate(row):
    if row['data_category'] not in ALLOWED: raise ValueError('authentic archive disabled')
    if row['factor_id'] not in REGISTRY or row['side'] not in {'home','away'} or type(row['team_id']) is not int or row['team_id']<=0: raise ValueError('invalid record identities')
    if row['schema_version']!='1.0.0' or row['registry_version']!=REGISTRY_VERSION: raise ValueError('invalid schema')
    if row['factor_version']!=REGISTRY[row['factor_id']]['factor_version']: raise ValueError('invalid factor version')
    if row['quality_status'] not in {'valid','missing'}: raise ValueError('invalid quality status')
    if row['quality_status']=='valid':
        if row['missing_reason'] is not None or not valid_value(REGISTRY[row['factor_id']],row['value']): raise ValueError('invalid accepted value')
        if not utc(row['source_observed_at'])<=utc(row['as_of']) or utc(row['source_observed_at'])>utc(row['captured_at']): raise ValueError('future evidence')
        if row['source_published_at'] and utc(row['source_published_at'])>utc(row['source_observed_at']): raise ValueError('publication follows observation')
        h=row['source_sha256']; meta=REGISTRY[row['factor_id']]
        if row['source'] not in {meta['primary_source'],meta['fallback_source']} or not isinstance(h,str) or len(h)!=64 or any(c not in '0123456789abcdef' for c in h): raise ValueError('invalid source provenance')
    elif row['value'] is not None or not row['missing_reason']: raise ValueError('invalid missing value')
    if row['missing_reason'] in {'window_pending','inactive_game'}: raise ValueError('window not eligible')
    if utc(row['as_of'])>=utc(row['scheduled_start_at']): raise ValueError('invalid pregame cutoff')
    if utc(row['captured_at'])<utc(row['as_of']): raise ValueError('window not closed')
    for k in ('snapshot_id','code_sha'):
        x=row[k]; length=64 if k=='snapshot_id' else 40
        if not isinstance(x,str) or len(x)!=length or any(c not in '0123456789abcdef' for c in x): raise ValueError('invalid hash')
    canonical(row)

class LocalArchive:
    def __init__(self,path):
        self.db=sqlite3.connect(path,timeout=10,isolation_level=None)
        try:
            self.db.execute('BEGIN IMMEDIATE')
            tables={r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            if not tables:
                self.db.execute('CREATE TABLE metadata (format TEXT NOT NULL)')
                self.db.execute('INSERT INTO metadata VALUES (?)',(SCHEMA,))
                self.db.execute('CREATE TABLE records (id TEXT PRIMARY KEY, evidence_sha TEXT NOT NULL, payload_sha TEXT NOT NULL, payload TEXT NOT NULL)')
                self.db.execute("CREATE TRIGGER no_update BEFORE UPDATE ON records BEGIN SELECT RAISE(ABORT,'append only'); END")
                self.db.execute("CREATE TRIGGER no_delete BEFORE DELETE ON records BEGIN SELECT RAISE(ABORT,'append only'); END")
            elif tables!={'metadata','records'} or self.db.execute('SELECT format FROM metadata').fetchall()!=[(SCHEMA,)]: raise ValueError('not a Factor Lab local archive')
            triggers={r[0] for r in self.db.execute("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='records'")}
            if triggers!={'no_update','no_delete'}: raise ValueError('append-only guards missing')
            self.db.commit()
        except Exception:
            self.db.rollback(); self.db.close(); raise

    def close(self): self.db.close()

    def verify(self):
        count=0
        for key,ev,sha,payload in self.db.execute('SELECT id,evidence_sha,payload_sha,payload FROM records'):
            row=json.loads(payload)
            if record_key(row)!=key or evidence_hash(row)!=ev or digest(row)!=sha: raise ValueError('archive integrity mismatch')
            count+=1
        return count

    def append(self,rows):
        added=duplicates=0
        rows=list(rows)
        for r in rows: validate(r)
        self.db.execute('BEGIN IMMEDIATE')
        try:
            self.verify()
            for r in rows:
                key,ev=record_key(r),evidence_hash(r)
                prior=self.db.execute('SELECT evidence_sha FROM records WHERE id=?',(key,)).fetchone()
                if prior:
                    if prior[0]!=ev: raise ValueError('immutable record conflict')
                    duplicates+=1; continue
                self.db.execute('INSERT INTO records VALUES (?,?,?,?)',(key,ev,digest(r),canonical(r))); added+=1
            self.db.commit()
        except Exception:
            self.db.rollback(); raise
        return {'added':added,'duplicates':duplicates,'verified_total':self.verify()}
