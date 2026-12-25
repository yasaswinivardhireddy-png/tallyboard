import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, type Page, type Request, test } from '@playwright/test';

async function createDashboard(page: Page, name: string) {
  await page.goto('/explore');
  await page.getByRole('button', { name: 'Save to a dashboard' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Dashboard' }).selectOption({ label: 'New dashboard…' });
  await dialog.getByRole('textbox', { name: 'Dashboard name' }).fill(name);
  await dialog.getByRole('button', { name: 'Save chart' }).click();
  await page.getByRole('button', { name: 'Open the dashboard' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}

test('from a question to a saved chart that is still there after a reload', async ({ page, browserName }) => {
  await page.goto('/ask');
  await page.getByRole('textbox', { name: /Your question/ }).fill('top 5 stores by margin in Texas last quarter');
  await page.keyboard.press('Enter');
  const answer = page.getByRole('article');
  await expect(answer.getByText('Texas', { exact: true })).toBeVisible();
  await expect(answer.getByRole('listitem')).toHaveCount(5);

  await answer.getByRole('button', { name: 'Save to a dashboard' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: 'Dashboard' }).selectOption({ label: 'New dashboard…' });
  const name = `Texas ${browserName} ${Date.now()}`;
  await dialog.getByRole('textbox', { name: 'Dashboard name' }).fill(name);
  await dialog.getByRole('button', { name: 'Save chart' }).click();
  await page.getByRole('button', { name: 'Open the dashboard' }).click();
  await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('region', { name: 'top 5 stores by margin in Texas last quarter' }).getByRole('listitem')).toHaveCount(5);
});

test('"back" undoes a filter, and a copied address shows the same view', async ({ page, context }) => {
  await page.goto('/dashboards/overview');
  const sales = page.getByRole('figure', { name: 'Net sales', exact: true }).locator('p').first();
  await expect(sales).toHaveText(/\$/);
  const all = await sales.textContent();
  await page.getByRole('button', { name: /^Texas/ }).click();
  await expect(sales).not.toHaveText(all as string);
  const texas = await sales.textContent();

  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole('figure', { name: 'Net sales', exact: true }).locator('p').first()).toHaveText(texas as string);

  await page.goBack();
  await expect(sales).toHaveText(all as string);
});

test('two tabs can change the same dashboard without losing work', async ({ page, context, browserName }) => {
  const name = `Shared ${browserName} ${Date.now()}`;
  await createDashboard(page, name);
  const other = await context.newPage();
  await other.goto(page.url());
  await expect(other.getByRole('heading', { level: 1, name })).toBeVisible();

  const rename = async (tab: Page, button: string, field: string, value: string) => {
    if (button === 'Rename') await tab.getByRole('button', { name: 'Rename', exact: true }).click();
    else {
      await tab.getByRole('button', { name: /^Options for/ }).click();
      await tab.getByRole('menuitem', { name: 'Rename' }).click();
    }
    await tab.getByRole('textbox', { name: field, exact: field === 'Name' }).fill(value);
    const saved = tab.waitForResponse((r) => r.request().method() === 'PUT' && r.ok());
    await tab.getByRole('button', { name: 'Save name' }).click();
    await saved;
  };
  await rename(page, 'Rename', 'Description', 'From the first tab');
  await rename(other, 'chart', 'Name', 'From the second tab');
  await page.reload();
  await expect(page.getByText('From the first tab')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'From the second tab' })).toBeVisible();
});

