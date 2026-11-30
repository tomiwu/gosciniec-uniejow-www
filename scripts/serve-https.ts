// Static file server for the Lighthouse CI job (issue #90).
// It serves `out/` over HTTPS with HTTP/2 and gzip, like the preview and the production host.
// The lhci static server uses HTTP/1.1. That adds render delay to the LCP.
// Usage: tsx scripts/serve-https.ts [root=out] [port=4443]
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import http2 from 'node:http2';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.avif': 'image/avif',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};

const GZIP_EXTENSIONS = new Set([
  '.html',
  '.css',
  '.js',
  '.json',
  '.xml',
  '.txt',
  '.svg',
  '.webmanifest',
]);

/** Make a self-signed certificate for localhost with the openssl command. */
export function generateSelfSignedCert(dir: string): { key: string; cert: string } {
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync(
    'openssl',
    [
      ...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
      ...['-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost'],
      ...['-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1'],
    ],
    { stdio: 'ignore' },
  );
  return { key, cert };
}

type Cached = { plain: Buffer; gzip: Buffer | null; type: string };

export function createStaticServer(options: { root: string; key: Buffer; cert: Buffer }) {
  const root = resolve(options.root);
  const cache = new Map<string, Cached>();

  function load(file: string): Cached {
    const hit = cache.get(file);
    if (hit) return hit;
    const ext = extname(file).toLowerCase();
    const plain = readFileSync(file);
    const entry: Cached = {
      plain,
      // Compress one time. The CPU cost must not show in the measured page load.
      gzip: GZIP_EXTENSIONS.has(ext) ? gzipSync(plain, { level: 9 }) : null,
      type: TYPES[ext] ?? 'application/octet-stream',
    };
    cache.set(file, entry);
    return entry;
  }

  /** Map a URL path to a file inside root. Returns null for a missing file or a path outside root. */
  function locate(pathname: string): { file: string | null; redirect?: string } {
    let decoded: string;
    try {
      decoded = decodeURIComponent(pathname);
    } catch {
      return { file: null };
    }
    const target = normalize(join(root, decoded));
    if (target !== root && !target.startsWith(root + sep)) return { file: null };
    if (!existsSync(target)) return { file: null };
    if (statSync(target).isDirectory()) {
      if (!pathname.endsWith('/')) return { file: null, redirect: `${pathname}/` };
      const index = join(target, 'index.html');
      return { file: existsSync(index) ? index : null };
    }
    return { file: target };
  }

  const server = http2.createSecureServer({ key: options.key, cert: options.cert });

  server.on('request', (req, res) => {
    const pathname = (req.url ?? '/').split('?')[0] ?? '/';
    const found = locate(pathname);
    if (found.redirect) {
      res.writeHead(301, { location: found.redirect });
      res.end();
      return;
    }
    const notFound = found.file === null;
    const notFoundPage = join(root, '404.html');
    const file = found.file ?? (existsSync(notFoundPage) ? notFoundPage : null);
    if (file === null) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const entry = load(file);
    const accept = String(req.headers['accept-encoding'] ?? '');
    const useGzip = entry.gzip !== null && /\bgzip\b/.test(accept);
    const body = useGzip && entry.gzip ? entry.gzip : entry.plain;
    res.writeHead(notFound ? 404 : 200, {
      'content-type': entry.type,
      'content-length': body.length,
      ...(entry.gzip ? { vary: 'Accept-Encoding' } : {}),
      ...(useGzip ? { 'content-encoding': 'gzip' } : {}),
    });
    if (req.method === 'HEAD') res.end();
    else res.end(body);
  });

  return server;
}

function main() {
  const root = process.argv[2] ?? 'out';
  const port = Number(process.argv[3] ?? 4443);
  if (!existsSync(root)) {
    process.stderr.write(`Directory not found: ${root}. Run "npm run build" first.\n`);
    process.exit(1);
  }
  const { key, cert } = generateSelfSignedCert(mkdtempSync(join(tmpdir(), 'serve-https-')));
  const server = createStaticServer({ root, key: readFileSync(key), cert: readFileSync(cert) });
  server.listen(port, '127.0.0.1', () => {
    process.stdout.write(`Listening on https://localhost:${port}/ (h2, gzip) for ${root}\n`);
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
