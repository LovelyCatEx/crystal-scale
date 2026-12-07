import { Elysia } from 'elysia';

import { networksApi } from '@/api/networks';
import { embeddedStatic } from '@/common/static/embedded-static';
import { openDb } from '@/db';
import { systemRunner } from '@/wg/exec';

const PORT = Number(process.env.PORT ?? 6010);

const db = openDb();

new Elysia()
  .get('/api/health', () => ({ ok: true }))
  .use(networksApi({ db, run: systemRunner }))
  // 静态插件挂在最后:让 /api/* 先匹配,其余路径才落到它手上
  .use(embeddedStatic)
  .listen(PORT);

console.log(`crystal-scale server listening on http://localhost:${PORT}`);
