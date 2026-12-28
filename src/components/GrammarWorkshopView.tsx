import {LessonPractice} from './LessonPractice';
import {GrammarCards,LessonNote,type CardProps} from './GrammarCards';
import {grammarDeck} from '../utils/grammarDeck';
import {readHistory} from '../utils/practiceHistory';
import type {DailyStats} from '../types/learning';
import { useListPreviewCount } from '../hooks/useListPreviewCount';
import { WordButton } from './WordButton';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Circle,
  HelpCircle,
  Loader2,
  NotebookPen,
  Search,
  Send,
} from 'lucide-react';
import { byId, levels, lessons as ALL_GRAMMAR_LESSONS, filterGrammar, type GrammarLevelFilter } from '../data/grammarLibrary';
import { safeFetchJson } from '../utils/api';
import { KoreanReadButton } from './KoreanReadButton';

const GRAMMAR_LEVEL_TABS: Array<{ id: GrammarLevelFilter; label: string }> = [
  { id: 'all', label: '全部' },
  ...levels.map(id => ({ id, label: id + '级' })),
];

interface GrammarWorkshopViewProps extends CardProps {
  stopAudio:()=>void;
  onPracticeSaved:()=>void;
  ratings:DailyStats['grammarRatings'];
  initialGrammarId?: string;
  doneIds: string[];
  onRead: (id: string) => void;
  onPlan: () => void;
  reviewedGrammarIds: string[];
  speakKorean: (text: string, opts?: { slow?: boolean }) => Promise<void>;
  isKeyLoading: (text: string, slow?: boolean) => boolean;
  isKeyPlaying: (text: string, slow?: boolean) => boolean;
  onSaveNote?: (title: string, body: string, options?: { open?: boolean }) => void;
}

interface GrammarAskTurn {
  question: string;
  answerZh: string;
  examples: Array<{ korean: string; chinese: string }>;
  tips: string[];
}

const gradeCounts = new Map(GRAMMAR_LEVEL_TABS.map(({ id }) => [id, filterGrammar(id, '').length]));

const ASK_QUICK_PROMPTS = [
  '我没记住，用最简单的话再讲一遍',
  '这个和相似的语法有什么区别',
  '给我 3 个生活里的例句',
];

