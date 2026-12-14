const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

const YOUTUBE_HOSTS = new Set(['youtube.com', 'youtube-nocookie.com']);

/**
 * Extracts an 11-character YouTube video ID from a URL, or returns null.
 *
 * Only the ID is ever stored or sent to clients; embed URLs are rebuilt from it
 * with {@link youtubeEmbedUrl}. The 2019 version stored whatever URL the client
 * sent and rendered it in an iframe with Angular's sanitizer bypassed, which
 * allowed `javascript:` URLs (stored XSS).
 */
export function extractYouTubeId(input: string): string | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id: string | null = null;

  if (host === 'youtu.be') {
    id = url.pathname.split('/')[1] ?? null;
  } else if (YOUTUBE_HOSTS.has(host)) {
    if (url.pathname === '/watch') {
      id = url.searchParams.get('v');
    } else {
      const match = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/]+)/);
      id = match?.[1] ?? null;
    }
  }

  return id && VIDEO_ID.test(id) ? id : null;
}

export function isYouTubeId(value: string): boolean {
  return VIDEO_ID.test(value);
}

export const youtubeEmbedUrl = (id: string) =>
  `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;

export const youtubeThumbnailUrl = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
