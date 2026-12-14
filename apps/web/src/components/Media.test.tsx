import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { message } from '../test/fixtures';
import { linkify, MessageBody, YouTubeEmbed } from './Media';

describe('linkify', () => {
  it('keeps markup as text and links only http(s) URLs', () => {
    const { container } = render(
      <p>{linkify('hi <script>alert(1)</script> see https://example.com/a?b=1. or javascript:alert(2)')}</p>,
    );
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');

    const links = container.querySelectorAll('a');
    expect(links).toHaveLength(1);
    // Trailing punctuation isn't part of the link.
    expect(links[0]?.getAttribute('href')).toBe('https://example.com/a?b=1');
    expect(links[0]?.getAttribute('rel')).toContain('noopener');
    expect(links[0]?.getAttribute('target')).toBe('_blank');
  });
});

describe('YouTubeEmbed', () => {
  it('shows a thumbnail until played, then a privacy-enhanced player', () => {
    // Rendered outside the document so happy-dom doesn't try (and log its refusal) to load YouTube.
    const container = document.createElement('div');
    render(<YouTubeEmbed videoId="dQw4w9WgXcQ" />, { container });
    expect(container.querySelector('iframe')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');

    fireEvent.click(within(container).getByRole('button', { name: 'Play YouTube video' }));
    const iframe = container.querySelector('iframe');
    expect(iframe?.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0');
    // YouTube refuses embeds that send no referrer.
    expect(iframe?.getAttribute('referrerpolicy')).toBe('strict-origin-when-cross-origin');
  });
});

describe('MessageBody', () => {
  it('renders images, videos and YouTube messages', () => {
    const { container, rerender } = render(
      <MessageBody message={message({ kind: 'image', body: '', attachment: { url: '/uploads/a.png', mime: 'image/png' } })} />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/uploads/a.png');

    rerender(<MessageBody message={message({ kind: 'video', body: 'clip', attachment: { url: '/uploads/b.webm', mime: 'video/webm' } })} />);
    const video = container.querySelector('video');
    expect(video?.getAttribute('src')).toBe('/uploads/b.webm');
    expect(video?.getAttribute('preload')).toBe('metadata');
    expect(container.textContent).toContain('clip');

    rerender(<MessageBody message={message({ kind: 'youtube', body: '', youtubeId: 'dQw4w9WgXcQ' })} />);
    expect(screen.getByRole('button', { name: 'Play YouTube video' })).toBeTruthy();
  });
});
