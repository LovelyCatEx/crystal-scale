# crystal-scale-agent

设备侧执行器,以 Go 实现。将控制平面下发的期望状态收敛至本机:拉取配置、创建或更新网卡、维持心跳。

## 定位

- **非事实源。** 本地不保存权威状态,以 `crystal-scale-controller` 为准
- **声明式收敛。** 拉取期望状态,与本机实际状态比对,仅应用差异;进程重启后自动恢复
- **密钥边界。** 密钥对在本地生成,仅上报公钥;私钥写入本地状态文件,不上传
- **平台。** Linux 与 macOS 已实现;Windows 未落地

## 前置条件

| 项 | 要求 |
|---|---|
| `wireguard-tools` | 提供 `wg`。`run` 与 `status` 需要 |
| `wireguard-go` | 仅 macOS 需要:`brew install wireguard-go` |
| root | `run` 需要,创建网卡属特权操作;`register` 不需要 |
| 网络可达 | 控制平面的 API 与该网络的 WireGuard UDP 端口必须均可访问 |

`--server` 决定 hub 地址:agent 以该地址的**主机名**加网络端口组成 hub 端点。因此隧道端口须与控制平面同主机、同端口;经反向代理或端口映射改变端口时,推导结果与实际不符。填写回环地址时,agent 将连接本机的隧道端口,仅适用于同机测试。

## 快速开始

### 1. 控制平面准备

1. 管理面板 → All networks → 创建网络,记录邀请码与端口
2. 管理面板 → Networks → 输入邀请码加入该网络
3. 安全组放行该网络的 UDP 端口

**控制平面重启后会自动重建网卡。**启动时逐个校验 `networks.iface`,接口缺失则按原端口与密钥重建,macOS 上接受新分配的 `utunN` 并回写,随后补齐该网络全部启用成员。若残留的 `wireguard-go` 仍持有接口,启动时视为接口仍在。

### 2. 构建

```bash
cd crystal-scale-agent
go build -o csa ./cmd/csa
```

交叉编译与产物命名见「构建与交叉编译」。

### 3. 注册

```bash
./csa register --server http://<控制平面地址>:6010 --user <账号> --password '<密码>'
```

输出设备标识与账号已加入的网络。携带 `--invite <邀请码>` 时同时完成该网络的加入,等同于管理面板上的操作。

令牌与网络清单写入 `~/.crystalscale-agent/state.json`。

### 4. 运行

```bash
sudo ./csa run
```

首次运行会为每个尚未持有密钥的网络生成密钥、调用 `attach` 领取地址,随后创建网卡。此后每 30 秒执行一次拉取、对齐与心跳,间隔由 `--interval` 调整。

本地尚无令牌时,可在同一条命令里提供凭据,免去单独的注册步骤:

```bash
sudo env PATH=/opt/homebrew/bin:/usr/bin:/bin:/sbin ./csa run \
  --server http://<控制平面地址>:6010 --user <账号> --password '<密码>'
```

### 5. 验证

| 检查点 | 期望 |
|---|---|
| 网络详情页 | `1 devices / 1 user` |
| `sudo wg show` | 存在 peer,且 `latest handshake` 有时间戳 |
| `sudo wg show interfaces` | 出现 `wg-<networkId>`;macOS 为 `utunN` |

## 命令

| 命令 | 作用 |
|---|---|
| `register` | 以账号密码登记本设备,返回账号已加入的网络 |
| `run` | 常驻运行:挂载未持有密钥的网络,然后拉取配置、对齐本机、上报心跳。本地无令牌时,若给出凭据则先完成注册 |
| `status` | 打印本地状态与本机网卡,供排障 |

## 本地状态

`~/.crystalscale-agent/state.json`,目录权限 0700,文件权限 0600。可由 `CRYSTAL_SCALE_AGENT_HOME` 覆盖。

内容为控制平面地址、设备标识、设备令牌,以及各网络的本机私钥与网卡名。

## 目录

```
cmd/csa/main.go       CLI 入口
internal/control      控制平面客户端
internal/store        本地状态:令牌与每网络私钥
internal/wg           网卡管理,按平台分别实现
internal/reconcile    期望状态与实际状态的对齐
```

## 平台差异

| 平台 | 创建网卡 | 删除网卡 |
|---|---|---|
| Linux | `ip link add` 配合 `wg set` 与 `ip addr add` | `ip link del` |
| macOS | `wireguard-go utun` 配合 `wg set` 与 `ifconfig` | 终止本进程创建的 `wireguard-go` |

macOS 上不可指定网卡名称,由 `wireguard-go` 分配 `utunN`,创建后回填本地状态。该映射仅存在于内存与状态文件,agent 重启后由下一轮同步重建。

## 排障

| 现象 | 原因 |
|---|---|
| 未找到 `wg`,或 `genkey` 失败 | 未安装 `wireguard-tools` |
| `401 unauthorized` | 账号或密码错误;令牌失效时重新执行 `register` |
| `404 network not joined` | 该账号尚未加入该网络 |
| `operation not permitted` | 未以 root 运行 `run` |
| 网卡已创建但隧道不通 | 安全组未放行对应 UDP 端口,或 `--server` 使用了回环地址 |
| macOS 上 `ifconfig` 失败 | 未安装 `wireguard-go`,或未以 root 运行 |

## 停止与清理

停止 `run` 不会删除网卡。令 agent 自行清理的方式是:在管理面板移除该成员或删除网络,再执行一轮同步。

agent 已停止时需手工处理:Linux 执行 `ip link del <iface>`;macOS 终止对应的 `wireguard-go` 进程。

## 构建与交叉编译

```bash
go build -o csa ./cmd/csa                                  # 本机,即 GOOS/GOARCH 的当前值
GOOS=darwin GOARCH=arm64 go build -o csa-darwin-arm64 ./cmd/csa
GOOS=linux  GOARCH=amd64 go build -o csa-linux-amd64  ./cmd/csa
GOOS=linux  GOARCH=arm64 go build -o csa-linux-arm64  ./cmd/csa
```

交叉编译时编译器仍在本机运行,仅按 `GOOS`/`GOARCH` 生成目标平台产物。产物不可在编译机执行:

```
$ ./csa-linux-arm64
zsh: exec format error
```

| | 本地构建 | 交叉编译 |
|---|---|---|
| 编译器运行于 | 本机 | 本机 |
| 产物运行于 | 本机 | 目标平台 |
| 用途 | 开发与本机调试 | 部署至服务器、树莓派、路由器 |
| 常见错误 | 无 | 在编译机或错误架构上执行,报 `exec format error` |

**产物命名。** 统一采用 `<名称>-<GOOS>-<GOARCH>`,避免本地构建与交叉编译互相覆盖。仅在开发机上运行的产物可直接命名为 `csa`。

**无需交叉工具链的原因。** Go 标准库自带各平台实现;本 agent 依赖链中不含 cgo,`wg`、`ifconfig`、`wireguard-go` 均为运行期 `exec` 的子进程,不参与编译。引入 cgo 后该方式不再适用。

不变式见仓库根 `CLAUDE.md`,接口契约与阶段规划见 `docs/design.md`。
