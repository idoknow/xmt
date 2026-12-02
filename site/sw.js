// 云上桂中 · 模型缓存
// 职责只有一件事：把 /assets/cloud/gh/ 下的模型资产（.gltf / .bin / 贴图）留在本地，第二次打开直接读盘。
// 其余请求一律不接管（不调用 respondWith，走默认网络），所以不会影响站内别的页面。
//
// 缓存名带资产版本：页面注册时把 manifest.assetVersion 放进 ?ver=，
// 模型一旦重新生成就是一个新的 SW；激活时顺手删掉旧版本缓存。
// manifest.json 本身不缓存 —— 页面要靠它拿到新版本号，缓存了就永远更新不了。
//
// 注：这里刻意不碰响应体（不包装流、不 clone 计数）。试过用 SW 统计下载字节，
// 每块都要多复制两遍、还会把页面主线程的卡顿顶回网络层，整页加载从 17 秒涨到 83 秒。

const PREFIX = "cloud-gh-";
const SCOPE = "/assets/cloud/gh/";
const VER = new URL(self.location.href).searchParams.get("ver") || "0";
const CACHE = PREFIX + VER;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE)) return;
  if (url.pathname.endsWith("/manifest.json")) return;

  event.respondWith(cacheFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;

  const res = await fetch(req);
  // 只留完整的 200：206 是分段响应，存进去会让下次读到半截模型
  if (res.status === 200 && res.type !== "opaque") {
    cache.put(req, res.clone()).catch(() => {});
  }
  return res;
}
