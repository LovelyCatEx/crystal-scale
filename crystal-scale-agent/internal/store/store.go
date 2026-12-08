// Package store 持久化 agent 的本地状态。权威状态在控制平面,此处仅保存接入所需材料。
package store

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
)

const (
	dirName  = ".crystalscale-agent"
	fileName = "state.json"
)

// Network 记录本机加入某个网络所需的本地材料。
type Network struct {
	NetworkID string `json:"networkId"`
	// Interface 是本机网卡名。macOS 上由 wireguard-go 分配,创建后回填。
	Interface string `json:"interface"`
	// PrivateKey 仅存于本机,不上报。
	PrivateKey string `json:"privateKey"`
}

// State 是 agent 的本地状态。
type State struct {
	Server   string    `json:"server"`
	DeviceID string    `json:"deviceId"`
	Token    string    `json:"token"`
	Networks []Network `json:"networks"`
}

// Dir 返回数据目录,可由 CRYSTAL_SCALE_AGENT_HOME 覆盖。
func Dir() (string, error) {
	if custom := os.Getenv("CRYSTAL_SCALE_AGENT_HOME"); custom != "" {
		return custom, nil
	}

	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}

	return filepath.Join(home, dirName), nil
}

func filePath() (string, error) {
	dir, err := Dir()
	if err != nil {
		return "", err
	}

	return filepath.Join(dir, fileName), nil
}

// Load 读取本地状态。文件不存在时返回空状态。
func Load() (*State, error) {
	path, err := filePath()
	if err != nil {
		return nil, err
	}

	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return &State{}, nil
	}

	if err != nil {
		return nil, err
	}

	var state State
	if err := json.Unmarshal(data, &state); err != nil {
		return nil, err
	}

	return &state, nil
}

// Save 写入本地状态,目录 0700、文件 0600。
func (s *State) Save() error {
	dir, err := Dir()
	if err != nil {
		return err
	}

	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}

	data, err := json.MarshalIndent(s, "", "  ")
	if err != nil {
		return err
	}

	path, err := filePath()
	if err != nil {
		return err
	}

	return os.WriteFile(path, append(data, '\n'), 0o600)
}

// Find 按网络 id 返回本地材料。
func (s *State) Find(networkID string) (Network, bool) {
	for _, network := range s.Networks {
		if network.NetworkID == networkID {
			return network, true
		}
	}

	return Network{}, false
}

// Upsert 写入或更新某个网络的本地材料。
func (s *State) Upsert(network Network) {
	for i := range s.Networks {
		if s.Networks[i].NetworkID == network.NetworkID {
			s.Networks[i] = network

			return
		}
	}

	s.Networks = append(s.Networks, network)
}

// Remove 删除某个网络的本地材料。
func (s *State) Remove(networkID string) {
	kept := s.Networks[:0]

	for _, network := range s.Networks {
		if network.NetworkID != networkID {
			kept = append(kept, network)
		}
	}

	s.Networks = kept
}
