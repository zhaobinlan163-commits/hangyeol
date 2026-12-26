import { useMemo, useState } from 'react';
import { Check, ChevronRight, SlidersHorizontal } from 'lucide-react';
import type { DailyStats, DailyVocabPlan } from '../types/learning';
import { grammarTasks, studyProgress } from '../utils/studyPlan';
import { byId } from '../data/grammarLibrary';

interface Props {
  plan: DailyVocabPlan;
  stats: DailyStats;
  seconds: number;
  due: number;
  pending: number;
  drawing: boolean;
  onLearn: () => void;
  onReview: () => void;
  onGrammar: (id: string) => void;
  onGoals: (grammar: number, minutes: number, xp: number) => void;
}

export function GoalControls({plan,stats,onGoals}:Pick<Props,'plan'|'stats'|'onGoals'>) {
  const tasks=grammarTasks(plan,stats);
  const goals = [
    { name: '语法', value: tasks.goal, options: [1,2,3,4,5], set: (n: number) => onGoals(n, stats.dailyMinutesGoal, stats.dailyXpGoal) },
    { name: '分钟', value: stats.dailyMinutesGoal, options: [5,10,15,20,30,45,60,90], set: (n: number) => onGoals(tasks.goal, n, stats.dailyXpGoal) },
    { name: 'XP', value: stats.dailyXpGoal, options: [50,100,150,200,300,500], set: (n: number) => onGoals(tasks.goal, stats.dailyMinutesGoal, n) },
  ];
  return <div className="grid grid-cols-3 gap-2 py-2">
        {goals.map(goal => <label key={goal.name} className="grid gap-1">{goal.name}
          <select aria-label={goal.name + '目标'} value={goal.value} onChange={e => goal.set(Number(e.target.value))}
            className="rounded-lg border border-slate-200 bg-white p-2 text-sm">
            {[...new Set([...goal.options,goal.value])].sort((a,b) => a-b).map(n => <option key={n}>{n}</option>)}
          </select>
        </label>)}
      </div>;
}

export function DailyStudyPlan({ plan, stats, seconds, due, pending, drawing, onLearn, onReview, onGrammar, onGoals }: Props) {
  const [settings, setSettings] = useState(false);
  const tasks = useMemo(() => grammarTasks(plan, stats),
    [plan, stats.masteredGrammarIds, stats.readGrammarIds]);
  const progress = studyProgress(plan, stats, due, seconds);
  const minutes = Math.floor(seconds / 60);
  return (
    <section aria-label="今日计划" data-testid="study-plan" className="space-y-2 text-xs text-slate-700">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900">今日计划</h1>
          <p className="text-[11px] text-slate-500">{plan.dateKey} · 连续 {stats.streakDays} 天</p>
        </div>
        <span className="tabular-nums text-blue-700" data-testid="daily-progress">{progress.completed}/{progress.total} 项</span>
        <button type="button" aria-expanded={settings} onClick={() => setSettings(!settings)}
          className="ml-auto flex items-center gap-1 py-2 text-blue-700">
          <SlidersHorizontal size={14} />目标
        </button>
      </div>
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: progress.total }, (_, i) =>
          <div key={i} className={'h-1 flex-1 rounded-full ' + (i < progress.completed ? 'bg-blue-600' : 'bg-slate-100')} />)}
      </div>
      {settings && <GoalControls plan={plan} stats={stats} onGoals={onGoals} />}
      <div className="grid grid-cols-3 gap-2 py-1 tabular-nums">
        <button type="button" data-testid="plan-review" onClick={onReview} disabled={!due}
          className="rounded-lg bg-amber-50 p-2 text-amber-900 disabled:text-slate-500">
          到期复习<strong className="block text-base">{due || '✓'}</strong>
        </button>
        <button type="button" data-testid="plan-learn" onClick={onLearn} disabled={drawing || (!pending && progress.learned >= plan.dailyCount)}
          className="rounded-lg bg-blue-50 p-2 text-blue-800">
          {drawing ? '抽取中' : pending ? '初学' : progress.learned >= plan.dailyCount ? '已完成' : '抽词'}
          <strong className="block text-base">{progress.learned}/{plan.dailyCount}</strong>
        </button>
        <button type="button" data-testid="plan-grammar"
          onClick={() => onGrammar(tasks.todo[0]?.id ?? tasks.done[0])}
          className="rounded-lg bg-emerald-50 p-2 text-emerald-900">
          语法<strong className="block text-base">{progress.grammar}/{tasks.goal}</strong>
        </button>
      </div>
      <div className="flex justify-between gap-2 text-slate-600 tabular-nums">
        <span>待学 {pending} 词</span><span>{minutes}/{stats.dailyMinutesGoal} 分钟</span>
        <span>{stats.todayXp}/{stats.dailyXpGoal} XP</span>
      </div>
      <div className="divide-y divide-slate-100">
        {[...tasks.todo, ...tasks.done.slice(0, tasks.goal).map(id => byId.get(id)!)].map(item => (
          <button key={item.id} type="button" onClick={() => onGrammar(item.id)}
            className="w-full flex items-center gap-2 py-2 text-left">
            {tasks.done.includes(item.id) ? <Check size={15} className="text-emerald-700 shrink-0" /> :
              <span className="text-slate-500 shrink-0">{item.grade}级</span>}
            <span className="font-kr text-sm font-semibold text-slate-900 truncate">{item.pattern}</span>
            <span className="truncate text-slate-500">{item.titleZh}</span>
            <ChevronRight size={14} className="ml-auto shrink-0" />
          </button>
        ))}
      </div>
    </section>
  );
}
