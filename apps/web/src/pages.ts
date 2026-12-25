import { type ComponentType, lazy } from 'react';

/**
 * Every page except the first is a separate file. `preloadPage` starts the download before the click, so the page
 * is usually there when it is needed.
 */
type Load = () => Promise<{ default: ComponentType }>;

const loaders: Record<'dashboards' | 'explore' | 'ask' | 'rows' | 'speed', Load> = {
  dashboards: () => import('@/features/dashboards/dashboard-page'),
  explore: () => import('@/features/explore/explore-page'),
  ask: () => import('@/features/ask/ask-page'),
  rows: () => import('@/features/rows/rows-page'),
  speed: () => import('@/features/performance/speed-page'),
};

export const DashboardPage = lazy(loaders.dashboards);
export const ExplorePage = lazy(loaders.explore);
export const AskPage = lazy(loaders.ask);
export const RowsPage = lazy(loaders.rows);
export const SpeedPage = lazy(loaders.speed);

export function preloadPage(path: string): void {
  const name = path.split('/')[1] as keyof typeof loaders;
  // The browser keeps the file. A failed download is reported when the page is opened.
  if (Object.hasOwn(loaders, name)) loaders[name]().catch(() => {});
}
