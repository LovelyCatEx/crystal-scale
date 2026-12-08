//go:build linux

package wg

import "fmt"

type linuxManager struct {
	run Runner
}

// NewManager 返回适用于 Linux 的网卡管理器。
func NewManager(run Runner) Manager {
	return &linuxManager{run: run}
}

func (m *linuxManager) Exists(name string) (bool, error) {
	names, err := InterfaceNames(m.run)
	if err != nil {
		return false, err
	}

	return contains(names, name), nil
}

func (m *linuxManager) Create(d Desired) (string, error) {
	if _, err := m.run(nil, "ip", "link", "add", d.Name, "type", "wireguard"); err != nil {
		return "", err
	}

	if err := setPrivateKey(m.run, d.Name, d.PrivateKey); err != nil {
		return "", err
	}

	address := fmt.Sprintf("%s/%d", d.Address, d.PrefixLen)

	if _, err := m.run(nil, "ip", "addr", "add", address, "dev", d.Name); err != nil {
		return "", err
	}

	if _, err := m.run(nil, "ip", "link", "set", d.Name, "up"); err != nil {
		return "", err
	}

	return d.Name, nil
}

func (m *linuxManager) ApplyPeer(name string, d Desired) error {
	return applyPeer(m.run, name, d)
}

func (m *linuxManager) Delete(name string) error {
	_, err := m.run(nil, "ip", "link", "del", name)

	return err
}
