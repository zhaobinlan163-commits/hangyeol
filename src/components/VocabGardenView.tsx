import {WordClip} from './VideoClip';
import { useListPreviewCount } from '../hooks/useListPreviewCount';
import {WordDots} from './WordDots';
import { WordButton } from './WordButton';
import { DailyStudyPlan } from './DailyStudyPlan';
import { cardLevel, dailyDrawRequest, matchesDrawLevel, missingDailyWords, wordQueues, GROUP_SIZE } from '../utils/studyPlan';
﻿import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ClipboardList,
  BookOpen,
  CheckCircle2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Layers,
  Loader2,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Sprout,
  Trash2,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DailyStats,
  DailyTargetLevel,
  DailyVocabPlan,
  DailyVocabStage,
  EbbinghausOutcome,
  OfficialTopikWord,
  TopikLevel,
  VocabCard,
} from '../types/learning';
import { safeFetchJson } from '../utils/api';
import {
  isPendingLearn,
} from '../utils/ebbinghaus';
import {
  computeGardenSummary,
  countByTopikLevel,
} from '../utils/srs';
import { SESSION_KEY, REVIEW_SESSION_KEY } from '../utils/progressSync';
import { DailyVocabSession, type SessionCursor } from './DailyVocabSession';
import { GrowthStageIcon } from './GrowthStageIcon';
import { KoreanReadButton } from './KoreanReadButton';
import { TopikWordbookBrowser } from './TopikWordbookBrowser';

type FilterMode = 'today' | 'forgotten' | 'all' | 'due' | 'bloomed' | 'video';
type TopikFilter = 'all' | TopikLevel;
const PracticeView = lazy(() => import('./PracticeView'));
type VocabSubView = 'practice' | 'garden' | 'official_book';

const FILTER_LABELS: Record<FilterMode, string> = {
  today: '今日词单',
  forgotten: '没记住',
  all: '全部',
  due: '待复习',
  bloomed: '已掌握',
  video: '视频收藏',
};

const DAILY_COUNT_PRESETS = [10, 15, 20, 30] as const;
const AUTO_SPEAK_STORAGE_KEY = 'hangyeol_auto_speak_v1';

const DAILY_LEVEL_OPTIONS: Array<{ id: DailyTargetLevel; label: string }> = [
  { id: 'all', label: '全部 TOPIK' },
  { id: 'TOPIK 1级', label: 'TOPIK 1级' },
  { id: 'TOPIK 2级', label: 'TOPIK 2级' },
  { id: 'TOPIK 3级', label: 'TOPIK 3级' },
  { id: 'TOPIK 4级', label: 'TOPIK 4级' },
  { id: 'TOPIK 5级', label: 'TOPIK 5级' },
  { id: 'TOPIK 6级', label: 'TOPIK 6级' },
];

const TOPIK_LEVEL_TABS: Array<{ id: TopikFilter; label: string }> = [
  { id: 'all', label: '全部词库' },
  { id: 'TOPIK 1级', label: 'TOPIK 1级' },
  { id: 'TOPIK 2级', label: 'TOPIK 2级' },
  { id: 'TOPIK 3-4级', label: 'TOPIK 3-4级' },
  { id: 'TOPIK 5-6级', label: 'TOPIK 5-6级' },
  { id: '日常拓展', label: '日常拓展' },
];

interface DailyDrawResponse {
  words: OfficialTopikWord[];
  level: string;
  count: number;
  requestedCount: number;
  remainingPoolCount: number;
  totalLevelPoolCount: number;
}

interface VocabGardenViewProps {
  onPracticeSaved: () => void;
  cards: VocabCard[];
  stats: DailyStats;
  dailyPlan: DailyVocabPlan;
  autoLaunchTrigger: number;
  onDailyGrammar: (id: string) => void;
  stopAudio:()=>void;
  speakKorean: (text: string, opts?: { slow?: boolean }) => Promise<void>;
  isKeyPlaying: (text: string, slow?: boolean) => boolean;
  isKeyLoading: (text: string, slow?: boolean) => boolean;
  onSetDailyConfig: (dailyCount: number, targetLevel: DailyTargetLevel) => void;
  canDraw:boolean;
  onApplyDailyDrawnWords: (
    words: OfficialTopikWord[],
    level: DailyTargetLevel,
    count: number,
    resetStageProgress?: boolean
  ) => string[];
  onRecordEbbinghausOutcome: (
    cardId: string,
    outcome: EbbinghausOutcome,
    stage: DailyVocabStage,
    manual?: boolean, mastered?:boolean
  ) => ()=>boolean;
  onRecordReview: (cardId: string, isCorrect: boolean, isPlanting?: boolean) => void;
  onUpdateMem: (cardId: string, mem: string) => void;
  onAddCustomVocab: (input: {
    korean: string;
    meaningZh: string;
    spokenPronunciation?: string;
    pos?: string;
    memriseTip?: string;
    exampleKr?: string;
    exampleZh?: string;
  }) => { ok: boolean; error?: string };
  onImportOfficialTopikWords: (words: OfficialTopikWord[]) => number;
  onDeleteCard: (cardId: string) => void;
}

