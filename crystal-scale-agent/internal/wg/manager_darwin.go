//go:build darwin

package wg

import (
	"fmt"
	"os"
	"os/exec"
	"strings"
	"time"
)

const (
	databasePollInterval = 50 * time.Millisecond
	databaseWaitTimeout  = 2 * time.Second
)

type darwinManager struct {
	run Runner
	// daemons 记录本进程创建的 wireguard-go 进程,按网卡名索引。
	daemons map[string]*os.Process
	// routes 记录本进程安装的网段路由,按网卡名索引;删除网卡时据此回收。
	routes map[string]string
}

// NewManager 返回适用于 macOS 的网卡管理器。
func NewManager(run Runner) Manager {
	return &darwinManager{
		run:     run,
		daemons: map[string]*os.Process{},
		routes:  map[string]string{},
	}
}

func (m *darwinManager) Exists(name string) (bool, error) {
	names, err := InterfaceNames(m.run)
	if err != nil {
		return false, err
	}

	return contains(names, name), nil
}

func (m *darwinManager) Create(d Desired) (string, error) {
	before, err := InterfaceNames(m.run)
	if err != nil {
		return "", err
	}

	cmd := exec.Command("wireguard-go", "utun")
	if err := cmd.Start(); err != nil {
		return "", fmt.Errorf("start wireguard-go: %w", err)
	}

	name, err := m.waitForNew(before)
	if err != nil {
		_ = cmd.Process.Kill()

		return "", err
	}

	m.daemons[name] = cmd.Process

	if err := setPrivateKey(m.run, name, d.PrivateKey); err != nil {
		m.stop(name)

		return "", err
	}

	mask, err := Netmask(d.PrefixLen)
	if err != nil {
		m.stop(name)

		return "", err
	}

	if _, err := m.run(nil, "ifconfig", name, "inet", d.Address, d.Address, "netmask", mask); err != nil {
		m.stop(name)

		return "", err
	}

	if _, err := m.run(nil, "ifconfig", name, "up"); err != nil {
		m.stop(name)

		return "", err
	}

	if err := m.ensureRoute(name, d.CIDR); err != nil {
		m.stop(name)

		return "", err
	}

	return name, nil
}

// ensureRoute 安装网段路由,幂等。
// utun 是点对点设备,掩码不生成网段路由;不加则除本机地址外的成员地址均走默认路由。
//
// `-ifscope` 使同一网段可在多个接口上各持一条路由:控制平面兼作 hub,与 agent 同机运行时
// 两者都认领同一网段,不加作用域将报 `File exists`。
func (m *darwinManager) ensureRoute(name, cidr string) error {
	if m.routes[name] == cidr {
		return nil
	}

	_, err := m.run(nil, "route", "-n", "add", "-net", cidr, "-ifscope", name, "-interface", name)
	if err != nil && !m.hasRoute(name, cidr) {
		return err
	}

	m.routes[name] = cidr

	return nil
}

// hasRoute 判断路由表中是否已有该网段指向本网卡的条目。
// 重启后进程内记录为空,而作用域路由仍在,此时增会报 File exists。
func (m *darwinManager) hasRoute(name, cidr string) bool {
	output, err := m.run(nil, "netstat", "-rn", "-f", "inet")
	if err != nil {
		return false
	}

	// 网段恒为 /24:netstat 将 100.64.1.0/24 显示为 100.64.1/24
	network, _, _ := strings.Cut(cidr, "/")
	want := strings.TrimSuffix(network, ".0") + "/24"

	for _, line := range strings.Split(output, "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}

		if fields[0] == want && fields[len(fields)-1] == name {
			return true
		}
	}

	return false
}

func (m *darwinManager) ApplyPeer(name string, d Desired) error {
	// 接口已存在时 Create 不会调用,路由需在每轮同步中补齐
	if err := m.ensureRoute(name, d.CIDR); err != nil {
		return err
	}

	return applyPeer(m.run, name, d)
}

func (m *darwinManager) Delete(name string) error {
	// 先删除路由,再终止进程:接口随进程消失后即无法精确回收其路由
	if cidr, ok := m.routes[name]; ok {
		_, _ = m.run(nil, "route", "delete", "-net", cidr, "-interface", name)
		delete(m.routes, name)
	}

	if process, ok := m.daemons[name]; ok {
		_ = process.Kill()
		delete(m.daemons, name)

		return nil
	}

	// 非本进程创建(如 agent 曾重启):仅关闭网卡,守护进程保留在系统中。
	_, err := m.run(nil, "ifconfig", name, "down")

	return err
}

func (m *darwinManager) stop(name string) {
	if process, ok := m.daemons[name]; ok {
		_ = process.Kill()
		delete(m.daemons, name)
	}
}

// waitForNew 比对创建前后的接口列表,识别 wireguard-go 新建的网卡。
// macOS 不可指定网卡名称,只能事后识别。
func (m *darwinManager) waitForNew(before []string) (string, error) {
	deadline := time.Now().Add(databaseWaitTimeout)

	for time.Now().Before(deadline) {
		names, err := InterfaceNames(m.run)
		if err != nil {
			return "", err
		}

		for _, name := range names {
			if !contains(before, name) {
				return name, nil
			}
		}

		time.Sleep(databasePollInterval)
	}

	return "", fmt.Errorf("wireguard-go did not create an interface in time")
}
