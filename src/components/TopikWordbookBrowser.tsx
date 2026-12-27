import { matchesWord } from '../services/wordbook';
import { WordButton } from './WordButton';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { isPendingLearn } from '../utils/ebbinghaus';
import type { OfficialTopikWord, TopikBookStats, VocabCard } from '../types/learning';
import { safeFetchJson } from '../utils/api';
import { KoreanReadButton } from './KoreanReadButton';

interface TopikWordbookBrowserProps {
  speakKorean: (text: string, opts?: { slow?: boolean }) => Promise<void>;
  isKeyLoading: (text: string, slow?: boolean) => boolean;
  isKeyPlaying: (text: string, slow?: boolean) => boolean;
  cards: VocabCard[];
  onImportWords: (words: OfficialTopikWord[]) => number;
  onSwitchToGarden: () => void;
}

interface TopikWordsResponse {
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  items: OfficialTopikWord[];
}

const LEVEL_TABS = [
  { id: 'all', label: '全部词书' },
  { id: 'TOPIK 1级', label: 'TOPIK 1级' },
  { id: 'TOPIK 2级', label: 'TOPIK 2级' },
  { id: 'TOPIK 3级', label: 'TOPIK 3级' },
  { id: 'TOPIK 4级', label: 'TOPIK 4级' },
  { id: 'TOPIK 5级', label: 'TOPIK 5级' },
  { id: 'TOPIK 6级', label: 'TOPIK 6级' },
] as const;

const PAGE_SIZE = 24;

