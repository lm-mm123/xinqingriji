// Service Worker for 心情日记 PWA
const CACHE_NAME = 'mood-diary-v2';
const ASSETS = [
  './',
  './index.html',
  './app.js',
  './style.css',
  './manifest.json',
  './8af763975a956d2aebc9376cbc373571.jpg',
  './8d90a64063b400669bf9734217c11e6b.jpg',
  './d4f8f8a2675a63dc41d26a83d18b80a4.jpg',
  './icon-192.png',
  './icon-512.png',
  'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js',
  'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js'
];

// 安装：预缓存所有核心资源
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      console.log('[SW] 正在缓存核心资源...');
      return cache.addAll(ASSETS).catch((err) => {
        // 某些外部 CDN 资源可能加载失败，不阻塞安装
        console.warn('[SW] 部分资源缓存失败（可能是 CDN）:', err.message);
      });
    }).then(() => {
      return self.skipWaiting(); // 立即激活
    })
  );
});

// 激活：清理旧缓存
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      );
    }).then(() => {
      return self.clients.claim(); // 立即接管所有页面
    })
  );
});

// 请求拦截：缓存优先 + 网络回退
self.addEventListener('fetch', (event) => {
  // 跳过非 GET 请求和 chrome-extension 等
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // 跳过 Tesseract.js 的 Worker 和数据文件（太大且动态加载）
  if (url.href.includes('tesseract') || url.href.includes('worker.min.js')) {
    return; // 这些让 Tesseract 自己处理
  }

  event.respondWith(
    caches.match(event.request).then((cached) => {
      // 缓存命中 → 立即返回
      if (cached) {
        // 后台更新：有缓存也发网络请求更新缓存
        fetch(event.request).then((response) => {
          if (response.ok) {
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, response);
            });
          }
        }).catch(() => {});
        return cached;
      }

      // 缓存未命中 → 走网络
      return fetch(event.request).then((response) => {
        if (!response.ok) return response;
        // 缓存新资源
        const clone = response.clone();
        caches.open(CACHE_NAME).then((cache) => {
          cache.put(event.request, clone);
        });
        return response;
      }).catch(() => {
        // 离线且无缓存 → 返回离线页面
        if (event.request.mode === 'navigate') {
          return caches.match('./index.html');
        }
        // 其他资源请求失败就失败了
        return new Response('', { status: 408 });
      });
    })
  );
});
