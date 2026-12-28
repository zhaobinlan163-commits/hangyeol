import {VideoTools} from './VideoTools';
import {markKey,savedLines} from '../utils/videoReview';
import type {VideoMark} from '../types/learning';
import {Bookmark} from 'lucide-react';
import {wordStatus} from '../utils/videoWords';
import type {VocabCard} from '../types/learning';
import {VIDEO_FOLLOW_KEY} from '../utils/progressSync';
import {requestAnalysis,useVideoPrefetch} from '../hooks/useVideoPrefetch';
import {syncVideos, syncVideo, videoStatus} from '../utils/videoSync';
import { recentAnalysis, savedSentences, selectStoredCue, analysisKey, analyzeOnce, cachedAnalysis, cueAt, lastTrack, saveTrack, listVideos, readTrack, readPosition, savePosition, trackId, type LibraryItem, type VideoTrack } from '../utils/videoStudy';
import { useSentencePlayback } from '../hooks/useSentencePlayback';
import { useYoutubeClock } from '../hooks/useYoutubeClock';
import { biliLink, parseBili } from '../utils/bilibili';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Link2,
  Loader2,
  Mic,
  Pause,
  Play,
  Plus,
  Search,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import { CURATED_VIDEO_LESSONS } from '../data/seedData';
import type { ParsedSentence, ParsedToken, SubtitleCue } from '../types/learning';
import { safeFetchJson } from '../utils/api';
import { extractYouTubeId, formatSeconds, parseTranscriptText } from '../utils/korean';
import { KoreanReadButton } from './KoreanReadButton';

interface VideoAnalyzerViewProps {
  marks?:Record<string,VideoMark>;
  onMark:(id:string,mark:VideoMark)=>void;
  stopAudio:()=>void;
  onPracticeSaved:()=>void;
  cards:VocabCard[];
  speakKorean: (text: string, opts?: { slow?: boolean }) => Promise<void>;
  isKeyLoading: (text: string, slow?: boolean) => boolean;
  isKeyPlaying: (text: string, slow?: boolean) => boolean;
  hasWordInGarden: (word: string) => boolean;
  onAddTokenToGarden: (token: ParsedToken, sourceLabel: string) => boolean;
  onActivityComplete: (xp: number) => void;
}

