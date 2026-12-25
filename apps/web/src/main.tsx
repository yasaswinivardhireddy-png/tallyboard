import { ApiProvider, applySession, createQueryClient } from '@tallyboard/core/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { setNonce } from 'get-nonce';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from '@/app';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/toaster';
import { api, takeSessionFromPage } from '@/lib/api';
import { applyTheme } from '@/lib/theme';
import { reportVitals } from '@/lib/vitals';
import { preloadPage } from '@/pages';
import './index.css';

// Radix adds a style element while a dialog is open. The policy only allows it with the nonce of this page.
const nonce = document.querySelector<HTMLMetaElement>('meta[name="csp-nonce"]')?.nonce;
if (nonce) setNonce(nonce);

applyTheme();
// Someone who opens a link to a dashboard gets its code at once, and not only after React has started.
preloadPage(location.pathname.slice(import.meta.env.BASE_URL.length - 1));

// "?cache=off" turns the client cache off, so that a test can count how many requests it saves.
const isCacheOff = new URLSearchParams(location.search).get('cache') === 'off' || sessionStorage.getItem('cache') === 'off';
if (isCacheOff) sessionStorage.setItem('cache', 'off');
const queryClient = createQueryClient(isCacheOff ? { staleTime: 0, gcTime: 0 } : {});

const session = takeSessionFromPage();
if (session) applySession(queryClient, session);

createRoot(document.getElementById('root') as HTMLElement, {
  // Errors that a boundary caught are still worth counting.
  onCaughtError: () => reportVitals.countError(),
  onUncaughtError: () => reportVitals.countError(),
}).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <ApiProvider api={api}>
          {/* Without transitions a click is on screen before the next one, so two quick filters never overwrite each other. */}
          <BrowserRouter basename={import.meta.env.BASE_URL} useTransitions={false}>
            <Toaster>
              <App />
            </Toaster>
          </BrowserRouter>
        </ApiProvider>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);

reportVitals.start();