export function TopikWordbookBrowser({
  speakKorean,
  isKeyLoading,
  isKeyPlaying,
  cards,
  onImportWords,
  onSwitchToGarden,
}: TopikWordbookBrowserProps) {
  const local = useMemo(() => {
    const index = new Map<string, VocabCard>();
    for (const card of cards) index.set(card.lemma, card);
    for (const card of cards) index.set(card.korean, card);
    return index;
  }, [cards]);
  const [stats, setStats] = useState<TopikBookStats | null>(null);
  const [selectedLevel, setSelectedLevel] = useState<string>('all');
  const [officialOnly, setOfficialOnly] = useState(false);
  const [pos, setPos] = useState('');
  const [phrases, setPhrases] = useState(false);
  const [searchOpen,setSearchOpen]=useState(false);
  const searchField=useRef<HTMLInputElement>(null);
  const toggleSearch=()=>{
    if(searchOpen) setSearchInput('');
    else window.requestAnimationFrame(()=>searchField.current?.focus());
    setSearchOpen(!searchOpen);
  };
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<OfficialTopikWord[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Load official wordbook stats once
  useEffect(() => {
    let active = true;
    safeFetchJson<TopikBookStats>('/api/topik/stats', undefined, '无法加载 TOPIK 词书统计')
      .then((data) => {
        if (active) setStats(data);
      })
      .catch(() => {
        // Non-blocking fallback
      });
    return () => {
      active = false;
    };
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Fetch paginated words whenever filters change
  const fetchWords = useCallback(async (signal = new AbortController().signal) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const params = new URLSearchParams({
        level: selectedLevel,
        q: debouncedQuery, pos, phrases: String(phrases),
        officialOnly: officialOnly ? 'true' : 'false',
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      const data = await safeFetchJson<TopikWordsResponse>(
        `/api/topik/words?${params.toString()}`,
        { signal },
        '加载官方 TOPIK 词书失败'
      ).catch(async err=>{
        if(signal.aborted || navigator.onLine) throw err;
        const book=await safeFetchJson<(OfficialTopikWord & {bookIndex:number})[]>('/api/topik/offline-book',{signal},'请联网下载词书');
        const q=debouncedQuery.toLowerCase();
        const matches=book.filter(w=>(selectedLevel==='all'||w.level===selectedLevel) &&
          (!officialOnly||w.isOfficialTopik) && (!pos||pos===w.pos) && (!phrases||w.collocation) &&
          matchesWord(w,q)).sort((a,b)=>a.bookIndex-b.bookIndex);
        const totalPages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE));
        const start=(Math.min(page,totalPages)-1)*PAGE_SIZE;
        return {items:matches.slice(start,start+PAGE_SIZE),total:matches.length,totalPages};
      });
      if (signal.aborted) return;
      setItems(data.items || []);
      setTotalMatches(data.total || 0);
      setTotalPages(Math.max(1, data.totalPages || 1));
    } catch (err) {
      if (!signal.aborted) setLoadError(err instanceof Error ? err.message : '加载词书失败，请检查网络连接。');
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [selectedLevel, debouncedQuery, officialOnly, page, pos, phrases]);

  useEffect(() => {
    const controller = new AbortController();
    void fetchWords(controller.signal);
    return () => controller.abort();
  }, [fetchWords]);

  const handleSelectLevel = (levelId: string) => {
    setSelectedLevel(levelId);
    setPage(1);
    setImportNotice(null);
  };

  const handleToggleOfficialOnly = () => {
    setOfficialOnly((prev) => !prev);
    setPage(1);
    setImportNotice(null);
  };

  const handleImportSingle = (word: OfficialTopikWord) => {
    const added = onImportWords([word]);
    if (added > 0) {
      setImportNotice(`已将「${word.korean} · ${word.meaningZh}」加入你的复习花园！`);
    }
  };

  const unimportedOnPage = items.filter((w) => !local.has(w.korean));

  const handleBatchImportPage = () => {
    if (unimportedOnPage.length === 0) return;
    const added = onImportWords(unimportedOnPage);
    if (added > 0) {
      setImportNotice(`已加入 ${added} 词`);
    }
  };

  return (
    <section aria-label="TOPIK 分级词库" className="space-y-6">
      {/* Header Summary Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 md:p-8 space-y-3 md:space-y-6">
        <div className="flex items-end md:flex-col md:items-start lg:flex-row lg:items-end justify-between gap-1 md:gap-5 pb-3 md:pb-6 max-md:relative max-md:pt-6 border-b border-slate-100">
          <div className="space-y-2 max-w-2xl">
            <p className="max-md:absolute max-md:top-0 max-md:left-0 text-xs font-medium text-blue-700 flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                TOPIK 1–6级 · 共{' '}
                <strong className="tabular-nums font-semibold">
                  {stats ? stats.total.toLocaleString() : '4,056'}
                </strong>{' '}
                词
              </span>
            </p>
            <h1 className="text-base md:text-3xl max-md:leading-10 font-bold text-slate-900 tracking-tight">
              分级词库
            </h1>

          </div>

          <div className="flex items-center gap-1 md:gap-3 shrink-0 md:flex-wrap max-md:[&_button]:min-h-10 max-md:[&_button]:min-w-10">
            <button type="button" aria-label={searchOpen?'关闭搜索':'搜索'} aria-expanded={searchOpen}
              aria-controls="official-topik-search" onClick={toggleSearch}
              className="md:hidden grid place-items-center rounded-lg bg-slate-100 text-slate-700">
              {searchOpen?<X size={17}/>:<Search size={17}/>}
            </button>
            <WordButton title={'词汇讲义-第'+page+'页'} label={<>导出<span className="hidden md:inline">本页</span></>} disabled={isLoading || !items.length} entries={w=>w.vocabularyEntries(items)} />
            <button
              type="button"
              disabled={unimportedOnPage.length === 0 || isLoading}
              onClick={handleBatchImportPage}
              aria-label={unimportedOnPage.length ? '导入本页生词' : '本页已全部导入'}
              className="inline-flex items-center justify-center gap-1.5 px-2 md:px-4 py-2.5 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span className="hidden md:inline">{unimportedOnPage.length > 0
                ? `一键导入本页 ${unimportedOnPage.length} 个新词`
                : '本页词汇已全部在花园中'}</span>
            </button>
            <button
              type="button"
              onClick={onSwitchToGarden}
              className="px-2 md:px-4 py-2 text-xs md:text-sm font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              返回<span className="hidden md:inline">我的复习花园</span>
            </button>
          </div>
        </div>

        {/* Level Tabs Strip */}
        <div className="space-y-3">
          <div
            role="tablist"
            aria-label="TOPIK 官方词书等级筛选"
            className="grid grid-cols-7 gap-1 sm:flex sm:flex-wrap sm:items-center sm:gap-2"
          >
            {LEVEL_TABS.map((tab) => {
              const isActive = selectedLevel === tab.id;
              const count =
                tab.id === 'all'
                  ? stats?.total
                  : stats?.levels?.[tab.id];
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectLevel(tab.id)}
                  aria-label={tab.label}
                  className={`min-h-10 px-0 text-[11px] sm:px-3.5 py-2 sm:text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                    isActive
                      ? 'bg-blue-700 border-blue-700 text-white font-semibold'
                      : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  <span className="sm:hidden">{tab.id==='all'?'全部':tab.label.replace('TOPIK ','')}</span>
                  <span className="hidden sm:inline">{tab.label}
                  {typeof count === 'number' ? ` (${count.toLocaleString()})` : ''}</span>
                </button>
              );
            })}
          </div>

          {/* Search & Official-Only Controls */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
            <div className={`relative flex-1 max-w-xl max-md:overflow-hidden ${searchOpen?'':'hidden md:block'}`}>
              <Search
                className="w-4 h-4 text-slate-400 absolute z-10 left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="official-topik-search" className="sr-only">
                搜索 TOPIK 官方词书（支持韩语、中文、汉字词或英文）
              </label>
              <input
                ref={searchField}
                onKeyDown={e=>{if(e.key==='Escape' && searchOpen) toggleSearch();}}
                id="official-topik-search"
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="韩语、释义、读音、搭配"
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-slate-50 max-md:w-[125%] max-md:origin-left max-md:scale-[0.8] max-md:pl-12 max-md:text-[16px] border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 md:gap-4 text-xs text-slate-600">
              <select aria-label="词性" value={pos} className="rounded-lg border border-slate-200 p-2 max-md:text-[12px]! max-md:min-h-10" onChange={e => {
                setPos(e.target.value);
                setPage(1);
              }}>
                <option value="">全部词性</option>
                {['名词','动词','形容词','副词','惯用表达','代词','依存名词','冠词','数词','感叹词','助词','词缀','词尾']
                  .map(value => <option key={value}>{value}</option>)}
              </select>
              <label className="inline-flex items-center gap-1">
                <input type="checkbox" checked={phrases} onChange={e => {
                  setPhrases(e.target.checked);
                  setPage(1);
                }} />有搭配
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={officialOnly}
                  onChange={handleToggleOfficialOnly}
                  className="w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                />
                <span>
                  <span className="md:hidden">仅大纲</span><span className="hidden md:inline">仅大纲标记 (
                  <span className="tabular-nums font-medium">
                    {stats ? stats.officialCount.toLocaleString() : '2,143'}
                  </span>
                  )</span>
                </span>
              </label>
              <span className="hidden md:inline text-slate-400" aria-hidden="true">
                ·
              </span>
              <span className="tabular-nums text-slate-700 font-medium max-md:w-full">
                当前匹配 {totalMatches.toLocaleString()} 词
              </span>
            </div>
          </div>
        </div>

        {/* Import Feedback Toast */}
        {importNotice && (
          <div
            role="status"
            className="px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900"
          >
            <span className="flex items-center gap-2 font-medium">
              <Check className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
              {importNotice}
            </span>
            <button
              type="button"
              onClick={onSwitchToGarden}
              className="font-semibold text-emerald-800 hover:underline cursor-pointer shrink-0"
            >
              前往花园立即背诵 →
            </button>
          </div>
        )}
      </div>

      {/* Error State */}
      {loadError && (
        <div
          role="alert"
          className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-center justify-between gap-3 text-sm text-rose-800"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
            {loadError}
          </span>
          <button
            type="button"
            onClick={() => void fetchWords()}
            className="px-3 py-1.5 text-xs font-semibold bg-white border border-rose-200 rounded-lg hover:bg-rose-50 cursor-pointer"
          >
            重新加载
          </button>
        </div>
      )}

      {/* Paginated Word Grid */}
      {isLoading ? (
        <div className="bg-white border border-slate-200 rounded-2xl py-16 flex flex-col items-center justify-center gap-3 text-sm text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin text-blue-700" aria-hidden="true" />
          <span>正在检索 TOPIK 官方词书……</span>
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl py-16 text-center space-y-2">
          <p className="text-sm font-medium text-slate-700">未找到匹配的 TOPIK 词汇</p>
          <p className="text-xs text-slate-500">
            请尝试清空关键词、切换到“全部词书”，或取消勾选“仅看官方核验高频词”。
          </p>
        </div>
      ) : (
        <div
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
          data-testid="topik-official-grid"
        >
          {items.map((word) => {
            const inGarden = local.get(word.korean);
            const status = !inGarden ? '' : isPendingLearn(inGarden) ? '待初学'
              : inGarden.nextReviewAt <= Date.now() ? '待复习'
              : inGarden.isForgotten ? '需巩固' : inGarden.stage === 5 ? '已掌握' : '学习中';
            return (
              <article
                key={word.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-slate-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <h2 className="font-kr text-lg md:text-xl font-bold text-slate-900">
                          {word.korean}
                        </h2>
                        <span className="font-mono-tabular text-xs text-blue-700">
                          {word.spokenPronunciation}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        <span className="font-semibold text-blue-700">{word.level}</span>
                        {word.isOfficialTopik && (
                          <>
                            {' · '}
                            <span className="text-emerald-700 font-medium">
                              {word.officialGrade || '官方大纲'}
                            </span>
                          </>
                        )}
                        {word.pos ? ` · ${word.pos}` : ''}
                        {word.hanja ? ` · 汉字「${word.hanja}」` : ''}
                      </p>
                    </div>

                    <KoreanReadButton
                      text={word.korean}
                      speakKorean={speakKorean}
                      isKeyLoading={isKeyLoading}
                      isKeyPlaying={isKeyPlaying}
                      showSlow
                      compact
                    />
                  </div>

                  <p className="text-sm md:text-base font-semibold text-slate-900">
                    {word.meaningZh}
                    {word.english ? (
                      <span className="text-xs font-normal text-slate-500 ml-2">
                        {word.english}
                      </span>
                    ) : null}
                  </p>

                  {word.collocation && (
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-600 bg-slate-50 px-3 py-2 rounded-lg border border-slate-100">
                      <span className="font-kr truncate">
                        搭配：{word.collocation}
                        {word.collocationZh && (
                          <span className="font-sans text-slate-500"> · {word.collocationZh}</span>
                        )}
                      </span>
                      <KoreanReadButton
                        text={word.collocation}
                        speakKorean={speakKorean}
                        isKeyLoading={isKeyLoading}
                        isKeyPlaying={isKeyPlaying}
                        compact
                        label="读搭配"
                      />
                    </div>
                  )}

                  {word.memriseTip && !word.collocation && (
                    <p className="text-xs text-slate-600 leading-relaxed">{word.memriseTip}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    第 {word.chapter} 课{word.freqRank > 0 && word.freqRank !== 9999 ? ` · 词频 #${word.freqRank}` : ''}
                  </span>
                  {inGarden ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      {status}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleImportSingle(word)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      加入
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination Footer */}
      {totalMatches > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <p className="text-xs text-slate-600 tabular-nums">
            第 <strong className="text-slate-900">{page}</strong> / {totalPages} 页 · 共{' '}
            <strong className="text-slate-900">{totalMatches.toLocaleString()}</strong> 个 TOPIK 词汇
          </p>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || isLoading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer disabled:cursor-default"
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              上一页
            </button>
            <button
              type="button"
              disabled={page >= totalPages || isLoading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer disabled:cursor-default"
            >
              下一页
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
