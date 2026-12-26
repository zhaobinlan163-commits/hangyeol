import type { Attempt, Paper, Question } from './practice';

export function analyzePractice(history: Paper[]) {
  const events: {question: Question; attempt: Attempt}[] = [];
  for (const paper of history) {
    if (paper.mode === 'test' && paper.finishedAt === undefined) continue;
    paper.answers.forEach((attempt,index) => events.push({attempt,question:paper.questions[index]}));
  }
  events.sort((a,b) => a.attempt.answeredAt - b.attempt.answeredAt || a.attempt.id.localeCompare(b.attempt.id));
  const points = new Map<string, {
    key: string; question: Question; lastError?: Attempt;
    wrong: number; total: number; streak: number;
  }>();
  for (const {question,attempt} of events) {
    const family = question.kind === 'vocab' || question.kind === 'spelling' ? 'vocab' : 'grammar';
    const key = family + ':' + question.sourceId;
    const point = points.get(key) ?? {key,question,wrong:0,total:0,streak:0};
    point.total++;
    if (attempt.correct) point.streak++;
    else {
      point.wrong++;
      point.streak = 0;
      point.question = question;
      point.lastError = attempt;
    }
    points.set(key,point);
  }
  return [...points.values()].filter(point => point.wrong > 0).map(point => ({
    ...point, mastered:point.streak >= 2,
  })).sort((a,b) => Number(a.mastered) - Number(b.mastered) || b.wrong - a.wrong ||
    b.wrong / b.total - a.wrong / a.total || b.lastError!.answeredAt - a.lastError!.answeredAt);
}
