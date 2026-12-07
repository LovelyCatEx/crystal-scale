import { Elysia } from 'elysia';

import { agentApi } from '@/api/agent';
import { authApi } from '@/api/auth';
import { membersApi } from '@/api/members';
import { networksApi } from '@/api/networks';
import { embeddedStatic } from '@/common/static/embedded-static';
import { createDatabase } from '@/db/database';
import { systemRunner } from '@/wg/exec';

const PORT = Number(process.env.PORT ?? 6010);

const db = createDatabase();

new Elysia()
  .get('/api/health', () => ({ ok: true }))
  .use(authApi({ db }))
  .use(networksApi({ db, run: systemRunner }))
  .use(membersApi({ db, run: systemRunner }))
  .use(agentApi({ db, run: systemRunner }))
  // 静态插件挂在最后:让 /api/* 先匹配,其余路径才落到它手上
  .use(embeddedStatic)
  .listen(PORT);

console.log(`crystal-scale server listening on http://localhost:${PORT}`);
