import { Elysia } from 'elysia';

const SHELL = 'index.html';

const CONTENT_TYPES: Record<string, string> = {
  css: 'text/css; charset=utf-8',
  html: 'text/html; charset=utf-8',
  ico: 'image/x-icon',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  map: 'application/json; charset=utf-8',
  png: 'image/png',
  svg: 'image/svg+xml',
  ttf: 'font/ttf',
  txt: 'text/plain; charset=utf-8',
  webp: 'image/webp',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

/** 内嵌的 blob 不带 type,只能按扩展名判。 */
function contentType(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();

  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

function serve(file: EmbeddedFile): Response {
  return new Response(file, {
    headers: {
      'content-type': contentType(file.name),
      // 页面不能缓存:升级后必须取得新壳,否则会停在旧的 JS 入口;带 hash 的资源可以永久缓存
      'cache-control': file.name.endsWith('.html')
        ? 'no-cache'
        : 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  });
}

type EmbeddedFile = Blob & { name: string };

const embedded = Array.from(Bun.embeddedFiles) as unknown as EmbeddedFile[];
const shell = embedded.find((file) => file.name.endsWith(SHELL));

/**
 * `--asset` 只保留目录的 basename(`web/dist` 落成 `dist/...`),父级路径全部丢失,
 * 因此前缀只能从 shell 那条记录反推 —— 写死目录名会在换 asset 参数时静默失效。
 */
const root = shell === undefined ? '' : shell.name.slice(0, -SHELL.length);
const files = new Map<string, EmbeddedFile>();

for (const file of embedded) {
  if (file !== shell && file.name.startsWith(root)) {
    files.set(`/${file.name.slice(root.length)}`, file);
  }
}

/**
 * 把内嵌的前端从同一个端口提供出去。
 * `Bun.embeddedFiles` 在非编译产物里是空数组,此时退化为空插件,前端仍由 vite 提供。
 */
function createEmbeddedStatic() {
  if (shell === undefined) {
    return new Elysia({ name: 'embedded-static' });
  }

  return new Elysia({ name: 'embedded-static' })
    .get('/', () => serve(shell))
    .get('/*', ({ path }) => {
      const file = files.get(path);

      if (file !== undefined) {
        return serve(file);
      }

      // `/api/*` 不是客户端路由,不兜底到 shell
      if (path.startsWith('/api/')) {
        return new Response('not found', { status: 404 });
      }

      // 客户端路由(如 /networks)交给前端 router 处理
      return serve(shell);
    });
}

export const embeddedStatic = createEmbeddedStatic();
