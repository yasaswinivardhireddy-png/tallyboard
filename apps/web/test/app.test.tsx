import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderApp } from './render-app';

const card = (name: string) => screen.findByRole('region', { name });
const total = async (name: string) => within(await screen.findByRole('figure', { name })).getByText(/^[\d$.]+[KMB%]?$/).textContent;

describe('a dashboard', () => {
  it('filters every other chart when a bar is pressed, and says so in the address', async () => {
    const { user, address } = renderApp('/dashboards/overview');
    const before = await total('Net sales');
    const states = await card('Net sales by state');
    await user.click(await within(states).findByRole('button', { name: /^Texas/ }));

    expect(address()).toBe('/dashboards/overview?state=Texas');
    await waitFor(async () => expect(await total('Net sales')).not.toBe(before));
    // The chart that was pressed keeps all of its bars, so that a second state can be added.
    expect(within(states).getByRole('button', { name: /^Texas/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(states).getByRole('button', { name: /^Pennsylvania/ })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: 'Remove filter: State Texas' }));
    await waitFor(async () => expect(await total('Net sales')).toBe(before));
    expect(address()).toBe('/dashboards/overview');
  });

  it('works with the keyboard alone', async () => {
    const { user, address } = renderApp('/dashboards/overview');
    (await within(await card('Net sales by department')).findByRole('button', { name: /^Toys/ })).focus();
    await user.keyboard('{Enter}');
    expect(address()).toContain('department=Toys');
  });

  it('shows any chart as a table', async () => {
    const { user } = renderApp('/dashboards/overview');
    const departments = await card('Net sales by department');
    await user.click(within(departments).getByRole('button', { name: 'Show "Net sales by department" as a table' }));
    const table = await within(departments).findByRole('table');
    expect(within(table).getAllByRole('row')).toHaveLength(11);
    expect(within(table).getByRole('rowheader', { name: 'Health & Beauty' })).toBeInTheDocument();
  });

  it('removes a chart at once and brings it back with "Undo"', async () => {
    const { user } = renderApp('/dashboards/returns');
    await user.click(await screen.findByRole('button', { name: 'Options for "Return rate by week"' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Return rate by week' })).not.toBeInTheDocument());
    await user.click(within(screen.getByRole('status', { name: '' })).getByRole('button', { name: 'Undo' }));
    const headings = await waitFor(() => {
      const found = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
      expect(found).toHaveLength(3);
      return found;
    });
    expect(headings[0]).toBe('Return rate by week');
  });

  it('puts everything back when a change can not be saved', async () => {
    const { user } = renderApp('/dashboards/returns', { fail: (method) => method === 'PUT' });
    await user.click(await screen.findByRole('button', { name: 'Options for "Return rate by week"' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    expect(await screen.findByText(/Your change was not saved. The disk is full./)).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'Return rate by week' })).toBeInTheDocument();
  });

  it('takes back only the change that failed when another one is waiting', async () => {
    let answer = () => {};
    const bothShown = new Promise<void>((resolve) => {
      answer = resolve;
    });
    let saves = 0;
    const { user } = renderApp('/dashboards/returns', {
      fail: async (method) => {
        if (method !== 'PUT' || ++saves > 1) return false;
        await bothShown;
        return true;
      },
    });
    for (const name of ['Return rate by week', 'Return rate by department']) {
      await user.click(await screen.findByRole('button', { name: `Options for "${name}"` }));
      await user.click(await screen.findByRole('menuitem', { name: 'Remove' }));
    }
    const titles = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(titles()).toEqual(['Stores with the most returns']);
    answer();
    expect(await screen.findByText(/Your change was not saved. The disk is full./)).toBeInTheDocument();
    await waitFor(() => expect(titles()).toEqual(['Return rate by week', 'Stores with the most returns']));
  });

  it('opens a chart in Explore as it is on screen, with the filters of the dashboard', async () => {
    const { user, address } = renderApp('/dashboards/overview?state=Texas&range=last_month');
    await user.click(await screen.findByRole('button', { name: 'Options for "Net sales by department"' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Open in Explore' }));
    expect(address()).toContain('/explore?q=');
    expect(address()).toContain('"range":"last_month"');
    expect(address()).toContain('"values":["Texas"]');
  });

  it('says when there is nothing to compare with', async () => {
    renderApp('/dashboards/overview');
    const sales = await screen.findByRole('figure', { name: 'Net sales' });
    expect(within(sales).getByText('No data for the year before')).toBeInTheDocument();
  });

  it('gives the focus back to the menu button when a dialog from the menu closes', async () => {
    const { user } = renderApp('/dashboards/returns');
    const options = await screen.findByRole('button', { name: 'Options for "Return rate by week"' });
    await user.click(options);
    await user.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    expect(await screen.findByRole('dialog', { name: 'Rename chart' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(options).toHaveFocus());
  });

  it('asks for a name and moves the focus to the field', async () => {
    const { user } = renderApp('/dashboards/returns');
    await user.click(await screen.findByRole('button', { name: 'Rename' }));
    const dialog = await screen.findByRole('dialog', { name: 'Rename dashboard' });
    const field = within(dialog).getByRole('textbox', { name: 'Name' });
    await user.clear(field);
    await user.click(within(dialog).getByRole('button', { name: 'Save name' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter a name.');
    expect(field).toHaveFocus();
    expect(field).toBeInvalid();
    await user.type(field, 'Refunds');
    await user.click(within(dialog).getByRole('button', { name: 'Save name' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Refunds' })).toBeInTheDocument();
  });

  it('shows a name with script tags as text', async () => {
    const { user, container } = renderApp('/');
    await user.click(await screen.findByRole('button', { name: 'New dashboard' }));
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), '<img src=x onerror=alert(1)>');
    await user.click(screen.getByRole('button', { name: 'Create dashboard' }));
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('<img src=x onerror=alert(1)>');
    expect(container.querySelector('img')).toBeNull();
  });

  it('explains when a dashboard does not exist', async () => {
    renderApp('/dashboards/gone');
    expect(await screen.findByRole('alert')).toHaveTextContent('This dashboard does not exist.');
  });

  it('shows a regional manager only their region', async () => {
    const { user } = renderApp('/dashboards/overview');
    await user.click(await screen.findByRole('button', { name: /^Account: Maya Chen/ }));
    await user.click(await screen.findByRole('menuitemradio', { name: /Luis Ortega/ }));
    const states = await card('Net sales by state');
    await waitFor(() => expect(within(states).getAllByRole('button', { name: /[$]/ })).toHaveLength(3));
    expect(within(states).queryByRole('button', { name: /^Texas/ })).not.toBeInTheDocument();
  });
});

describe('explore', () => {
  it('changes the chart with the query', async () => {
    const { user, address } = renderApp('/explore');
    expect(await screen.findByRole('radio', { name: 'Bars' })).toBeChecked();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Over time' }), 'By week');
    expect(await screen.findByRole('radio', { name: 'Line' })).toBeChecked();
    expect(address()).toContain('"grain":"week"');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Split by' }), 'Nothing');
    expect(await screen.findByRole('heading', { level: 2, name: 'Net sales, weekly' })).toBeInTheDocument();
  });

  it('always keeps one measure and never takes more than four', async () => {
    const { user } = renderApp('/explore');
    expect(await screen.findByRole('checkbox', { name: 'Net sales' })).toBeDisabled();
    for (const name of ['Units sold', 'Orders', 'Returns']) await user.click(screen.getByRole('checkbox', { name }));
    expect(screen.getByRole('checkbox', { name: 'Net sales' })).toBeEnabled();
    expect(screen.getByRole('checkbox', { name: 'Margin rate' })).toBeDisabled();
  });

  it('waits for a complete date before it changes anything', async () => {
    const { user, address } = renderApp('/explore');
    await user.selectOptions(await screen.findByRole('combobox', { name: 'Dates' }), 'Choose dates…');
    const from = await screen.findByLabelText('From');
    const before = address();
    // This is what a browser reports while someone types the year 2026.
    for (const value of ['0002-10-01', '0020-10-01', '0202-10-01']) {
      fireEvent.change(from, { target: { value } });
      expect(from).toHaveValue(value);
      expect(address()).toBe(before);
    }
    fireEvent.change(from, { target: { value: '2026-10-01' } });
    expect(address()).toContain('"from":"2026-10-01"');
  });

  it('shows a long table in steps', async () => {
    const spec = { measures: ['sales'], dimensions: ['store'], grain: 'day', range: 'last_7_days', filters: [] };
    const { container, user } = renderApp(`/explore?q=${encodeURIComponent(JSON.stringify(spec))}`);
    await user.click(await screen.findByRole('radio', { name: 'Table' }));
    await user.click(await screen.findByRole('button', { name: 'Show 200 more of 420 rows' }));
    await user.click(await screen.findByRole('button', { name: 'Show 20 more of 420 rows' }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(420);
    expect(screen.queryByRole('button', { name: /more of 420 rows/ })).not.toBeInTheDocument();
  });

  it('saves a chart to a dashboard', async () => {
    const { user } = renderApp('/explore');
    await user.click(await screen.findByRole('button', { name: 'Save to a dashboard' }));
    const dialog = await screen.findByRole('dialog', { name: 'Save to a dashboard' });
    await user.selectOptions(within(dialog).getByRole('combobox', { name: 'Dashboard' }), 'Returns watch');
    await user.click(within(dialog).getByRole('button', { name: 'Save chart' }));
    await user.click(await screen.findByRole('button', { name: 'Open the dashboard' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Returns watch' })).toBeInTheDocument();
    expect(await card('Net sales by department')).toBeInTheDocument();
  });
});

describe('ask', () => {
  it('shows how it read the question', async () => {
    const { user } = renderApp('/ask');
    await user.type(await screen.findByRole('textbox', { name: /Your question/ }), 'worst 3 states for returns in Octobre{Enter}');
    const answer = await screen.findByRole('article', { name: /worst 3 states/ });
    expect(within(answer).getByText('Returns', { selector: 'dd' })).toBeInTheDocument();
    expect(within(answer).getByText('top 3', { selector: 'dd' })).toBeInTheDocument();
    expect(within(answer).getByText('Ignored: octobre.')).toBeInTheDocument();
    expect(within(answer).getByRole('link', { name: 'Change it in Explore' })).toHaveAttribute(
      'href',
      expect.stringContaining('/explore?q='),
    );
  });

  it('says no to a question about something else', async () => {
    const { user } = renderApp('/ask');
    await user.type(await screen.findByRole('textbox', { name: /Your question/ }), 'Tell me a joke{Enter}');
    expect(await screen.findByText(/I can only answer questions about sales/)).toBeInTheDocument();
    expect(screen.queryByRole('figure')).not.toBeInTheDocument();
  });
});

describe('getting around', () => {
  it('moves the focus and the title to the new page', async () => {
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'Speed' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Speed' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
    expect(document.title).toBe('Speed | Tallyboard');
    expect(screen.getByRole('link', { name: 'Speed' })).toHaveAttribute('aria-current', 'page');
  });

  it('asks the server once for charts that need the same data', async () => {
    const { requests, user } = renderApp('/dashboards/online');
    await card('Net sales by channel');
    await screen.findAllByRole('figure');
    const first = requests.filter((r) => r === 'GET /api/query').length;
    await user.click(screen.getByRole('link', { name: 'Dashboards' }));
    await user.click(await screen.findByRole('link', { name: /Online growth/ }));
    await screen.findAllByRole('figure');
    expect(requests.filter((r) => r === 'GET /api/query')).toHaveLength(first);
  });

  it('has a page for addresses that do not exist', async () => {
    renderApp('/nothing/here');
    expect(await screen.findByRole('heading', { name: 'There is no page here' })).toBeInTheDocument();
  });
});
