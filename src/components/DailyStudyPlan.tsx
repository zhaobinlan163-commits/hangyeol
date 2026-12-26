import { useMemo } from 'react';
import { ChevronRight, SlidersHorizontal } from 'lucide-react';
import type { DailyStats, DailyVocabPlan } from '../types/learning';
import { grammarTasks, studyProgress } from '../utils/studyPlan';
import { byId } from '../data/grammarLibrary';

interface Props {
  plan: DailyVocabPlan;
  stats: DailyStats;
  onGrammar: (id: string) => void;
  expanded: boolean;
  onToggle: () => void;
}

export function DailyStudyPlan({plan,stats,onGrammar,expanded,onToggle}:Props) {
  const tasks=useMemo(()=>grammarTasks(plan,stats),[plan,stats.masteredGrammarIds,stats.readGrammarIds]);
  const next=tasks.todo[0] ?? byId.get(tasks.done[0]);
  const {learned,goal,percent,complete}=studyProgress(plan);
  return (
    <section aria-label="今日计划" data-testid="study-plan" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-sm font-medium text-slate-600">{complete?'今日达标':'今日记住'}</h1>
          <p data-testid="daily-progress" className="flex items-baseline gap-2 tabular-nums">
            <strong className="text-4xl text-slate-900">{learned}</strong>
            <span className="text-sm text-slate-500">/ {goal} 词</span>
          </p>
        </div>
        <button type="button" aria-expanded={expanded} aria-controls="draw-options" onClick={onToggle}
          className="inline-flex items-center gap-2 min-h-11 rounded-xl px-3 text-sm font-medium bg-slate-50 text-slate-700">
          <SlidersHorizontal size={16}/>背词设置
        </button>
      </div>
      <div role="progressbar" aria-label="今日背词" aria-valuenow={Math.round(percent)}
        className="rounded-full h-2 bg-slate-100 overflow-hidden">
        <div className={complete?'h-full bg-emerald-600':'h-full bg-blue-600'} style={{width:percent+'%'}}/>
      </div>
      {next && <button type="button" data-testid="plan-grammar" onClick={()=>onGrammar(next.id)}
        className="flex items-center w-full min-h-11 gap-3 text-sm text-slate-600">
        <span className="shrink-0">语法复习</span>
        <span className="font-kr truncate text-slate-900">{next.pattern}</span>
        <span className="ml-auto text-xs">{tasks.done.length}/{tasks.goal}</span><ChevronRight size={15}/>
      </button>}
    </section>
  );
}
