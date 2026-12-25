import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

/** Every rule that axe has for WCAG 2.0, 2.1 and 2.2, levels A and AA. */
const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const PAGES = [
  { name: 'dashboards', path: '/', ready: 'Trading overview' },
  { name: 'a dashboard', path: '/dashboards/overview', ready: 'When each department sells' },
  {
    name: 'a filtered dashboard',
    path: '/dashboards/online?state=Texas&state=Ohio&range=2026-08-01..2026-08-31',
    ready: 'Net sales by channel',
  },
  { name: 'explore', path: '/explore', ready: 'Net sales by department' },
  { name: 'ask', path: '/ask', ready: 'Ask a question' },
  { name: 'rows', path: '/rows', ready: 'Rows' },
  { name: 'speed', path: '/speed', ready: 'Speed' },
  { name: 'an address that does not exist', path: '/nowhere', ready: 'There is no page here' },
];

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
}

async function open(page: Page, path: string, ready: string) {
  await page.goto(path);
  await expect(page.getByText(ready).first()).toBeVisible();
  // Charts load when they are near the screen, so scroll through the page once to have all of them checked.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 400) {
      window.scrollTo(0, y);
      await new Promise((done) => setTimeout(done, 40));
    }
    window.scrollTo(0, 0);
  });
  await page.waitForLoadState('networkidle');
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const { name, path, ready } of PAGES) {
    test(`${name} has no accessibility violations (${colorScheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await open(page, path, ready);
      await expectNoViolations(page);
    });
  }
}

test('the colours stay readable when the theme changes while a page is open', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await open(page, '/', 'Trading overview');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(page.locator('html')).toHaveClass('dark');
  await expectNoViolations(page);
});

test('open menus and dialogs have no accessibility violations', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, '/dashboards/overview', 'Trading overview');
  await page.getByRole('button', { name: /^Account:/ }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Dark' })).toBeVisible();
  await expectNoViolations(page);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Texas' })).toBeVisible();
  await expectNoViolations(page);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('');
  await page.getByRole('button', { name: 'Save name' }).click();
  await expect(page.getByRole('alert')).toHaveText('Enter a name.');
  await expectNoViolations(page);
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expectNoViolations(page);
});

test('an answer and a table view have no accessibility violations', async ({ page }) => {
  await open(page, '/ask', 'Ask a question');
  await page.getByRole('textbox', { name: /Your question/ }).fill('return rate by department and weekday this year');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('figure')).toBeVisible();
  await expectNoViolations(page);
  await page.getByRole('button', { name: /^Show ".*" as a table$/ }).click();
  await expect(page.getByRole('figure').getByRole('table')).toBeVisible();
  await expectNoViolations(page);
});

test('nothing is cut off on a screen 320 pixels wide', async ({ page }) => {
  // Eight pages with a full scan each take longer than one page.
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 320, height: 640 });
  for (const { path, ready } of PAGES) {
    await open(page, path, ready);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, path).toBe(0);
    await expectNoViolations(page);
  }
});

test('the first tab stop skips the navigation', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'Safari only moves to links with Tab when a system setting is on.');
  await open(page, '/explore', 'Explore');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('checkbox', { name: 'Units sold' })).toBeFocused();
});

test('a dialog gives the focus back to the button that led to it', async ({ page }) => {
  await open(page, '/dashboards/returns', 'Return rate by week');
  const options = page.getByRole('button', { name: 'Options for "Return rate by week"' });
  await options.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Rename' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Name' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(options).toBeFocused();

  for (const name of ['Rename', 'Delete']) {
    const button = page.getByRole('button', { name, exact: true });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole(name === 'Delete' ? 'alertdialog' : 'dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  }
});

test('a dashboard can be filtered and changed without a mouse', async ({ page }) => {
  await open(page, '/dashboards/overview', 'Trading overview');
  const grocery = page.getByRole('button', { name: /^Grocery/ });
  await grocery.focus();
  await page.keyboard.press('Space');
  await expect(grocery).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/department=Grocery/);

  // The focused element is never hidden behind the sticky header (WCAG 2.4.11).
  const header = await page.locator('header').first().boundingBox();
  const focused = await grocery.boundingBox();
  expect(focused?.y ?? 0).toBeGreaterThanOrEqual((header?.y ?? 0) + (header?.height ?? 0));

  await page.getByRole('button', { name: 'Options for "Orders"' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Open in Explore' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Options for "Orders"' })).toBeFocused();
});

test('every control is large enough to hit', async ({ page }) => {
  await open(page, '/dashboards/overview', 'Trading overview');
  // WCAG 2.5.8 asks for 24 by 24 pixels. Links inside a sentence are exempt.
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('button, select, input, nav a')]
      .filter((element) => element.checkVisibility() && !element.closest('.sr-only'))
      .map((element) => ({ name: element.getAttribute('aria-label') ?? element.textContent, box: element.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 24 || box.height < 24)
      .map(({ name, box }) => `${name}: ${box.width}x${box.height}`),
  );
  expect(small).toEqual([]);
});
