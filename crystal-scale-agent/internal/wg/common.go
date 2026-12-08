package wg

import (
	"fmt"
	"os"
	"slices"
	"strings"
)

// InterfacePrefix 是 agent 创建网卡时使用的名称前缀。
const InterfacePrefix = "wg-"

// Keepalive 是 hub peer 的保活间隔,单位秒。agent 通常位于 NAT 之后。
const Keepalive = 25

// InterfaceNames 列出本机现有 WireGuard 网卡。
func InterfaceNames(run Runner) ([]string, error) {
	out, err := run(nil, "wg", "show", "interfaces")
	if err != nil {
		return nil, err
	}

	return strings.Fields(out), nil
}

func contains(names []string, want string) bool {
	return slices.Contains(names, want)
}

// WriteKeyFile 将私钥写入临时文件(0600)。`wg set ... private-key` 仅接受文件路径。
func WriteKeyFile(key string) (string, error) {
	file, err := os.CreateTemp("", "crystal-scale-agent-*.key")
	if err != nil {
		return "", err
	}

	if err := file.Chmod(0o600); err != nil {
		file.Close()
		os.Remove(file.Name())

		return "", err
	}

	if _, err := file.WriteString(key); err != nil {
		file.Close()
		os.Remove(file.Name())

		return "", err
	}

	if err := file.Close(); err != nil {
		os.Remove(file.Name())

		return "", err
	}

	return file.Name(), nil
}

// Netmask 将前缀长度转换为点分十进制掩码。
func Netmask(prefix int) (string, error) {
	if prefix < 0 || prefix > 32 {
		return "", fmt.Errorf("prefix length out of range: %d", prefix)
	}

	mask := ^uint32(0) << (32 - prefix)

	return fmt.Sprintf("%d.%d.%d.%d",
		byte(mask>>24), byte(mask>>16), byte(mask>>8), byte(mask)), nil
}

func setPrivateKey(run Runner, name, key string) error {
	file, err := WriteKeyFile(key)
	if err != nil {
		return err
	}
	defer os.Remove(file)

	_, err = run(nil, "wg", "set", name, "private-key", file)

	return err
}

func applyPeer(run Runner, name string, d Desired) error {
	_, err := run(nil, "wg", "set", name,
		"peer", d.HubPublicKey,
		"endpoint", d.HubEndpoint,
		"allowed-ips", d.CIDR,
		"persistent-keepalive", fmt.Sprint(Keepalive),
	)

	return err
}
