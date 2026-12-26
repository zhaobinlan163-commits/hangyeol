import {watchVideos} from './utils/videoSync';
import { hasUnsavedProgress } from './utils/progressSync';
import { useEffect, lazy, Suspense, useMemo, useState } from 'react';
import { AlertCircle, Info, KeyRound, X, ChartColumn, NotebookPen, Cloud, ChevronRight, ArrowLeft } from 'lucide-react';
import type { ActiveTab } from './types/learning';
import { hasUserApiKey } from './utils/api';
import { useKoreanAudio } from './hooks/useKoreanAudio';
import { useLearningStore } from './hooks/useLearningStore';
import { useNotesStore } from './hooks/useNotesStore';
import { useAutoSync } from './hooks/useAutoSync';
import { computeGardenSummary } from './utils/srs';
import { TopBar } from './components/TopBar';
import { AiSettingsDialog } from './components/AiSettingsDialog';
import { DailyOverviewBar } from './components/DailyOverviewBar';
import { VocabGardenView } from './components/VocabGardenView';
import { GoalControls } from './components/DailyStudyPlan';
import { GrammarWorkshopView } from './components/GrammarWorkshopView';
import { VideoAnalyzerView } from './components/VideoAnalyzerView';
import { NotesView } from './components/NotesView';

const StudyDashboard = lazy(() => import('./components/StudyDashboard'));

