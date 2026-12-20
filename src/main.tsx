import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { registerEchoxServiceWorker } from './lib/notifications';
import { SpeedInsights } from '@vercel/speed-insights/react';
import './index.css';

void registerEchoxServiceWorker();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
    <SpeedInsights />
  </ErrorBoundary>
);
