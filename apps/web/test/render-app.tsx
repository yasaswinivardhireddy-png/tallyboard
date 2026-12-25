import { createApi, type Session, type Transport, type User } from '@tallyboard/core';
import { createDataset } from '@tallyboard/core/engine';
import { ApiProvider, createQueryClient } from '@tallyboard/core/react';
import { createService, memoryStore, USERS } from '@tallyboard/core/service';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { App } from '@/app';
import { Toaster } from '@/components/toaster';

/** Three months of data are enough for these tests and quick to make. */
const dataset = createDataset('2026-09-01', '2026-11-30');

function Address({ onChange }: { onChange: (address: string) => void }) {
  const { pathname, search } = useLocation();
  onChange(decodeURIComponent(pathname + search));
  return null;
}

/**
 * Renders the whole app on a page. Behind it is the real service, not a mock, so these tests also fail when the
 * front end and the API stop agreeing. `fail` makes chosen requests go wrong.
 */
export function renderApp(path: string, { fail }: { fail?: (method: string, path: string) => boolean | Promise<boolean> } = {}) {
  const service = createService({ dataset, dashboards: memoryStore() });
  let user = USERS[0] as User;
  const requests: string[] = [];
  const transport: Transport = async (target, init) => {
    const url = new URL(target, 'http://test');
    requests.push(`${init.method} ${url.pathname}`);
    if (await fail?.(init.method, url.pathname))
      return Response.json({ error: { code: 'internal', message: 'The disk is full.' } }, { status: 500 });
    if (url.pathname === '/api/session') {
      if (init.method === 'POST') user = USERS.find((u) => u.id === JSON.parse(init.body ?? '{}').userId) ?? user;
      return Response.json({ user, users: USERS.map(({ id, name, role }) => ({ id, name, role })), csrfToken: 'test' } satisfies Session);
    }
    const result = await service(user, {
      method: init.method,
      path: url.pathname,
      search: url.search,
      body: init.body && JSON.parse(init.body),
      ifMatch: init.headers['if-match'],
    });
    return result.status === 204 ? new Response(null, { status: 204 }) : Response.json(result.body, { status: result.status });
  };

  let address = path;
  const view = render(
    <QueryClientProvider client={createQueryClient({ retry: false })}>
      <ApiProvider api={createApi(transport)}>
        <MemoryRouter initialEntries={[path]}>
          <Toaster>
            <App />
          </Toaster>
          <Address
            onChange={(next) => {
              address = next;
            }}
          />
        </MemoryRouter>
      </ApiProvider>
    </QueryClientProvider>,
  );
  return { ...view, user: userEvent.setup(), requests, address: () => address };
}
