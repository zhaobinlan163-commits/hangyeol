import {THEME_KEY} from './utils/progressSync';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

try{document.documentElement.dataset.theme=localStorage.getItem(THEME_KEY)??'system';}
catch{document.documentElement.dataset.theme='system';}
const systemTheme=window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(){
  const theme=document.documentElement.dataset.theme;
  const dark=theme==='dark'||(theme==='system'&&systemTheme.matches);
  document.documentElement.classList.toggle('dark',dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#101724':'#1D4ED8');
}
applyTheme();
systemTheme.addEventListener('change',applyTheme);
window.addEventListener('hangyeol-theme',applyTheme);
createRoot(document.getElementById('root')!).render(<App />);

// PWA：注册 Service Worker，让站点可被 Edge/Chrome 安装成桌面应用
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      // 注册失败不影响正常使用
    });
  });
}
