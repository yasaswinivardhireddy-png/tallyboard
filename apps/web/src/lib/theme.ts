import { useSyncExternalStore } from 'react';

export type Theme = 'system' | 'light' | 'dark';

const KEY = 'theme';
const systemIsDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
const listeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch {
    // Storage can be blocked. The theme then follows the system.
    return 'system';
  }
}

export function applyTheme(): void {
  const theme = readTheme();
  document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && systemIsDark()));
}

export function setTheme(theme: Theme): void {
  try {
    if (theme === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // The choice then lasts until the page is closed.
  }
  applyTheme();
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const update = () => {
    applyTheme();
    listener();
  };
  listeners.add(listener);
  system.addEventListener('change', update);
  // Another tab may change it as well.
  window.addEventListener('storage', update);
  return () => {
    listeners.delete(listener);
    system.removeEventListener('change', update);
    window.removeEventListener('storage', update);
  };
}

export const useTheme = (): Theme => useSyncExternalStore(subscribe, readTheme);
