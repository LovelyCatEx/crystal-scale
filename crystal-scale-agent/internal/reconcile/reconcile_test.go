package reconcile

import (
	"testing"

	"crystal-scale-agent/internal/control"
	"crystal-scale-agent/internal/store"
	"crystal-scale-agent/internal/wg"
)

type fakeManager struct {
	existing map[string]bool
	created  []wg.Desired
	peers    []string
	deleted  []string
	// assign 非空时,Create 返回该名称(macOS 的情形)。
	assign string
}

func (m *fakeManager) Exists(name string) (bool, error) {
	return m.existing[name], nil
}

func (m *fakeManager) Create(d wg.Desired) (string, error) {
	m.created = append(m.created, d)

	if m.assign != "" {
		return m.assign, nil
	}

	return d.Name, nil
}

func (m *fakeManager) ApplyPeer(name string, _ wg.Desired) error {
	m.peers = append(m.peers, name)

	return nil
}

func (m *fakeManager) Delete(name string) error {
	m.deleted = append(m.deleted, name)

	return nil
}

func config(networkID, address string) control.Config {
	return control.Config{
		DeviceID: "device",
		Networks: []control.Network{{
			NetworkID: networkID,
			Address:   address,
			CIDR:      "100.64.1.0/24",
			Hub:       control.Hub{Endpoint: "hub:51820", PublicKey: "hub-key"},
		}},
	}
}

func TestApplyCreatesMissingInterfaceAndAppliesPeer(t *testing.T) {
	// Apply 会写入本地状态,隔离到临时目录以免覆盖真实状态
	t.Setenv("CRYSTAL_SCALE_AGENT_HOME", t.TempDir())

	manager := &fakeManager{existing: map[string]bool{}}
	state := &store.State{
		Server:   "https://control.example",
		Networks: []store.Network{{NetworkID: "abc12345", PrivateKey: "key"}},
	}

	result, err := Apply(manager, state, config("abc12345", "100.64.1.2/32"))
	if err != nil {
		t.Fatalf("Apply 返回错误: %v", err)
	}

	if len(result.Created) != 1 || result.Created[0] != "wg-abc12345" {
		t.Fatalf("创建结果不符: %v", result.Created)
	}

	if len(manager.created) != 1 {
		t.Fatalf("Create 调用次数不符: %d", len(manager.created))
	}

	desired := manager.created[0]
	if desired.Address != "100.64.1.2" || desired.PrefixLen != 24 || desired.CIDR != "100.64.1.0/24" {
		t.Fatalf("期望状态不符: %+v", desired)
	}

	if len(manager.peers) != 1 || manager.peers[0] != "wg-abc12345" {
		t.Fatalf("ApplyPeer 调用不符: %v", manager.peers)
	}
}

func TestApplyBackfillsAssignedName(t *testing.T) {
	// Apply 会写入本地状态,隔离到临时目录以免覆盖真实状态
	t.Setenv("CRYSTAL_SCALE_AGENT_HOME", t.TempDir())

	manager := &fakeManager{existing: map[string]bool{}, assign: "utun7"}
	state := &store.State{Networks: []store.Network{{NetworkID: "abc12345", PrivateKey: "key"}}}

	if _, err := Apply(manager, state, config("abc12345", "100.64.1.2/32")); err != nil {
		t.Fatalf("Apply 返回错误: %v", err)
	}

	local, ok := state.Find("abc12345")
	if !ok || local.Interface != "utun7" {
		t.Fatalf("未回填网卡名: %+v", local)
	}

	if len(manager.peers) != 1 || manager.peers[0] != "utun7" {
		t.Fatalf("ApplyPeer 未使用实际名称: %v", manager.peers)
	}
}

func TestApplyDeletesInterfacesAbsentFromConfig(t *testing.T) {
	// Apply 会写入本地状态,隔离到临时目录以免覆盖真实状态
	t.Setenv("CRYSTAL_SCALE_AGENT_HOME", t.TempDir())

	manager := &fakeManager{existing: map[string]bool{"wg-abc12345": true}}
	state := &store.State{
		Networks: []store.Network{{NetworkID: "abc12345", Interface: "wg-abc12345", PrivateKey: "key"}},
	}

	result, err := Apply(manager, state, control.Config{DeviceID: "device"})
	if err != nil {
		t.Fatalf("Apply 返回错误: %v", err)
	}

	if len(result.Deleted) != 1 || result.Deleted[0] != "wg-abc12345" {
		t.Fatalf("删除结果不符: %v", result.Deleted)
	}

	if len(state.Networks) != 0 {
		t.Fatalf("本地材料未清理: %+v", state.Networks)
	}
}

func TestApplyRejectsMissingPrivateKey(t *testing.T) {
	// Apply 会写入本地状态,隔离到临时目录以免覆盖真实状态
	t.Setenv("CRYSTAL_SCALE_AGENT_HOME", t.TempDir())

	manager := &fakeManager{existing: map[string]bool{}}
	state := &store.State{Networks: []store.Network{{NetworkID: "abc12345"}}}

	if _, err := Apply(manager, state, config("abc12345", "100.64.1.2/32")); err == nil {
		t.Fatal("缺少私钥时应返回错误")
	}
}
