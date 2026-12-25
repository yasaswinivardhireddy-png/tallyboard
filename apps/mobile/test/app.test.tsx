import { onlineManager } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { queryClient } from '@/lib/cache';
import { api, currentUser, resetApi } from './fake-api';

const storage = jest.requireMock<{ removeItem: jest.Mock; setItem: jest.Mock }>('@react-native-async-storage/async-storage');

jest.mock('@/lib/api', () => require('./fake-api'));

beforeEach(() => {
  queryClient.clear();
  resetApi();
});

/**
 * The test router replaces the clock, so waiting for data means moving that clock forward. A chart only asks for its
 * data after the dashboard has arrived, which is why this goes in several steps.
 */
async function settle() {
  for (let i = 0; i < 5; i++) await act(async () => jest.advanceTimersByTimeAsync(400));
}
async function open(path: string) {
  await renderRouter('src/app', { initialUrl: path });
  await settle();
}

async function press(role: 'button' | 'radio', name: string | RegExp) {
  await fireEvent.press(screen.getByRole(role, { name }));
  await settle();
}

describe('dashboards', () => {
  it('opens a dashboard from the list', async () => {
    await open('/');
    await press('button', /^Trading overview/);
    expect(screen.getByText('How the business is doing, compared with last year.')).toBeTruthy();
    // Each number card is one element for a screen reader, with the meaning and not only the digits.
    expect(screen.getByLabelText(/^Net sales\. Net sales: \$[\d.]+M/)).toBeTruthy();
  });

  it('explains when a dashboard does not exist', async () => {
    await open('/dashboards/missing');
    expect(screen.getByText('This dashboard does not exist.')).toBeTruthy();
  });

  it('changes the dates of every chart', async () => {
    await open('/dashboards/returns');
    const before = screen.getByLabelText(/^Return rate by week\./).props.accessibilityLabel;
    const { ActionSheetIOS } = jest.requireActual<typeof import('react-native')>('react-native');
    const sheet = jest
      .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
      .mockImplementation(({ options }, choose) => choose(options.indexOf('Last month')));
    await press('button', 'Dates: Last 90 days');
    expect(sheet).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Dates: Last month' })).toBeTruthy();
    expect(screen.getByLabelText(/^Return rate by week\./).props.accessibilityLabel).not.toBe(before);
  });
});

describe('a line chart', () => {
  const chart = () => screen.getByLabelText(/^Return rate by week\./);
  const value = () => chart().props.accessibilityValue.text as string;

  beforeEach(async () => {
    await open('/dashboards/returns');
    await fireEvent(chart(), 'layout', { nativeEvent: { layout: { width: 320, height: 170 } } });
  });

  it('can be read point by point with a screen reader', async () => {
    const newest = value();
    expect(newest).toMatch(/^\d+ Nov: .*%/);
    await fireEvent(chart(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    const earlier = value();
    expect(earlier).not.toBe(newest);
    await fireEvent(chart(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(value()).toBe(newest);
  });

  it('shows the value under a finger', async () => {
    await fireEvent(chart(), 'responderGrant', { nativeEvent: { locationX: 0 } });
    expect(value()).toMatch(/^7 Sep: /);
    await fireEvent(chart(), 'responderMove', { nativeEvent: { locationX: 9999 } });
    expect(value()).toMatch(/Nov: /);
  });
});

it('names the lines of a chart that has several', async () => {
  await open('/dashboards/online');
  await fireEvent(screen.getByLabelText(/^Net sales by channel\./), 'layout', { nativeEvent: { layout: { width: 320, height: 170 } } });
  for (const name of ['In store', 'Pickup', 'Delivery']) {
    // The screen reader has the description of the chart, so the legend is only for the eye.
    expect(screen.getAllByText(name, { includeHiddenElements: true }).length).toBeGreaterThan(screen.queryAllByText(name).length);
  }
});

describe('ask', () => {
  const ask = async (question: string) => {
    await fireEvent.changeText(screen.getByLabelText('Your question'), question);
    await press('button', 'Ask');
  };

  it('answers a question and says how it was read', async () => {
    await open('/ask');
    await ask('top 5 stores by revenue in Texas last month');
    expect(screen.getByText('Net sales by store, top 5 \u00b7 Last month \u00b7 Texas')).toBeTruthy();
    expect(screen.getByLabelText(/^Houston, \$/)).toBeTruthy();
  });

  it('refuses a question about something else', async () => {
    await open('/ask');
    await ask('Who won the world cup?');
    expect(screen.getByText(/I can only answer questions about sales/)).toBeTruthy();
  });
});

describe('the account', () => {
  it('can be switched, and nothing of the last person stays on the phone', async () => {
    await open('/account');
    storage.removeItem.mockClear();
    await press('radio', /^Luis Ortega/);
    expect(screen.getByRole('radio', { name: /^Luis Ortega/ })).toBeChecked();
    expect(currentUser().id).toBe('luis');
    expect(storage.removeItem).toHaveBeenCalledWith('tallyboard-cache');
  });

  it('stays the same when switching fails, and the screen says why', async () => {
    await open('/account');
    jest.spyOn(api, 'switchUser').mockRejectedValueOnce(new Error('The server could not be reached.'));
    await press('radio', /^Luis Ortega/);
    expect(screen.getByRole('radio', { name: /^Maya Chen/ })).toBeChecked();
    expect(screen.getByText('The account was not changed. The server could not be reached.')).toBeTruthy();
  });
});

describe('without a connection', () => {
  afterEach(() => act(async () => onlineManager.setOnline(true)));

  it('keeps the last numbers on screen and says so', async () => {
    await open('/');
    await act(async () => onlineManager.setOnline(false));
    expect(screen.getByText('No connection. You see the numbers from your last visit.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /^Trading overview/ })).toBeTruthy();
  });

  it('never writes the session to storage', async () => {
    await open('/account');
    await act(async () => jest.advanceTimersByTimeAsync(5000));
    const written = storage.setItem.mock.calls.map(([, text]) => String(text)).join('');
    expect(written).toContain('"info"');
    expect(written).not.toContain('csrfToken');
  });
});
