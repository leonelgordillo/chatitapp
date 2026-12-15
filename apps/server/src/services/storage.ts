import fs from 'node:fs/promises';
import path from 'node:path';
import { AwsClient } from 'aws4fetch';

/**
 * Where uploaded files live. Keys are flat file names (a random UUID plus an
 * extension, or era-<decade>-<photo>.jpg), and every URL the app hands out is
 * /uploads/<key>, whichever store is in use.
 */
export interface Storage {
  /** Saves a file. Keys are never reused, so this doesn't need to replace one. */
  put(key: string, body: Buffer, mime: string): Promise<void>;
  /** Deletes a file; a missing file is fine. */
  remove(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
  /**
   * Where browsers load files from: null when this server serves /uploads/
   * itself, otherwise the public base URL /uploads/<key> redirects to.
   */
  readonly publicBaseUrl: string | null;
}

/** Files in a local folder, served by this server. Needs a persistent disk in production. */
export function diskStorage(dir: string): Storage {
  return {
    publicBaseUrl: null,
    async put(key, body) {
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, key), body, { flag: 'wx' });
    },
    async remove(key) {
      await fs.rm(path.join(dir, key), { force: true });
    },
    async exists(key) {
      return fs.access(path.join(dir, key)).then(
        () => true,
        () => false,
      );
    },
  };
}

export interface S3Options {
  /** The S3 API endpoint, e.g. https://<account id>.r2.cloudflarestorage.com for Cloudflare R2. */
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** "auto" for R2. */
  region: string;
  /** Public URL of the bucket (an R2 custom domain or r2.dev URL); files are read from here. */
  publicUrl: string;
  /** Tests pass a fake. */
  fetch?: (request: Request) => Promise<Response>;
}

const RETRIES = 2;

/**
 * An S3-compatible bucket (Cloudflare R2, AWS S3, Backblaze B2...). Writes go
 * through the S3 API; browsers read files straight from the bucket's public
 * URL, so media traffic doesn't pass through this server.
 */
export function s3Storage(options: S3Options): Storage {
  const client = new AwsClient({
    accessKeyId: options.accessKeyId,
    secretAccessKey: options.secretAccessKey,
    service: 's3',
    region: options.region,
  });
  const send = options.fetch ?? ((request: Request) => fetch(request));
  const endpoint = options.endpoint.replace(/\/+$/, '');
  const objectUrl = (key: string) => `${endpoint}/${encodeURIComponent(options.bucket)}/${encodeURIComponent(key)}`;

  /** Signs and sends a request, retrying network errors and 5xx responses. */
  async function request(method: string, key: string, init: { body?: Buffer; headers?: Record<string, string> } = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        const signed = await client.sign(objectUrl(key), { method, headers: init.headers, body: init.body });
        const response = await send(signed);
        if (response.status < 500 || attempt >= RETRIES) return response;
        await response.body?.cancel();
      } catch (error) {
        if (attempt >= RETRIES) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** attempt));
    }
  }

  async function fail(action: string, key: string, response: Response): Promise<never> {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new Error(`Storage ${action} ${key} failed: ${response.status} ${detail}`.trim());
  }

  return {
    publicBaseUrl: options.publicUrl.replace(/\/+$/, ''),
    async put(key, body, mime) {
      const response = await request('PUT', key, {
        body,
        headers: {
          'content-type': mime,
          // Keys are never reused, so browsers and CDNs can keep files for good.
          'cache-control': 'public, max-age=31536000, immutable',
        },
      });
      if (!response.ok) await fail('PUT', key, response);
      await response.body?.cancel();
    },
    async remove(key) {
      const response = await request('DELETE', key);
      if (!response.ok && response.status !== 404) await fail('DELETE', key, response);
      await response.body?.cancel();
    },
    async exists(key) {
      const response = await request('HEAD', key);
      await response.body?.cancel();
      if (response.status === 404) return false;
      if (!response.ok) await fail('HEAD', key, response);
      return true;
    },
  };
}
