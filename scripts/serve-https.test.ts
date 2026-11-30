import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http2 from 'node:http2';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createStaticServer, generateSelfSignedCert } from './serve-https';

type Reply = { status: number; headers: http2.IncomingHttpHeaders; body: Buffer; alpn: string };

function get(port: number, path: string, headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const client = http2.connect(`https://localhost:${port}`, { rejectUnauthorized: false });
    client.on('error', reject);
    const req = client.request({ ':path': path, ...headers });
    const chunks: Buffer[] = [];
    let responseHeaders: http2.IncomingHttpHeaders = {};
    req.on('response', (h) => (responseHeaders = h));
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('error', reject);
    req.on('end', () => {
      const alpn = client.alpnProtocol ?? '';
      client.close();
      resolve({
        status: Number(responseHeaders[':status']),
        headers: responseHeaders,
        body: Buffer.concat(chunks),
        alpn,
      });
    });
    req.end();
  });
}

describe('serve-https (Lighthouse CI server)', () => {
  const root = mkdtempSync(join(tmpdir(), 'serve-https-root-'));
  const certDir = mkdtempSync(join(tmpdir(), 'serve-https-cert-'));
  const html = `<!doctype html><title>Invented page</title>${'<p>invented text</p>'.repeat(50)}`;
  let server: ReturnType<typeof createStaticServer>;
  let port = 0;

  beforeAll(async () => {
    mkdirSync(join(root, 'pokoje'));
    writeFileSync(join(root, 'index.html'), html);
    writeFileSync(join(root, 'pokoje', 'index.html'), html);
    writeFileSync(join(root, 'photo.avif'), Buffer.from([1, 2, 3, 4]));
    writeFileSync(join(root, '404.html'), '<!doctype html><title>Not found</title>');
    const { key, cert } = generateSelfSignedCert(certDir);
    server = createStaticServer({ root, key: readFileSync(key), cert: readFileSync(cert) });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    port = (server.address() as AddressInfo).port;
  });

  afterAll(async () => {
    await new Promise((done) => server.close(done));
    rmSync(root, { recursive: true, force: true });
    rmSync(certDir, { recursive: true, force: true });
  });

  it('negotiates HTTP/2 over TLS', async () => {
    const reply = await get(port, '/');
    expect(reply.alpn).toBe('h2');
    expect(reply.status).toBe(200);
  });

  it('serves the index file of a directory with a trailing slash', async () => {
    const reply = await get(port, '/pokoje/');
    expect(reply.status).toBe(200);
    expect(reply.headers['content-type']).toContain('text/html');
  });

  it('redirects a directory without a trailing slash', async () => {
    const reply = await get(port, '/pokoje');
    expect(reply.status).toBe(301);
    expect(reply.headers.location).toBe('/pokoje/');
  });

  it('compresses text with gzip when the client accepts it', async () => {
    const reply = await get(port, '/', { 'accept-encoding': 'gzip, deflate, br' });
    expect(reply.headers['content-encoding']).toBe('gzip');
    expect(reply.headers.vary).toContain('Accept-Encoding');
    expect(gunzipSync(reply.body).toString()).toBe(html);
    expect(reply.body.length).toBeLessThan(html.length);
  });

  it('sends plain text when the client does not accept gzip', async () => {
    const reply = await get(port, '/');
    expect(reply.headers['content-encoding']).toBeUndefined();
    expect(reply.body.toString()).toBe(html);
  });

  it('does not compress binary images', async () => {
    const reply = await get(port, '/photo.avif', { 'accept-encoding': 'gzip' });
    expect(reply.headers['content-encoding']).toBeUndefined();
    expect(reply.headers['content-type']).toBe('image/avif');
    expect([...reply.body]).toEqual([1, 2, 3, 4]);
  });

  it('answers 404 with the 404 page', async () => {
    const reply = await get(port, '/missing/');
    expect(reply.status).toBe(404);
    expect(reply.body.toString()).toContain('Not found');
  });

  it('does not leave the root directory', async () => {
    const reply = await get(port, '/%2e%2e/%2e%2e/etc/passwd');
    expect(reply.status).toBe(404);
  });
});
