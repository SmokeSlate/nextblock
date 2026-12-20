export function webUrl(raw, origin) {
  if (typeof raw !== 'string' || !raw.trim() || raw.length>2048 || raw.startsWith('#')) return null;
  try {
    const url = new URL(raw,origin);
    if (['http:','https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  return null;
}

export function attachments(rows, body='', origin) {
  const links = new Map();
  function add(raw,title,kind) {
    const url = webUrl(raw,origin);
    if (!url || links.has(url) || links.size>=50) return;
    const label = String(title||'').trim().slice(0,250);
    links.set(url,{url,title:label||new URL(url).hostname,kind:['Drive','Video','Form','File','Link'].includes(kind)?kind:'Link'});
  }
  for (const row of Array.isArray(rows)?rows:[]) add(row?.url,row?.title,row?.kind);
  for (const [raw] of (body||'').matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    let url=raw.replace(/[.,;:!?]+$/,'');
    while (url.endsWith(')') && url.split(')').length>url.split('(').length) url=url.slice(0,-1);
    add(url);
  }
  return [...links.values()];
}
