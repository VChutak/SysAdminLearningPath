// YouTube URL helpers shared by the renderer, the API and the browser.

const HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)$/i;
const ID = /^[\w-]{11}$/;

/** "90", "90s", "1m30s", "1h2m3s" -> seconds */
function toSeconds(t) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  const m = String(t).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : 0;
}

/** Returns { id, start, list } for a YouTube video URL, otherwise null. */
export function parseYouTube(input) {
  let u;
  try {
    u = new URL(String(input).trim());
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || !HOSTS.test(u.hostname)) return null;
  let id = null;
  if (/youtu\.be$/i.test(u.hostname)) id = u.pathname.split('/')[1];
  else if (u.pathname === '/watch') id = u.searchParams.get('v');
  else {
    const m = u.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/);
    if (m) id = m[1];
  }
  if (!id || !ID.test(id)) return null;
  const start = toSeconds(u.searchParams.get('t') || u.searchParams.get('start'));
  const list = u.searchParams.get('list');
  return { id, start, list: list && /^[\w-]+$/.test(list) ? list : null };
}

export function watchUrl({ id, start }) {
  return `https://www.youtube.com/watch?v=${id}${start ? `&t=${start}s` : ''}`;
}

export function embedUrl({ id, start, list }, autoplay = true) {
  const q = new URLSearchParams();
  if (autoplay) q.set('autoplay', '1');
  if (start) q.set('start', String(start));
  if (list) q.set('list', list);
  q.set('rel', '0');
  return `https://www.youtube-nocookie.com/embed/${id}?${q}`;
}

/** hast for a lightweight embed: thumbnail + play button, swapped for the player on click. */
export function youtubeHast(yt, caption) {
  const kids = [
    {
      type: 'element',
      tagName: 'a',
      properties: { className: ['yt-link'], href: watchUrl(yt), target: '_blank', rel: 'noopener', 'aria-label': `Play video${caption ? `: ${caption}` : ''}` },
      children: [
        { type: 'element', tagName: 'img', properties: { src: `https://i.ytimg.com/vi/${yt.id}/hqdefault.jpg`, alt: caption || 'YouTube video', loading: 'lazy', decoding: 'async' }, children: [] },
        { type: 'element', tagName: 'span', properties: { className: ['yt-play'], 'aria-hidden': 'true' }, children: [] },
      ],
    },
  ];
  if (caption) kids.push({ type: 'element', tagName: 'figcaption', properties: {}, children: [{ type: 'text', value: caption }] });
  return kids;
}
