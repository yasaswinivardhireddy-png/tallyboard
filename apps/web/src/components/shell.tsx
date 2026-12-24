import { formatDate } from '@tallyboard/core';
import { useInfo } from '@tallyboard/core/react';
import { ChartNoAxesCombinedIcon, GaugeIcon, LayoutDashboardIcon, SparklesIcon, Table2Icon } from 'lucide-react';
import { lazy, type ReactNode, Suspense, useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { preloadPage } from '@/pages';

const PAGES = [
  { to: '/', label: 'Dashboards', icon: LayoutDashboardIcon },
  { to: '/explore', label: 'Explore', icon: ChartNoAxesCombinedIcon },
  { to: '/ask', label: 'Ask', icon: SparklesIcon },
  { to: '/rows', label: 'Rows', icon: Table2Icon },
  { to: '/speed', label: 'Speed', icon: GaugeIcon },
] as const;

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0" aria-hidden="true">
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <g className="stroke-primary-foreground" strokeWidth="2.6" strokeLinecap="round">
        <path d="M9 9v14M14 9v14M19 9v14M24 9v14M5.5 20.5 27 11.5" />
      </g>
    </svg>
  );
}

/** Menus need a positioning library. It arrives just after the page, and until then the button has the same size. */
const AccountMenu = lazy(() => import('@/components/account-menu'));

/** Moves the focus to the new page, so that a screen reader starts reading there and not at the old link. */
function useFocusOnNavigation() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const last = useRef(pathname);
  useEffect(() => {
    if (last.current === pathname) return;
    last.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);
  return main;
}

/** A dashboard belongs to the list of dashboards, so that link stays marked. */
const isCurrent = (link: string, path: string) => (link === '/' ? path === '/' || path.startsWith('/dashboards/') : path === link);

export function Shell({ children }: { children: ReactNode }) {
  const main = useFocusOnNavigation();
  const { data: info } = useInfo();
  const { pathname } = useLocation();
  return (
    <>
      <a
        href="#main"
        className="sr-only z-50 rounded-lg bg-primary px-4 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b bg-card">
        <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-x-6 px-4 sm:px-6">
          <Link to="/" className="flex h-14 items-center gap-2.5 text-lg font-semibold tracking-tight">
            <Logo />
            Tallyboard
          </Link>
          <nav aria-label="Main" className="order-last -mx-1 w-full sm:order-none sm:w-auto">
            <ul className="flex flex-wrap justify-between gap-0.5 pb-2 sm:gap-1 sm:pb-0">
              {PAGES.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <Link
                    to={to}
                    aria-current={isCurrent(to, pathname) ? 'page' : undefined}
                    // The code of a page is fetched when a person is about to open it.
                    onPointerEnter={() => preloadPage(to)}
                    onFocus={() => preloadPage(to)}
                    className="flex h-9 items-center gap-1.5 rounded-lg px-1.5 text-[0.8125rem] font-medium text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-secondary aria-[current=page]:text-foreground sm:px-3 sm:text-sm"
                  >
                    <Icon className="hidden size-4 md:block" aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ml-auto">
            <Suspense fallback={<div className="h-9 w-10 sm:w-32" />}>
              <AccountMenu />
            </Suspense>
          </div>
        </div>
      </header>
      <main ref={main} id="main" tabIndex={-1} className="mx-auto min-h-[90vh] w-full max-w-screen-2xl px-4 py-6 outline-none sm:px-6">
        {children}
      </main>
      <footer className="mx-auto max-w-screen-2xl px-4 pb-8 text-sm text-muted-foreground sm:px-6">
        {info &&
          `Synthetic data: ${info.rows.toLocaleString('en-US')} rows from ${formatDate(info.firstDate)} to ${formatDate(info.lastDate)}.`}
      </footer>
    </>
  );
}
