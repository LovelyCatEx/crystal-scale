# 设计说明

`CLAUDE.md` 仅承载不变式与约束。资源规划、表结构、接口清单、命令、阶段与边界等演进内容记录于此。

## 资源规划

创建网络时从固定池中各取一份,删除时全部回收。

| 资源 | 当前取值 | 说明 |
|---|---|---|
| UDP 端口 | 自 `52120` 起顺序分配 | 每网络一个,`UNIQUE` |
| 网段 | 从 `100.64.0.0/16` 切分 `/24` | 业务网络自 `100.64.1.0/24` 起 |
| 保留段 | `100.64.0.0/24` | 预留基础设施 |
| hub 地址 | 该网络的 `.1` | 网关位 |
| 成员地址 | `.2` ~ `.254` | `.0` 与 `.255` 不可分配 |
| 接口名 | Linux 为 `wg-<id>`;macOS 由 `wireguard-go` 分配 `utunN` | 以创建后的实际名称为准,后续 peer 操作均引用该名称 |

安全组需放行 `UDP 52120-52200`:一条规则支持 81 个网络。该范围宽度即网络数量上限。

隧道端点由 agent 注册时使用的主机名加该网络的端口组成,控制平面不单独下发。因此隧道端口必须与控制平面位于同一主机、且对外端口与分配端口一致;经反向代理或端口映射改变端口时,推导结果与实际不符。

## 目录布局

```
crystal-scale-controller/               # 控制平面,兼作中继
  app.config.ts                        # 应用名与版本号的唯一来源
  scripts/compile.ts                   # 前端构建与单文件打包
  server/src/                          # 入口、路由、db、alloc、wg、auth
  server/src/common/static/embedded-static.ts   # 内嵌前端,单端口
  web/                                 # 管理面板;vite 将 /api 代理至 server

crystal-scale-agent/                   # 设备侧执行器
docs/                                  # 设计说明
```

仓库根约定:

- 不设根 `package.json`;两个子项目各自安装、构建与部署
- 仅一份 `.gitignore`,置于根目录;路径无关模式对内嵌目录同样生效
- 根目录不存放源码;执行命令前进入对应子项目目录

## 数据与迁移

表结构以 `server/src/db/schema.ts` 为准(Drizzle),不在文档中重复维护。迁移脚本位于 `server/drizzle/`。

| 动作 | 位置 / 命令 |
|---|---|
| 修改表结构 | 编辑 `server/src/db/schema.ts` |
| 生成迁移 | `bun run --cwd server db:generate` |
| 应用迁移 | 服务启动时自动执行;亦可执行 `db:migrate` |

约束:

- 唯一索引:`(network_id, ip)`、`(network_id, pubkey)`、`(network_id, device_id)`
- 不使用外键:schema 不声明 REFERENCES,关联与级联由业务代码完成
- `devices` 与 `members` 分离:一台物理设备可加入多个网络,每个网络对应一个身份
- `devices.user_id` 记录设备归属的账号;`members.user_id` 记录成员归属的账号
- `user_networks` 记录账号与网络的加入关系,与设备无关
- 启动时迁移至最新版本;失败必须抛出,不以未完成的状态继续服务
- 迁移目录随产物内嵌,编译时加入 `assets`;读取端从 `Bun.embeddedFiles` 反推前缀

早期以 `CREATE TABLE IF NOT EXISTS` 建立的数据库与迁移机制不兼容,升级时须删除原数据库文件。

## 接口清单

```
# 初始化与登录(公开)
GET    /api/auth/state               → { initialized }
POST   /api/auth/init                { username, password } → { token }
POST   /api/auth/login               { username, password } → { token }
GET    /api/auth/me                  → { id, username }

# 用户管理
GET    /api/users                    → 账号列表,含各自已加入的网络
POST   /api/users                    { username, password }

# 网络管理
GET    /api/networks                 → 含 memberCount 与 userCount
POST   /api/networks                 { name }
DELETE /api/networks/:id
POST   /api/networks/:id/invite/reset
GET    /api/networks/:id/members
DELETE /api/members/:id

# 加入关系
GET    /api/networks/joined          → 当前账号已加入的网络
POST   /api/networks/join            { invite }

# Agent
POST   /api/register                 { username, password, deviceName, platform, deviceId?, invite? }
                                     → { deviceId, token, networks }
GET    /api/agent/networks           → 账号已加入的网络,含 attached 标记
POST   /api/agent/attach             { networkId, pubkey } → { ip }
GET    /api/agent/config             → 已挂载的网络与 hub 信息
POST   /api/agent/heartbeat
```

