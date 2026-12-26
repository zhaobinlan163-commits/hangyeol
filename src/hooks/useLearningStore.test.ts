import { it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultDailyPlan, planForToday, statsForToday } from './useLearningStore';

it('clears only daily progress on rollover and preserves preferences', () => {
  const plan = { ...createDefaultDailyPlan(25), dateKey: '2026-01-01', drawnCardIds: ['a'], stage1ConfirmedIds: ['a'] };
  assert.equal(planForToday(plan, plan.dateKey), plan);
  assert.deepEqual(planForToday(plan, '2026-01-02'), { ...createDefaultDailyPlan(25), dateKey: '2026-01-02' });
});

it('keeps cumulative XP and grammar mastery after midnight', () => {
  const yesterday = {
    lastStudyDate: '2026-01-01', xp: 500, todayXp: 90, todayReviewed: 5, todayPracticeSeconds: 91,
    dailyMinutesGoal: 15, dailyGoal: 10, dailyXpGoal: 100, masteredGrammarIds: ['g'], streakDays: 3,
  };
  assert.deepEqual(statsForToday(yesterday, '2026-01-02'), {
    ...yesterday, lastStudyDate: '2026-01-02', todayXp: 0, todayReviewed: 0, todayPracticeSeconds: 0,
  });
});
