import { DAILY_GRAMMAR_LESSONS } from './seedData';
import { EXTRA_TOPIK_GRAMMAR_LESSONS } from './topikGrammar';
import { TOPIK_GRAMMAR_PACK_1 } from './topikGrammarPack1';
import { TOPIK_GRAMMAR_PACK_2 } from './topikGrammarPack2';
import { TOPIK_GRAMMAR_PACK_3 } from './topikGrammarPack3';
import { TOPIK_GRAMMAR_PACK_4 } from './topikGrammarPack4';
import { TOPIK_GRAMMAR_PACK_5 } from './topikGrammarPack5';
import { TOPIK_GRAMMAR_PACK_6 } from './topikGrammarPack6';
import { grammarGuide, type StudyLevel } from './grammarGuide';

export type GrammarLevelFilter = 'all' | StudyLevel;
export const levels = [1, 2, 3, 4, 5, 6] as const;
export const originalLessons = [
  ...DAILY_GRAMMAR_LESSONS,
  ...EXTRA_TOPIK_GRAMMAR_LESSONS,
  ...TOPIK_GRAMMAR_PACK_1,
  ...TOPIK_GRAMMAR_PACK_2,
  ...TOPIK_GRAMMAR_PACK_3,
  ...TOPIK_GRAMMAR_PACK_4,
  ...TOPIK_GRAMMAR_PACK_5,
  ...TOPIK_GRAMMAR_PACK_6,
];

export const lessons = originalLessons.map(lesson => {
  const [grade, relatedId, comparison, commonMistake] = grammarGuide[lesson.id];
  return { ...lesson, grade, relatedId, comparison, commonMistake };
}).sort((a,b) => a.grade - b.grade);

export const byId = new Map(lessons.map(item => [item.id, item]));

export function filterGrammar(level: GrammarLevelFilter, query: string) {
  const q = query.trim().toLowerCase();
  return lessons.filter(item => (level === 'all' || item.grade === level) &&
    (!q || [item.pattern, item.titleZh, item.summary, ...item.conjugationRules.map(rule => rule.example),
      ...item.examples.flatMap(ex => [ex.korean, ex.chinese])].some(value => value.toLowerCase().includes(q))));
}
