import { gzip, gunzip } from 'node:zlib';
import { promisify } from 'node:util';
import { secureCode, type progressStore } from './progressStore';
import type { Express } from 'express';

const compress=promisify(gzip), decompress=promisify(gunzip);
type Entry = [number, any];
type Rows = Record<string, Entry>;
const limits = { tracks: 3, analyses: 5, position: 0.25 };
type Kind = keyof typeof limits;
function valid(kind:Kind, key:string, value:any) {
  if (kind === 'position') return /^time:[\w-]+$/.test(key) && Number.isFinite(value) && value >= 0;
  if (kind === 'analyses') return key.startsWith('["') && typeof value?.naturalTranslation === 'string'
    && Array.isArray(value.tokens) && value.tokens.length && Array.isArray(value.grammarPoints);
  return /^track:[\w-]+$/.test(key) && typeof value?.title === 'string'
    && key === 'track:'+(value.videoId || value.libraryId || 'legacy-manual')
    && Array.isArray(value.cues) && value.cues.every((c:any)=>typeof c?.korean==='string' && Number.isFinite(c.startSec) && Number.isFinite(c.endSec));
}

export function videoCloud(app:Express, store:ReturnType<typeof progressStore>) {
  app.post('/api/video/sync/:kind',async(req,res)=>{
    res.set('Cache-Control','no-store');
    const code = req.get('x-progress-code') || '';
    const kind = req.params.kind as Kind;
    const { known, changes } = req.body ?? {};
    if (!secureCode.test(code) || !Object.hasOwn(limits,kind) || !known || !changes ||
      typeof known !== 'object' || typeof changes !== 'object') return res.sendStatus(400);
    for (const [key,row] of Object.entries(changes as Rows)) {
      if (!Array.isArray(row) || !Number.isSafeInteger(row[0]) || row[0]<1 || row[0]>Date.now()+300000 ||
        !valid(kind,key,row[1])) return res.sendStatus(400);
    }
    const slot = code+'-video-'+kind;
    try {
      for(let attempt=0;attempt<3;attempt++){
        const {revision,data} = await store.read(slot);
        const rows:Rows = data ? JSON.parse((await decompress(Buffer.from(data.gz,'base64'),{maxOutputLength:32*1024*1024})).toString()) : {};
        let changed=false;
        for(const [key,row] of Object.entries(changes as Rows)){
          if(rows[key] && (rows[key][0]>=row[0] ||
            (kind==='tracks' && rows[key][1].cues.length && !row[1].cues.length))) continue;
          rows[key]=row;
          changed=true;
        }
        if(changed){
          const raw=JSON.stringify(rows);
          if(Buffer.byteLength(raw)>32*1024*1024) return res.sendStatus(413);
          const gz=(await compress(raw,{level:3})).toString('base64');
          if(gz.length>limits[kind]*1024*1024) return res.sendStatus(413);
          if(!await store.write(slot,revision,{gz})) continue;
        }
        const delta:Rows={};
        for(const [key,row] of Object.entries(rows)){
          if(changes[key] ? JSON.stringify(changes[key])!==JSON.stringify(row) : known[key]!==row[0]) delta[key]=row;
        }
        return res.json({delta});
      }
      return res.sendStatus(409);
    } catch { return res.sendStatus(503); }
  });
}
