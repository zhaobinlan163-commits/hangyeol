import {buildQuestions,type PracticeWord,type StudyScope,type Paper,type Question} from './practice';
import type {Hit} from './videoWords';

export const listening={choice:'听音选义',dictation:'单词听写',sentence:'听句填空',video:'视频原声'} as const;
export type Listening=keyof typeof listening;
export function label(q:Question){
  if(q.videoTitle) return '视频专项';
  if(!q.audio) return;
  if(q.audio.clip) return listening.video;
  return q.kind==='blank'?listening.sentence:q.kind==='spelling'?listening.dictation:listening.choice;
}

export function listeningQuestions(type:Listening,level:Paper['level'],count:5|10,words:PracticeWord[],scope:StudyScope,hits?:Map<string,Hit>):Question[]{
  const kind=type==='sentence'?'blank':type==='dictation'?'spelling':'vocab';
  if(type==='video' && !hits?.size) return [];
  const eligible=type==='video'?new Set<string>():undefined;
  if(eligible && hits){
    const used=new Set<string>();
    for(const [word,hit] of hits){
      const key=hit.clip.videoId+':'+hit.clip.start+':'+hit.surface;
      if(!used.has(key)) eligible.add(word);
      used.add(key);
    }
  }
  // Keep legacy paper sizes readable on devices running the previous version.
  const size=eligible && eligible.size<count ? Math.min(5,eligible.size) : count;
  const questions=buildQuestions(kind,level,count,words,{...scope,eligible},size);
  return questions.map(q=>{
    if(type==='sentence'){
      const text=q.prompt.replace('____',q.answer);
      return {...q,audio:{text},clue:'听完整句，补全空格',explanation:text+' · '+q.explanation};
    }
    const word=q.kind==='spelling'?q.answer:q.prompt;
    if(type==='video'){
      const hit=hits!.get(word)!;
      const prompt=hit.line.replace(/[가-힣]+/g,t=>t===hit.surface?'____':t);
      return {...q,prompt,clue:'选择空格处词语的中文释义',audio:{text:hit.line,clip:hit.clip},
        explanation:hit.line+' · '+q.explanation};
    }
    return {...q,prompt:listening[type],clue:'',audio:{text:word}};
  });
}