test('a tab notices that the account was changed in another one', async ({ page, context }) => {
  await page.goto('/explore');
  await expect(page.getByRole('figure')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/');
  await other.getByRole('button', { name: /^Account: Maya Chen/ }).click();
  await other.getByRole('menuitemradio', { name: /Luis Ortega/ }).click();
  await expect(other.getByRole('button', { name: /^Account: Luis Ortega/ })).toBeVisible();

  // The next request of the first tab shows that its session is over, so it starts again as the new person.
  await page.getByRole('combobox', { name: 'Split by' }).selectOption({ label: 'State' });
  await expect(page.getByRole('button', { name: /^Account: Luis Ortega/ })).toBeVisible();
  await expect(page.getByRole('figure').getByRole('listitem')).toHaveCount(3);
});

test('a lost connection is explained and can be retried', async ({ page }) => {
  await page.goto('/explore');
  await expect(page.getByRole('figure')).toBeVisible();
  await page.route('**/api/query**', (route) => route.abort());
  await page.getByRole('checkbox', { name: 'Orders' }).click();
  await expect(page.getByRole('alert')).toContainText('The server could not be reached', { timeout: 15_000 });
  await page.unroute('**/api/query**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('figure')).toBeVisible();
});

test('a lost connection keeps the rows on screen, and asks for more only when told to', async ({ page }) => {
  await page.goto('/rows');
  const table = page.getByRole('region', { name: 'Sales rows' });
  await expect(table.locator('tbody tr[aria-rowindex]').first()).toBeVisible();
  let attempts = 0;
  await page.route('**/api/rows**', (route) => {
    attempts++;
    return route.abort();
  });
  const height = () => table.evaluate((element) => element.scrollHeight);
  const before = await height();
  await table.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(page.getByRole('alert')).toContainText('The server could not be reached', { timeout: 15_000 });
  await expect(table.locator('tbody tr[aria-rowindex]').first()).toBeVisible();
  const made = attempts;
  await page.waitForTimeout(1500);
  expect(attempts).toBe(made);

  await page.unroute('**/api/rows**');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(height).toBeGreaterThan(before);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('100,000 rows scroll while only a few are in the page', async ({ page }) => {
  await page.goto('/rows?range=last_90_days');
  await expect(page.getByText('162,000 rows')).toBeVisible();
  const table = page.getByRole('region', { name: 'Sales rows' });
  const rowCount = () => table.locator('tbody tr[aria-rowindex]').count();
  expect(await rowCount()).toBeLessThan(60);

  // Scrolls to the end again and again, and every page that arrives makes the list longer.
  for (let i = 0; i < 12; i++) {
    const before = await table.evaluate((element) => element.scrollHeight);
    await table.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect.poll(() => table.evaluate((element) => element.scrollHeight)).toBeGreaterThan(before);
  }
  await table.evaluate((element) => element.scrollTo(0, element.scrollHeight - 3000));
  await expect
    .poll(async () => Number(await table.locator('tbody tr[aria-rowindex]').first().getAttribute('aria-rowindex')))
    .toBeGreaterThan(2000);
  expect(await rowCount()).toBeLessThan(60);

  await page.getByRole('button', { name: 'Net sales' }).click();
  await expect(page.getByRole('columnheader', { name: 'Net sales' })).toHaveAttribute('aria-sort', 'descending');
  await expect.poll(async () => Number(await table.locator('tbody tr[aria-rowindex]').first().getAttribute('aria-rowindex'))).toBe(2);
  await expect(table.getByRole('table')).toHaveAttribute('aria-busy', 'false');
  const values = (await table.locator('tbody tr[aria-rowindex] td:nth-child(6)').allTextContents()).map((v) =>
    Number(v.replace(/[$,]/g, '')),
  );
  expect(values).toEqual(values.toSorted((a, b) => b - a));
});

test('the cache saves most of the requests of a normal visit', async ({ page, browserName }) => {
  test.skip(browserName === 'firefox' || browserName === 'webkit', 'The count is the same in every browser.');

  /** What an analyst does in a few minutes: look, filter, go back, compare two dashboards, explore. */
  async function visit(start: string): Promise<number> {
    let requests = 0;
    const waiting = new Set<Request>();
    const onRequest = (request: Request) => {
      if (!request.url().includes('/api/')) return;
      requests++;
      waiting.add(request);
    };
    const onEnd = (request: Request) => void waiting.delete(request);
    page.on('request', onRequest).on('requestfinished', onEnd).on('requestfailed', onEnd);
    /** Someone who looks at a page waits for its numbers. Leaving earlier would cancel requests and repeat them later. */
    const settle = () =>
      expect(async () => {
        expect(waiting.size).toBe(0);
        await page.waitForTimeout(400);
        expect(waiting.size).toBe(0);
      }).toPass();
    const chart = page.getByRole('figure').first();
    await page.goto(start);
    await page.getByRole('link', { name: /^Trading overview/ }).waitFor();
    await settle();
    const open = async (name: string, heading: string) => {
      await page
        .getByRole('link', { name: new RegExp(`^${name}`) })
        .first()
        .click();
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      await (name === 'Dashboards' ? page.getByRole('link', { name: /^Trading overview/ }) : chart).waitFor();
      await settle();
    };
    await open('Trading overview', 'Trading overview');
    const chip = page.getByRole('button', { name: 'Remove filter: State Texas' });
    await page.getByRole('button', { name: /^Texas/ }).click();
    await chip.waitFor();
    await settle();
    await page.getByRole('button', { name: /^Texas/ }).click();
    await chip.waitFor({ state: 'detached' });
    await settle();
    await open('Dashboards', 'Dashboards');
    await open('Online growth', 'Online growth');
    await open('Dashboards', 'Dashboards');
    await open('Trading overview', 'Trading overview');
    await open('Explore', 'Explore');
    await open('Dashboards', 'Dashboards');
    await open('Online growth', 'Online growth');
    page.off('request', onRequest).off('requestfinished', onEnd).off('requestfailed', onEnd);
    return requests;
  }

  const withCache = await visit('/');
  const without = await visit('/?cache=off');
  const saved = Math.round((1 - withCache / without) * 100);
  mkdirSync('reports', { recursive: true });
  writeFileSync('reports/requests.json', JSON.stringify({ withCache, without, saved }));
  console.log(`API requests: ${withCache} with the cache, ${without} without it (${saved}% fewer)`);
  expect(saved).toBeGreaterThan(40);
});

test('the live demo works without a server', async ({ page }) => {
  const base = 'http://127.0.0.1:8941/tallyboard';
  const calls: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/api/')) calls.push(request.url());
  });
  await page.goto(`${base}/dashboards/overview?state=Texas`);
  await expect(page.getByRole('heading', { level: 1, name: 'Trading overview' })).toBeVisible();
  await expect(page.getByRole('figure', { name: 'Net sales', exact: true })).toContainText('$', { timeout: 30_000 });
  await page.getByRole('link', { name: 'Ask', exact: true }).click();
  await page.getByRole('button', { name: 'Top 5 stores by revenue last quarter' }).click();
  await expect(page.getByRole('article').getByRole('listitem')).toHaveCount(5);
  expect(calls).toEqual([]);
});
