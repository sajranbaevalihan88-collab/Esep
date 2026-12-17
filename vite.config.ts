import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';

function offlinePwaPlugin(): Plugin {
  return {
    name: 'esep-offline-pwa',
    apply: 'build',
    closeBundle() {
      const distDir = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(distDir)) return;

      // Collect core app-shell assets for fast, resilient offline precache
      // (skip screenshots and lazily loaded xlsx chunk so mobile SW install is instant even on 3G)
      const precacheUrls: string[] = ['/index.html', '/manifest.webmanifest'];
      const walk = (dir: string, prefix = '') => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          const rel = `${prefix}/${entry.name}`;
          if (entry.isDirectory()) {
            if (rel === '/screenshots') continue;
            walk(full, rel);
          } else if (entry.name !== 'sw.js') {
            if (rel.includes('xlsx') || rel.includes('tesseract')) continue;
            if (!precacheUrls.includes(rel)) precacheUrls.push(rel);
          }
        }
      };
      walk(distDir);

      const cacheVersion = `esep-v${Date.now().toString(36)}`;
      const swSource = `// Esep Offline-First Service Worker (auto-generated at build)
const CACHE_NAME = ${JSON.stringify(cacheVersion)};
const PRECACHE_URLS = ${JSON.stringify(precacheUrls, null, 2)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.allSettled(PRECACHE_URLS.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache live sync/API calls
  if (url.pathname.startsWith('/api/')) {
    return;
  }

  // Navigation requests (/?source=pwa, /?page=pos, /): network-first, cache only valid 200 HTML
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (res && res.ok && ct.includes('text/html')) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('/index.html', clone));
            return res;
          }
          return caches.match('/index.html', { ignoreSearch: true }).then((cached) => cached || res);
        })
        .catch(() => caches.match('/index.html', { ignoreSearch: true }))
    );
    return;
  }

  // Static assets: cache-first, fallback to network and update cache on 200 OK
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && url.origin === self.location.origin) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, clone));
        }
        return res;
      });
    })
  );
});
`;
      fs.writeFileSync(path.join(distDir, 'sw.js'), swSource, 'utf8');
      console.log(`[Esep PWA] Generated dist/sw.js (${precacheUrls.length} core precached assets)`);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), offlinePwaPlugin()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3456',
        changeOrigin: true,
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'dexie', 'dexie-react-hooks', 'lucide-react'],
          firebase: ['firebase/app', 'firebase/auth', 'firebase/firestore'],
        },
      },
    },
  },
});
