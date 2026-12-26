import { lessons, levels } from '../data/grammarLibrary';
import type { DailyStats, VocabCard } from '../types/learning';
import { getTodayDateKey } from './korean';
import type { Paper } from './practice';
import { analyzePractice } from './practiceReview';

export function studyTime(days: Record<string,number>, now = new Date()) {
  const week = Array.from({length:7}, (_,i) => {
    const date = new Date(now);
    date.setDate(date.getDate() + i - 6);
    const key = getTodayDateKey(date);
    return {key, seconds:days[key] ?? 0};
  });
  const total = Object.entries(days).reduce((sum,[key,value]) =>
    key <= week[6].key ? sum + value : sum,0);
  return {week,total,recent:week.reduce((sum,d) => sum + d.seconds,0)};
}

export function examStats(history: Paper[]) {
  const tests = history.filter(p => p.mode === 'test' && p.finishedAt !== undefined);
  const answers = tests.flatMap(p => p.answers);
  return {
    tests:tests.length, total:answers.length, correct:answers.filter(a => a.correct).length,
    weak:analyzePractice(history).filter(point => !point.mastered),
  };
}

export function coverage(cards: Pick<VocabCard,'stage'|'korean'>[],
  stats: Pick<DailyStats,'readGrammarIds'|'masteredGrammarIds'>, book: string[][]) {
  const known = new Set(cards.filter(c => c.stage === 5).map(c => c.korean.trim()));
  const mastered = new Set(stats.masteredGrammarIds);
  const read = new Set(stats.readGrammarIds ?? []);
  const grades = levels.map(grade => {
    const words = book[grade-1] ?? [];
    const grammar = lessons.filter(g => g.grade === grade);
    return {
      grade, words:words.length, known:words.filter(w => known.has(w)).length,
      grammar:grammar.length, mastered:grammar.filter(g => mastered.has(g.id)).length,
    };
  });
  return {
    grades, grammar:lessons.length,
    mastered:lessons.filter(g => mastered.has(g.id)).length,
    read:lessons.filter(g => read.has(g.id)).length,
  };
}
