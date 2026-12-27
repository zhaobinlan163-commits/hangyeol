import type {DailyStats} from '../types/learning';
import type {Paper} from './practice';
import {analyzePractice} from './practiceReview';

export function grammarDeck(ids:string[],read:string[],ratings:DailyStats['grammarRatings'],history:Paper[],selected:string){
  const available=new Set(ids);
  const seen=new Set(read);
  const wrong=analyzePractice(history).filter(p=>!p.mastered && p.key.startsWith('grammar:') &&
    (ratings?.[p.question.sourceId]?.at??0)<p.lastError!.answeredAt).map(p=>p.question.sourceId);
  const retry=ids.filter(id=>ratings?.[id]?.known===false);
  const recent=ids.filter(id=>seen.has(id)&&!ratings?.[id]);
  const rest=ids.slice().sort((a,b)=>(ratings?.[a]?.at??0)-(ratings?.[b]?.at??0));
  const pool=[...new Set([...wrong,...retry,...(ratings?.[selected]?.known?[]:[selected]),...recent,...rest])]
    .filter(id=>available.has(id));
  return pool.slice(0,10);
}
