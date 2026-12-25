import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createDataset } from '@tallyboard/core/engine';
import { createService } from '@tallyboard/core/service';
import { modelFromEnvironment } from './chat-model.ts';
import { createHttpServer } from './http.ts';
import { sqliteStore } from './sqlite-store.ts';

const {
  PORT = '8787',
  HOST = '127.0.0.1',
  DATABASE = 'tallyboard.db',
  SECURE,
  BEHIND_PROXY,
  REQUESTS_PER_MINUTE,
  SESSIONS_PER_MINUTE,
} = process.env;
const webRoot = process.env.WEB_ROOT ?? fileURLToPath(new URL('../../web/dist', import.meta.url));

const started = performance.now();
const dataset = createDataset();
const store = sqliteStore(DATABASE);
const complete = modelFromEnvironment(process.env);
const server = await createHttpServer({
  service: createService({ dataset, dashboards: store, complete }),
  webRoot: existsSync(webRoot) ? webRoot : undefined,
  secure: SECURE === '1',
  isBehindProxy: BEHIND_PROXY === '1',
  ...(REQUESTS_PER_MINUTE && { requestsPerMinute: Number(REQUESTS_PER_MINUTE) }),
  ...(SESSIONS_PER_MINUTE && { sessionsPerMinute: Number(SESSIONS_PER_MINUTE) }),
});

server.listen(Number(PORT), HOST, () => {
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`Tallyboard is ready at http://${HOST}:${PORT} (${dataset.rows.toLocaleString('en-US')} rows, ${seconds} s)`);
  console.log(
    complete
      ? `Questions are read by ${process.env.ASK_MODEL}.`
      : 'Questions are read by rules. Set ASK_BASE_URL and ASK_MODEL to use a language model.',
  );
  if (!existsSync(webRoot)) console.log('The web app is not built. Run "npm run build", or "npm run dev" while developing.');
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    server.close(() => {
      store.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