管理端接口要求 `Authorization: Bearer <JWT>`;Agent 接口要求 `Authorization: Bearer <设备令牌>`。两者路径不重叠。

`GET /api/agent/config` 仅返回调用者自身的信息,不包含其他成员的地址或公钥。成员名单仅在管理面板中呈现。

## 命令

```bash
bun run dev            # server 与 web 并行
bun run dev:server     # 仅启动 server
bun run dev:web        # 仅启动 web
bun run typecheck      # 两个 workspace 的类型检查
bun run test           # 单元测试
bun run compile        # 前端构建与单文件产物
sudo ./scripts/dev-server.sh        # 以 root 启动 server
bun run --cwd server db:generate    # 修改 schema 后生成迁移
bun run --cwd server db:migrate     # 手动应用迁移
```

端口与脚本名称以 `package.json` 为准,此处不重复维护。

## 实施阶段

| Phase | 内容 | 验收 |
|---|---|---|
| 1a | 数据库、建网络接口、wg 接口管理 | 服务器上出现对应网卡 |
| 1b | 注册流程、Agent、配置下发 | 两台设备互通 |
| 1c | 多网络、转发层隔离、管理面板 | 网络之间互不可达 |
| 2 | 信封中继(WebSocket/443) | hub 不可见明文,可穿越仅开放 443 的网络 |
| 3 | 打洞直连 | 延迟与中继带宽下降 |
| 4 | macOS 与 Windows Agent | 覆盖更多设备 |

优先完成 1a:前置条件未满足时,Agent 无可用目标。

## 平台支持

| 平台 | 创建网卡的命令序列 | 依赖 |
|---|---|---|
| Linux | `ip link add … type wireguard` → `wg set` → `ip addr add` → `ip link set up` | `wireguard-tools` 与内核 WireGuard 模块 |
| macOS | `wireguard-go utun` → 轮询 `wg show interfaces` 取得新名称 → `wg set` → `ifconfig` 配置地址并启用 | `brew install wireguard-tools wireguard-go`;接口操作需 root |

增删 peer 两端一致,均使用 `wg set`,成员变更不影响已建立的连接。

macOS 的三项限制:

- **网卡名称不可指定**:`utunN` 由 `wireguard-go` 分配,创建后回填数据库
- **接口随守护进程消失**:接口由 `wireguard-go` 持有,该进程退出则接口消失。启动时按 `networks.iface` 逐个校验,缺失则重建、回写实际名称,再补齐该网络全部启用成员;删除网络时接口缺失视为已删除。反之若 `wireguard-go` 遗留下来并持有接口,启动时视为接口仍在,残留进程需手工处理
- **转发依赖系统配置**:pf 规则需在 `/etc/pf.conf` 中引用并启用 pf,见「转发与隔离」

## 转发与隔离

hub 在成员之间转发流量,并仅放行同一网络内的转发。

| 环节 | Linux | macOS |
|---|---|---|
| 内核转发 | `sysctl -w net.ipv4.ip_forward=1` | `sysctl -w net.inet.ip.forwarding=1` |
| 隔离规则 | 自定义链 `CRYSTAL-SCALE`,挂于 FORWARD 首位 | pf anchor `crystal-scale` |
| 放行 | `-i <iface> -d <cidr> -j ACCEPT` | `pass in/out on <iface> from/to <cidr>` |
| 拒绝 | `-i <iface> -j DROP` | `block drop in/out on <iface> all` |
| 网段路由 | `ip addr add` 自动生成 | `route add -net <cidr> -interface <iface>` |

规则按当前网络全量重建,在启动时、创建网络后与删除网络后各同步一次。

