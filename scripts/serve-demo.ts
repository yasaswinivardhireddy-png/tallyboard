import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';

/** Serves the demo build the way GitHub Pages does: plain files under /tallyboard/, and 404.html for anything else. */
const ROOT = 'apps/web/dist-demo';
const BASE = '/tallyboard/';
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

createServer((request, response) => {
  const path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  const target = path.startsWith(BASE) ? join(ROOT, normalize(path.slice(BASE.length))) : '';
  const file = extname(target) === '' ? join(target, 'index.html') : target;
  const isFound = target !== '' && existsSync(file);
  response.statusCode = isFound ? 200 : 404;
  response.setHeader('content-type', isFound ? (TYPES[extname(file)] ?? 'application/octet-stream') : 'text/html; charset=utf-8');
  response.end(readFileSync(isFound ? file : join(ROOT, '404.html')));
}).listen(Number(process.env.PORT ?? 8941), '127.0.0.1', () => console.log('The demo is ready.'));