export function GrammarWorkshopView({
  initialGrammarId, doneIds, onRead, onPlan, stopAudio, onPracticeSaved,notes,onNote,onRate,ratings,
  reviewedGrammarIds,
  speakKorean,
  isKeyLoading,
  isKeyPlaying,
  onSaveNote,
}: GrammarWorkshopViewProps) {
  const [deck,setDeck]=useState<string[]>();
  const [levelFilter, setLevelFilter] = useState<GrammarLevelFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedId, setSelectedId] = useState(initialGrammarId ?? ALL_GRAMMAR_LESSONS[0].id);
  const currentId = useRef(selectedId);
  const [askInput, setAskInput] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const previewCount = useListPreviewCount();
  const [listMode, setListMode] = useState<'all' | 'preview' | 'none'>(initialGrammarId ? 'none' : 'preview');
  const [askLog, setAskLog] = useState<GrammarAskTurn[]>([]);
  const [savedTurns, setSavedTurns] = useState<number[]>([]);

  const filteredLessons = useMemo(() => filterGrammar(levelFilter, searchQuery), [levelFilter, searchQuery]);

  const visibleLessons =
    listMode === 'all'
      ? filteredLessons
      : listMode === 'preview'
      ? filteredLessons.slice(0, previewCount)
      : [];

  const activeLesson = byId.get(selectedId) ?? ALL_GRAMMAR_LESSONS[0];
  const related = byId.get(activeLesson.relatedId)!;
  const example = activeLesson.examples.at(-1)!;
  const contrast = related.examples.at(-1)!;
  const changeFilter = (level: GrammarLevelFilter, query: string) => {
    const matches = filterGrammar(level, query);
    setLevelFilter(level);
    setSearchQuery(query);
    if (matches.length && !matches.some(item => item.id === selectedId)) handleSelectLesson(matches[0].id);
  };

  const handleSelectLesson = (id: string) => {
    if (id === selectedId) return;
    currentId.current = id;
    setSelectedId(id);
    setAskLog([]);
    setAskError(null);
    setAskInput('');
    setSavedTurns([]);
  };

  // 切换语法点时清空答疑记录
  useEffect(() => {
    setAskLog([]);
    setAskError(null);
    setSavedTurns([]);
  }, [selectedId]);

  const handleAsk = async (rawQuestion?: string) => {
    const question = (rawQuestion ?? askInput).trim();
    if (!question) {
      setAskError('先输入你想问的问题。');
      return;
    }
    setAskError(null);
    setIsAsking(true);
    try {
      const data = await safeFetchJson<{
        answerZh: string;
        examples: Array<{ korean: string; chinese: string }>;
        tips: string[];
      }>(
        '/api/grammar/ask',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            pattern: activeLesson.pattern,
            level: 'TOPIK ' + activeLesson.grade + '级（建议）',
            summary: activeLesson.summary,
            question,
          }),
        },
        'AI 老师没有回答上来'
      );
      if (currentId.current !== activeLesson.id) return;
      setAskLog((prev) => [
        ...prev.slice(-5),
        {
          question,
          answerZh: data.answerZh || '（没有返回内容）',
          examples: Array.isArray(data.examples) ? data.examples : [],
          tips: Array.isArray(data.tips) ? data.tips : [],
        },
      ]);
      setAskInput('');
    } catch (err) {
      if (currentId.current === activeLesson.id) setAskError(err instanceof Error ? err.message : '语法答疑失败，请重试。');
    } finally {
      setIsAsking(false);
    }
  };


  if(deck) return <GrammarCards ids={deck} notes={notes} onNote={onNote} onRate={onRate} speak={speakKorean} close={()=>setDeck(undefined)}/>;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-lg sm:text-2xl font-bold text-slate-900 tracking-tight">
            语法复习<span className="hidden sm:inline"> · TOPIK 高频语法点</span>
          </h1>
        </div>
        <div className="flex gap-3 items-center justify-between">
        <button disabled={!filteredLessons.length} className="text-sm bg-blue-700 text-white px-5 py-2.5 rounded-xl disabled:opacity-50"
          onClick={()=>{
            let history:ReturnType<typeof readHistory>=[];
            try{history=readHistory();}catch{ /* Keep grammar usable even if history cannot be read. */ }
            setDeck(grammarDeck(filteredLessons.map(g=>g.id),reviewedGrammarIds,ratings,history,selectedId));
            window.scrollTo(0,0);
          }}>闪卡</button>
        <p className="text-xs font-medium text-slate-600 tabular-nums shrink-0">
          已复习 {reviewedGrammarIds.length} / {ALL_GRAMMAR_LESSONS.length}
        </p></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Left Syllabus Column (4 cols) */}
        <aside aria-label="TOPIK 语法目录" className="lg:col-span-4 min-w-0 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 px-1">
            <h2 className="text-xs font-semibold text-slate-600">
              语法 ({filteredLessons.length})
            </h2>
            <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
              {([
                ['all', '全部'],
                ['preview', previewCount + ' 条'],
                ['none', '收起'],
              ] as Array<['all' | 'preview' | 'none', string]>).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setListMode(mode)}
                  aria-pressed={listMode === mode}
                  className={`px-2 py-0.5 text-[11px] font-medium rounded-md cursor-pointer ${
                    listMode === mode
                      ? 'bg-white text-slate-900 font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* TOPIK Level Filter */}
          <div
            role="tablist"
            aria-label="语法等级筛选"
            className="grade-strip grid grid-cols-7 gap-1"
          >
            {GRAMMAR_LEVEL_TABS.map((tab) => {
              const isActive = levelFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab" title={tab.label+' · '+gradeCounts.get(tab.id)+' 条'}
                  aria-selected={isActive}
                  onClick={() => changeFilter(tab.id, searchQuery)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    isActive
                      ? 'bg-blue-700 border-blue-700 text-white font-semibold'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>


          {/* 搜索：默认只有一个图标 */}
          <div className="study-actions flex items-center justify-between gap-2">
            <WordButton title="语法讲义" label="导出" disabled={!filteredLessons.length} entries={w=>w.grammarEntries(filteredLessons)} />
            {searchOpen || searchQuery ? (
              <div className="relative w-full">
                <Search
                  className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="grammar-search" className="sr-only">
                  搜索语法
                </label>
                <input
                  id="grammar-search"
                  type="text"
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => changeFilter(levelFilter, e.target.value)}
                  onBlur={() => {
                    if (!searchQuery) setSearchOpen(false);
                  }}
                  placeholder="搜索语法"
                  className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                aria-label="搜索语法"
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <Search className="w-4 h-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {filteredLessons.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">未找到匹配的语法条目。</p>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[600px] overflow-y-auto pr-1" data-testid="grammar-list">
              {visibleLessons.map((lesson, idx) => {
                const isSelected = lesson.id === activeLesson.id;
                const isReviewed = reviewedGrammarIds.includes(lesson.id);
                const numLabel = String(idx + 1).padStart(2, '0');
                return (
                  <li key={lesson.id}>
                    <button
                      type="button"
                      onClick={() => handleSelectLesson(lesson.id)}
                      className={`w-full text-left p-3 rounded-xl transition-colors cursor-pointer my-1 ${
                        isSelected ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-kr text-sm font-bold text-slate-900">
                          {numLabel}. {lesson.pattern}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-medium shrink-0 ${
                            isReviewed ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {isReviewed ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              已练
                            </>
                          ) : (
                            <>
                              <Circle className="w-3.5 h-3.5" aria-hidden="true" />
                              待练
                            </>
                          )}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">{lesson.titleZh}</p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        建议 {lesson.grade} 级
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        {/* Grammar reference (8 cols) */}
        {filteredLessons.length > 0 && <section aria-label="语法复习详情" className="lg:col-span-8 min-w-0 space-y-3">
          {/* Grammar Explanation Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-3">
            <div className="space-y-2 pb-4 border-b border-slate-100">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-blue-700">
                <span>TOPIK · 建议 {activeLesson.grade} 级</span>
                {initialGrammarId && <button type="button" onClick={onPlan} className="py-2">← 计划</button>}
              </div>
              <div className="flex flex-wrap items-baseline gap-3">
                <h2 className="font-kr text-2xl sm:text-3xl font-bold text-slate-900">
                  {activeLesson.pattern}
                </h2>
                <span className="text-base font-semibold text-slate-700">
                  {activeLesson.titleZh}
                </span>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">{activeLesson.summary}</p>
            </div>

            {/* Conjugation Rules Table */}
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold text-slate-700">接续形态表</h3>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full table-fixed sm:table-auto text-left text-xs max-sm:break-words max-sm:[&_td]:px-1.5 max-sm:[&_th]:px-1.5">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3.5 font-semibold">词干条件</th>
                      <th className="py-2.5 px-3.5 font-semibold">变化公式</th>
                      <th className="py-2.5 px-3.5 font-semibold">变换实例</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-slate-800">
                    {activeLesson.conjugationRules.map((rule, i) => (
                      <tr key={i}>
                        <td className="py-2.5 px-3.5 font-medium sm:whitespace-nowrap">{rule.condition}</td>
                        <td className="py-2.5 px-3.5 font-kr text-blue-700 font-semibold sm:whitespace-nowrap">
                          {rule.formula}
                        </td>
                        <td className="py-2.5 px-3.5 font-kr">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span>{rule.example}</span>
                            <KoreanReadButton
                              text={rule.example.replace(/→/g, ', ')}
                              speakKorean={speakKorean}
                              isKeyLoading={isKeyLoading}
                              isKeyPlaying={isKeyPlaying}
                              compact
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <LessonNote id={activeLesson.id} notes={notes} onNote={onNote}/>
            {/* Nuance Tip */}
            <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1">
              <p className="text-xs font-semibold text-slate-700">相似辨析</p>
              <p className="text-sm text-slate-700 leading-relaxed">{activeLesson.comparison}</p>
              <details className="text-sm text-slate-700" key={activeLesson.id}>
                <summary className="cursor-pointer py-1 text-blue-700">对照例句</summary>
                <p className="text-xs text-slate-500">{activeLesson.pattern}</p>
                <p className="font-kr" lang="ko">{example.korean}</p>
                <p className="text-xs mb-2">{example.chinese}</p>
                <p className="text-xs text-slate-500">{related.pattern}</p>
                <p className="font-kr" lang="ko">{contrast.korean}</p>
                <p className="text-xs">{contrast.chinese}</p>
                <button type="button" className="py-2 text-blue-700" onClick={() => {
                  setLevelFilter('all');
                  setSearchQuery('');
                  handleSelectLesson(related.id);
                }}>查看 → {related.pattern}</button>
              </details>
              <p className="text-xs text-slate-600 leading-relaxed">{activeLesson.nuanceComparison}</p>
            </div>
            <div className="rounded-xl bg-amber-50 px-4 py-3 text-amber-950" data-testid="grammar-mistake">
              <h3 className="text-xs font-semibold mb-1">常见错误</h3>
              <p className="text-sm leading-relaxed">{activeLesson.commonMistake}</p>
            </div>

            {/* Example Sentences with Native Audio */}
            <div className="space-y-3">
              <h3 className="text-xs font-semibold text-slate-700">双语例句</h3>
              <div className="divide-y divide-slate-100 border border-slate-100 rounded-xl">
                {activeLesson.examples.map((ex, i) => (
                  <div key={i} className="p-3.5 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 flex-1 min-w-0 sm:min-w-[200px]">
                      <p className="font-kr text-base font-semibold text-slate-900 break-words sm:break-keep">{ex.korean}</p>
                      <p className="font-mono-tabular text-xs text-blue-700">{ex.spokenPronunciation}</p>
                      <p className="text-sm text-slate-600">{ex.chinese}</p>
                    </div>
                    <KoreanReadButton
                      text={ex.korean}
                      speakKorean={speakKorean}
                      isKeyLoading={isKeyLoading}
                      isKeyPlaying={isKeyPlaying}
                      showSlow
                      compact
                    />
                  </div>
                ))}
              </div>
            </div>
          </div>

          <LessonPractice key={activeLesson.id} lesson={activeLesson} onSaved={onPracticeSaved}
            speakKorean={speakKorean} stopAudio={stopAudio} isKeyLoading={isKeyLoading} isKeyPlaying={isKeyPlaying}/>
          <div className="flex justify-end items-center gap-4">
            {initialGrammarId && <button type="button" onClick={onPlan} className="text-xs text-blue-700">回计划</button>}
            <button type="button" data-testid="grammar-read" disabled={doneIds.includes(activeLesson.id)}
              onClick={() => onRead(activeLesson.id)}
              className="px-4 py-2 text-xs rounded-lg text-white bg-blue-700 disabled:bg-emerald-50 disabled:text-emerald-700">
              {doneIds.includes(activeLesson.id) ? '已读 ✓' : '标记已读'}
            </button>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6">
            {/* AI 答疑 */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 text-blue-700" aria-hidden="true" />
                  问 AI
                </h3>

              </div>

              <div className="flex flex-wrap gap-1.5">
                {ASK_QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={isAsking}
                    onClick={() => void handleAsk(prompt)}
                    className="px-2.5 py-1.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 disabled:opacity-50 rounded-md cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>

              {askLog.length > 0 && (
                <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                  {askLog.map((turn, index) => (
                    <div key={`${turn.question}-${index}`} className="space-y-1.5">
                      <p className="text-xs font-medium text-slate-500">你：{turn.question}</p>
                      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
                        <p className="text-sm text-slate-800 leading-relaxed">{turn.answerZh}</p>
                        {turn.examples.length > 0 && (
                          <ul className="space-y-1">
                            {turn.examples.map((example, i) => (
                              <li key={i} className="text-xs text-slate-700">
                                <span className="font-kr font-semibold text-slate-900">
                                  {example.korean}
                                </span>
                                <span className="text-slate-500"> — {example.chinese}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {turn.tips.length > 0 && (
                          <ul className="text-[11px] text-emerald-800 space-y-0.5">
                            {turn.tips.map((tip, i) => (
                              <li key={i}>· {tip}</li>
                            ))}
                          </ul>
                        )}
                        {onSaveNote && (
                          <div className="flex justify-end pt-0.5">
                            <button
                              type="button"
                              onClick={() => {
                                const lines = [`问题：${turn.question}`, `回答：${turn.answerZh}`];
                                if (turn.examples.length > 0) {
                                  lines.push('', '例句：');
                                  for (const example of turn.examples) {
                                    lines.push(`- ${example.korean} — ${example.chinese}`);
                                  }
                                }
                                if (turn.tips.length > 0) {
                                  lines.push('', '提示：');
                                  for (const tip of turn.tips) lines.push(`· ${tip}`);
                                }
                                onSaveNote(
                                  `${activeLesson.pattern} · ${turn.question.slice(0, 18)}`,
                                  lines.join('\n'),
                                  { open: false }
                                );
                                setSavedTurns((prev) =>
                                  prev.includes(index) ? prev : [...prev, index]
                                );
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                                savedTurns.includes(index)
                                  ? 'text-emerald-700 bg-emerald-50'
                                  : 'text-slate-600 bg-slate-100 hover:bg-slate-200'
                              }`}
                            >
                              <NotebookPen className="w-3 h-3" aria-hidden="true" />
                              {savedTurns.includes(index) ? '已存入' : '存到笔记本'}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {askError && (
                <p role="alert" className="text-xs text-rose-700 flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {askError}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleAsk();
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={askInput}
                  onChange={(e) => setAskInput(e.target.value)}
                  placeholder="没看懂？直接问，比如「什么时候用这个」"
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={isAsking}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-lg cursor-pointer"
                >
                  {isAsking ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  提问
                </button>
              </form>
            </div>
          </div>
        </section>}
      </div>
    </div>
  );
}
