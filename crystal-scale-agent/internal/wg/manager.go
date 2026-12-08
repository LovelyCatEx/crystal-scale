package wg

// Desired 描述本机为某个网络应持有的网卡状态。
type Desired struct {
	// Name 是预期网卡名,仅 Linux 采用;macOS 由 wireguard-go 分配。
	Name string
	// Address 是不含掩码的本机地址,例如 100.64.1.2。
	Address string
	// PrefixLen 取自网络网段,用于安装同网段路由。
	PrefixLen int
	// CIDR 是网络网段,作为 hub peer 的 AllowedIPs。
	CIDR string

	PrivateKey   string
	HubPublicKey string
	HubEndpoint  string
}

// Manager 负责本机网卡的创建、更新与删除。
type Manager interface {
	// Exists 报告指定名称的网卡是否存在。
	Exists(name string) (bool, error)
	// Create 创建网卡并返回实际名称。
	Create(d Desired) (string, error)
	// ApplyPeer 写入 hub peer。操作幂等,可重复调用。
	ApplyPeer(name string, d Desired) error
	// Delete 删除网卡。
	Delete(name string) error
}
