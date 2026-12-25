import { expect, test } from '@playwright/test';

type Violation = { directive: string; blocked: string };

test('the whole app runs without breaking its own security policy', async ({ page }) => {
  await page.addInitScript(() => {
    const found: Violation[] = [];
    Object.assign(window, { policyViolations: found });
    document.addEventListener('securitypolicyviolation', (event) =>
      found.push({ directive: event.violatedDirective, blocked: event.blockedURI }),
    );
  });
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });

  await page.goto('/dashboards/online');
  await expect(page.locator('.recharts-surface').first()).toBeVisible();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Texas' }).click();
  await page.keyboard.press('Escape');
  for (const name of ['Explore', 'Ask', 'Rows', 'Speed']) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  const violations = await page.evaluate(() => (window as unknown as { policyViolations: Violation[] }).policyViolations);
  expect(violations).toEqual([]);
  expect(problems).toEqual([]);
});

test('an injected script does not run', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboards' })).toBeVisible();
  const ran = await page.evaluate(async () => {
    const attacks = [
      () => {
        const script = document.createElement('script');
        script.textContent = 'window.attacked = true';
        document.body.append(script);
      },
      () => {
        const image = document.createElement('img');
        image.setAttribute('onerror', 'window.attacked = true');
        image.src = 'data:broken';
        document.body.append(image);
      },
      () => {
        document.body.insertAdjacentHTML('beforeend', '<img src="data:broken" onerror="window.attacked = true">');
      },
    ];
    for (const attack of attacks) {
      try {
        attack();
      } catch {
        // Browsers with Trusted Types refuse the assignment itself. The others refuse to run the result.
      }
    }
    await new Promise((done) => setTimeout(done, 300));
    return 'attacked' in window;
  });
  expect(ran).toBe(false);
});

test('a dashboard name with markup stays text', async ({ page }) => {
  const name = `<img src=x onerror=alert(1)> ${Date.now()}`;
  page.on('dialog', () => {
    throw new Error('The markup was run.');
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'New dashboard' }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill(name);
  await page.getByRole('button', { name: 'Create dashboard' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  await expect(page.locator('main img')).toHaveCount(0);
});

test('scripts can read neither the session cookie nor find the token in storage', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboards' })).toBeVisible();
  const [cookie] = await context.cookies();
  expect(cookie).toMatchObject({ name: 'tallyboard', httpOnly: true, sameSite: 'Lax' });
  const readable = await page.evaluate(() => ({ cookie: document.cookie, stored: JSON.stringify({ ...localStorage, ...sessionStorage }) }));
  expect(readable.cookie).toBe('');
  expect(readable.stored).toBe('{}');
});

test('another site can not change anything, even with the cookie', async ({ page, context }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboards' })).toBeVisible();
  // These requests have the cookie of the page, but not the token that only its own scripts know.
  expect((await context.request.delete('/api/dashboards/returns')).status()).toBe(403);
  expect((await context.request.get('/api/dashboards')).status()).toBe(403);
  await page.reload();
  await expect(page.getByRole('link', { name: /^Returns watch/ })).toBeVisible();
});
