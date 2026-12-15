import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App';
import { Toaster } from './components/Toaster';
import { meKey } from './hooks/auth';
import { RealtimeProvider } from './hooks/realtime';
import { ApiError, setUnauthorizedHandler } from './lib/api';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      // Retry network and server errors, not 4xx answers.
      retry: (failureCount, error) =>
        failureCount < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

// Any 401 means the session is gone: drop the user and the route guards send them to sign in.
setUnauthorizedHandler(() => queryClient.setQueryData(meKey, null));

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Toaster>
          <RealtimeProvider>
            <App />
          </RealtimeProvider>
        </Toaster>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
