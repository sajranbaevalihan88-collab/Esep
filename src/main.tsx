import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';

// Register offline Service Worker in production builds (caches full app shell for 100% offline launch)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => {
        console.info('[Esep] Офлайн Service Worker активен — приложение готово к работе без интернета');
      })
      .catch((err) => {
        console.warn('[Esep] Service Worker registration skipped:', err);
      });
  });
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
