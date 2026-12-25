import { usePersonKey } from '@tallyboard/core/react';
import { Suspense } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router';
import { ErrorBoundary } from '@/components/error-boundary';
import { Loading } from '@/components/feedback';
import { Shell } from '@/components/shell';
import { DashboardsPage } from '@/features/dashboards/dashboards-page';
import { usePageTitle } from '@/hooks/use-page-title';
import { AskPage, DashboardPage, ExplorePage, RowsPage, SpeedPage } from '@/pages';

function NotFound() {
  usePageTitle('Page not found');
  return (
    <div className="flex flex-col items-start gap-3 py-10">
      <h1 className="text-2xl font-semibold">There is no page here</h1>
      <p className="text-muted-foreground">The link may be old, or part of it may be missing.</p>
      <Link to="/" className="font-medium text-primary underline underline-offset-4">
        Go to your dashboards
      </Link>
    </div>
  );
}

export function App() {
  const { pathname } = useLocation();
  const personKey = usePersonKey();
  return (
    <Shell>
      {/* Another person gets a fresh page. Without the key, old numbers could stay on screen while the new ones load. */}
      <ErrorBoundary key={personKey} resetKey={pathname}>
        <Suspense fallback={<Loading label="Loading the page" />}>
          <Routes>
            <Route index element={<DashboardsPage />} />
            <Route path="dashboards/:id" element={<DashboardPage />} />
            <Route path="explore" element={<ExplorePage />} />
            <Route path="ask" element={<AskPage />} />
            <Route path="rows" element={<RowsPage />} />
            <Route path="speed" element={<SpeedPage />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </ErrorBoundary>
    </Shell>
  );
}