export function VideoAnalyzerView({
  cards,marks={},onMark,stopAudio,onPracticeSaved,
  speakKorean,
  isKeyLoading,
  isKeyPlaying,
  hasWordInGarden,
  onAddTokenToGarden,
  onActivityComplete,
}: VideoAnalyzerViewProps) {
  // Active video lesson OR external YouTube video
  const [selectedLessonId, setSelectedLessonId] = useState<string>(CURATED_VIDEO_LESSONS[0].id);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [youtubeUrlError, setYoutubeUrlError] = useState<string | null>(null);
  const [externalVideo, setExternalVideo] = useState<VideoTrack | null>(null);
  const [library,setLibrary] = useState<LibraryItem[]>([]);
  const [cloud,setCloud]=useState(videoStatus);
  const [libraryOpen,setLibraryOpen] = useState(false);
  const [startAt,setStartAt] = useState(0);
  const [biliJump,setBiliJump]=useState(0);
  const trackList = useRef<HTMLUListElement>(null);
  const panel = useRef<HTMLElement>(null);
  const [followAnalysis,setFollowAnalysis]=useState(()=>{
    try {return localStorage.getItem(VIDEO_FOLLOW_KEY)==='1';} catch {return false;}
  });
  const [unparsed,setUnparsed]=useState('');
  const liveRequest=useRef<{id:number,key:string}|null>(null);
  const requestId = useRef(0);
  const [following,setFollowing] = useState(true);
  const [storageError,setStorageError] = useState(false);
  const storageFailed = () => setStorageError(true);

  // Curated interactive playback state
  const [importOpen, setImportOpen] = useState(false);
  const [lessonsOpen, setLessonsOpen] = useState<boolean>(() => {
    try {
      return window.matchMedia('(min-width: 1024px)').matches;
    } catch {
      return true;
    }
  });
  const [wide,setWide]=useState(false);
  const toolbar=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!wide) return;
    toolbar.current?.scrollIntoView({block:'start'});
    const exit=(event:KeyboardEvent)=>{if(event.key==='Escape') setWide(false);};
    window.addEventListener('keydown',exit);
    return ()=>window.removeEventListener('keydown',exit);
  },[wide]);
  const [playerOpen, setPlayerOpen] = useState<boolean>(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<0.75 | 1>(1);

  // Active subtitle cue & live parsed output
  const [activeCueId, setActiveCueId] = useState<string>(CURATED_VIDEO_LESSONS[0].cues[0].id);
  const [parsedResult, setParsedResult] = useState<ParsedSentence | null>(
    CURATED_VIDEO_LESSONS[0].cues[0].preParsed ?? null
  );
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  // Quick real-time sentence capture bar (paste any sentence from YouTube/Netflix/Bilibili)
  const [quickSentence, setQuickSentence] = useState('');
  const [quickSentenceError, setQuickSentenceError] = useState<string | null>(null);

  // Transcript / SRT / VTT import drawer
  const [showTranscriptImporter, setShowTranscriptImporter] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [transcriptError, setTranscriptError] = useState<string | null>(null);
  const [isLoadingYouTube, setIsLoadingYouTube] = useState(false);
  const [captionNotice, setCaptionNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Browser SpeechRecognition live Korean speech dictation -> parse via DeepSeek
  const [isListeningAudio, setIsListeningAudio] = useState(false);
  const recognitionRef = useRef<{
    lang: string;
    continuous: boolean;
    interimResults: boolean;
    onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
    onerror: (() => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
  } | null>(null);

  const activeLesson =
    CURATED_VIDEO_LESSONS.find((l) => l.id === selectedLessonId) ?? CURATED_VIDEO_LESSONS[0];
  const [highlight,setHighlight]=useState(true);
  const status=useMemo(()=>wordStatus(cards),[cards]);
  function subtitle(text:string){
    if(!highlight) return text;
    return text.split(/([가-힣]+)/).map((part,i)=>{
      if(i%2===0) return part;
      const state=status(part);
      if(state==='known') return part;
      return <mark key={i} title={state==='new'?'生词':'学习中'}
        className={state==='new'?'bg-transparent text-inherit underline decoration-amber-500 decoration-2 underline-offset-4':'rounded bg-blue-100 text-blue-900'}>{part}</mark>;
    });
  }
  const activeCues = externalVideo ? externalVideo.cues : activeLesson.cues;
  const activeTitle = externalVideo ? externalVideo.title : activeLesson.title;

  const bili=biliLink(externalVideo?.videoId ?? "");
  const player = useYoutubeClock(bili ? undefined : externalVideo?.videoId,setCurrentTimeSec,startAt);
  const listen=useSentencePlayback(activeCues,currentTimeSec,externalVideo?.videoId ? player : {
    playing:isPlaying, seek:setCurrentTimeSec, play:()=>setIsPlaying(true),
    pause:()=>setIsPlaying(false), rate:()=>playbackRate,
  });
  const source = externalVideo ? externalVideo.videoId || 'manual' : activeLesson.id;
  const track=externalVideo?trackId(externalVideo):source;
  const favorites=useMemo(()=>savedLines(track,marks),[track,marks]);
  function toggleMark(c:SubtitleCue){
    const key=markKey(track,c);
    const parsed=c.preParsed??recentAnalysis(analysisKey(source,c.korean));
    const cue=marks[key]?.cue?undefined:{
      id:c.id,korean:c.korean,chinese:c.chinese||parsed?.naturalTranslation||'',startSec:c.startSec,endSec:c.endSec
    };
    onMark(key,{at:Date.now(),track,title:activeTitle,...(cue?{cue}:{})});
  }
  function pauseStudy(){
    listen.select('off');stopAudio();
    if(externalVideo?.videoId) player.pause();
    else setIsPlaying(false);
  }
  async function jumpFavorite(c:SubtitleCue){
    pauseStudy();
    liveRequest.current=null;
    setFollowing(true);
    setActiveCueId(c.id);setCurrentTimeSec(c.startSec);player.seek(c.startSec);
    const id=++requestId.current;
    setIsParsing(false);setParseError(null);setParsedResult(null);
    const data=activeCues.find(item=>item.id===c.id && item.korean===c.korean)?.preParsed??
      await cachedAnalysis(analysisKey(source,c.korean));
    if(id!==requestId.current)return;
    setParsedResult(data??null);setUnparsed(data?'':c.korean);
    toolbar.current?.scrollIntoView({block:'start'});
  }
  const [savedKeys,setSavedKeys]=useState(new Set<IDBValidKey>());
  useEffect(()=>{
    let disposed=false;
    const refresh=()=>{
      void savedSentences(source).then(keys=>{
        if(!disposed) setSavedKeys(new Set(keys));
      }).catch(storageFailed);
    };
    refresh();
    window.addEventListener('video-saved',refresh);
    return ()=>{ disposed=true;window.removeEventListener('video-saved',refresh); };
  },[source]);
  const savedCueIds=useMemo(()=>new Set(activeCues.filter(c=>
    c.preParsed || savedKeys.has(analysisKey(source,c.korean))
  ).map(c=>c.id)),[activeCues,source,savedKeys]);
  const matched = cueAt(activeCues,listen.heldTime??currentTimeSec);
  const highlightedId = externalVideo?.videoId && !bili && !player.failed ? matched?.id : activeCueId;

  const anchor=highlightedId ?? (currentTimeSec===0 ? activeCueId : '');
  const prefetch=useVideoPrefetch(activeCues,anchor,source,activeTitle,
    Boolean(externalVideo && playerOpen && !isLoadingYouTube && !storageError));

  // Following reads existing results only. It must never cancel a video import or start AI.
  const followedCue=!bili && followAnalysis && externalVideo && playerOpen ? matched : undefined;
  const followedKey=followedCue && analysisKey(source,followedCue.korean);
  const savedHere=Boolean(followedKey && savedKeys.has(followedKey));
  useEffect(()=>{
    if(!followedCue || !followedKey) return;
    const id=requestId.current;
    if(liveRequest.current?.id===id && liveRequest.current.key===followedKey) return;
    liveRequest.current=null;
    setIsParsing(false);
    setParseError(null);
    if(panel.current) panel.current.scrollTop=0;
    const ready=followedCue.preParsed ?? recentAnalysis(followedKey);
    setParsedResult(ready ?? null);
    setUnparsed(ready?'':followedCue.korean);
    if(ready) return;
    let disposed=false;
    void cachedAnalysis(followedKey).then(data=>{
      if(!data || disposed || id!==requestId.current) return;
      setParsedResult(data);
      setUnparsed('');
    });
    return ()=>{disposed=true;};
  },[followedCue,followedKey,savedHere]);

  function remember(track: VideoTrack) {
    void saveTrack(track).then(listVideos).then(setLibrary).catch(storageFailed);
  }

  async function restoreVideo(track:VideoTrack, id:number) {
    const cue = track.cues.find(c=>c.id === track.selectedId) ?? track.cues[0];
    const [saved,time] = await Promise.all([
      cue && cachedAnalysis(analysisKey(track.videoId || 'manual',cue.korean)),
      readPosition(trackId(track)),
    ]);
    if (id !== requestId.current) return;
    const position = time ?? cue?.startSec ?? 0;
    setStartAt(position);
    setCurrentTimeSec(position);
    setExternalVideo(track);
    setUnparsed('');
    setActiveCueId(cue?.id ?? '');
    setYoutubeUrlInput(biliLink(track.videoId)?.url ?? (track.videoId ? 'https://www.youtube.com/watch?v='+track.videoId : ''));
    setIsPlaying(false);
    setIsParsing(false);
    setParseError(null);
    setParsedResult(saved ?? null);
    setFollowing(true);
    setPlayerOpen(true);
    setLibraryOpen(false);
    setImportOpen(!cue && !biliLink(track.videoId));
    setShowTranscriptImporter(!cue && !biliLink(track.videoId));
    setCaptionNotice(null);
  }

  async function reopen(key:string) {
    const id = ++requestId.current;
    try {
      const track = await readTrack(key);
      if (!track || id !== requestId.current) return;
      await restoreVideo(track,id);
      if (id === requestId.current) await saveTrack(track,true);
    } catch { storageFailed(); }
  }

  useEffect(() => {
    const id = ++requestId.current;
    const status=()=>setCloud(videoStatus());
    const refresh=()=>{void listVideos().then(setLibrary).catch(storageFailed);};
    window.addEventListener('video-status',status);
    window.addEventListener('video-library',refresh);
    void syncVideos().then(lastTrack).then(async track => {
      setLibrary(await listVideos());
      if (track && id === requestId.current) await restoreVideo(track,id);
    }).catch(storageFailed);
    return () => {
      window.removeEventListener('video-status',status);
      window.removeEventListener('video-library',refresh);
      requestId.current++;
    };
  },[]);

  const activeKey = externalVideo && trackId(externalVideo);
  const latestTime = useRef(0);
  useEffect(() => { latestTime.current = currentTimeSec; },[currentTimeSec]);
  useEffect(() => {
    if (!activeKey) return;
    let last = latestTime.current;
    const checkpoint = () => {
      const time = latestTime.current;
      if (time === last || time <= 0) return;
      last = time;
      void savePosition(activeKey,time).catch(storageFailed);
    };
    const timer = window.setInterval(checkpoint,5000);
    const flush=()=>{
      if(document.hidden){
        checkpoint();
        void syncVideo('position');
      }
    };
    document.addEventListener('visibilitychange',flush);
    window.addEventListener('pagehide',checkpoint);
    return () => {
      checkpoint();
      clearInterval(timer);
      document.removeEventListener('visibilitychange',flush);
      window.removeEventListener('pagehide',checkpoint);
    };
  },[activeKey]);

  useEffect(() => {
    const list = trackList.current;
    if (!following || !list || !highlightedId || !playerOpen) return;
    const row = list.querySelector<HTMLElement>('[aria-current="time"]');
    if (row) list.scrollTo({
      top:row.offsetTop - Math.max(0,(list.clientHeight-row.offsetHeight)*0.32),
      behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'
    });
  },[highlightedId,following,playerOpen,activeCues,wide]);

  const duration = externalVideo?.cues.at(-1)?.endSec ?? activeLesson.durationSec;
  // Simulated synchronized playback for curated Seoul video lessons
  useEffect(() => {
    if (!isPlaying || externalVideo?.videoId) return;
    const stepMs = 100;
    const timer = window.setInterval(() => {
      setCurrentTimeSec((prev) => {
        const next = Math.round((prev + playbackRate/10)*1000)/1000;
        if (next >= duration && prev>=duration-0.045) {
          setIsPlaying(false);
          return 0;
        }
        return Math.min(next,duration);
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [isPlaying, externalVideo, playbackRate, duration]);

  // Auto-sync active subtitle cue as curated video plays
  useEffect(() => {
    if (externalVideo?.videoId) return;
    if (matched && matched.id !== activeCueId) {
      setActiveCueId(matched.id);
      if (matched.preParsed) {
        requestId.current++;
        setIsParsing(false);
        setParsedResult(matched.preParsed);
        setParseError(null);
      }
    }
  }, [matched, externalVideo, activeCueId]);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
        recognitionRef.current = null;
      }
    };
  }, []);

  const parseSentenceLive = async (sentence: string, force=false, scope=source, title=activeTitle) => {
    const cleaned = sentence.trim();
    if (!cleaned) return;
    const id = ++requestId.current;
    setParseError(null);
    if (panel.current) panel.current.scrollTop = 0;
    const key=analysisKey(scope,cleaned);
    setUnparsed('');
    liveRequest.current=null;
    const recent=!force && recentAnalysis(key);
    if(recent){
      setIsParsing(false);
      setParsedResult(recent);
      return;
    }
    liveRequest.current={id,key};
    const isCurrent=()=>id===requestId.current && liveRequest.current?.id===id;
    const spinner=window.setTimeout(()=>{
      if(isCurrent()) setIsParsing(true);
    },120);
    try {
      const data = await analyzeOnce(key,async () => {
        const result = await requestAnalysis(cleaned,title);
        if (result.tokens?.length && result.naturalTranslation && !force) onActivityComplete(10);
        return result;
      },force,storageFailed);
      if (isCurrent()) setParsedResult(data);
    } catch (err) {
      if (isCurrent()) setParseError(err instanceof Error ? err.message : '台词解析失败，请重试');
    } finally {
      clearTimeout(spinner);
      if (isCurrent()) {
        liveRequest.current=null;
        setIsParsing(false);
      }
    }
  };

  function openTrack(track:VideoTrack) {
    requestId.current++;
    track = {...track,cues:[...track.cues].sort((a,b)=>a.startSec-b.startSec)};
    setExternalVideo(track);
    setUnparsed('');
    setStartAt(0);
    setLibraryOpen(false);
    setPlayerOpen(true);
    setFollowing(true);
    setIsPlaying(false);
    setCurrentTimeSec(0);
    setActiveCueId(track.cues[0]?.id ?? '');
    setParsedResult(null);
    setParseError(null);
    setIsParsing(false);
    remember(track);
    if (track.cues.length) {
      void parseSentenceLive(track.cues[0].korean,false,track.videoId || 'manual',track.title);
    }
  }

  const handleSelectCuratedLesson = (lessonId: string) => {
    const lesson = CURATED_VIDEO_LESSONS.find((l) => l.id === lessonId);
    if (!lesson) return;
    requestId.current++;
    setIsParsing(false);
    setFollowing(true);
    void saveTrack(null).catch(storageFailed);
    setExternalVideo(null);
    setUnparsed('');
    setSelectedLessonId(lesson.id);
    setIsPlaying(false);
    setCurrentTimeSec(0);
    setActiveCueId(lesson.cues[0].id);
    setParsedResult(lesson.cues[0].preParsed ?? null);
    setParseError(null);
  };

  const handleSelectCue = (cue: SubtitleCue) => {
    requestId.current++;
    setIsParsing(false);
    setFollowing(true);
    listen.manualSeek();
    player.seek(cue.startSec);
    if (externalVideo) {
      void selectStoredCue(externalVideo,cue.id).catch(storageFailed);
      void savePosition(trackId(externalVideo),cue.startSec).catch(storageFailed);
    }
    setActiveCueId(cue.id);
    setCurrentTimeSec(cue.startSec);
    setParseError(null);
    if (window.matchMedia('(max-width: 1023px)').matches) {
      panel.current?.scrollIntoView({block:'start'});
    }
    if (cue.preParsed) {
      setParsedResult(cue.preParsed);
    } else {
      void parseSentenceLive(cue.korean);
    }
  };

  const handleLoadYouTubeUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setYoutubeUrlError(null);
    setCaptionNotice(null);
    const link=parseBili(youtubeUrlInput);
    if(link){
      const id=++requestId.current;
      setIsLoadingYouTube(true);
      setIsParsing(false);
      setIsPlaying(false);
      try {
        await syncVideo('tracks');
        const stored=link.id && await readTrack(link.id);
        if(id!==requestId.current) return;
        if(stored && stored.cues.length) return await reopen(stored.videoId);
        const track=await safeFetchJson<VideoTrack>('/api/video/bilibili',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({input:link.short?'https://b23.tv/'+link.short:biliLink(link.id!)!.url}),
        },'请粘贴完整 B 站链接或 BV 号');
        const cached=await readTrack(track.videoId);
        if(id!==requestId.current) return;
        if(cached && (cached.cues.length || !track.cues.length)) return await reopen(track.videoId);
        openTrack(track);
        setYoutubeUrlInput(biliLink(track.videoId)!.url);
        setShowTranscriptImporter(false);
        setImportOpen(false);
        setCaptionNotice(null);
      } catch {
        if(id===requestId.current) setYoutubeUrlError('载入失败，请重试或粘贴 BV 号');
      } finally { setIsLoadingYouTube(false); }
      return;
    }
    const videoId = extractYouTubeId(youtubeUrlInput);
    if (!videoId) {
      setYoutubeUrlError('请粘贴 YouTube、B 站视频链接或 BV 号');
      return;
    }

    const loadId = ++requestId.current;
    setIsParsing(false);
    setIsPlaying(false);
    setIsLoadingYouTube(true);
    await syncVideo('tracks');
    const cached = await readTrack(videoId).catch(() => undefined);
    if (loadId !== requestId.current) {
      setIsLoadingYouTube(false);
      return;
    }
    if (cached?.cues.length) {
      setIsLoadingYouTube(false);
      await reopen(videoId);
      return;
    }
    let title = `YouTube 视频 (${videoId})`;
    let author = 'YouTube 频道';
    let fetchedCues: SubtitleCue[] = [];
    let autoMessage = '';

    try {
      const [metaRes, capRes] = await Promise.allSettled([
        safeFetchJson<{ title?: string; author?: string }>(
          '/api/video/oembed',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ videoId }),
          },
          '获取视频信息失败'
        ),
        safeFetchJson<{
          found?: boolean;
          cues?: SubtitleCue[];
          message?: string;
        }>(
          '/api/video/youtube-captions',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ videoId }),
          },
          '自动获取 YouTube 字幕失败'
        ),
      ]);

      if (metaRes.status === 'fulfilled') {
        if (metaRes.value.title) title = metaRes.value.title;
        if (metaRes.value.author) author = metaRes.value.author;
      }
      if (capRes.status === 'fulfilled') {
        fetchedCues = Array.isArray(capRes.value.cues) ? capRes.value.cues : [];
        autoMessage = capRes.value.message || '';
      }
    } finally {
      setIsLoadingYouTube(false);
    }

    if (loadId !== requestId.current) return;
    openTrack({
      videoId,
      title,
      author,
      cues: fetchedCues,
    });

    if (fetchedCues.length > 0) {
      setCaptionNotice(autoMessage || `已自动导入 ${fetchedCues.length} 条 YouTube 字幕`);
      setShowTranscriptImporter(false);

    } else {
      setCaptionNotice(
        autoMessage ||
          '该视频未自动提取到公开韩语字幕，可按照下方 3 步复制 YouTube 转写或上传 .srt/.vtt 字幕文件。'
      );
      setShowTranscriptImporter(true);
    }
  };

  const applyImportedCues = (cues: SubtitleCue[], noticeText?: string) => {
    openTrack({videoId:externalVideo?.videoId ?? '',libraryId:crypto.randomUUID(),
      title:externalVideo?.videoId ? externalVideo.title : cues[0].korean.slice(0,48),
      author:externalVideo?.author ?? '外部视频伴学',cues});
    setShowTranscriptImporter(false);
    setTranscriptDraft('');
    setCaptionNotice(noticeText || `已成功导入 ${cues.length} 条互动韩语字幕`);

  };

  const handleImportTranscript = (e: React.FormEvent) => {
    e.preventDefault();
    setTranscriptError(null);
    const cues = parseTranscriptText(transcriptDraft);
    if (cues.length === 0) {
      setTranscriptError('请粘贴至少一行韩语字幕、SRT/VTT 时间轴或 YouTube 内容转写文本。');
      return;
    }
    applyImportedCues(cues);
  };

  const handleSubtitleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setTranscriptError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const cues = parseTranscriptText(text);
      if (cues.length === 0) {
        setTranscriptError(`未能从「${file.name}」解析出有效字幕，请确认文件为 UTF-8 编码的 .srt / .vtt / .txt。`);
        return;
      }
      applyImportedCues(cues, `已从文件「${file.name}」导入 ${cues.length} 条字幕`);
    } catch {
      setTranscriptError('读取字幕文件失败，请重试。');
    }
  };

  const handleQuickParseSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setQuickSentenceError(null);
    if (!quickSentence.trim()) {
      setQuickSentenceError('请贴入或输入一句视频里出现的韩语台词。');
      return;
    }
    void parseSentenceLive(quickSentence.trim());
  };

  const toggleAudioCapture = () => {
    setParseError(null);
    setQuickSentenceError(null);
    if (isListeningAudio) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
        recognitionRef.current = null;
      }
      setIsListeningAudio(false);
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => NonNullable<typeof recognitionRef.current> })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => NonNullable<typeof recognitionRef.current> })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      setQuickSentenceError(
        '当前浏览器不支持实时语音识别（推荐 Chrome/Edge），请直接粘贴 YouTube 字幕行或上传 .srt/.vtt 字幕文件。'
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = 'ko-KR';
      rec.continuous = false;
      rec.interimResults = true;
      let latestTranscript = '';
      rec.onresult = (ev) => {
        const chunks: string[] = [];
        for (let i = 0; i < ev.results.length; i++) {
          chunks.push(ev.results[i][0].transcript);
        }
        latestTranscript = chunks.join(' ').trim();
        if (latestTranscript) {
          setQuickSentence(latestTranscript);
        }
      };
      rec.onerror = () => {
        setIsListeningAudio(false);
        setQuickSentenceError('语音识别未成功开启，请检查麦克风权限或直接输入韩语句子。');
      };
      rec.onend = () => {
        setIsListeningAudio(false);
        recognitionRef.current = null;
        if (latestTranscript.trim()) {
          void parseSentenceLive(latestTranscript.trim());
        }
      };
      rec.start();
      recognitionRef.current = rec;
      setIsListeningAudio(true);
    } catch {
      setIsListeningAudio(false);
      setQuickSentenceError('无法开启浏览器语音识别，请直接粘贴韩语字幕行解析。');
    }
  };

  const activeCue = activeCues.find((c) => c.id === activeCueId) ?? activeCues[0] ?? null;

  return (
    <div className="space-y-3">
      {library.length === 0 && cloud !== '本机' && cloud !== '已同步' &&
        <button type="button" className="p-3 text-sm text-blue-700" onClick={()=>void syncVideos()}>视频库 · {cloud}</button>}
      {library.length > 0 && <section className="rounded-xl border border-slate-200 bg-white">
        <button type="button" aria-expanded={libraryOpen} onClick={()=>{if(!libraryOpen) void syncVideos();setLibraryOpen(v=>!v);}}
          className="flex w-full items-center justify-between p-3 text-sm font-semibold">
          <span>我的视频 · {library.length} <small className="font-normal text-slate-500">{cloud}</small></span>
          <span className="text-xs text-blue-700">{libraryOpen?'收起':'展开'}</span>
        </button>
        {libraryOpen && <ul aria-label="本机视频" className="max-h-[40dvh] overflow-y-auto divide-y divide-slate-100">
          {library.map(item=><li key={item.id}>
            <button type="button" disabled={isLoadingYouTube} aria-current={item.id===activeKey}
              onClick={()=>void reopen(item.id)}
              className="w-full p-3 text-left text-sm aria-[current=true]:bg-blue-50">
              <span className="block break-words">{item.title}</span>
              <span className="text-xs text-slate-500">{item.count} 条字幕 · {new Date(item.updated).toLocaleDateString()}</span>
            </button>
          </li>)}
        </ul>}
      </section>}
      {importOpen && (
        <>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              视频辅助伴学
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setShowTranscriptImporter((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            {showTranscriptImporter ? '收起字幕导入' : '导入 SRT / 视频字幕'}
          </button>
        </div>

        {/* YouTube Link + Instant Sentence Capture Row */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <form onSubmit={handleLoadYouTubeUrl} className="space-y-1">
            <label htmlFor="youtube-url-input" className="block text-xs font-medium text-slate-600">
              YouTube / 哔哩哔哩
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="youtube-url-input"
                  type="text"
                  value={youtubeUrlInput}
                  onChange={(e) => {
                    setYoutubeUrlInput(e.target.value);
                    if (youtubeUrlError) setYoutubeUrlError(null);
                  }}
                  placeholder="视频链接或 BV 号"
                  className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={isLoadingYouTube}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:bg-slate-400 rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isLoadingYouTube && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                {isLoadingYouTube ? '载入中…' : '载入'}
              </button>
            </div>
            {youtubeUrlError && (
              <p role="alert" className="text-xs text-rose-600">
                {youtubeUrlError}
              </p>
            )}
          </form>

          <form onSubmit={handleQuickParseSubmit} className="space-y-1">
            <label htmlFor="quick-sentence-input" className="block text-xs font-medium text-slate-600">
              实时解析任意视频台词（支持直接输入或点击右侧韩语语音识别）
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="quick-sentence-input"
                  type="text"
                  value={quickSentence}
                  onChange={(e) => {
                    setQuickSentence(e.target.value);
                    if (quickSentenceError) setQuickSentenceError(null);
                  }}
                  placeholder="贴入视频里听到的韩语句子，例如：이거 완전 내 스타일이야"
                  className="font-kr w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-blue-600"
                />
              </div>
              <button
                type="submit"
                disabled={isParsing}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
              >
                实时解析
              </button>
              <button
                type="button"
                onClick={toggleAudioCapture}
                aria-label={isListeningAudio ? '停止韩语语音识别并解析' : '韩语语音收音识别'}
                className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-xl whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isListeningAudio
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {isListeningAudio ? (
                  <>
                    <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    停止解析
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                    语音识别
                  </>
                )}
              </button>
            </div>
            {quickSentenceError && (
              <p role="alert" className="text-xs text-rose-600">
                {quickSentenceError}
              </p>
            )}
          </form>
        </div>

        {captionNotice && (
          <div className="px-3.5 py-2.5 bg-blue-50/80 border border-blue-200/80 rounded-xl text-xs text-blue-900 flex items-center justify-between gap-2">
            <span>{captionNotice}</span>
            <button
              type="button"
              onClick={() => setCaptionNotice(null)}
              className="text-blue-700 hover:underline shrink-0 cursor-pointer"
            >
              知道了
            </button>
          </div>
        )}

        {/* SRT / VTT / YouTube Transcript Importer */}
        {showTranscriptImporter && (
          <form
            onSubmit={handleImportTranscript}
            className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3"
          >
            <div className="p-3 bg-white border border-slate-200/80 rounded-lg text-xs text-slate-600 space-y-1">
              <p>1. 点击「载入」尝试获取公开韩语字幕。</p>

              <p>2. <strong>YouTube 原页面复制</strong>：在 YouTube 视频简介处点击「更多」→「显示内容转写 (Show transcript)」，全选复制时间轴和韩语台词，直接粘贴到下方文本框即可自动识别时间轴。</p>
              <p>3. <strong>本地字幕文件</strong>：点击右侧按钮直接上传 <code className="px-1 py-0.5 bg-slate-100 rounded">.srt</code> / <code className="px-1 py-0.5 bg-slate-100 rounded">.vtt</code> / <code className="px-1 py-0.5 bg-slate-100 rounded">.txt</code> 字幕文件。</p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="transcript-import-box" className="text-xs font-semibold text-slate-700">
                粘贴 SRT / WebVTT / 逐行韩语台词
              </label>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".srt,.vtt,.txt,text/plain,text/vtt"
                  onChange={handleSubtitleFileUpload}
                  className="hidden"
                  data-testid="subtitle-file-input"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 rounded-lg cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  上传 .srt / .vtt 文件
                </button>
              </div>
            </div>
            <textarea
              id="transcript-import-box"
              rows={5}
              value={transcriptDraft}
              onChange={(e) => {
                setTranscriptDraft(e.target.value);
                if (transcriptError) setTranscriptError(null);
              }}
              placeholder={`支持多种格式：\n0:04\n안녕하세요 여러분, 오늘은 성수동에 왔어요.\n0:10\n여기 커피가 진짜 맛있다고 해서 들렀어요.\n\n或直接粘贴 SRT / WebVTT 内容`}
              className="font-kr w-full p-3 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-blue-600"
            />
            {transcriptError && (
              <p role="alert" className="text-xs text-rose-600">
                {transcriptError}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowTranscriptImporter(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
              >
                生成互动双语字幕轨
              </button>
            </div>
          </form>
        )}
      </div>

        </>
      )}

      {/* Main Split Companion Stage: Left Video + Interactive Subtitles (7 cols) / Right Linguistic Inspector (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-start">
        {/* Left Zone: Player & Synced Interactive Transcript */}
        <section aria-label="视频播放与互动字幕" className={wide?'contents':'lg:col-span-7 min-w-0 space-y-3'}>
          {/* Player Container */}
          <div ref={toolbar} className="study-actions lg:col-span-12 scroll-mt-20 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {listen.select('off');setWide(false);setPlayerOpen((v) => !v);}}
              aria-expanded={playerOpen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              播放器
              <span className="text-slate-400">{playerOpen ? '收起' : '展开'}</span>
            </button>
            <button type="button" aria-pressed={wide}
              onClick={()=>{setPlayerOpen(true);setWide(!wide);}}
              className="inline-flex items-center gap-1 rounded-lg px-2 sm:px-4 py-2 text-xs font-semibold bg-slate-900 text-white hover:bg-slate-700">
              <svg aria-hidden="true" viewBox="0 0 20 14" className="w-4" fill="none" stroke="currentColor" strokeWidth="1.5">
                <rect x="1" y="1" width="18" height="12" rx="2"/>
                {wide && <path d="M6 1v12M14 1v12"/>}
              </svg>
              {wide?'退出宽屏':'宽屏'}
            </button>
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              aria-expanded={importOpen}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
            >
              导入
              <span className="text-slate-400">{importOpen ? '收起' : '展开'}</span>
            </button>
          </div>
          <div
            className={`bg-white border border-slate-200 rounded-2xl overflow-hidden ${
              !playerOpen ? 'hidden' : wide ? 'contents' : ''
            }`}
          >
            {bili ? (
              <div className="lg:col-span-12">
                {playerOpen && <iframe key={biliJump} title="哔哩哔哩视频" allowFullScreen allow="fullscreen; picture-in-picture"
                  src={bili.embed+'&t='+Math.floor(startAt)}
                  className="block w-full aspect-video max-h-[68dvh] bg-black sm:rounded-xl" />}
                <div className="flex items-center gap-2 px-3 py-2 text-xs text-slate-500">
                  <span className="flex-1">手动选句 · 仅记录所选字幕</span>
                  {activeCues.length>0 && <button className="study-tool" onClick={()=>{setStartAt(currentTimeSec);setBiliJump(n=>n+1);}}>跳至本句</button>}
                  <a href={bili.url} target="_blank" rel="noreferrer" className="text-blue-700">B站 ↗</a>
                </div>
              </div>
            ) : externalVideo && externalVideo.videoId ? (
              <div ref={player.container} className={wide?'lg:col-span-12 -mx-4 sm:mx-0 w-[calc(100%+2rem)] sm:w-full aspect-video max-h-[68dvh] bg-black overflow-hidden sm:rounded-xl':'aspect-video bg-slate-950'} />
            ) : (
              <div className="relative lg:col-span-12 aspect-video bg-slate-900 overflow-hidden">
                <img
                  src={activeLesson.thumbnailUrl}
                  alt={activeLesson.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
                {/* Measured Dual Scrim for high-contrast top info & bottom subtitle overlay */}
                <div className="absolute inset-0 bg-gradient-to-b from-slate-950/75 via-slate-950/15 to-slate-950/90 flex flex-col justify-between p-5">
                  <div className="flex items-center justify-between text-xs text-white/90">
                    <span className="font-medium">
                      {activeLesson.channel} · {activeLesson.level}
                    </span>
                    <span className="font-mono-tabular">
                      {formatSeconds(currentTimeSec)} / {formatSeconds(duration)}
                    </span>
                  </div>

                  {/* Active Synced Dual Subtitle Overlay */}
                  <div className="space-y-3">
                    {activeCue && (
                      <div className="text-center space-y-1 max-w-2xl mx-auto">
                        <p className="font-kr text-lg sm:text-xl font-bold text-white leading-snug drop-shadow-xs">
                          {subtitle(activeCue.korean)}
                        </p>
                        {activeCue.chinese && (
                          <p className="text-xs sm:text-sm text-slate-200">
                            {activeCue.chinese}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Playback Controls */}
                    <div className="flex items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setIsPlaying((p) => !p)}
                        aria-label={isPlaying ? '暂停伴学字幕播放' : '播放伴学字幕'}
                        className="w-9 h-9 rounded-full bg-white text-slate-900 hover:bg-blue-50 flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        {isPlaying ? (
                          <Pause className="w-4 h-4 fill-current" aria-hidden="true" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" aria-hidden="true" />
                        )}
                      </button>

                      <label htmlFor="video-scrubber" className="sr-only">
                        视频时间轴进度
                      </label>
                      <input
                        id="video-scrubber"
                        type="range"
                        min={0}
                        max={duration}
                        value={currentTimeSec}
                        onChange={(e) => {listen.manualSeek();setCurrentTimeSec(Number(e.target.value));}}
                        className="flex-1 min-w-0 accent-blue-500 cursor-pointer"
                      />

                      <button
                        type="button"
                        onClick={() => setPlaybackRate((r) => (r === 1 ? 0.75 : 1))}
                        className="px-2.5 py-1 text-xs font-mono-tabular font-semibold text-white bg-white/15 hover:bg-white/25 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {playbackRate}x
                      </button>

                      {activeCue && (
                        <button
                          type="button"
                          onClick={() =>
                            speakKorean(activeCue.korean, { slow: playbackRate === 0.75 })
                          }
                          aria-label="朗读当前台词"
                          className="max-sm:min-h-9 max-sm:px-2 inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                          听本句
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {!bili && activeCues.length>0 && !player.failed && <div className="lg:col-span-12 grid grid-cols-4 gap-1.5 p-2" aria-label="精听">
              {([['loop','单句循环'],['pause','逐句暂停'],['shadow','跟读']] as const).map(([key,title])=>
                <button key={key} type="button" aria-pressed={listen.mode===key}
                  onClick={()=>listen.select(listen.mode===key?'off':key)}
                  className="study-tool">{title}</button>)}
              <button type="button" className="study-tool" aria-pressed={!!listen.range}
                disabled={!!listen.range && listen.range.b===undefined && currentTimeSec-listen.range.a<0.5}
                onClick={listen.markRange}>{!listen.range?'AB 循环':listen.range.b===undefined?'设 B 点':'关闭 AB'}</button>
              {listen.range && <div className="col-span-4 flex items-center justify-between gap-2 text-xs text-blue-700 px-2 py-1">
                <span>A {formatSeconds(listen.range.a)} · {listen.range.b===undefined?'播放到终点再设 B':'B '+formatSeconds(listen.range.b)}</span>
                <button type="button" className="p-2" onClick={listen.reset}>取消</button>
              </div>}
              {listen.mode==='loop' && <select aria-label="循环次数" value={String(listen.limit)}
                className="min-h-10 bg-blue-50 rounded-lg px-2 text-xs text-blue-800"
                onChange={e=>listen.changeLimit(Number(e.target.value))}>
                <option value="2">2 次</option><option value="3">3 次</option><option value="Infinity">∞</option>
              </select>}
              {listen.hold!==undefined && <button type="button" onClick={listen.resume}
                className="rounded-lg px-3 min-h-10 text-xs text-blue-700 bg-blue-50">▶ 继续</button>}
            </div>}

            <div className="lg:col-span-12 px-2 pb-2">
              <VideoTools key={track} track={track} source={source} videoId={externalVideo?.videoId??''}
                title={activeTitle} cards={cards} cues={activeCues} saved={favorites} pause={pauseStudy}
                jump={jumpFavorite} remove={toggleMark} onPracticeSaved={onPracticeSaved} stopAudio={stopAudio}
                speakKorean={speakKorean} isKeyLoading={isKeyLoading} isKeyPlaying={isKeyPlaying}/>
            </div>
            {/* Interactive Subtitle Track Below Video */}
            <div className="lg:col-span-7 min-w-0 bg-white rounded-xl p-3 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900 truncate">{activeTitle}</h2>
                <button type="button" aria-pressed={highlight} title="生词下划线，学习中蓝底" onClick={()=>setHighlight(!highlight)}
                  className="shrink-0 rounded-lg bg-slate-100 px-2 py-2 text-xs aria-pressed:bg-amber-50 aria-pressed:text-amber-800">生词</button>
                {!bili && <button type="button" aria-pressed={following} onClick={()=>setFollowing(!following)}
                  className="shrink-0 rounded-lg bg-slate-100 px-3 py-2 text-xs aria-pressed:bg-blue-50 aria-pressed:text-blue-700">
                  {following ? '跟随中' : '跟随播放'}
                </button>}
              </div>

              {externalVideo && activeCues.length>1 && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="inline-flex min-h-11 items-center gap-2 cursor-pointer font-medium text-slate-800">
                    <input type="checkbox" role="switch" aria-label="提前解析两句" checked={prefetch.enabled}
                      onChange={prefetch.toggle}
                      className="appearance-none w-9 h-5 rounded-full bg-slate-300 checked:bg-blue-600 relative after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:transition-transform checked:after:translate-x-4 cursor-pointer"/>
                    提前解析
                  </label>
                  <span role="status" className="text-slate-500 text-right">
                    {prefetch.failed?'已暂停，重开重试':prefetch.busy?'解析中…':'后两句 · 消耗 AI 额度'}
                  </span>
                </div>
              )}
              {player.failed && <p role="status" className="text-xs text-amber-700">播放器连接失败，可点选字幕</p>}
              {storageError && <p role="status" className="text-xs text-amber-700">本机缓存不可用</p>}
              {activeCues.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">
                  未获取到韩语字幕。
                  <button className="p-2 text-blue-700" onClick={()=>{setImportOpen(true);setShowTranscriptImporter(true);requestAnimationFrame(()=>document.getElementById('transcript-import-box')?.focus());}}>导入字幕</button>
                </p>
              ) : (
                <ul ref={trackList} aria-label="互动字幕" tabIndex={0}
                  onWheel={()=>setFollowing(false)}
                  onTouchMove={()=>setFollowing(false)}
                  className="relative max-h-[32dvh] lg:max-h-[38dvh] overflow-y-auto touch-pan-y divide-y divide-slate-100 border border-slate-200/80 rounded-xl">
                  {activeCues.map((cue) => {
                    const isSelected = highlightedId === cue.id;
                    return (
                      <li
                        key={cue.id}
                        aria-current={isSelected ? 'time' : undefined}
                        className={`flex items-start justify-between gap-1 px-2 sm:px-4 py-3 transition-colors ${
                          isSelected ? 'bg-blue-100 shadow-[inset_3px_0_0_#2563eb]' : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectCue(cue)}
                          className="flex-1 min-w-0 text-left flex items-start gap-2 cursor-pointer focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
                        >
                          <span className="font-mono-tabular text-xs text-slate-400 pt-0.5 shrink-0">
                            {formatSeconds(cue.startSec)}
                            {savedCueIds.has(cue.id) &&
                              <span className="block text-emerald-700 text-[11px]" title="已解析">✓ 已解析</span>}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p
                              className={`font-kr text-sm sm:text-base leading-snug [overflow-wrap:anywhere] ${
                                isSelected ? 'font-bold text-blue-950' : 'font-medium text-slate-900'
                              }`}
                            >
                              {subtitle(cue.korean)}
                            </p>
                            {cue.chinese && (
                              <p className="text-xs text-slate-500 mt-0.5">{cue.chinese}</p>
                            )}
                          </div>
                        </button>
                        <div className="shrink-0 flex items-center gap-0.5">
                          <button type="button" aria-label={marks[markKey(track,cue)]?.cue?'取消收藏':'收藏整句'}
                            aria-pressed={!!marks[markKey(track,cue)]?.cue} onClick={()=>toggleMark(cue)}
                            className="rounded-lg p-2.5 text-slate-500 aria-pressed:text-blue-700 aria-pressed:bg-blue-50">
                            <Bookmark size={17} fill={marks[markKey(track,cue)]?.cue?'currentColor':'none'}/>
                          </button>
                          <KoreanReadButton
                            text={cue.korean}
                            speakKorean={speakKorean}
                            isKeyLoading={isKeyLoading}
                            isKeyPlaying={isKeyPlaying}
                            compact
                            label="跟读"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Curated Video Lesson Switcher Strip */}
          <div className={wide?'lg:col-span-7 lg:row-start-4 space-y-3':'space-y-3'}>
            <button
              type="button"
              onClick={() => setLessonsOpen((v) => !v)}
              aria-expanded={lessonsOpen}
              className="w-full flex items-center justify-between gap-2 text-xs font-semibold text-slate-600 cursor-pointer"
            >
              精选片段
              <span className="text-slate-400">{lessonsOpen ? '收起' : '展开'}</span>
            </button>
            <div className={`grid grid-cols-3 gap-2 ${lessonsOpen ? '' : 'hidden'}`}>
              {CURATED_VIDEO_LESSONS.map((lesson) => {
                const isActive = !externalVideo && lesson.id === activeLesson.id;
                return (
                  <button
                    key={lesson.id}
                    type="button"
                    onClick={() => handleSelectCuratedLesson(lesson.id)}
                    className={`text-left bg-white rounded-xl border overflow-hidden transition-colors cursor-pointer ${
                      isActive ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="aspect-video bg-slate-100 overflow-hidden">
                      <img
                        src={lesson.thumbnailUrl}
                        alt={lesson.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-3 space-y-1">
                      <p className="text-[11px] text-slate-500 truncate">{lesson.topic}</p>
                      <p className="text-xs font-semibold text-slate-900 line-clamp-2 leading-snug">
                        {lesson.title}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right Zone: Real-Time Linguistic Inspector (Memrise Vocab + Grammar Breakdown) */}
        <aside
          ref={panel}
          tabIndex={0}
          aria-label="台词词汇与语法实时解析面板"
          className="scroll-mt-16 lg:col-span-5 min-w-0 [overflow-wrap:anywhere] bg-white border border-slate-200 rounded-2xl p-3 sm:p-6 space-y-3 lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto"
        >
          {!bili && externalVideo && activeCues.length>0 && (
            <div className="flex items-center justify-between gap-2 text-xs">
              <label className="inline-flex min-h-11 items-center gap-2 cursor-pointer font-semibold text-slate-800">
                <input type="checkbox" role="switch" checked={followAnalysis}
                  onChange={e=>{
                    const enabled=e.currentTarget.checked;
                    setFollowAnalysis(enabled);
                    try {localStorage.setItem(VIDEO_FOLLOW_KEY,enabled?'1':'0');} catch { /* session only */ }
                  }}
                  className="appearance-none w-9 h-5 rounded-full bg-slate-300 checked:bg-blue-600 relative after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-white after:transition-transform checked:after:translate-x-4 cursor-pointer"/>
                解析跟随
              </label>
              <span className="text-slate-500">{followAnalysis?'只读已有解析':'手动切换'}</span>
            </div>
          )}
          {isParsing ? (
            <div className="py-16 flex flex-col items-center justify-center text-center gap-3">
              <Loader2 className="w-6 h-6 text-blue-700 animate-spin" aria-hidden="true" />
              <p className="text-sm font-medium text-slate-800">正在逐词拆解形态素、音变与语法结构……</p>
              <p className="text-xs text-slate-500">同步生成忆术家式助记法与原形词典卡片</p>
            </div>
          ) : parseError ? (
            <div role="alert" className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-sm text-rose-800 space-y-2">
              <p className="font-semibold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" aria-hidden="true" />
                实时解析遇到问题
              </p>
              <p className="text-xs leading-relaxed">{parseError}</p>
            </div>
          ) : parsedResult ? (
            <>
              {/* Sentence Overview Header */}
              <div className="space-y-2.5 pb-4 border-b border-slate-100">
                <button type="button" className="lg:hidden text-sm text-blue-700 py-1"
                  onClick={()=>trackList.current?.scrollIntoView({block:'center'})}>↑ 字幕</button>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>{parsedResult.speechLevel}
                    {savedKeys.has(analysisKey(source,parsedResult.sentence)) &&
                      <span className="ml-2 text-emerald-700">✓ 已保存</span>}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => speakKorean(parsedResult.sentence, { slow: false })}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-md cursor-pointer"
                    >
                      {isKeyLoading(parsedResult.sentence, false) ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      常速
                    </button>
                    <button
                      type="button"
                      onClick={() => speakKorean(parsedResult.sentence, { slow: true })}
                      className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                    >
                      慢速
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (window.confirm('重新调用 AI 并替换已保存的解析？')) void parseSentenceLive(parsedResult.sentence,true);
                      }}
                      className="px-2.5 py-1 text-xs font-medium text-slate-600 hover:text-blue-700 cursor-pointer"
                    >
                      重新解析
                    </button>
                  </div>
                </div>

                <h2 className="font-kr text-xl font-bold text-slate-900 leading-snug">
                  {parsedResult.sentence}
                </h2>
                <p className="font-mono-tabular text-xs text-blue-700">
                  {parsedResult.spokenPronunciation}
                </p>
                <div className="space-y-1 pt-1">
                  <p className="text-sm font-semibold text-slate-800">
                    {parsedResult.naturalTranslation}
                  </p>
                  <p className="text-xs text-slate-500">
                    结构直译：{parsedResult.literalTranslation}
                  </p>
                </div>
              </div>

              {/* Memrise-Style Word-by-Word Breakdown */}
              <div className="space-y-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  逐词拆解 ({parsedResult.tokens.length})
                </h3>
                <ul key={parsedResult.sentence} aria-label="逐词拆解" tabIndex={0}
                  className="space-y-3 max-lg:max-h-[58dvh] max-lg:overflow-y-auto touch-pan-y">
                  {parsedResult.tokens.map((tok, idx) => {
                    const keyWord = (tok.lemma || tok.surface).trim();
                    const saved = hasWordInGarden(keyWord);
                    return (
                      <li
                        key={`${keyWord}-${idx}`}
                        className="p-3.5 border border-slate-200 rounded-xl space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="font-kr text-base font-bold text-slate-900">
                                {tok.surface}
                              </span>
                              {tok.lemma && tok.lemma !== tok.surface && (
                                <span className="font-kr text-xs text-blue-700 font-medium">
                                  原形 {tok.lemma}
                                </span>
                              )}
                              <span className="text-xs text-slate-400">· {tok.pos}</span>
                            </div>
                            <p className="text-sm font-medium text-slate-800 mt-0.5">
                              {tok.meaningZh}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => speakKorean(keyWord)}
                              aria-label={`朗读单词 ${keyWord}`}
                              className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-blue-50 rounded-md cursor-pointer"
                            >
                              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={saved}
                              onClick={() => onAddTokenToGarden(tok, activeTitle)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                                saved
                                  ? 'text-emerald-700 bg-emerald-50 cursor-default'
                                  : 'text-blue-700 bg-blue-50 hover:bg-blue-100'
                              }`}
                            >
                              {saved ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                                  已在词库
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                                  加词库
                                </>
                              )}
                            </button>
                          </div>
                        </div>

                        <p className="text-xs text-slate-700 bg-slate-50 p-2.5 rounded-lg leading-relaxed">
                          <span className="font-semibold text-slate-800">助记：</span>
                          {tok.memriseTip}
                        </p>
                        {tok.exampleKr && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                            <span className="font-kr text-slate-800 break-keep">
                              例：{tok.exampleKr}{' '}
                              <span className="font-sans text-slate-500">({tok.exampleZh})</span>
                            </span>
                            <KoreanReadButton
                              text={tok.exampleKr}
                              speakKorean={speakKorean}
                              isKeyLoading={isKeyLoading}
                              isKeyPlaying={isKeyPlaying}
                              compact
                            />
                          </div>
                        )}
                        {tok.nuance && (
                          <p className="text-xs text-slate-500 leading-relaxed">{tok.nuance}</p>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Grammar Structures Detected */}
              {parsedResult.grammarPoints.length > 0 && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-700">
                    本句核心语法结构 ({parsedResult.grammarPoints.length})
                  </h3>
                  <ul className="space-y-2.5">
                    {parsedResult.grammarPoints.map((gp, i) => (
                      <li key={i} className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl space-y-1.5">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="font-kr text-sm font-bold text-blue-800">
                            {gp.pattern}
                          </span>
                          <span className="text-xs font-semibold text-slate-800">
                            {gp.meaningZh}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 leading-relaxed">{gp.usageNote}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <p className="font-kr text-xs text-slate-800 break-keep">
                            例：{gp.exampleKr}{' '}
                            <span className="font-sans text-slate-500">({gp.exampleZh})</span>
                          </p>
                          <KoreanReadButton
                            text={gp.exampleKr}
                            speakKorean={speakKorean}
                            isKeyLoading={isKeyLoading}
                            isKeyPlaying={isKeyPlaying}
                            compact
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Cultural & Colloquial Note */}
              {parsedResult.culturalNuance && (
                <div className="pt-2 border-t border-slate-100 space-y-1">
                  <h3 className="text-xs font-semibold text-slate-700">首尔口语与语境贴士</h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {parsedResult.culturalNuance}
                  </p>
                </div>
              )}
            </>
          ) : unparsed ? (
            <div className="space-y-3 py-4">
              <h2 className="font-kr text-xl font-bold [overflow-wrap:anywhere]">{unparsed}</h2>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500">暂无解析</span>
                <button type="button" className="bg-blue-700 rounded-lg text-white text-sm px-4 py-3"
                  onClick={()=>void parseSentenceLive(unparsed)}>解析本句</button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-8">
              点击左侧视频中的任意一句韩语字幕，或在顶部贴入 YouTube 台词即可实时查看逐词原形、忆术家助记法与语法解析。
            </p>
          )}
        </aside>
      </div>
    </div>
  );
}
