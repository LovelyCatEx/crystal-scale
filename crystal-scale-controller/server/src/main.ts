import { Elysia } from 'elysia';

import { agentApi } from '@/api/agent';
import { authApi } from '@/api/auth';
import { membersApi } from '@/api/members';
import { networksApi } from '@/api/networks';
import { usersApi } from '@/api/users';
import { embeddedStatic } from '@/common/static/embedded-static';
import { createDatabase } from '@/db/database';
import { createForwarding, syncFromDb } from '@/net/forwarding';
import { spawnSystemDaemon, systemRunner } from '@/wg/exec';
import { createWg } from '@/wg/manager';
import { restoreInterfaces } from '@/wg/restore';

const PORT = Number(process.env.PORT ?? 6010);

const db = createDatabase();
// 所有路由共用同一实例:启动时重建的网卡由其守护进程表持有,删除网络时才认得出
const wg = createWg(systemRunner, spawnSystemDaemon);
const forwarding = createForwarding(systemRunner);
const deps = { db, run: systemRunner, daemon: spawnSystemDaemon, wg, forwarding };

// 三项初始化互相独立:任一失败只影响对应能力,其余仍可服务
try {
  await forwarding.enable();
} catch (error) {
  console.error('failed to enable IP forwarding; members cannot reach each other:', error);
}

try {
  for (const name of await restoreInterfaces(db, wg)) {
    console.log(`restored interface: ${name}`);
  }
} catch (error) {
  console.error('failed to restore interfaces:', error);
}

try {
  await syncFromDb(db, forwarding);
} catch (error) {
  console.error('failed to sync forwarding rules; members cannot reach each other:', error);
}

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