启用内核转发后本机即成为路由器。本产品的规则只约束自身网卡,其他接口之间是否转发仍由宿主机既有策略决定,部署时应先确认宿主机的转发策略。

macOS 侧两项系统副作用,均需以 root 运行控制平面:

- 在 `/etc/pf.conf` 的 anchor 段插入 `crystal-scale` 引用,置于 `com.apple` 之前,以免被系统规则先行放行
- 启用 pf(`pfctl -E`);已由其他软件启用时不重复调用,该命令带引用计数

## 认证

登录返回 JWT(HS256),前端存于 localStorage 并在 `Authorization: Bearer` 中携带;服务端不保存会话,仅验签。

- **签名密钥**取自 `JWT_SECRET`;未配置时使用内置默认值,服务照常启动。该默认值公开可查,可据此伪造令牌,对外部署必须覆盖
- **注册**仅需账号与密码,邀请码为可选参数;携带邀请码时同时完成该网络的加入
- **ctx 注入**:管理端接口通过本地 `derive` 将账号以 `authenticatedUser` 注入 ctx。不得使用 `as: 'scoped'`:其作用范围为所在实例的全部路由,将连带拦截同一实例中的公开接口
- **两个令牌域**:Agent 接口使用设备令牌,管理端使用 JWT;两者共用 `Authorization` 头,路径不重叠

## 加入与挂载

账号与网络的加入关系分为三层,各由不同实体产生:

| 层 | 表 | 产生方式 | 含义 |
|---|---|---|---|
| 加入 | `user_networks` | 网页输入邀请码,或 `register` 携带邀请码 | 账号已加入该网络 |
| 挂载 | `members` | `POST /api/agent/attach` | 某台设备在该网络中持有公钥与虚拟 IP |
| 网卡 | 本机 | Agent 据 `config` 创建 | 该设备上的实际隧道 |

于是:网页加入之后,Agent 只需认证即可取得清单,逐网络生成密钥并挂载;账号退出网络后,`config` 不再返回该网络,Agent 随之下线并删除网卡。

密钥按网络独立:一台设备加入 N 个网络即持有 N 对密钥,网络之间不可关联。

## 已知边界

| 边界 | 影响 | 归属 |
|---|---|---|
| 端口范围宽度等于网络数量上限 | 81 个网络 | 可扩展至 52120-52300 |
| hub 承担全部流量 | 带宽为全体成员之和,大文件传输将占满上行 | Phase 3 |
| hub 可读取明文 | Phase 1 的取舍 | Phase 2 端到端加密 |
| 网络内不设访问控制 | 局域网的语义 | 准入由邀请码控制 |
| 家庭宽带普遍无公网 IPv4 | 双方均位于 NAT 后时无法直连 | Phase 2/3 |

## 决策理由

### 一个网络一套物理资源

隔离可由转发规则实现(单接口配合精确放行),亦可由结构实现(每网络一张网卡)。

选择结构的理由:

- 转发规则一旦遗漏即产生跨网络转发;结构隔离不存在该失效模式
- 新增网络无需重算规则
- 代价为每网络占用一个 UDP 端口,收益是隔离不依赖实现正确性

### 端口池起点避开 51820

k3s 的 flannel wireguard 后端默认占用 UDP 51820。端口池起点定为 `52120`,范围 `52120-52200`。

### Phase 1 采用 hub 中转

直连要求至少一方具备公网可达地址。家庭宽带普遍位于 CGNAT 之后,双方均不可被动连接,因此需要第三方参与。

hub 中转不消除 NAT,而是回避:双方均主动连接 hub,出站连接由 NAT 放行。代价为延迟增加、hub 带宽等于全体成员之和、且 hub 可读取明文。

Phase 2 改为信封中继后,网络仅存在于应用层(按节点标识转发),不再映射内核资源,网络数量不再受端口数量约束。

### 信任粒度为网络

网络内不设访问控制属语义而非缺陷。物理局域网同样如此:同一交换机下,嗅探、ARP 欺骗与端口扫描均可行。

技术边界因此仅有两条:网络之间强制隔离;成员准入由邀请码控制。

网络内的行为约束来自成员筛选,不来自技术手段。