export default function App() {
  const [dashboardOpen,setDashboardOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>('vocab');
  const [dailyGrammarId, setDailyGrammarId] = useState<string>();
  const [reviewLaunchTrigger, setReviewLaunchTrigger] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [aiConfigured, setAiConfigured] = useState(() => hasUserApiKey());
  const [noteFocusId, setNoteFocusId] = useState<string | null>(null);

  const { notes, createNote, updateNote, deleteNote } = useNotesStore();

  const {
    vocabCards,
    stats,
    dailyPlan,
    chatMessages,
    checkins,
    mergeCheckins,
    todayCheckinSeconds,
    checkinTargetSeconds,
    setDailyVocabConfig,
    applyDailyDrawnWords,
    recordEbbinghausOutcome,
    recordVocabReview,
    updateVocabMem,
    hasWordInGarden,
    addVocabFromToken,
    addCustomVocab,
    importOfficialTopikWords,
    deleteVocabCard,
    completeGrammar,
    setLearningGoals,
    markGrammarPracticed,
    awardActivityXp,
  } = useLearningStore();

  const {
    speakKorean,
    isKeyPlaying,
    isKeyLoading,
    audioNotice,
    clearAudioNotice,
    retryCloudTts,
    audioError,
    clearAudioError,
  } = useKoreanAudio();

  const gardenSummary = useMemo(() => computeGardenSummary(vocabCards), [vocabCards]);

  // 内容编辑也触发同步，计时器按分钟触发，避免每秒重置防抖。
  const [practiceVersion, setPracticeVersion] = useState(0);
  const syncVersion = useMemo(() => ({}), [
    practiceVersion, vocabCards, notes, chatMessages, dailyPlan, stats.xp, stats.todayReviewed,
    stats.masteredGrammarIds, stats.readGrammarIds, stats.dailyXpGoal, stats.dailyMinutesGoal, stats.lastStudyDate, Math.floor(todayCheckinSeconds / 60),
  ]);
  useEffect(watchVideos,[]);
  const syncWarning = useAutoSync(syncVersion, mergeCheckins);

  useEffect(()=>{window.scrollTo(0,0);},[activeTab]);

  const handleStartDailyReview = () => {
    setActiveTab('vocab');
    setReviewLaunchTrigger((n) => n + 1);
  };

  return (
    <div className="min-h-screen pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0 flex flex-col bg-[#F7F8FA] text-slate-900">
      <TopBar
        activeTab={activeTab}
        onSelectTab={tab => {
          setDailyGrammarId(undefined);
          if (tab !== 'vocab') setReviewLaunchTrigger(0);
          setActiveTab(tab);
        }}
        onStartDailyReview={handleStartDailyReview}
        onOpenSettings={() => setSettingsOpen(true)}
        dueCount={gardenSummary.dueCount}
      />

      {(syncWarning || hasUnsavedProgress()) && (
        <button type="button" className="bg-amber-50 px-3 py-2 text-sm text-amber-900" onClick={() => setSettingsOpen(true)}>
          {hasUnsavedProgress() ? '本机保存失败，请立即导出' : syncWarning} · 设置
        </button>
      )}

      {!aiConfigured && (activeTab === "grammar" || activeTab === "video") && (
        <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3">
          <div className="px-3.5 py-2.5 bg-amber-50 border border-amber-200 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
            <span className="flex items-center gap-2 min-w-0">
              <KeyRound className="w-3.5 h-3.5 shrink-0 text-amber-700" aria-hidden="true" />
              <span className="break-words">
                填上 DeepSeek API Key 才能用 AI 功能。
              </span>
            </span>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="font-semibold text-amber-800 hover:underline cursor-pointer shrink-0"
            >
              去填写
            </button>
          </div>
        </div>
      )}

      {dashboardOpen && <Suspense fallback={<p role="status">加载中…</p>}>
        <StudyDashboard cards={vocabCards} known={gardenSummary.bloomedCount} stats={stats}
          days={checkins} close={() => setDashboardOpen(false)} />
      </Suspense>}
      {activeTab === 'vocab' && <DailyOverviewBar
        onStats={() => setDashboardOpen(true)}
        stats={stats}
        learned={new Set(dailyPlan.stage1ConfirmedIds).size}
        wordGoal={dailyPlan.dailyCount}
      />}

      {audioNotice && !audioError && (
        <div
          role="status"
          className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3"
        >
          <div className="px-3.5 py-2.5 bg-blue-50/80 border border-blue-200/80 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs text-blue-900">
            <span className="flex items-center gap-2">
              <Info className="w-3.5 h-3.5 shrink-0 text-blue-700" aria-hidden="true" />
              {audioNotice}
            </span>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={retryCloudTts}
                className="font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                重试高清韩语配音
              </button>
              <button
                type="button"
                onClick={clearAudioNotice}
                aria-label="关闭语音切换提示"
                className="text-blue-700 hover:text-blue-950 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {audioError && (
        <div
          role="alert"
          className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4"
        >
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between gap-3 text-xs text-amber-900">
            <span className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-amber-700" aria-hidden="true" />
              {audioError}
            </span>
            <button
              type="button"
              onClick={clearAudioError}
              aria-label="关闭语音错误提示"
              className="text-amber-700 hover:text-amber-950 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-5">
        {activeTab === 'vocab' && (
          <VocabGardenView
            onPracticeSaved={() => setPracticeVersion(v => v + 1)}
            cards={vocabCards}
            stats={stats}
            dailyPlan={dailyPlan}
            autoLaunchTrigger={reviewLaunchTrigger}
            onSetGoals={setLearningGoals}
            onDailyGrammar={id => {
              setReviewLaunchTrigger(0);
              setDailyGrammarId(id);
              setActiveTab('grammar');
              window.scrollTo(0, 0);
            }}
            speakKorean={speakKorean}
            isKeyPlaying={isKeyPlaying}
            isKeyLoading={isKeyLoading}
            onSetDailyConfig={setDailyVocabConfig}
            onApplyDailyDrawnWords={applyDailyDrawnWords}
            onRecordEbbinghausOutcome={recordEbbinghausOutcome}
            onRecordReview={recordVocabReview}
            onUpdateMem={updateVocabMem}
            onAddCustomVocab={addCustomVocab}
            onImportOfficialTopikWords={importOfficialTopikWords}
            onDeleteCard={deleteVocabCard}
            checkins={checkins}
            todayCheckinSeconds={todayCheckinSeconds}
            checkinTargetSeconds={checkinTargetSeconds}
          />
        )}

        {activeTab === 'grammar' && (
          <GrammarWorkshopView
            initialGrammarId={dailyGrammarId}
            doneIds={dailyPlan.grammarDoneIds ?? []}
            onRead={completeGrammar}
            onPlan={() => {
              setDailyGrammarId(undefined);
              setActiveTab('vocab');
              window.scrollTo(0, 0);
            }}
            masteredGrammarIds={stats.masteredGrammarIds}
            speakKorean={speakKorean}
            isKeyLoading={isKeyLoading}
            isKeyPlaying={isKeyPlaying}
            onGrammarEvaluated={markGrammarPracticed}
            onSaveNote={(title, body, options) => {
              const id = createNote(title, body, ['语法']);
              setNoteFocusId(id);
              if (options?.open !== false) setActiveTab('notes');
            }}
          />
        )}

        {activeTab === 'video' && (
          <VideoAnalyzerView
            speakKorean={speakKorean}
            isKeyLoading={isKeyLoading}
            isKeyPlaying={isKeyPlaying}
            hasWordInGarden={hasWordInGarden}
            onAddTokenToGarden={addVocabFromToken}
            onActivityComplete={awardActivityXp}
          />
        )}

        {activeTab === 'profile' && (
          <section className="max-w-2xl mx-auto space-y-4" aria-label="我的">
            <div className="rounded-2xl bg-blue-950 text-white p-5">
              <h1 className="font-semibold text-lg">我的学习</h1>
              <p className="mt-1 text-blue-100 text-sm">连续 {stats.streakDays} 天 · 今日 {stats.todayXp} XP</p>
              <button type="button" onClick={()=>setDashboardOpen(true)}
                className="mt-5 flex w-full items-center gap-2 text-sm py-3 border-t border-white/20">
                <ChartColumn size={18}/>学习统计<ChevronRight className="ml-auto" size={18}/>
              </button>
            </div>
            <div className="bg-white rounded-2xl border border-slate-200 p-4 text-sm">
              <h2 className="font-semibold mb-1">每日目标</h2>
              <GoalControls plan={dailyPlan} stats={stats} onGoals={setLearningGoals}/>
            </div>
            <div className="divide-y divide-slate-100 rounded-2xl bg-white border border-slate-200 text-sm">
              <button type="button" onClick={()=>{setNoteFocusId(null);setActiveTab('notes');}}
                className="w-full p-4 flex gap-3 items-center">
                <NotebookPen className="text-blue-700" size={18}/>笔记本
                <span className="ml-auto text-slate-500">{notes.length} 条</span><ChevronRight size={16}/>
              </button>
              <button type="button" onClick={()=>setSettingsOpen(true)}
                className="w-full p-4 flex gap-3 items-center">
                <Cloud className="text-blue-700" size={18}/>同步设置
                <span className="ml-auto text-slate-500">备份 · API</span><ChevronRight size={16}/>
              </button>
            </div>
          </section>
        )}

        {activeTab === 'notes' && (
          <>
          <button type="button" className="flex gap-1 items-center mb-2 py-3 text-sm text-blue-700" onClick={()=>setActiveTab('profile')}>
            <ArrowLeft size={16}/>我的
          </button>
          <NotesView
            notes={notes}
            onCreate={createNote}
            onUpdate={updateNote}
            onDelete={deleteNote}
            focusNoteId={noteFocusId}
          />
          </>
        )}
      </main>

      <AiSettingsDialog syncWarning={syncWarning}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onSaved={() => setAiConfigured(hasUserApiKey())}
      />
    </div>
  );
}
