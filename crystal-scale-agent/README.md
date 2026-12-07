# crystal-scale-agent

每台设备上的执行器。把控制平面下发的"期望状态"收敛到本机:拉配置、起 WireGuard 接口、维持心跳。

## 定位

- **不是事实源。** 本机不保存权威状态,一切以 `crystal-scale-controller` 为准
- **声明式。** 拉期望状态 → 与本机实际对比 → 只应用差异。重启后自动恢复
- **私钥不出设备。** 密钥对在本地生成,只上传公钥
- **Phase 1 仅支持 Linux。** 服务器、树莓派、OpenWrt;macOS / Windows 在 Phase 4

## 状态

**语言待定**(Go 或 Bun),因此本目录暂无代码。

选择依据与契约见仓库根的 `CLAUDE.md` 与 `docs/design.md`。
