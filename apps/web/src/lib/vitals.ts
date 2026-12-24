import type { Vital, VitalName } from '@tallyboard/core';
import { api } from '@/lib/api';

/** Turns "/dashboards/3f2a" into "/dashboards/:id", so that pages of the same kind are measured together. */
export function pageName(path: string): string {
  return path.replace(/^\/dashboards\/.+/, '/dashboards/:id').slice(0, 60);
}

const queue = new Map<string, Vital>();
const landingPage = pageName(location.pathname.slice(import.meta.env.BASE_URL.length - 1));

function send(): void {
  if (queue.size === 0) return;
  const vitals = [...queue.values()];
  queue.clear();
  // Measuring must never disturb the person who is being measured.
  api.reportVitals(vitals).catch(() => {});
}

const add = (name: VitalName, value: number) => queue.set(name, { name, value: Math.round(value * 1000) / 1000, page: landingPage });

/** Measures real visits with the same metrics as Google Search, and counts errors. */
export const reportVitals = {
  start(): void {
    // The browser keeps these events, so the library can be loaded late without missing any.
    const measure = async () => {
      const { onCLS, onFCP, onINP, onLCP, onTTFB } = await import('web-vitals');
      const record = ({ name, value }: { name: VitalName; value: number }) => void add(name, value);
      for (const observe of [onLCP, onINP, onCLS, onFCP, onTTFB]) observe(record);
    };
    if (document.readyState === 'complete') void measure();
    else window.addEventListener('load', () => void measure(), { once: true });
    window.addEventListener('error', () => this.countError());
    window.addEventListener('unhandledrejection', () => this.countError());
    // The last moment that is reliable on phones, where a page is often closed without an unload event.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') send();
    });
  },
  countError(): void {
    add('ERROR', 1);
    send();
  },
  flush: send,
};
