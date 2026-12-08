import { Elysia } from 'elysia';

import { agentApi } from '@/api/agent';
import { authApi } from '@/api/auth';
import { membersApi } from '@/api/members';
import { networksApi } from '@/api/networks';
import { usersApi } from '@/api/users';
import { embeddedStatic } from '@/common/static/embedded-static';
import { createDatabase } from '@/db/database';
import { spawnSystemDaemon, systemRunner } from '@/wg/exec';

const PORT = Number(process.env.PORT ?? 6010);

const db = createDatabase();
const deps = { db, run: systemRunner, daemon: spawnSystemDaemon };

new Elysia()
  .get('/api/health', () => ({ ok: true }))
  .use(authApi({ db }))
  .use(usersApi({ db }))
  .use(networksApi(deps))
  .use(membersApi(deps))
  .use(agentApi(deps))
  // 静态插件置于末位:确保 /api/* 先行匹配,其余路径再由静态插件处理
  .use(embeddedStatic)
  .listen(PORT);

console.log(`crystal-scale server listening on http://localhost:${PORT}`);
