import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
// Font is bundled with the app (no requests to Google Fonts).
import '@fontsource/lexend/latin-400.css';
import '@fontsource/lexend/latin-500.css';
import '@fontsource/lexend/latin-600.css';
import '@fontsource/lexend/latin-700.css';
import '@fontsource/lexend/latin-800.css';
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

// Offline support + "Add to Home Screen" on iPad (production only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL }).catch(() => {});
    // Ask the browser not to evict the children's progress under storage pressure.
    void navigator.storage?.persist?.().catch(() => {});
  });
}
