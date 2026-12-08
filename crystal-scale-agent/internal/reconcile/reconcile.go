// Package reconcile 将控制平面下发的期望状态与本机实际状态对齐。
package reconcile

import (
	"fmt"
	"net"
	"strings"

	"crystal-scale-agent/internal/control"
	"crystal-scale-agent/internal/store"
	"crystal-scale-agent/internal/wg"
)

// Result 汇总一次对齐产生的变更。
type Result struct {
	Created []string
	Deleted []string
}

// desired 由远端配置与本地材料生成单网络的期望状态。
func desired(network control.Network, local store.Network) (wg.Desired, error) {
	if strings.TrimSpace(local.PrivateKey) == "" {
		return wg.Desired{}, fmt.Errorf("network %s has no local private key; re-register", network.NetworkID)
	}

	ip, _, err := net.ParseCIDR(network.Address)
	if err != nil {
		return wg.Desired{}, fmt.Errorf("parse address %s: %w", network.Address, err)
	}

	_, subnet, err := net.ParseCIDR(network.CIDR)
	if err != nil {
		return wg.Desired{}, fmt.Errorf("parse subnet %s: %w", network.CIDR, err)
	}

	prefix, _ := subnet.Mask.Size()

	name := local.Interface
	if name == "" {
		name = wg.InterfacePrefix + network.NetworkID
	}

	return wg.Desired{
		Name:         name,
		Address:      ip.String(),
		PrefixLen:    prefix,
		CIDR:         network.CIDR,
		PrivateKey:   local.PrivateKey,
		HubPublicKey: network.Hub.PublicKey,
		HubEndpoint:  network.Hub.Endpoint,
	}, nil
}

// Apply 使本机状态与配置一致:
// 缺失的网卡创建,存在的网卡写入 hub peer,配置中不存在的网卡删除。
func Apply(manager wg.Manager, state *store.State, cfg control.Config) (Result, error) {
	var result Result

	wanted := make(map[string]bool, len(cfg.Networks))

	for _, network := range cfg.Networks {
		local, ok := state.Find(network.NetworkID)
		if !ok {
			return result, fmt.Errorf("network %s has no local material; re-register", network.NetworkID)
		}

		target, err := desired(network, local)
		if err != nil {
			return result, err
		}

		exists, err := manager.Exists(target.Name)
		if err != nil {
			return result, err
		}

		name := target.Name

		if !exists {
			name, err = manager.Create(target)
			if err != nil {
				return result, err
			}

			result.Created = append(result.Created, name)
		}

		if err := manager.ApplyPeer(name, target); err != nil {
			return result, err
		}

		// macOS 的网卡名由 wireguard-go 分配,创建后回填本地材料。
		if name != local.Interface {
			local.Interface = name
			state.Upsert(local)
		}

		wanted[network.NetworkID] = true
	}

	// 复制一份切片:循环中会修改 state.Networks。
	for _, local := range append([]store.Network(nil), state.Networks...) {
		if wanted[local.NetworkID] {
			continue
		}

		if local.Interface != "" {
			if err := manager.Delete(local.Interface); err != nil {
				return result, err
			}

			result.Deleted = append(result.Deleted, local.Interface)
		}

		state.Remove(local.NetworkID)
	}

	if err := state.Save(); err != nil {
		return result, err
	}

	return result, nil
}
