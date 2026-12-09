import { BrowserRouter } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { AppProviders } from './providers';
import { AppRouter } from './router';

/**
 * Enterprise Application Root
 */
export default function App() {
  return (
    <BrowserRouter>
      <AppProviders>
        <AppRouter />
      </AppProviders>
      <Analytics />
    </BrowserRouter>
  );
}
