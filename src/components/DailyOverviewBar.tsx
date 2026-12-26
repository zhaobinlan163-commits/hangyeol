import type { DailyStats } from '../types/learning';
import { formatPracticeDuration } from '../utils/dailyOverview';

interface DailyOverviewBarProps {
  onStats: () => void;
  stats: DailyStats;
  learned: number;
  wordGoal: number;
}

export function DailyOverviewBar({ stats, learned, wordGoal, onStats }: DailyOverviewBarProps) {
  return (
    <section
      aria-label="每日学习概览"
      data-testid="daily-overview-bar"
      className="bg-white border-b border-slate-200/80"
    >
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-1.5">
        <div className="grid items-center grid-cols-[1fr_1fr_1fr_auto] gap-2 text-[11px] sm:text-xs text-slate-600">
          <span className="flex items-baseline justify-center gap-1 min-w-0">
            <span className="text-blue-700 font-medium shrink-0">XP</span>
            <span className="font-semibold text-slate-900 tabular-nums truncate">
              {stats.todayXp}/{stats.dailyXpGoal}
            </span>
          </span>
          <span className="flex items-baseline justify-center gap-1 min-w-0">
            <span className="text-blue-700 font-medium shrink-0">初学</span>
            <span className="font-semibold text-slate-900 tabular-nums truncate">
              {learned}/{wordGoal}
            </span>
          </span>
          <span className="flex items-baseline justify-center gap-1 min-w-0">
            <span className="text-blue-700 font-medium shrink-0">练习</span>
            <span
              data-testid="daily-practice-duration"
              className="font-semibold text-slate-900 tabular-nums truncate"
            >
              {formatPracticeDuration(stats.todayPracticeSeconds)}
            </span>
          </span>
          <button type="button" onClick={onStats} className="font-semibold text-blue-700 px-1 max-sm:min-h-10 max-sm:min-w-10 max-sm:rounded-lg max-sm:bg-blue-50 max-sm:text-xs" aria-haspopup="dialog">统计</button>
        </div>
      </div>
    </section>
  );
}
