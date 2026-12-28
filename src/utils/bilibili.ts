export function parseBili(input:string) {
  const raw=input.trim();
  const direct=/^BV[a-zA-Z0-9]{10}$/.test(raw);
  const link=raw.match(/https?:\/\/[^\s，。】]+/i)?.[0] ?? raw;
  try {
    const url=new URL(direct ? 'https://www.bilibili.com/video/'+raw :
      /^https?:\/\//i.test(link) ? link : 'https://'+link);
    if(url.username || url.password || url.port) return;
    if(url.hostname==='b23.tv'){
      const code=url.pathname.match(/^\/([a-zA-Z0-9]{3,32})\/?$/)?.[1];
      return code ? {short:code} as const : undefined;
    }
    if(!['www.bilibili.com','m.bilibili.com','bilibili.com'].includes(url.hostname)) return;
    const bv=url.pathname.match(/^\/video\/(BV[a-zA-Z0-9]{10})\/?$/)?.[1];
    const page=url.searchParams.get('p') || '1';
    if(bv && /^[1-9]\d{0,3}$/.test(page)) return {bv,page,id:bv+'-'+page} as const;
  } catch { return; }
}

export function biliLink(id:string) {
  const match=/^(BV[a-zA-Z0-9]{10})-([1-9]\d{0,3})$/.exec(id);
  if(!match) return;
  return {
    url:'https://www.bilibili.com/video/'+match[1]+'?p='+match[2],
    embed:'https://player.bilibili.com/player.html?bvid='+match[1]+'&p='+match[2]+'&autoplay=0&danmaku=0',
  };
}
