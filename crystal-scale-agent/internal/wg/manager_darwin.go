//go:build darwin

package wg

import (
	"fmt"
	"os"
	"os/exec"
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
}

// NewManager 返回适用于 macOS 的网卡管理器。
func NewManager(run Runner) Manager {
	return &darwinManager{run: run, daemons: map[string]*os.Process{}}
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
		return "", fmt.Errorf("启动 wireguard-go: %w", err)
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

	return name, nil
}

func (m *darwinManager) ApplyPeer(name string, d Desired) error {
	return applyPeer(m.run, name, d)
}

func (m *darwinManager) Delete(name string) error {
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

	return "", fmt.Errorf("wireguard-go 未在限定时间内创建网卡")
}
