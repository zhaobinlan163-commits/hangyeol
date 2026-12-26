import {getEffectiveEbbinghausStep,MAX_EBBINGHAUS_STEP} from '../utils/ebbinghaus';
import type {VocabCard} from '../types/learning';

export function WordDots({card}:{card:VocabCard}){
  const step=getEffectiveEbbinghausStep(card);
  return <span role="img" aria-label={card.isForgotten?'待重学':`记忆进度 ${step}/${MAX_EBBINGHAUS_STEP}`}
    className="inline-flex items-center gap-1.5">
    {Array.from({length:MAX_EBBINGHAUS_STEP},(_,i)=>
      <span key={i} className={'size-2 rounded-full '+(card.isForgotten && i===0?'bg-rose-500':i<step?'bg-blue-600':'bg-slate-200')}/>)}
  </span>;
}
