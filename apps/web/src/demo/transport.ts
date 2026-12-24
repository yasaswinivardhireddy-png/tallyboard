import type { ServiceRequest, Transport } from '@tallyboard/core';

export type DemoRequest = { id: number; request: ServiceRequest };
export type DemoResponse = { id: number; status: number; body: unknown };

const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
const waiting = new Map<number, (response: DemoResponse) => void>();
let nextId = 1;

worker.addEventListener('message', ({ data }: MessageEvent<DemoResponse>) => {
  waiting.get(data.id)?.(data);
  waiting.delete(data.id);
});

/** Looks like `fetch` to the API client, but the answer comes from the worker. */
export const send: Transport = (path, init) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    const url = new URL(path, 'http://demo');
    init.signal?.addEventListener('abort', () => {
      waiting.delete(id);
      reject(new DOMException('The request was cancelled.', 'AbortError'));
    });
    waiting.set(id, ({ status, body }) => resolve(status === 204 ? new Response(null, { status }) : Response.json(body, { status })));
    const request: ServiceRequest = {
      method: init.method,
      path: url.pathname,
      search: url.search,
      body: init.body && JSON.parse(init.body),
      ifMatch: init.headers['if-match'],
    };
    worker.postMessage({ id, request } satisfies DemoRequest);
  });
