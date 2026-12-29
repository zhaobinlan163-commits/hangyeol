import {WordClip} from './VideoClip';
import {WordDots} from './WordDots';
import {cardLevel,GROUP_SIZE} from '../utils/studyPlan';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Eye,
  Minus,
  HelpCircle,
  Loader2,
  RotateCcw,
  Shuffle,
  Volume2,
  X,
} from 'lucide-react';
import type {
  DailyVocabStage,
  EbbinghausOutcome,
  VocabCard,
} from '../types/learning';
import {
  advanceLearnConfirmation,
  isPendingLearn,
  createLearnConfirmationState,
  type LearnConfirmationState,
} from '../utils/ebbinghaus';
import {
  buildMultipleChoiceOptions,
  buildSyllableTiles,
  checkSyllableAnswer,
  type SyllableTile,
} from '../utils/srs';
import { normalizeKoreanInput } from '../utils/korean';
import { GrowthStageIcon } from './GrowthStageIcon';
import { KoreanReadButton } from './KoreanReadButton';

type FlashcardDirection = 'kr_to_zh' | 'zh_to_kr' | 'audio_only';
type ActiveQuizType = 'choice' | 'tiles' | 'typing' | 'flashcard_self';

export interface SessionCursor {
  stage:Exclude<DailyVocabStage,'review'>;
  queueIds:string[]; currentIdx:number; learnState:LearnConfirmationState;
  learnPhase:'study'|'confirm'; checkPhase:'select'|'type'; flashDirection:FlashcardDirection;
  forgottenIds:string[]; skipped:string[]; totalAttempts:number; correctAttempts:number;
  feedback:{status:EbbinghausOutcome}|null;
}
interface DailyVocabSessionProps {
  storageKey:string;
  resume?:SessionCursor;
  undo?:()=>void;
  dateKey:string;

  stage: Exclude<DailyVocabStage,'review'>;
  initialQueue: VocabCard[];
  allCards: VocabCard[];
  speakKorean: (text: string, opts?: { slow?: boolean }) => Promise<void>;
  isKeyPlaying: (text: string, slow?: boolean) => boolean;
  isKeyLoading: (text: string, slow?: boolean) => boolean;
  onRecordOutcome: (cardId: string, outcome: EbbinghausOutcome, stage: DailyVocabStage, before:SessionCursor, mastered:boolean) => void;
  onExit: () => void;
  onSwitchStage: (nextStage: 'learn'|'check', customQueue: VocabCard[]) => void;
  onContinue?:()=>void;
  autoSpeak?: boolean;
  onToggleAutoSpeak?: () => void;
}

