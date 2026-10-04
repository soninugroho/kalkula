import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// Dev-only handle for debugging/automated play-testing; stripped from production builds.
if (import.meta.env.DEV) {
  void import('./store/useAppStore').then(({ useAppStore }) => {
    (window as unknown as { __kalkula: typeof useAppStore }).__kalkula = useAppStore;
  });
}
