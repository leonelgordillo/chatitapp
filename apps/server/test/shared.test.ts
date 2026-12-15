import { createRoomSchema, extractYouTubeId, sendMessageSchema } from '@chatit/shared';
import { describe, expect, it } from 'vitest';
import { Presence } from '../src/realtime/presence';
import { generateRoomId } from '../src/services/rooms';

describe('extractYouTubeId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/watch?v=dQw4w9WgXcQ&t=10s', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('accepts %s', (input, id) => {
    expect(extractYouTubeId(input)).toBe(id);
  });

  it.each([
    'javascript:alert(1)',
    'https://evil.example/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/embed/../../redirect',
    'not a url',
  ])('rejects %s', (input) => {
    expect(extractYouTubeId(input)).toBeNull();
  });
});

describe('schemas', () => {
  it('requires a valid link for YouTube rooms', () => {
    expect(createRoomSchema.safeParse({ topic: 'x', kind: 'youtube' }).success).toBe(false);
    expect(
      createRoomSchema.safeParse({ topic: 'x', kind: 'youtube', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' }).success,
    ).toBe(true);
  });

  it('strips unknown message fields', () => {
    const parsed = sendMessageSchema.parse({ kind: 'text', roomId: 'AbCdEfGhIj', body: ' hi ', user: 'admin' });
    expect(parsed).toEqual({ kind: 'text', roomId: 'AbCdEfGhIj', body: 'hi' });
  });
});

describe('generateRoomId', () => {
  it('makes 10-character base62 IDs without collisions in practice', () => {
    const ids = new Set(Array.from({ length: 5000 }, () => generateRoomId()));
    expect(ids.size).toBe(5000);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9]{10}$/);
  });
});

describe('Presence', () => {
  const alice = { id: 'a', username: 'alice', avatarUrl: null, isBot: false };

  it('tracks connections per user', () => {
    const presence = new Presence();
    expect(presence.connect('a', 's1')).toBe(true);
    expect(presence.connect('a', 's2')).toBe(false);
    expect(presence.disconnect('a', 's1')).toBe(false);
    expect(presence.isOnline('a')).toBe(true);
    expect(presence.disconnect('a', 's2')).toBe(true);
    expect(presence.isOnline('a')).toBe(false);
  });

  it('tracks room membership per socket', () => {
    const presence = new Presence();
    expect(presence.joinRoom('r', alice, 's1')).toBe(true);
    expect(presence.joinRoom('r', alice, 's2')).toBe(false);
    expect(presence.roomCount('r')).toBe(1);
    expect(presence.leaveRoom('r', 'a', 's1')).toBeNull();
    expect(presence.leaveRoom('r', 'a', 's2')).toEqual(alice);
    expect(presence.roomCount('r')).toBe(0);
  });
});
