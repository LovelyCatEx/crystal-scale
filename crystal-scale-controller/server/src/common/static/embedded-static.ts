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

/** 内嵌 blob 不含 type 属性,以扩展名判定 MIME 类型。 */
function contentType(name: string): string {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();

  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

function serve(file: EmbeddedFile): Response {
  return new Response(file, {
    headers: {
      'content-type': contentType(file.name),
      // 页面外壳不缓存:升级后须取得新外壳,否则将停留在旧的 JS 入口;带内容哈希的资源可长期缓存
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
 * `--asset` 仅保留目录基名(`web/dist` 记为 `dist/...`),父级路径丢失;
 * 前缀须从 shell 记录反推,硬编码目录名将在 asset 参数变更时静默失效。
 */
const root = shell === undefined ? '' : shell.name.slice(0, -SHELL.length);
const files = new Map<string, EmbeddedFile>();

for (const file of embedded) {
  if (file !== shell && file.name.startsWith(root)) {
    files.set(`/${file.name.slice(root.length)}`, file);
  }
}

/**
 * 由同一端口提供内嵌前端。
 * 非编译产物下 `Bun.embeddedFiles` 为空数组,此时退化为空插件,前端仍由 vite 提供。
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

      // `/api/*` 不属于客户端路由,不回退至页面外壳
      if (path.startsWith('/api/')) {
        return new Response('not found', { status: 404 });
      }

      // 客户端路由交由前端路由处理
      return serve(shell);
    });
}

export const embeddedStatic = createEmbeddedStatic();
