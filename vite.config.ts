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

      // 1. Write Web App Manifest
      const manifest = {
        name: 'Esep — Умный офлайн-учёт для бизнеса',
        short_name: 'Esep',
        description:
          'Продажи, склад, долги, сметы и мультикасса — работает 100% без интернета с автосинхронизацией при подключении к сети',
        theme_color: '#1e5948',
        background_color: '#f6f7f4',
        display: 'standalone',
        orientation: 'any',
        start_url: '/',
        scope: '/',
        lang: 'ru',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      };
      fs.writeFileSync(
        path.join(distDir, 'manifest.webmanifest'),
        JSON.stringify(manifest, null, 2),
        'utf8'
      );

      // 2. Collect all built static assets for 100% offline precache
      const precacheUrls: string[] = ['/', '/index.html', '/manifest.webmanifest'];
      const walk = (dir: string, prefix = '') => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          const rel = `${prefix}/${entry.name}`;
          if (entry.isDirectory()) {
            walk(full, rel);
          } else if (entry.name !== 'sw.js') {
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
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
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

  // Navigation requests: network-first with instant offline cache fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('/index.html', clone));
          return res;
        })
        .catch(() => caches.match('/index.html').then((r) => r || caches.match('/')))
    );
    return;
  }

  // Static assets: cache-first, fallback to network and update cache
  event.respondWith(
    caches.match(req).then((cached) => {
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
      console.log(`[Esep PWA] Generated dist/sw.js (${precacheUrls.length} precached assets) & dist/manifest.webmanifest`);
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
          xlsx: ['xlsx'],
        },
      },
    },
  },
});
