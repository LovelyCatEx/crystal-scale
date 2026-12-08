package wg

import "strings"

// KeyPair 是本地生成的密钥对。私钥不出本机,仅上报公钥。
type KeyPair struct {
	PrivateKey string
	PublicKey  string
}

// GenerateKeyPair 由本机 wg 生成密钥对。
func GenerateKeyPair(run Runner) (KeyPair, error) {
	private, err := run(nil, "wg", "genkey")
	if err != nil {
		return KeyPair{}, err
	}

	privateKey := strings.TrimSpace(private)

	publicKey, err := PublicKey(run, privateKey)
	if err != nil {
		return KeyPair{}, err
	}

	return KeyPair{PrivateKey: privateKey, PublicKey: publicKey}, nil
}

// PublicKey 由私钥推导公钥,供复用已保存的私钥。
func PublicKey(run Runner, privateKey string) (string, error) {
	public, err := run([]byte(privateKey+"\n"), "wg", "pubkey")
	if err != nil {
		return "", err
	}

	return strings.TrimSpace(public), nil
}
