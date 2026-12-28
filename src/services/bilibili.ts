import { parseBili } from '../utils/bilibili.ts';
import type { SubtitleCue } from '../types/learning';

export async function loadBili(input:string, request=fetch) {
  let video=parseBili(input);
  const options={redirect:'manual',signal:AbortSignal.timeout(8000),
    headers:{Referer:'https://www.bilibili.com/','User-Agent':'Mozilla/5.0'}} as const;
  if(video?.short){
    const response=await request('https://b23.tv/'+video.short,options);
    video=parseBili(response.headers.get('location')??'');
  }
  if(!video?.bv) return;
  const {bv,page,id}=video;
  const result={videoId:id,title:'B站 · '+bv+' P'+page,author:'哔哩哔哩',cues:[] as SubtitleCue[]};
  async function json(url:string){
    const response=await request(url,options);
    if(!response.ok) throw Error('Unavailable');
    return response.json();
  }
  try {
    const api='https://api.bilibili.com/x/';
    const {data}=await json(api+'web-interface/view?bvid='+bv);
    const part=data.pages?.[Number(page)-1];
    if(data.title) result.title=data.title+(data.pages?.length>1?' · P'+page:'');
    result.author=data.owner?.name || result.author;
    if(!Number.isSafeInteger(part?.cid)) return result;
    const {data:player}=await json(api+'player/v2?bvid='+bv+'&cid='+part.cid);
    const subs=player?.subtitle?.subtitles??[];
    const track=subs.find((s:{lan:string})=>/^(ai-)?ko(-KR)?$/i.test(s.lan));
    if(!track?.subtitle_url) return result;
    const url=new URL(track.subtitle_url,'https://aisubtitle.hdslb.com');
    if(url.protocol!=='https:' || url.port || url.username || url.password ||
      !['aisubtitle.hdslb.com','i0.hdslb.com','i1.hdslb.com','i2.hdslb.com'].includes(url.hostname)) return result;
    const {body}=await json(url.href);
    for(const {from,to,content} of body){
      if(Number.isFinite(from) && from>=0 && Number.isFinite(to) && to>from &&
        typeof content==='string' && content.trim())
        result.cues.push({id:'bili-'+result.cues.length,startSec:from,endSec:to,korean:content.trim(),chinese:''});
    }
  } catch { /* Public metadata or subtitles may be unavailable. Keep the embed. */ }
  return result;
}
