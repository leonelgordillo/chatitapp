import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './helpers';

let app: FastifyInstance;

beforeAll(async () => {
  // A stand-in for apps/web/dist.
  const webDistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'chatit-test-web-'));
  fs.mkdirSync(path.join(webDistDir, 'assets'));
  fs.writeFileSync(path.join(webDistDir, 'index.html'), '<!doctype html><title>Chat It</title>');
  fs.writeFileSync(path.join(webDistDir, 'assets', 'index-abc123.js'), 'console.log("app")');
  fs.writeFileSync(path.join(webDistDir, 'favicon.png'), 'png');
  app = await createTestApp({ webDistDir });
});
afterAll(async () => {
  await app.close();
});

describe('serving the web app', () => {
  it('serves the app shell at / and for client-side routes, revalidated on every load', async () => {
    for (const url of ['/', '/rooms', '/r/abcdefghij', '/u/someone']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(200);
      expect(res.headers['content-type'], url).toContain('text/html');
      expect(res.headers['cache-control'], url).toBe('no-cache');
      expect(res.body).toContain('<title>Chat It</title>');
    }
  });

  it('caches fingerprinted assets for good, and other files only with revalidation', async () => {
    const asset = await app.inject({ method: 'GET', url: '/assets/index-abc123.js' });
    expect(asset.statusCode).toBe(200);
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');

    const icon = await app.inject({ method: 'GET', url: '/favicon.png' });
    expect(icon.statusCode).toBe(200);
    expect(icon.headers['cache-control']).toBe('no-cache');
  });

  it('still answers unknown API and upload paths with JSON 404s', async () => {
    for (const url of ['/api/nope', '/uploads/nope.png']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode, url).toBe(404);
      expect(res.json(), url).toEqual({ error: 'Not found' });
    }
  });

  it('sends the security headers with the app shell', async () => {
    const res = await app.inject({ method: 'GET', url: '/' });
    expect(res.headers['content-security-policy']).toContain("frame-src https://www.youtube-nocookie.com");
    expect(res.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
