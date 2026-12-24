import type { Session, User } from '@tallyboard/core';
import { createDataset } from '@tallyboard/core/engine';
import { createService, memoryStore, USERS } from '@tallyboard/core/service';
import type { DemoRequest, DemoResponse } from '@/demo/transport';

/** The API of the live demo. It is the same service as on the server, with the rows made here and dashboards in memory. */

const service = createService({ dataset: createDataset(), dashboards: memoryStore() });
let user = USERS[0] as User;

const session = (): Session => ({ user, users: USERS.map(({ id, name, role }) => ({ id, name, role })), csrfToken: 'demo' });

self.addEventListener('message', async ({ data }: MessageEvent<DemoRequest>) => {
  const { id, request } = data;
  let response: DemoResponse;
  if (request.path === '/api/session') {
    if (request.method === 'POST') user = USERS.find((u) => u.id === (request.body as { userId: string }).userId) ?? user;
    response = { id, status: 200, body: session() };
  } else {
    const { status, body } = await service(user, request);
    response = { id, status, body };
  }
  self.postMessage(response);
});
