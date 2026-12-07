# 设计说明

`CLAUDE.md` 只放不变式与约束。会演进的内容——资源规划、表结构、接口清单、命令、阶段、边界——记在这里。

## 资源规划

网络创建时从固定池里各取一份,删除时回收。

| 资源 | 当前取值 | 说明 |
|---|---|---|
| UDP 端口 | 从 `51820` 起顺序分配 | 每网络一个,`UNIQUE` |
| 网段 | 从 `100.64.0.0/16` 切 `/24` | 业务网络从 `100.64.1.0/24` 起 |
| 保留段 | `100.64.0.0/24` | 基础设施,hub 自己的地址用 |
| hub 地址 | 该网络的 `.1` | 网关位 |
| 成员地址 | `.2` ~ `.254` | `.0` 与 `.255` 不可用 |
| 接口名 | Linux 为 `wg-<id>`;macOS 由 wireguard-go 分配 `utunN` 并回填 | 以创建后的实际名为准,后续 peer 操作都用它 |

**安全组放行 `UDP 51820-51899`** —— 一条规则支持 80 个网络。改这个范围就改网络数量上限。

## 目录布局

```
crystal-scale-controller/               # 控制平面(含中继)
  app.config.ts                        # 应用名 / 版本唯一来源,两端直接 import
  scripts/compile.ts                   # web build → bun build --compile --asset web/dist
  server/src/                          # 入口、路由、db、alloc、wg、fw、secrets
  server/src/common/static/embedded-static.ts   # 内嵌前端,单端口
  web/                                 # 管理面板;vite.config.ts 把 /api 代理到 server

crystal-scale-agent/                   # 每台设备上的执行器,Phase 1 仅 Linux
docs/                                  # 设计说明
```

仓库根的约定:

- **不设根 `package.json`**。两个子项目各自独立安装、构建、部署;控制平面用 `bun install` + `bun run`
- **只有一份 `.gitignore`,放在根**。路径无关的模式对内嵌目录同样生效,不建第二个
- 根目录不放源码;运行命令前先进子项目目录

## 数据与迁移

表结构以 `server/src/db/schema.ts` 为准(Drizzle),不在文档里另拄一份。迁移脚本在 `server/drizzle/`。

| 动作 | 位置 / 命令 |
|---|---|
| 改表结构 | 编辑 `server/src/db/schema.ts` |
| 生成迁移 | `bun run --cwd server db:generate` |
| 应用迁移 | 服务启动时自动执行;也可 `db:migrate` |

约束:

- 唯一约束:`(network_id, ip)`、`(network_id, pubkey)`、`(network_id, device_id)`
- **不使用外键**:schema 不声明 REFERENCES,关联与级联由业务代码完成(删网络时先删其成员)
- `devices` 与 `members` 分开:一台物理设备可出现在多个网络里,每个网络一个身份
- 启动即迁移到最新;迁移失败必须抛出,不带着半旧结构继续服务
- 迁移目录内嵌进产物,编译时加入 `assets`;读取端从 `Bun.embeddedFiles` 反推前缀

> 早期用 `CREATE TABLE IF NOT EXISTS` 建库的旧库与迁移不兼容,升级时需删掉原数据库文件。

## API 契约(草案)

```
# 管理端(管理员)
POST   /api/networks               创建网络 { name, cidr }
PATCH  /api/networks/:id           改网段(危险)
POST   /api/networks/:id/invite/reset
GET    /api/networks/:id/members
PATCH  /api/members/:id            改 IP / 改名 / 禁用
DELETE /api/members/:id

# Agent 端
POST   /api/register               { invite, pubkey, deviceName, platform } → { deviceId, token }
GET    /api/agent/config           拉期望状态
POST   /api/agent/heartbeat        上报在线与实际状态
```

`GET /api/agent/config` **只返回调用者自己的信息**,不含其他成员的公钥或地址。成员名单只在 WebUI 里看。

## 命令

```bash
bun run dev            # server + web 并行
bun run dev:server     # 只起 server
bun run dev:web        # 只起 web
bun run typecheck      # 两端类型检查
bun run test           # bun test
bun run compile        # → 单文件产物
sudo ./scripts/dev-server.sh   # 以 root 起 server:建接口是特权操作
bun run --cwd server db:generate   # 改完 schema 生成迁移
bun run --cwd server db:migrate    # 手动应用迁移(服务启动时自动执行)
```

端口与脚本名以 `package.json` 为准,此处不重复维护。

## 实施阶段

