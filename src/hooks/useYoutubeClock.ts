import { useEffect, useRef, useState } from 'react';

interface Player {
  pauseVideo():void;
  playVideo():void;
  getPlayerState():number;
  getPlaybackRate():number;
  getCurrentTime(): number;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  destroy(): void;
}
interface YoutubeApi {
  Player: new (frame: HTMLIFrameElement, options: {
    events: {onReady: () => void; onError: () => void};
  }) => Player;
}
type YoutubeWindow = Window & { YT?: YoutubeApi; onYouTubeIframeAPIReady?: () => void };
let loading: Promise<YoutubeApi> | undefined;

function loadApi() {
  const host = window as YoutubeWindow;
  if (host.YT?.Player) return Promise.resolve(host.YT);
  if (loading) return loading;
  loading = new Promise<YoutubeApi>((resolve,reject) => {
    const script = document.createElement('script');
    const previous = host.onYouTubeIframeAPIReady;
    const fail = () => {
      loading = undefined;
      host.onYouTubeIframeAPIReady = previous;
      script.remove();
      reject(Error('YouTube API unavailable'));
    };
    const timeout = window.setTimeout(fail,15000);
    host.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      host.onYouTubeIframeAPIReady = previous;
      if (host.YT?.Player) resolve(host.YT);
      else fail();
      previous?.();
    };
    script.onerror = () => { clearTimeout(timeout); fail(); };
    script.src = 'https://www.youtube.com/iframe_api';
    document.head.append(script);
  });
  return loading;
}

export function useYoutubeClock(videoId:string | undefined, setTime:(seconds:number)=>void, startAt:number, clipEnd?:number) {
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<Player | null>(null);
  const pending = useRef<number | null>(null);
  const [playing,setPlaying]=useState(false);
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    setPlaying(false);
    const element = container.current;
    setFailed(false);
    if (!videoId || !element) return;
    let disposed = false;
    let instance: Player | undefined;
    let timer: number | undefined;
    const frame = document.createElement('iframe');
    frame.title = 'YouTube 视频';
    frame.src = 'https://www.youtube.com/embed/' + encodeURIComponent(videoId) +
      '?rel=0&enablejsapi=1&playsinline=1&origin=' + encodeURIComponent(location.origin) + '&start=' + Math.floor(startAt);
    frame.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
    frame.allowFullscreen = true;
    frame.className = 'w-full h-full border-0';
    element.replaceChildren(frame);
    const unavailable = () => { if (!disposed) setFailed(true); };
    const deadline = window.setTimeout(unavailable,20000);
    loadApi().then(api => {
      if (disposed) return;
      instance = new api.Player(frame,{events:{
        onError:unavailable,
        onReady() {
          if (disposed || !instance) return;
          clearTimeout(deadline);
          setFailed(false);
          player.current = instance;
          if (pending.current !== null) instance.seekTo(pending.current,true);
          else if(clipEnd!==undefined) instance.seekTo(startAt,true);
          pending.current = null;
          timer = window.setInterval(() => {
            setPlaying(instance?.getPlayerState()===1);
            const time = instance?.getCurrentTime();
            if (typeof time === 'number' && Number.isFinite(time)) setTime(time);
          },100);
        },
      }});
    }).catch(unavailable);
    return () => {
      disposed = true;
      clearTimeout(deadline);
      clearInterval(timer);
      pending.current = null;
      player.current = null;
      instance?.destroy();
      element.replaceChildren();
    };
  },[videoId,setTime,startAt,clipEnd]);
  function seek(time:number) {
    if (!videoId) return;
    if (player.current) player.current.seekTo(time,true);
    else pending.current = time;
  }
  return {container,seek,failed,playing,
    play:()=>player.current?.playVideo(), pause:()=>player.current?.pauseVideo(),
    rate:()=>player.current?.getPlaybackRate()||1};

}