export function DailyVocabSession({
  stage,
  initialQueue,
  allCards,
  speakKorean,
  isKeyPlaying,
  isKeyLoading,
  onRecordOutcome, resume, undo, dateKey,storageKey,
  onExit,
  onSwitchStage,
  onContinue,
  autoSpeak = false,
  onToggleAutoSpeak,
}: DailyVocabSessionProps) {
  const cardMap = useMemo(() => {
    const map = new Map<string, VocabCard>();
    for (const c of allCards) map.set(c.id, c);
    for (const c of initialQueue) {
      if (!map.has(c.id)) map.set(c.id, c);
    }
    return map;
  }, [allCards, initialQueue]);

  // Stage 1 (初学) uses mastery confirmation re-queue state
  const [learnState, setLearnState] = useState<LearnConfirmationState>(() =>
    resume?.learnState ?? createLearnConfirmationState(initialQueue.map((c) => c.id))
  );
  // Phase inside Stage 1: 'study' (flashcard preview) -> 'confirm' (active confirmation quiz)
  const [learnPhase, setLearnPhase] = useState<'study' | 'confirm'>(resume?.learnPhase??'study');

  // Stage 2 / Stage 3 / Flashcard queue
  const [queueIds, setQueueIds] = useState<string[]>(() => resume?.queueIds??initialQueue.map((c) => c.id));
  const [currentIdx, setCurrentIdx] = useState(resume?.currentIdx??0);

  // 巩固阶段分两轮：先选词，再打字（打字轮可跳过）
  const [checkPhase, setCheckPhase] = useState<'select' | 'type'>(resume?.checkPhase??'select');

  // Flashcard / Quick-Draw Card interactive state
  const touchStart=useRef<{x:number;y:number;id:string}|null>(null);
  const [isFlipped, setIsFlipped] = useState(false);
  const [flashDirection, setFlashDirection] = useState<FlashcardDirection>(resume?.flashDirection??'kr_to_zh');

  // Active quiz state
  const [selectedTiles, setSelectedTiles] = useState<SyllableTile[]>([]);
  const [typingInput, setTypingInput] = useState('');
  const [typingError, setTypingError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    status: 'remembered' | 'vague' | 'forgotten';
  } | null>(resume?.feedback??null);

  // Session summary tracking
  const [forgottenIds, setForgottenIds] = useState<string[]>(resume?.forgottenIds??[]);
  const [totalAttempts, setTotalAttempts] = useState(resume?.totalAttempts??0);
  const [correctAttempts, setCorrectAttempts] = useState(resume?.correctAttempts??0);
  const [sessionDone, setSessionDone] = useState(false);

  const [skipped,setSkipped]=useState<string[]>(resume?.skipped??[]);
  useEffect(()=>{window.scrollTo(0,0);},[]);
  const cursor:SessionCursor={stage,queueIds,currentIdx,learnState,learnPhase,checkPhase,flashDirection,
    forgottenIds,skipped,totalAttempts,correctAttempts,feedback};
  const saved=JSON.stringify({dateKey,cursor,versions:queueIds.map(id=>{
    const c=cardMap.get(id);
    return [c?.lastReviewedAt,c?.correctCount,c?.wrongCount,c?.stage];
  })});
  useEffect(()=>{
    try {
      if(sessionDone) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey,saved);
    } catch { /* Storage unavailable: the active session remains usable. */ }
  },[saved,sessionDone,storageKey]);

  const activeCardId =
    stage === 'learn' ? learnState.pendingIds[0] ?? null : queueIds[currentIdx] ?? null;
  const activeCard = activeCardId ? cardMap.get(activeCardId) ?? null : null;

  const totalUniqueWords = initialQueue.length;
  const progressPercent = useMemo(() => {
    if (sessionDone) return 100;
    if (stage === 'learn') {
      return Math.round((learnState.confirmedIds.length / Math.max(1, totalUniqueWords)) * 100);
    }
    return Math.round(((currentIdx + (feedback ? 1 : 0)) / Math.max(1, queueIds.length)) * 100);
  }, [sessionDone, stage, learnState.confirmedIds.length, totalUniqueWords, currentIdx, feedback, queueIds.length]);

  // Decide quiz format cleanly per stage & attempt
  const currentQuizType: ActiveQuizType = useMemo(() => {
    if (!activeCard) return 'choice';
    const cleanLen = activeCard.korean.replace(/\s+/g, '').length;
    if (stage === 'flashcard') return 'flashcard_self';
    if (stage === 'learn') {
      const attempt = learnState.attemptsById[activeCard.id] || 0;
      if (attempt % 2 === 1 && cleanLen >= 2 && cleanLen <= 6) {
        return 'tiles';
      }
      return 'choice';
    }
    // stage === 'check'（巩固）：第一轮只考选词，第二轮才打字
    if (checkPhase === 'type') return 'typing';
    const mod = currentIdx % 3;
    if (mod === 0) return 'choice';
    if (mod === 1 && cleanLen >= 2 && cleanLen <= 6) return 'tiles';
    return 'choice';
  }, [activeCard, stage, learnState.attemptsById, currentIdx, checkPhase]);

  // 自动朗读：每张卡只自动播一次，翻面或重听都交给手动按钮
  const autoSpokeRef = useRef<string | null>(null);
  useEffect(() => {
    if (!autoSpeak || sessionDone) return;
    const card = activeCardId ? cardMap.get(activeCardId) : null;
    const text = card?.korean?.trim();
    if (!text) return;

    const showKey = `${stage}:${activeCardId}:${currentIdx}`;
    if (autoSpokeRef.current === showKey) return;

    const isStudyFront = stage === 'learn' && learnPhase === 'study';
    const isFlashFront =
      currentQuizType === 'flashcard_self' &&
      !isFlipped &&
      (flashDirection === 'kr_to_zh' || flashDirection === 'audio_only');
    if (!isStudyFront && !isFlashFront) return;
    if (isKeyPlaying(text)) return;

    autoSpokeRef.current = showKey;
    const timer = window.setTimeout(() => {
      void speakKorean(text);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [
    autoSpeak,
    activeCardId,
    cardMap,
    currentIdx,
    currentQuizType,
    flashDirection,
    isFlipped,
    isKeyPlaying,
    learnPhase,
    sessionDone,
    speakKorean,
    stage,
  ]);

  const choiceOptions = useMemo(() => {
    if (!activeCard) return [];
    return buildMultipleChoiceOptions(activeCard, allCards, 4);
  }, [activeCard, allCards]);

  const syllableTiles = useMemo(() => {
    if (!activeCard) return [];
    const offset = stage === 'learn' ? learnState.confirmedIds.length + totalAttempts : currentIdx;
    return buildSyllableTiles(activeCard.korean, offset);
  }, [activeCard, stage, learnState.confirmedIds.length, totalAttempts, currentIdx]);

  // Keyboard shortcut: Space flips flashcard when not typing in an input
  useEffect(() => {
    const isFlashcardVisible =
      !sessionDone &&
      !feedback &&
      ((stage === 'learn' && learnPhase === 'study') || currentQuizType === 'flashcard_self');
    if (!isFlashcardVisible) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setIsFlipped((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sessionDone, feedback, stage, learnPhase, currentQuizType]);

  const resetCardInputs = () => {
    setIsFlipped(false);
    setSelectedTiles([]);
    setTypingInput('');
    setTypingError(null);
    setFeedback(null);
  };

  const handleShuffleDeck = () => {
    if (stage === 'learn' || queueIds.length <= 1) return;
    const remaining = queueIds.slice(currentIdx);
    for (let i = remaining.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = remaining[i];
      remaining[i] = remaining[j];
      remaining[j] = tmp;
    }
    setQueueIds([...queueIds.slice(0, currentIdx), ...remaining]);
    resetCardInputs();
  };

  const submitOutcome = (outcome: EbbinghausOutcome,mastered=false) => {
    if (!activeCard || feedback) return;

    // Relearning a previously reviewed word must not earn a new-word confirmation.
    const phase=stage==='learn' && !isPendingLearn(activeCard) ? 'review' : stage;
    onRecordOutcome(activeCard.id, outcome, phase,cursor,mastered);
    if(mastered) setSkipped(ids=>[...ids,activeCard.id]);
    setTotalAttempts((t) => t + 1);

    if (outcome === 'remembered') {
      setCorrectAttempts((c) => c + 1);
    } else if (outcome === 'forgotten') {
      setForgottenIds((prev) => (prev.includes(activeCard.id) ? prev : [...prev, activeCard.id]));
    }

    setFeedback({status:outcome});
  };

  const handleAdvance = () => {
    if (!activeCard) return;
    window.scrollTo(0,0);

    if (stage === 'learn') {
      const wasMastered = feedback?.status === 'remembered';
      const nextState = advanceLearnConfirmation(learnState, activeCard.id, wasMastered);
      setLearnState(nextState);
      resetCardInputs();
      setLearnPhase('study');
      if (nextState.pendingIds.length === 0) {
        const check=initialQueue.filter(c=>!skipped.includes(c.id)).map(c=>cardMap.get(c.id)??c);
        if(check.length) onSwitchStage('check',check);
        else setSessionDone(true);
      }
      return;
    }

    const nextIdx = currentIdx + 1;
    resetCardInputs();

    if(nextIdx<queueIds.length){
      setCurrentIdx(nextIdx);
      return;
    }
    const missed=forgottenIds.map(id=>cardMap.get(id)).filter((c):c is VocabCard=>Boolean(c));
    if(missed.length) onSwitchStage('learn',missed.slice(0,GROUP_SIZE));
    else setSessionDone(true);
  };

  const advanceRef=useRef(handleAdvance);
  useEffect(()=>{advanceRef.current=handleAdvance;});
  const autoAdvance=feedback && (feedback.status==='remembered' || stage==='flashcard');
  useEffect(()=>{
    if(!autoAdvance) return;
    const timer=window.setTimeout(()=>advanceRef.current(),feedback?.status==='remembered'?550:850);
    return ()=>window.clearTimeout(timer);
  },[feedback,autoAdvance]);

  const startTypeRound = () => {
    setSessionDone(false);
    setTotalAttempts(0);
    setCorrectAttempts(0);
    setCheckPhase('type');
    setCurrentIdx(0);
    resetCardInputs();
  };

  const handleToggleTile = (tile: SyllableTile) => {
    if (feedback) return;
    const exists = selectedTiles.some((t) => t.id === tile.id);
    if (exists) {
      setSelectedTiles((prev) => prev.filter((t) => t.id !== tile.id));
    } else {
      setSelectedTiles((prev) => [...prev, tile]);
    }
  };

  const handleSubmitTiles = () => {
    if (!activeCard || selectedTiles.length === 0) return;
    const ok = checkSyllableAnswer(
      selectedTiles.map((t) => t.char),
      activeCard.korean
    );
    submitOutcome(ok ? 'remembered' : 'forgotten');
  };

  const handleSubmitTyping = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCard) return;
    const cleaned = normalizeKoreanInput(typingInput);
    if (!cleaned) {
      setTypingError('请输入韩语');
      return;
    }
    setTypingError(null);
    const targetClean = normalizeKoreanInput(activeCard.korean);
    const lemmaClean = normalizeKoreanInput(activeCard.lemma);
    const isOk = cleaned === targetClean || cleaned === lemmaClean;
    submitOutcome(isOk ? 'remembered' : 'forgotten');
  };

  const stageMeta = {
    learn:{title:initialQueue.some(c=>c.isForgotten)?'重新学习':'学习 · 认词'},
    check:{title:checkPhase==='type'?'拼写训练':'学习 · 巩固'},
    flashcard:{title:'复习 · 闪卡'},
  }[stage];



  const startConfirm=()=>{
    setIsFlipped(false);
    setLearnPhase('confirm');
  };
  const renderFlashcardBox = (isStage1Intro: boolean) => {
    if (!activeCard) return null;

    const showKoreanFront = isStage1Intro || flashDirection === 'kr_to_zh';
    const showChineseFront = !isStage1Intro && flashDirection === 'zh_to_kr';
    const showAudioFront = !isStage1Intro && flashDirection === 'audio_only';

    return (
      <div className="space-y-4">
        {/* Flashcard Direction + Shuffle Controls (shown in flashcard / review quick-draw) */}
        {!isStage1Intro && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="抽背卡方向"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
            >
              {(
                [
                  ['kr_to_zh', '看韩想中'],
                  ['zh_to_kr', '看中想韩'],
                  ['audio_only', '听音盲抽'],
                ] as Array<[FlashcardDirection, string]>
              ).map(([dir, label]) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => {
                    setFlashDirection(dir);
                    setIsFlipped(false);
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    flashDirection === dir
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
              disabled={Boolean(feedback)} onClick={handleShuffleDeck}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">随机抽卡</span>
            </button>
          </div>
        )}

        {/* Interactive Flip Flashcard */}
        <div
          data-testid="vocab-flashcard"
          className={`rounded-2xl border transition-colors ${
            isFlipped
              ? 'bg-slate-50/70 border-blue-200'
              : 'bg-white border-slate-200 hover:border-blue-300'
          }`}
        >
          {/* Card Header Metadata */}
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex items-center gap-2 flex-wrap min-w-0">
              <span className="font-semibold text-blue-700">
                {cardLevel(activeCard) || 'TOPIK 核心'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{activeCard.pos}</span>

              <WordDots card={activeCard}/>
            </div>
            <button
              type="button"
              onClick={() => setIsFlipped((v) => !v)}
              data-testid="flashcard-flip-btn"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer whitespace-nowrap shrink-0"
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only">{isFlipped ? '翻回' : '翻转'}</span>
            </button>
          </div>

          {/* Card Body */}
          <div
            onClick={() => setIsFlipped((v) => !v)}
            role="button"
            tabIndex={0}
            aria-label={isFlipped ? '闪卡背面，点击翻回正面' : '闪卡正面，点击翻转查看释义'}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setIsFlipped((v) => !v);
              }
            }}
            onTouchStart={e=>{
              const t=e.touches[0];
              touchStart.current=e.touches.length===1 && !feedback &&
                !(e.target as Element).closest('button,a,input,textarea') &&
                t.clientX>24 && t.clientX<window.innerWidth-24
                ? {x:t.clientX,y:t.clientY,id:activeCard.id} : null;
            }}
            onTouchCancel={()=>{touchStart.current=null;}}
            onTouchEnd={e=>{
              const start=touchStart.current;
              touchStart.current=null;
              if(!start || start.id!==activeCard.id || feedback || e.touches.length) return;
              const t=e.changedTouches[0];
              const dx=t.clientX-start.x;
              if(Math.abs(dx)<70 || Math.abs(dx)<2*Math.abs(t.clientY-start.y)) return;
              if(e.cancelable) e.preventDefault();
              if(dx<0) submitOutcome('forgotten');
              else if(isStage1Intro) startConfirm();
              else submitOutcome('remembered');
            }}
            className="touch-pan-y touch-pinch-zoom p-3 sm:p-8 cursor-pointer select-none min-h-[170px] sm:min-h-[220px] flex flex-col justify-between gap-2 sm:gap-6"
          >
            {!isFlipped ? (
              <div className="flex flex-col items-center justify-center text-center py-6 space-y-4">
                {showKoreanFront && (
                  <>

                    <h2 className="font-kr text-4xl sm:text-5xl font-bold text-slate-900 tracking-tight">
                      {activeCard.korean}
                    </h2>
                    <p className="font-mono-tabular text-sm text-blue-700">
                      {activeCard.spokenPronunciation}
                      {activeCard.romanization ? ` · ${activeCard.romanization}` : ''}
                    </p>
                  </>
                )}

                {showChineseFront && (
                  <>

                    <h2 className="text-2xl sm:text-4xl font-bold text-slate-900 break-words">
                      {activeCard.meaningZh}
                    </h2>
                    <p className="text-xs text-slate-500">
                      词性：{activeCard.pos} · {cardLevel(activeCard) || 'TOPIK 核心'}
                    </p>
                  </>
                )}

                {showAudioFront && (
                  <>

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-3 pt-2"
                    >
                      <button
                        type="button"
                        onClick={() => speakKorean(activeCard.korean, { slow: false })}
                        className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl cursor-pointer"
                      >
                        {isKeyLoading(activeCard.korean, false) ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Volume2 className="w-4 h-4" aria-hidden="true" />
                        )}
                        播放常速发音
                      </button>
                      <button
                        type="button"
                        onClick={() => speakKorean(activeCard.korean, { slow: true })}
                        className="inline-flex items-center gap-1.5 px-4 py-3 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl cursor-pointer"
                      >
                        慢速拆读
                      </button>
                    </div>
                  </>
                )}

                {!showAudioFront && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="flex items-center gap-2 pt-1"
                  >
                    <button
                      type="button"
                      onClick={() => speakKorean(activeCard.korean, { slow: false })}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                    >
                      {isKeyLoading(activeCard.korean, false) ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      {isKeyPlaying(activeCard.korean, false) ? '播放中' : '标准发音'}
                    </button>
                    <button
                      type="button"
                      onClick={() => speakKorean(activeCard.korean, { slow: true })}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      慢速拆读
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3 sm:space-y-5 min-w-0" onClick={(e) => e.stopPropagation()}>
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h2 className="font-kr text-2xl sm:text-3xl font-bold text-slate-900 break-words">
                      {activeCard.korean}
                    </h2>
                    <p className="font-mono-tabular text-sm text-blue-700 mt-1">
                      {activeCard.spokenPronunciation}
                      {activeCard.lemma !== activeCard.korean ? ` · 原形 ${activeCard.lemma}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => speakKorean(activeCard.korean, { slow: false })}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      常速
                    </button>
                    <button
                      type="button"
                      onClick={() => speakKorean(activeCard.korean, { slow: true })}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                    >
                      慢速
                    </button>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200/80 space-y-3.5">
                  <div>
                    <p className="text-xs text-slate-500 mb-0.5">中文核心释义</p>
                    <p className="text-lg sm:text-xl font-bold text-slate-900 break-words">{activeCard.meaningZh}</p>
                  </div>

                  <div className="p-3.5 bg-white rounded-xl border border-slate-200/80">
                    <p className="text-xs font-semibold text-slate-600 mb-1">记忆助记法 (Mem)</p>
                    <p className="text-xs sm:text-sm text-slate-800 leading-relaxed break-words">{activeCard.memriseTip}</p>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <p className="text-xs text-slate-500">语境例句 / 高频搭配</p>
                      <KoreanReadButton
                        text={activeCard.exampleKr}
                        speakKorean={speakKorean}
                        isKeyLoading={isKeyLoading}
                        isKeyPlaying={isKeyPlaying}
                        showSlow
                        compact
                      />
                    </div>
                    <p className="font-kr text-base font-medium text-slate-900 break-keep">
                      {activeCard.exampleKr}
                    </p>
                    <p className="text-sm text-slate-600 mt-0.5">{activeCard.exampleZh}</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {(isStage1Intro || isFlipped) && <WordClip key={activeCard.id} word={activeCard.korean} lemma={activeCard.lemma}/>}
        {/* Action Footer for Flashcard */}
        {!feedback && (
          <div className="flex items-center justify-center gap-3 pt-1">
            {isStage1Intro ? (
              <>
                <button
                  type="button"
                  onClick={() => submitOutcome('forgotten')}
                  title="没记住" aria-label="没记住"
                  data-testid="learn-mark-forgotten-btn"
                  className="flex-1 min-h-12 inline-flex items-center justify-center text-sm font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={startConfirm}
                  title="测一下" aria-label="测一下"
                  data-testid="learn-start-confirm-btn"
                  className="flex-1 min-h-12 inline-flex items-center justify-center text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
                >
                  <Check className="w-4 h-4" aria-hidden="true" />


                </button>
              </>
            ) : (
              <div className="w-full space-y-2">
                <div className="grid grid-cols-3 gap-1 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={() => submitOutcome('forgotten')}
                    data-testid="flashcard-rate-forgotten" aria-label="没记住" title="没记住"
                    className="min-h-14 justify-center py-3 px-1 sm:px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-sm font-semibold transition-colors cursor-pointer flex flex-col items-center gap-0.5"
                  >
                    <X size={22} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => submitOutcome('vague')}
                    data-testid="flashcard-rate-vague" aria-label="模糊" title="模糊"
                    className="min-h-14 justify-center py-3 px-1 sm:px-3 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-semibold transition-colors cursor-pointer flex flex-col items-center gap-0.5"
                  >
                    <Minus size={22} aria-hidden="true"/>
                  </button>
                  <button
                    type="button"
                    onClick={() => submitOutcome('remembered')}
                    data-testid="flashcard-rate-remembered" aria-label="记住" title="记住"
                    className="min-h-14 justify-center py-3 px-1 sm:px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-sm font-semibold transition-colors cursor-pointer flex flex-col items-center gap-0.5"
                  >
                    <Check size={22} aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <section aria-label={stageMeta.title} className="max-w-3xl mx-auto py-2">
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-8 space-y-4 sm:space-y-6">
        {/* Session Header */}
        <div className="flex items-center gap-2 pb-2 sm:pb-3 border-b border-slate-100 sm:items-start sm:justify-between">
          <button
            type="button"
            onClick={onExit}
            aria-label="返回每日背词"
            className="sm:hidden p-2 -ml-1 text-slate-500 hover:text-slate-900 rounded-lg cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex-1 space-y-1">
            <h1 className="text-base sm:text-2xl font-bold text-slate-900 truncate">{stageMeta.title}</h1>

          </div>
          <div className="flex items-center gap-1.5 shrink-0 justify-end">
            {undo && <button type="button" aria-label="撤销" title="撤销" onClick={undo} className="p-2 text-blue-700"><RotateCcw size={17}/></button>}
            {!feedback && !sessionDone && activeCard && stage==='learn' && learnPhase==='study' &&
              <button type="button" onClick={()=>submitOutcome('remembered',true)} className="bg-emerald-50 text-emerald-800 rounded-lg px-2 py-2 text-xs" title="标记掌握">熟词</button>}
            {onToggleAutoSpeak && (
              <button
                type="button"
                role="switch"
                aria-checked={autoSpeak}
                onClick={onToggleAutoSpeak}
                aria-label="自动发音"
                title="卡片出现时自动朗读韩语"
                className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-1.5 sm:px-2.5 rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  autoSpeak
                    ? 'bg-blue-700 border-blue-700 text-white'
                    : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />

              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="hidden sm:inline-flex items-center gap-1.5 text-sm text-slate-600 hover:text-slate-900 px-3 py-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <X className="w-4 h-4" aria-hidden="true" />
              <span className="sr-only">返回每日背词</span>
            </button>
          </div>
        </div>

        {!sessionDone && <div className="flex items-center gap-3 text-xs tabular-nums text-slate-600">
          <div role="progressbar" aria-label="本组进度" aria-valuenow={progressPercent} className="flex flex-1 gap-1.5 items-center">
            {Array.from({length:Math.min(10,totalUniqueWords)},(_,i)=>{
              const filled=i<Math.round(progressPercent*Math.min(10,totalUniqueWords)/100);
              return <span key={i} className={'size-2 rounded-full '+(filled?'bg-blue-600':'bg-slate-200')}/>;
            })}
          </div>
          {stage==='learn' ? learnState.confirmedIds.length : currentIdx} / {totalUniqueWords}
        </div>}

        {sessionDone ? (
          <div className="text-center space-y-5 py-5" data-testid="session-complete-view">
            <h2 className="text-xl font-bold">{stage==='flashcard'?'复习完成':'本组完成'}</h2>
            <p className="text-slate-600">共 {totalUniqueWords} 词 · 记住 {correctAttempts} 词</p>
            <div className="flex flex-wrap justify-center gap-3 text-sm">
              {onContinue && <button type="button" onClick={onContinue} className="rounded-xl bg-blue-700 text-white px-4 py-3">继续学习</button>}
              {stage==='check' && checkPhase==='select' && <button type="button" onClick={startTypeRound} className="rounded-xl bg-blue-50 text-blue-800 px-4 py-3">加练拼写</button>}
              <button type="button" onClick={onExit} className="rounded-xl border border-slate-200 px-4 py-3">完成</button>
            </div>
          </div>
        ) : activeCard ? (
          <div className="space-y-6">
            {/* Stage 1 Step A: Flashcard Preview */}
            {stage === 'learn' && learnPhase === 'study' && renderFlashcardBox(true)}

            {/* Flashcard / Quick-Draw Card Mode (Stage 2 quick-draw or Standalone Flashcard) */}
            {stage === 'flashcard' &&
              renderFlashcardBox(false)}

            {/* Active Quiz: Multiple Choice */}
            {((stage === 'learn' && learnPhase === 'confirm' && currentQuizType === 'choice') ||
              (stage === 'check' && currentQuizType === 'choice')) && (
              <div className="space-y-5" data-testid="quiz-choice-panel">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-medium text-blue-700 mb-1.5">
                      {stage === 'learn'
                        ? '选出中文释义'
                        : stage === 'check'
                        ? '巩固 · 选出最准确的中文释义'
                        : '选择释义'}
                    </p>
                    <h2 className="font-kr text-3xl sm:text-4xl font-bold text-slate-900">
                      {activeCard.korean}
                    </h2>
                    <p className="font-mono-tabular text-sm text-slate-500 mt-1">
                      {activeCard.spokenPronunciation}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => speakKorean(activeCard.korean)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg cursor-pointer shrink-0"
                  >
                    <Volume2 className="w-4 h-4" aria-hidden="true" />
                    听发音
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {choiceOptions.map((option) => {
                    const isCorrectOption = option.id === activeCard.id;
                    let stateStyle =
                      'border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/40 text-slate-900';
                    if (feedback) {
                      if (isCorrectOption) {
                        stateStyle = 'border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold';
                      } else {
                        stateStyle = 'border-slate-200 bg-slate-50 text-slate-400';
                      }
                    }
                    return (
                      <button
                        key={option.id}
                        type="button"
                        disabled={Boolean(feedback)}
                        data-correct={isCorrectOption ? 'true' : 'false'}
                        onClick={() => submitOutcome(isCorrectOption ? 'remembered' : 'forgotten')}
                        className={`text-left p-4 rounded-xl border text-sm font-medium transition-colors cursor-pointer disabled:cursor-default ${stateStyle}`}
                      >
                        {option.meaningZh}
                      </button>
                    );
                  })}
                </div>

                {!feedback && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => submitOutcome('forgotten')}
                      className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-rose-700 cursor-pointer"
                    >
                      <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
                      想不起来
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Active Quiz: Hangul Syllable Tiles */}
            {((stage === 'learn' && learnPhase === 'confirm' && currentQuizType === 'tiles') ||
              (stage === 'check' && currentQuizType === 'tiles')) && (
              <div className="space-y-5" data-testid="quiz-tiles-panel">
                <div>
                  <p className="text-xs font-medium text-blue-700 mb-1.5">
                    {stage === 'learn'
                      ? '拼出韩语单词'
                      : '拼出韩语'}
                  </p>
                  <h2 className="text-2xl font-bold text-slate-900">{activeCard.meaningZh}</h2>
                  {stage !== 'check' && (
                    <p className="text-xs text-slate-500 mt-1">
                      提示：{activeCard.pos} · {activeCard.memriseTip}
                    </p>
                  )}
                </div>

                <div className="min-h-[64px] p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center flex-wrap gap-2">
                  {selectedTiles.length === 0 ? (
                    <span className="text-sm text-slate-400">拼出韩语</span>
                  ) : (
                    selectedTiles.map((tile) => (
                      <button
                        key={tile.id}
                        type="button"
                        disabled={Boolean(feedback)}
                        onClick={() => handleToggleTile(tile)}
                        className="font-kr px-3.5 py-2 text-lg font-semibold bg-white border border-blue-300 text-blue-800 rounded-lg hover:bg-blue-50 cursor-pointer"
                      >
                        {tile.char}
                      </button>
                    ))
                  )}
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {syllableTiles.map((tile) => {
                    const used = selectedTiles.some((t) => t.id === tile.id);
                    return (
                      <button
                        key={tile.id}
                        type="button"
                        disabled={used || Boolean(feedback)}
                        onClick={() => handleToggleTile(tile)}
                        className={`font-kr min-w-[48px] min-h-[48px] px-3.5 py-2 text-lg font-semibold rounded-xl border transition-colors cursor-pointer ${
                          used
                            ? 'bg-slate-100 border-slate-200 text-slate-300 cursor-default'
                            : 'bg-white border-slate-300 text-slate-900 hover:border-blue-500 hover:text-blue-700'
                        }`}
                      >
                        {tile.char}
                      </button>
                    );
                  })}
                </div>

                {!feedback && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        onClick={() => setSelectedTiles([])}
                        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        清空
                      </button>
                      <button
                        type="button"
                        onClick={() => submitOutcome('forgotten')}
                        className="text-xs text-slate-500 hover:text-rose-700 cursor-pointer"
                      >
                        想不起来
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={selectedTiles.length === 0}
                      onClick={handleSubmitTiles}
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-xl transition-colors cursor-pointer"
                    >
                      提交确认
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Active Quiz: Direct Typing (Stage 3 Check) */}
            {stage === 'check' && currentQuizType === 'typing' && (
              <form onSubmit={handleSubmitTyping} className="space-y-5" data-testid="quiz-typing-panel">
                <div>
                  <p className="text-xs font-medium text-blue-700 mb-1.5">
                    巩固 · 直接键入对应的韩语词汇
                  </p>
                  <h2 className="text-2xl font-bold text-slate-900">{activeCard.meaningZh}</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    词性：{activeCard.pos} · {cardLevel(activeCard) || 'TOPIK 核心'}
                  </p>
                </div>

                <div>
                  <label htmlFor="daily-check-typing-input" className="sr-only">
                    输入韩语单词
                  </label>
                  <input
                    id="daily-check-typing-input"
                    type="text"
                    value={typingInput}
                    disabled={Boolean(feedback)}
                    onChange={(e) => {
                      setTypingInput(e.target.value);
                      if (typingError) setTypingError(null);
                    }}
                    placeholder="韩语拼写"
                    className="font-kr w-full px-4 py-3 text-lg bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15"
                  />
                  {typingError && (
                    <p role="alert" className="text-xs text-rose-600 mt-1.5">
                      {typingError}
                    </p>
                  )}
                </div>

                {!feedback && (
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => submitOutcome('forgotten')}
                      className="text-sm text-slate-500 hover:text-rose-700 cursor-pointer"
                    >
                      想不起来
                    </button>
                    <button
                      type="submit"
                      className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-xl transition-colors cursor-pointer"
                    >
                      提交
                    </button>
                  </div>
                )}
              </form>
            )}

            {/* Answer Feedback Banner */}
            {feedback && (
              <div
                role="status"
                data-testid="session-feedback-banner"
                className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                  feedback.status === 'remembered'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                    : feedback.status === 'vague'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-rose-50 border-rose-200 text-rose-950'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {feedback.status === 'remembered' ? (
                    <Check className="w-4 h-4 shrink-0 text-emerald-700" aria-hidden="true" />
                  ) : feedback.status === 'vague' ? (
                    <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
                  ) : (
                    <X className="w-4 h-4 shrink-0 text-rose-700" aria-hidden="true" />
                  )}
                  <div className="text-xs sm:text-sm font-semibold [overflow-wrap:anywhere]">
                    {feedback.status==='forgotten' && <p>{activeCard.korean} · {activeCard.meaningZh}</p>}

                  </div>
                </div>
                {!autoAdvance && <button
                  type="button"
                  onClick={handleAdvance}
                  data-testid="session-next-btn"
                  className="px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ArrowRight size={18}/><span className="sr-only">继续</span>
                </button>}
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