| Phase | 内容 | 验收 |
|---|---|---|
| 1a | db + 建网络 API + wg 接口管理 | 命令行能看到 `wg-<slug>` 起来 |
| 1b | 注册流程 + Agent + 下发配置 | 两台机器能 ping 通 |
| 1c | 多网络 + 隔离 + WebUI | 三个网络互不串 |
| 2 | 信封中继(WebSocket/443) | hub 看不到明文,能穿 443 |
| 3 | 打洞直连 | 延迟下降 |
| 4 | macOS / Windows Agent | 覆盖更多设备 |

先做 1a:控制平面能创建网络、服务器上真的出现一个 `wg-<slug>` 接口。地基没通之前,Agent 没有东西可连。

## 平台支持

| 平台 | 建接口的命令链 | 依赖 |
|---|---|---|
| Linux | `ip link add … type wireguard` → `wg set` → `ip addr add` → `ip link set up` | `wireguard-tools` 与内核 WireGuard 模块 |
| macOS | `wireguard-go utun` → 轮询 `wg show interfaces` 取新接口名 → `wg set` → `ifconfig` 配址与 up | `brew install wireguard-tools wireguard-go`,接口操作需要 root |

加、删 peer 两边一致,都是 `wg set`,因此成员变更不影响已建立的连接。

macOS 上的三点限制:

- **接口名不可指定**:`utunN` 由 wireguard-go 分配,创建后回填数据库
- **守护进程随服务进程**:服务重启后句柄丢失,删除网络时退化为 `ifconfig <iface> down`,遗留的 `wireguard-go` 需手工清理
- **尚无转发层隔离**:macOS 侧的 `pf` 规则未实现(见「实施阶段」1c)

## 认证

登录返回 JWT(HS256),前端存在 localStorage 并放入 `Authorization: Bearer`;服务端**不保存会话**,只验签。

- **签名密钥**取 `JWT_SECRET`;未设置时用内置默认值,服务照常启动。默认值是公开的,任何人可据此伪造令牌——**对外部署必须覆盖**
- **ctx 注入**:管理端接口用本地 `derive` 把账号作为 `authenticatedUser` 放进 ctx。不要用 `as: 'scoped'`——它会作用到所在实例的全部路由,把同一实例里的登录接口一起挡住
- **两个令牌域**:Agent 接口用设备令牌,管理端用 JWT;两者共用 `Authorization` 头但路径不重叠
- **注册要两样**:除邀请码外还要账号密码,成员据此归属到账号;同时记一条 `user_networks`,用户页与“已加入的网络”因此不需要设备就能显示
- **加入与设备分离**:网页上用邀请码加入只写 `user_networks`(用户级关系),WireGuard 成员仍由 agent 注册产生;两者各管一层

## 已知边界

| 边界 | 影响 | 归属 |
|---|---|---|
| 端口范围宽度 = 网络数量上限 | 80 个网络 | 可扩到 51820-51999 |
| hub 扛所有流量 | 带宽为成员之和,传文件会打爆 | Phase 3 打洞解决 |
| hub 能看到明文 | Phase 1 的取舍 | Phase 2 端到端加密 |
| 同网络内不设防 | 局域网语义 | 靠邀请码控制准入 |
| 家庭宽带多无公网 IPv4 | 双方都在 NAT 后时无法直连 | Phase 2/3 |

## 为什么一个网络要一套物理资源

隔离可以靠 iptables 规则做(单接口 + 精确放行),也可以靠结构做(每网络一个接口)。

选结构的理由:

- **规则漏一条就串网,结构不会。** 一个 peer 的包只能从它所在的接口进出,不需要事后校验
- 加网络时不用重算规则,只是多一个接口
- 成本是一个网络一个 UDP 端口,换来的是"隔离不依赖实现正确性"

代价是端口范围即网络上限,并且安全组需要放行一个范围。

## 为什么 Phase 1 用 hub 中转而不是直连

直连要求至少一方能在公网上被找到。家庭宽带普遍在 CGNAT 后面,两边都在 NAT 后时没有任何一方能被连上,必须有第三方参与。

hub 中转不解决 NAT,只是绕开它:双方都主动连 hub,NAT 只看到出站连接。代价是延迟翻倍、hub 带宽为成员之和、hub 能看到明文。

Phase 2 换成信封中继后,网络只存在于应用层(按节点 ID 转发),不再映射到内核资源,网络数量才真正自由。

## 为什么信任粒度是网络

局域网内不设防是语义,不是缺陷。物理局域网同样:同一台交换机下,嗅探、ARP 欺骗、端口扫描都做得到。

因此技术边界只有两条:网络之间绝对隔离;谁能进网络(邀请码)。

网络内部的行为靠"只跟熟人玩"这个社会约束,不靠技术。