export function VocabGardenView({
  onPracticeSaved,
  cards,
  stats,
  dailyPlan,
  autoLaunchTrigger, onDailyGrammar,
  speakKorean, stopAudio,
  isKeyPlaying,
  isKeyLoading,
  onSetDailyConfig,
  onApplyDailyDrawnWords, canDraw,
  onRecordEbbinghausOutcome,
  onRecordReview,
  onUpdateMem,
  onAddCustomVocab,
  onImportOfficialTopikWords,
  onDeleteCard,
}: VocabGardenViewProps) {
  const [showPlan, setShowPlan] = useState(false);
  const [subView, setSubView] = useState<VocabSubView>('garden');
  const [filter, setFilter] = useState<FilterMode>('today');
  const [topikFilter, setTopikFilter] = useState<TopikFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCardId, setSelectedCardId] = useState<string | null>(cards[0]?.id ?? null);
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [memDraft, setMemDraft] = useState('');

  // Adjustable daily quota draft (syncs with dailyPlan)
  const [draftCount, setDraftCount] = useState<number>(dailyPlan.dailyCount);
  const [draftLevel, setDraftLevel] = useState<DailyTargetLevel>(dailyPlan.targetLevel);

  // 闪卡自动朗读：开关存在 localStorage，进入会话后沿用
  const [autoSpeak, setAutoSpeak] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(AUTO_SPEAK_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  const previewCount = useListPreviewCount();
  const [listMode, setListMode] = useState<'all' | 'preview' | 'none'>(() => {
    try {
      return window.matchMedia('(min-width: 1024px)').matches ? 'all' : 'preview';
    } catch {
      return 'all';
    }
  });

  // 筛选条折叠：手机默认收起成一行
  const [filtersExpanded, setFiltersExpanded] = useState<boolean>(() => {
    try {
      return window.matchMedia('(min-width: 640px)').matches;
    } catch {
      return true;
    }
  });
  const [isDrawingDaily, setIsDrawingDaily] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [retry,setRetry]=useState(0);

  // Active 3-Stage / Flashcard Session State
  const [activeSession, setActiveSession] = useState<{
    stage: Exclude<DailyVocabStage,'review'>;
    queue: VocabCard[];
    resume?:SessionCursor;
    storageKey?:string;
  } | null>(null);
  const [undo,setUndo]=useState<(()=>void)|undefined>();
  const [sessionKey,setSessionKey]=useState(0);

  // Custom word form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newKorean, setNewKorean] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newPronunciation, setNewPronunciation] = useState('');
  const [newMem, setNewMem] = useState('');
  const [newExampleKr, setNewExampleKr] = useState('');
  const [newExampleZh, setNewExampleZh] = useState('');
  const [addFormError, setAddFormError] = useState<string | null>(null);

  useEffect(() => {
    setDraftCount(dailyPlan.dailyCount);
    setDraftLevel(dailyPlan.targetLevel);
  }, [dailyPlan.dailyCount, dailyPlan.targetLevel]);

  const cardById = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);

  const todayDrawnCards = useMemo(() => {
    return [...new Set([
      ...(dailyPlan.carryCheckIds ?? []),
      ...(dailyPlan.carryReviewIds ?? []),
      ...cards.filter(c=>c.isForgotten).map(c=>c.id),
      ...dailyPlan.drawnCardIds,
    ])]
      .map((id) => cardById.get(id))
      .filter((c): c is VocabCard => Boolean(c));
  }, [dailyPlan, cards, cardById]);

  const forgottenCards = useMemo(
    () => cards.filter((c) => Boolean(c.isForgotten)),
    [cards]
  );

  const queues=useMemo(()=>wordQueues(cards,dailyPlan),[cards,dailyPlan]);
  const dueIds=useMemo(()=>new Set(queues.due.map(c=>c.id)),[queues]);
  const remaining=queues.relearn.length+queues.check.length+queues.fresh.length;
  const missing=missingDailyWords(dailyPlan);
  const {dateKey,targetLevel,dailyCount}=dailyPlan;
  useEffect(()=>{
    const online=()=>setRetry(n=>n+1);
    window.addEventListener('online',online);
    return ()=>window.removeEventListener('online',online);
  },[]);

  useEffect(()=>{
    setDrawError(null);
    setIsDrawingDaily(false);
    if(!canDraw || !missing || activeSession) return;
    const controller=new AbortController();
    const {signal}=controller;
    const timer=window.setTimeout(async()=>{
      setIsDrawingDaily(true);
      try{
        const request=dailyDrawRequest(cards,missing,targetLevel,dateKey+'-'+targetLevel);
        const data=await safeFetchJson<DailyDrawResponse>('/api/topik/daily-draw',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),signal
        },'词单加载失败');
        if(signal.aborted) return;
        // The legacy endpoint may return at least five items even for a one-word top-up.
        const words=data.words.slice(0,missing);
        if(!words.length){setDrawError('本级已学完，请换级别');return;}
        const ids=onApplyDailyDrawnWords(words,targetLevel,dailyCount,false);
        if(ids.length) setSelectedCardId(id=>id ?? ids[0]);
      }catch{
        if(!signal.aborted) setDrawError('词单加载失败');
      }finally{
        if(!signal.aborted) setIsDrawingDaily(false);
      }
    },400);
    return ()=>{window.clearTimeout(timer);controller.abort();};
  },[cards,canDraw,missing,dateKey,targetLevel,dailyCount,activeSession,retry,onApplyDailyDrawnWords]);

  function readSession(storageKey:string){
    if(activeSession) return null;
    try {
      const {cursor,dateKey:day,versions}=JSON.parse(localStorage.getItem(storageKey)??'null')??{};
      if(day!==dateKey || !cursor || !['learn','flashcard','check'].includes(cursor.stage)) return null;
      const c:SessionCursor=cursor;
      if(!c.queueIds.length || !c.learnState.pendingIds || !c.skipped || !c.forgottenIds) return null;
      const queue=c.queueIds.map(id=>cardById.get(id)!);
      if(queue.some((card,i)=>!card || JSON.stringify(versions[i])!==JSON.stringify(
        [card.lastReviewedAt,card.correctCount,card.wrongCount,card.stage]))) return null;
      if(queue.some(card=>isPendingLearn(card) && !matchesDrawLevel(card,targetLevel))) return null;
      return {stage:c.stage,queue,resume:c,storageKey};
    } catch { return null; }
  }
  const [savedSession,savedReview]=useMemo(()=>[readSession(SESSION_KEY),readSession(REVIEW_SESSION_KEY)],
    [activeSession,dateKey,cardById,targetLevel]);
  const startLearning=()=>{
    if(savedSession){setActiveSession(savedSession);return;}
    if(queues.relearn.length) setActiveSession({stage:'learn',queue:queues.relearn.slice(0,GROUP_SIZE)});
    else if(queues.check.length) setActiveSession({stage:'check',queue:queues.check.slice(0,GROUP_SIZE)});
    else if(queues.fresh.length) setActiveSession({stage:'learn',queue:queues.fresh.slice(0,GROUP_SIZE)});
  };



  const handledLaunch = useRef(0);
  useEffect(()=>{
    if(autoLaunchTrigger>0 && handledLaunch.current!==autoLaunchTrigger){
      handledLaunch.current=autoLaunchTrigger;
      setSubView('garden');
      if(savedReview) setActiveSession(savedReview);
      else if(queues.flash.length) setActiveSession({stage:'flashcard',queue:queues.flash});
      else if(queues.relearn.length) setActiveSession({stage:'learn',queue:queues.relearn.slice(0,GROUP_SIZE)});
    }
  },[autoLaunchTrigger,queues,savedReview]);

  const scopedByTopikCards = useMemo(() => {
    if (topikFilter === 'all') return cards;
    return cards.filter((c) => (c.topikLevel || '日常拓展') === topikFilter);
  }, [cards, topikFilter]);

  const topikCounts = useMemo(() => countByTopikLevel(cards), [cards]);
  const summary = useMemo(() => computeGardenSummary(scopedByTopikCards), [scopedByTopikCards]);


  const filteredCards = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const basePool =
      filter === 'today'
        ? todayDrawnCards
        : filter === 'forgotten'
        ? forgottenCards
        : scopedByTopikCards;

    return basePool.filter((card) => {
      if (filter === 'due' && !dueIds.has(card.id)) return false;
      if (filter === 'bloomed' && card.stage !== 5) return false;
      if (filter === 'video' && card.category !== '视频收藏') return false;
      if (!q) return true;
      return (
        card.korean.toLowerCase().includes(q) ||
        card.lemma.toLowerCase().includes(q) ||
        card.meaningZh.toLowerCase().includes(q) ||
        card.memriseTip.toLowerCase().includes(q) ||
        [card.pos, card.exampleKr, card.exampleZh, card.spokenPronunciation].some(field => field?.toLowerCase().includes(q)) ||
        (card.topikLevel || '').toLowerCase().includes(q)
      );
    });
  }, [filter, todayDrawnCards, forgottenCards, scopedByTopikCards, searchQuery,dueIds]);

  const visibleCards =
    listMode === 'all'
      ? filteredCards
      : listMode === 'preview'
      ? filteredCards.slice(0, previewCount)
      : [];

  const inspectedCard =
    filteredCards.find((c) => c.id === selectedCardId) ?? filteredCards[0] ?? cards[0] ?? null;

  const inspectedIndex = inspectedCard
    ? filteredCards.findIndex((c) => c.id === inspectedCard.id)
    : -1;
  const goToNeighborCard = (delta: number) => {
    if (inspectedIndex < 0) return;
    const next = filteredCards[inspectedIndex + delta];
    if (next) setSelectedCardId(next.id);
  };


  const handleAddCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const res = onAddCustomVocab({
      korean: newKorean,
      meaningZh: newMeaning,
      spokenPronunciation: newPronunciation,
      memriseTip: newMem,
      exampleKr: newExampleKr,
      exampleZh: newExampleZh,
    });
    if (!res.ok) {
      setAddFormError(res.error || '添加失败');
      return;
    }
    setAddFormError(null);
    setNewKorean('');
    setNewMeaning('');
    setNewPronunciation('');
    setNewMem('');
    setNewExampleKr('');
    setNewExampleZh('');
    setShowAddForm(false);
  };


  // Render Active 3-Stage or Flashcard Session
  if (subView === 'practice' && !activeSession) {
    return <Suspense fallback={<p>加载中…</p>}>
      <PracticeView isKeyLoading={isKeyLoading} isKeyPlaying={isKeyPlaying} stopAudio={stopAudio} speakKorean={speakKorean} scope={{
        forgotten:new Set(forgottenCards.map(c=>c.korean.trim())),
        words:new Set(cards.filter(c=>!isPendingLearn(c)).map(c=>c.korean.trim())),
        grammar:new Set([...(stats.readGrammarIds??[]),...stats.masteredGrammarIds,...(dailyPlan.grammarDoneIds??[])]),
        grade:Number(dailyPlan.targetLevel.match(/\d/)?.[0]??1),
      }} onExit={() => setSubView('garden')} onSaved={onPracticeSaved} />
    </Suspense>;
  }

  if (activeSession) {
    const storageKey=activeSession.storageKey??(activeSession.stage==='flashcard'?REVIEW_SESSION_KEY:SESSION_KEY);
    return (
      <DailyVocabSession
        key={activeSession.stage+sessionKey}
        storageKey={storageKey} dateKey={dateKey} resume={activeSession.resume} undo={undo}
        stage={activeSession.stage}
        onContinue={remaining ? ()=>{setSessionKey(k=>k+1);startLearning();} : undefined}
        initialQueue={activeSession.queue}
        allCards={cards}
        speakKorean={speakKorean}
        isKeyPlaying={isKeyPlaying}
        isKeyLoading={isKeyLoading}
        onRecordOutcome={(id,result,phase,before,mastered)=>{
          const revert=onRecordEbbinghausOutcome(id,result,phase,
            phase==='flashcard' && !dailyPlan.stage2ReviewedIds.includes(id) && !dailyPlan.stage1ConfirmedIds.includes(id),mastered);
          setUndo(()=>()=>{
            setUndo(undefined);
            if(!revert()) return;
            setSessionKey(k=>k+1);
            setActiveSession({...activeSession,resume:before});
          });
        }}
        onExit={()=>{setUndo(undefined);setActiveSession(null);}}
        onSwitchStage={(stage,queue)=>{setSessionKey(k=>k+1);setActiveSession({stage,queue,storageKey});}}
        autoSpeak={autoSpeak}
        onToggleAutoSpeak={() => {
          const next = !autoSpeak;
          setAutoSpeak(next);
          try {
            window.localStorage.setItem(AUTO_SPEAK_STORAGE_KEY, next ? '1' : '0');
          } catch {
            // ignore
          }
        }}
      />
    );
  }

  return (
    <div className="space-y-3">
      {/* Top 2-Mode Switcher: Daily Plan & Garden vs 4,056-Word Official TOPIK Book */}
      <div className="flex flex-wrap items-center justify-between gap-3 max-sm:gap-1">
        <div
          role="tablist"
          aria-label="词库模式切换"
          className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'garden'}
            onClick={() => setSubView('garden')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums max-sm:px-2 max-sm:gap-1 max-sm:min-h-10 ${
              subView === 'garden'
                ? 'bg-white text-slate-900 font-semibold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sprout className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            每日背词
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subView === 'official_book'}
            onClick={() => setSubView('official_book')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums max-sm:px-2 max-sm:gap-1 max-sm:min-h-10 ${
              subView === 'official_book'
                ? 'bg-white text-blue-700 font-semibold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-4 h-4 text-blue-700" aria-hidden="true" />
            TOPIK词书<span className="hidden sm:inline">(4,056)</span>
          </button>
        </div>

        {subView === 'garden' && (
          <div className="hidden sm:flex gap-3 text-xs font-semibold text-blue-700">
          <button
            type="button"
            onClick={() => setSubView('official_book')}
            className="hidden sm:inline hover:underline cursor-pointer"
          >
            词库 →
          </button>
          </div>
        )}
      </div>

      {subView === 'official_book' ? (
        <TopikWordbookBrowser
          speakKorean={speakKorean}
          isKeyLoading={isKeyLoading}
          isKeyPlaying={isKeyPlaying}
          cards={cards}
          onImportWords={onImportOfficialTopikWords}
          onSwitchToGarden={() => setSubView('garden')}
        />
      ) : (
        <div className="space-y-3">
          {/* Daily TOPIK Quota Adjuster + 3-Stage Ebbinghaus Console */}
          <section
            aria-label="今日 TOPIK 每日背词计划"
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-7 space-y-4 sm:space-y-3"
          >
            <DailyStudyPlan plan={dailyPlan} stats={stats} onGrammar={onDailyGrammar}
              expanded={showPlan} onToggle={()=>setShowPlan(!showPlan)} />
            {drawError && <button type="button" aria-label="重试加载" onClick={()=>setRetry(n=>n+1)}
              className="inline-flex gap-2 text-xs text-rose-700 items-center py-2">{drawError} ↻</button>}
            <div id="draw-options" hidden={!showPlan}>
              {/* Adjustable Quota & Level Control Panel */}
              <div className="w-full p-4 bg-slate-50 border border-slate-200/80 rounded-xl space-y-3.5 shrink-0">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="daily-vocab-quota-slider"
                    className="text-xs font-semibold text-slate-700"
                  >
                    每天
                  </label>
                  <span
                    data-testid="daily-quota-readout"
                    className="text-sm font-bold text-blue-700 tabular-nums"
                  >
                    {draftCount} 词 / 天
                  </span>
                </div>

                <input
                  id="daily-vocab-quota-slider"
                  type="range"
                  min={5}
                  max={50}
                  step={1}
                  value={draftCount}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setDraftCount(next);
                    onSetDailyConfig(next, draftLevel);
                  }}
                  className="w-full accent-blue-700 cursor-pointer"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-1.5">
                    {DAILY_COUNT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setDraftCount(preset);
                          onSetDailyConfig(preset, draftLevel);
                        }}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer tabular-nums ${
                          draftCount === preset
                            ? 'bg-blue-700 border-blue-700 text-white font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {preset}词
                      </button>
                    ))}
                  </div>

                  <div className="w-full">
                    <div role="group" aria-label="TOPIK 级别" className="grid grid-cols-7 gap-1">
                      {DAILY_LEVEL_OPTIONS.map(opt=><button type="button" key={opt.id} aria-label={opt.label}
                        aria-pressed={draftLevel===opt.id} onClick={()=>{setDraftLevel(opt.id);onSetDailyConfig(draftCount,opt.id);}}
                        className="min-w-0 min-h-10 rounded-lg bg-white px-0 text-[11px] sm:text-xs text-slate-600 aria-pressed:bg-blue-700 aria-pressed:text-white">
                        {opt.id==='all'?'全部':opt.label.replace('TOPIK ','')}
                      </button>)}
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoSpeak}
                    aria-label="自动朗读"
                    title={autoSpeak ? '自动朗读：开' : '自动朗读：关'}
                    onClick={() => {
                      const next = !autoSpeak;
                      setAutoSpeak(next);
                      try {
                        window.localStorage.setItem(AUTO_SPEAK_STORAGE_KEY, next ? '1' : '0');
                      } catch {
                        // ignore
                      }
                    }}
                    className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                      autoSpeak
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-white border-slate-300 text-slate-500 hover:bg-slate-50'
                    }`}
                  >
                    <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>

                  <span className="text-xs text-slate-500">今日已加入 {dailyPlan.drawnCardIds.length} 词</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 md:flex md:items-center">
              <button type="button" data-testid="launch-stage-learn" disabled={!remaining && !savedSession}
                onClick={startLearning}
                className="rounded-xl bg-blue-700 text-white py-4 font-semibold md:border md:border-transparent md:flex md:items-center md:gap-3 md:rounded-lg md:text-sm md:px-5 md:py-2.5 hover:bg-blue-800 disabled:opacity-60">
                <span className="inline-flex items-center gap-2"><BookOpen className="hidden md:block" size={16}/>学习</span>
                <span className="block mt-1 md:mt-0 text-xs font-normal text-blue-100">
                  {savedSession ? '继续学习' : queues.relearn.length ? '重学 '+queues.relearn.length+' 词'
                    : queues.check.length ? '巩固 '+queues.check.length+' 词'
                    : queues.fresh.length ? '待学 '+queues.fresh.length+' 词' : drawError?'暂无新词':!canDraw?'等待同步':missing ? '准备中' : '已完成'}
                </span>
              </button>
              <button type="button" data-testid="launch-stage-review" disabled={!queues.flash.length && !savedReview}
                onClick={()=>setActiveSession(savedReview??{stage:'flashcard',queue:queues.flash})}
                className="rounded-xl bg-blue-50 text-blue-800 border border-blue-100 py-4 font-semibold md:flex md:items-center md:gap-3 md:rounded-lg md:text-sm md:px-5 md:py-2.5 hover:bg-blue-100 disabled:opacity-60">
                <span className="inline-flex items-center gap-2"><Layers className="hidden md:block" size={16}/>复习</span>
                <span className="block mt-1 md:mt-0 text-xs font-normal">
                  {savedReview ? '继续复习' : queues.due.length ? '待复习 '+queues.flash.length+' 词' : queues.flash.length ? '再练一轮' : '暂无复习'}
                </span>
              </button>
              <button type="button" data-testid="open-practice" onClick={() => setSubView('practice')}
                className="rounded-xl bg-blue-50 text-blue-800 border border-blue-100 py-4 font-semibold md:flex md:items-center md:gap-3 md:rounded-lg md:text-sm md:px-5 md:py-2.5 hover:bg-blue-100">
                <span className="inline-flex items-center gap-2"><ClipboardList className="hidden md:block" size={16}/>练习</span>
                <span className="block mt-1 md:mt-0 text-xs font-normal">专项测试</span>
              </button>
            </div>
          </section>

          {/* Two-Zone Wordbook & Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
            {/* Left Zone: Filterable Vocab List (7 cols) */}
            <section
              aria-label="词汇列表"
              className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4"
            >
              <div className="hidden sm:flex justify-end">
                <WordButton title="词汇讲义" label="导出讲义" disabled={!filteredCards.length} entries={w=>w.vocabularyEntries(filteredCards)} />
              </div>
              {/* 手机端：一行筛选摘要 */}
              <div className="study-actions flex items-center gap-2 sm:hidden">
                <button
                  type="button"
                  onClick={() => setFiltersExpanded((v) => !v)}
                  aria-expanded={filtersExpanded}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                  {FILTER_LABELS[filter]}
                  <ChevronDown
                    className={`w-3.5 h-3.5 transition-transform ${
                      filtersExpanded ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddForm(true);
                    setFiltersExpanded(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  添加
                </button>
                <WordButton title="词汇讲义" label="导出" disabled={!filteredCards.length} entries={w=>w.vocabularyEntries(filteredCards)} />
              </div>

              <div
                className={
                  filtersExpanded ? 'space-y-4' : 'hidden sm:block sm:space-y-4'
                }
              >
              {/* Filter Segmented Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
                  {(
                    [
                      ['today', `今日词单 (${todayDrawnCards.length})`],
                      ['forgotten', `没记住 (${forgottenCards.length})`],
                      ['all', `全部 (${scopedByTopikCards.length})`],
                      ['due', `待复习 (${dueIds.size})`],
                      ['bloomed', `已掌握 (${summary.bloomedCount})`],
                      ['video', '视频收藏'],
                    ] as Array<[FilterMode, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setFilter(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                        filter === key
                          ? 'bg-white text-slate-900 font-semibold shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAddForm((v) => !v)}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  添加单词
                </button>
              </div>

              {/* TOPIK Level Selector Strip (shown when browsing full garden) */}
              {filter !== 'today' && filter !== 'forgotten' && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {TOPIK_LEVEL_TABS.map((tab) => {
                    const isActive = topikFilter === tab.id;
                    const count = topikCounts[tab.id] ?? 0;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setTopikFilter(tab.id)}
                        className={`px-2 py-1.5 text-[11px] sm:px-3 sm:text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                          isActive
                            ? 'bg-blue-700 border-blue-700 text-white font-semibold'
                            : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        {tab.label} ({count})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Search Box */}
              <div className="relative">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="vocab-search" className="sr-only">
                  搜索韩语单词或中文释义
                </label>
                <input
                  id="vocab-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索韩语词汇、释义或助记法……"
                  className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
              </div>

              {/* Inline Add Custom Word Form */}
              {showAddForm && (
                <form
                  onSubmit={handleAddCustomSubmit}
                  className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">添加自定义韩语词汇</h3>
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      aria-label="关闭添加单词表单"
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="new-vocab-kr" className="block text-xs font-medium text-slate-600 mb-1">
                        韩语词汇 *
                      </label>
                      <input
                        id="new-vocab-kr"
                        type="text"
                        value={newKorean}
                        onChange={(e) => setNewKorean(e.target.value)}
                        placeholder="例如：단골"
                        className="font-kr w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-vocab-zh" className="block text-xs font-medium text-slate-600 mb-1">
                        中文释义 *
                      </label>
                      <input
                        id="new-vocab-zh"
                        type="text"
                        value={newMeaning}
                        onChange={(e) => setNewMeaning(e.target.value)}
                        placeholder="例如：常客 / 老主顾"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-vocab-pron" className="block text-xs font-medium text-slate-600 mb-1">
                        实际读音标注（可选）
                      </label>
                      <input
                        id="new-vocab-pron"
                        type="text"
                        value={newPronunciation}
                        onChange={(e) => setNewPronunciation(e.target.value)}
                        placeholder="例如：[단골]"
                        className="font-kr w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-vocab-mem" className="block text-xs font-medium text-slate-600 mb-1">
                        记忆助记法（可选）
                      </label>
                      <input
                        id="new-vocab-mem"
                        type="text"
                        value={newMem}
                        onChange={(e) => setNewMem(e.target.value)}
                        placeholder="写下你的谐音或画面联想"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-vocab-exkr" className="block text-xs font-medium text-slate-600 mb-1">
                        韩语例句（可选）
                      </label>
                      <input
                        id="new-vocab-exkr"
                        type="text"
                        value={newExampleKr}
                        onChange={(e) => setNewExampleKr(e.target.value)}
                        placeholder="여기는 제 단골 카페예요."
                        className="font-kr w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="new-vocab-exzh" className="block text-xs font-medium text-slate-600 mb-1">
                        例句中文（可选）
                      </label>
                      <input
                        id="new-vocab-exzh"
                        type="text"
                        value={newExampleZh}
                        onChange={(e) => setNewExampleZh(e.target.value)}
                        placeholder="这里是我常去的咖啡店。"
                        className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>
                  {addFormError && (
                    <p role="alert" className="text-xs text-rose-600">
                      {addFormError}
                    </p>
                  )}
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      取消
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                    >
                      播种进词库
                    </button>
                  </div>
                </form>
              )}


              {/* 词表标题 + 三档折叠 */}
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  词表{' '}
                  <span className="text-xs font-normal text-slate-500 tabular-nums">
                    {filteredCards.length} 词
                  </span>
                </span>
                <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                  {(
                    [
                      ['all', '全部'],
                      ['preview', previewCount + ' 个'],
                      ['none', '收起'],
                    ] as Array<['all' | 'preview' | 'none', string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setListMode(mode)}
                      aria-pressed={listMode === mode}
                      className={`px-2 py-1 text-[11px] font-medium rounded-md cursor-pointer transition-colors ${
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

              {/* Word Rows */}
              {listMode === 'none' ? (
                <p className="text-xs text-slate-400 py-2">
                  词表已收起（{filteredCards.length} 词），点上方「全部 / {previewCount} 个」展开。
                </p>
              ) : filteredCards.length === 0 ? (
                <div className="py-12 text-center text-sm text-slate-500">
                  {filter === 'forgotten'
                    ? '太棒了！目前没有标记为「没记住」的错词。'
                    : filter === 'today' && isDrawingDaily
                    ? '准备词单…'
                    : '暂无匹配词汇'}
                </div>
              ) : (
                <ul className="divide-y divide-slate-100" data-testid="vocab-list">
                  {visibleCards.map((card) => {
                    const isSelected = inspectedCard?.id === card.id;
                    const isConfirmedToday = dailyPlan.stage1ConfirmedIds.includes(card.id);
                    return (
                      <li key={card.id}>
                        <div
                          className={`flex items-center justify-between gap-4 py-3.5 px-3 -mx-3 rounded-xl transition-colors ${
                            isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedCardId(card.id)}
                            className="flex-1 min-w-0 text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
                          >
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="font-kr text-base font-bold text-slate-900">
                                {card.korean}
                              </span>
                              <span className="font-mono-tabular text-xs text-slate-500">
                                {card.spokenPronunciation}
                              </span>
                              {card.topikLevel && (
                                <span className="text-[11px] font-medium text-blue-700">
                                  · {cardLevel(card)}
                                </span>
                              )}
                              {card.isForgotten ? (
                                <span className="text-xs font-semibold text-rose-700">
                                  · 待重学
                                </span>
                              ) : dailyPlan.carryCheckIds?.includes(card.id) && !dailyPlan.stage3PassedIds.includes(card.id) ? (
                                <span className="text-xs font-medium text-blue-700">· 待巩固</span>
                              ) : isConfirmedToday && filter === 'today' ? (
                                <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-0.5">
                                  · <CheckCircle2 className="w-3 h-3" aria-hidden="true" /> 已初学确认
                                </span>
                              ) : dueIds.has(card.id) ? (
                                <span className="text-xs font-medium text-amber-700">
                                  · 待复习
                                </span>
                              ) : null}
                            </div>
                            <p className="text-sm text-slate-600 truncate mt-0.5">
                              {card.meaningZh}
                            </p>
                          </button>

                          <div className="flex items-center gap-3 shrink-0">
                            <GrowthStageIcon stage={card.stage} />
                            <button
                              type="button"
                              onClick={() => speakKorean(card.korean)}
                              aria-label={`听 ${card.korean} 发音`}
                              className="p-2 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            >
                              {isKeyLoading(card.korean) ? (
                                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <Volume2 className="w-4 h-4" aria-hidden="true" />
                              )}
                            </button>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              {listMode !== 'all' && filteredCards.length > visibleCards.length && (
                <button
                  type="button"
                  onClick={() => setListMode('all')}
                  className="w-full py-2.5 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg cursor-pointer"
                >
                  显示全部 {filteredCards.length} 词
                </button>
              )}
            </section>

            {/* Right Zone: Selected Word Detail + Ebbinghaus Curve Card (5 cols) */}
            <aside
              aria-label="词汇详情与记忆进度"
              className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-5 lg:sticky lg:top-24"
            >
              {inspectedCard ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                    <button
                      type="button"
                      onClick={() => goToNeighborCard(-1)}
                      disabled={inspectedIndex <= 0}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                      上一个
                    </button>
                    <span className="tabular-nums">
                      {inspectedIndex >= 0 ? inspectedIndex + 1 : 0} / {filteredCards.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => goToNeighborCard(1)}
                      disabled={inspectedIndex < 0 || inspectedIndex >= filteredCards.length - 1}
                      className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    >
                      下一个
                      <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-slate-500 mb-1.5 flex-wrap">
                        {inspectedCard.topikLevel && (
                          <>
                            <span className="font-semibold text-blue-700">
                              {cardLevel(inspectedCard)}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{inspectedCard.pos}</span>
                        {inspectedCard.addedFrom && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{inspectedCard.addedFrom}</span>
                          </>
                        )}
                      </div>
                      <h2 className="font-kr text-3xl font-bold text-slate-900">
                        {inspectedCard.korean}
                      </h2>
                      <p className="font-mono-tabular text-sm text-blue-700 mt-1">
                        {inspectedCard.spokenPronunciation}
                        {inspectedCard.lemma !== inspectedCard.korean
                          ? ` · 原形 ${inspectedCard.lemma}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => speakKorean(inspectedCard.korean, { slow: false })}
                        aria-label={`正常语速朗读 ${inspectedCard.korean}`}
                        className="px-3 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                      >
                        常速听
                      </button>
                      <button
                        type="button"
                        onClick={() => speakKorean(inspectedCard.korean, { slow: true })}
                        aria-label={`慢速清晰朗读 ${inspectedCard.korean}`}
                        className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                      >
                        慢速
                      </button>
                    </div>
                  </div>

                  <WordClip key={inspectedCard.id} word={inspectedCard.korean} lemma={inspectedCard.lemma}/>
                  <div className="space-y-4">
                    <div className="relative pr-11 sm:pr-0">
                      <p className="text-xs text-slate-500 mb-1">中文释义</p>
                      <p className="text-lg font-semibold text-slate-900">
                        {inspectedCard.meaningZh}
                      </p>
                      <button
                        type="button"
                        onClick={() => onDeleteCard(inspectedCard.id)}
                        aria-label={`从词库移除 ${inspectedCard.korean}`}
                        className="absolute top-0 right-0 grid size-11 place-items-center rounded-lg text-slate-400 active:text-rose-600 sm:hidden"
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </div>

                    <div role="group" aria-label="单词进度"
                      className="flex items-center justify-between gap-1 rounded-xl bg-slate-50 px-2 sm:px-3 py-3 text-xs tabular-nums text-slate-600">
                      <span className="inline-flex items-center gap-1" aria-label={`阶段 ${inspectedCard.stage}/5`}>
                        <GrowthStageIcon stage={inspectedCard.stage} showText={false}/>{inspectedCard.stage}/5
                      </span>
                      <WordDots card={inspectedCard}/>
                      <span className="inline-flex items-center text-emerald-700">
                        <Check size={15} aria-hidden="true"/><span className="sr-only">记住</span>{inspectedCard.correctCount}
                      </span>
                      <span className="inline-flex items-center text-rose-700">
                        <X size={15} aria-hidden="true"/><span className="sr-only">没记住</span>{inspectedCard.wrongCount}
                      </span>
                    </div>

                    {/* Editable Memrise Mem */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold text-slate-700">记忆助记法 (我的 Mem)</p>
                        {editingMemId !== inspectedCard.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemId(inspectedCard.id);
                              setMemDraft(inspectedCard.memriseTip);
                            }}
                            className="text-xs font-medium text-blue-700 hover:underline cursor-pointer"
                          >
                            编辑助记
                          </button>
                        )}
                      </div>

                      {editingMemId === inspectedCard.id ? (
                        <div className="space-y-2">
                          <label htmlFor="mem-editor" className="sr-only">
                            编辑记忆法
                          </label>
                          <textarea
                            id="mem-editor"
                            rows={3}
                            value={memDraft}
                            onChange={(e) => setMemDraft(e.target.value)}
                            className="w-full p-3 text-sm bg-white border border-blue-400 rounded-xl focus:outline-none"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingMemId(null)}
                              className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (memDraft.trim()) {
                                  onUpdateMem(inspectedCard.id, memDraft);
                                }
                                setEditingMemId(null);
                              }}
                              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                            >
                              保存助记
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-sm text-slate-700 leading-relaxed bg-slate-50 p-3.5 rounded-xl border border-slate-100">
                          {inspectedCard.memriseTip}
                        </p>
                      )}
                    </div>

                    {/* Daily Example Sentence */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-slate-700">真实语境例句</p>
                        <KoreanReadButton
                          text={inspectedCard.exampleKr}
                          speakKorean={speakKorean}
                          isKeyLoading={isKeyLoading}
                          isKeyPlaying={isKeyPlaying}
                          showSlow
                          compact
                          label="朗读例句"
                        />
                      </div>
                      <p className="font-kr text-base font-medium text-slate-900 break-keep">
                        {inspectedCard.exampleKr}
                      </p>
                      <p className="text-sm text-slate-600">{inspectedCard.exampleZh}</p>
                    </div>

                    <div className="hidden sm:flex pt-3 border-t border-slate-100 flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isPendingLearn(inspectedCard)}
                          onClick={() =>
                            onRecordEbbinghausOutcome(inspectedCard.id, 'remembered', 'review', true)
                          }
                          aria-label="推进进度" title="推进进度"
                          className="inline-flex items-center justify-center w-16 h-11 rounded-xl text-emerald-700 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50"
                        >
                          <Check size={22} strokeWidth={2.5} aria-hidden="true"/>
                        </button>
                        <button
                          type="button"
                          disabled={isPendingLearn(inspectedCard)}
                          onClick={() =>
                            onRecordEbbinghausOutcome(inspectedCard.id, 'forgotten', 'review')
                          }
                          aria-label="没记住" title="没记住"
                          className="inline-flex items-center justify-center w-16 h-11 rounded-xl text-rose-700 bg-rose-50 hover:bg-rose-100 disabled:opacity-50"
                        >
                          <X size={22} strokeWidth={2.5} aria-hidden="true"/>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteCard(inspectedCard.id)}
                        aria-label={`从词库移除 ${inspectedCard.korean}`}
                        className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        移除
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-500">
                  选择单词查看详情
                </p>
              )}
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
