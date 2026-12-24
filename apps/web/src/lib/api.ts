import { createApi, type Session, type Transport } from '@tallyboard/core';

/** The demo loads the whole API into a Web Worker. In the real app this import is removed from the build. */
const send: Transport = import.meta.env.VITE_DEMO
  ? async (path, init) => (await import('@/demo/transport')).send(path, init)
  : (path, init) => fetch(path, init);

export const api = createApi(send);

/** The server writes the session into the page, which saves one request before anything can load. */
export function takeSessionFromPage(): Session | undefined {
  const text = document.getElementById('session')?.textContent;
  if (!text) return undefined;
  return api.adoptSession(JSON.parse(text) as Session);
}
