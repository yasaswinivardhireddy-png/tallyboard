import { createApi, type Session, type User } from '@tallyboard/core';
import { createDataset } from '@tallyboard/core/engine';
import { createService, memoryStore, USERS } from '@tallyboard/core/service';

/** The screens are tested against the real API service. Only the network between them is left out. */
const dataset = createDataset('2026-09-01', '2026-11-30');
let user: User;
let service: ReturnType<typeof createService>;

export function resetApi(): void {
  user = USERS[0] as User;
  service = createService({ dataset, dashboards: memoryStore() });
}
resetApi();

export const currentUser = () => user;

const reply = (value: unknown, status = 200) => ({ ok: status < 400, status, json: async () => value }) as Response;

export const api = createApi(async (path, init) => {
  const url = new URL(path, 'http://test');
  const body = init.body ? JSON.parse(init.body) : undefined;
  if (url.pathname === '/api/session') {
    if (init.method === 'POST') user = USERS.find((u) => u.id === body.userId) ?? user;
    return reply({ user, users: USERS.map(({ id, name, role }) => ({ id, name, role })), csrfToken: 'test' } satisfies Session);
  }
  const result = await service(user, { method: init.method, path: url.pathname, search: url.search, body });
  return reply(result.body, result.status);
});
