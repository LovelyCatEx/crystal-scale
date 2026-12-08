// csa 是 crystal-scale 的设备侧 agent。
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"crystal-scale-agent/internal/control"
	"crystal-scale-agent/internal/reconcile"
	"crystal-scale-agent/internal/store"
	"crystal-scale-agent/internal/wg"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}

	var err error

	switch os.Args[1] {
	case "register":
		err = register(os.Args[2:])
	case "run":
		err = run(os.Args[2:])
	case "status":
		err = status(os.Args[2:])
	case "help", "-h", "--help":
		usage()

		return
	default:
		usage()
		os.Exit(2)
	}

	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprint(os.Stderr, `csa is the crystal-scale device agent.

Usage:
  csa register --server URL --user NAME --password PASS [--invite CODE] [--name NAME]
  csa run [--interval 30s] [--server URL --user NAME --password PASS [--invite CODE] [--name NAME]]
  csa status

When no local token exists, run registers first if --server, --user and --password are given.
`)
}

// registerOptions 是注册所需的参数。run 与 register 共用。
type registerOptions struct {
	server   string
	username string
	password string
	invite   string
	name     string
}

// provided 报告是否给出了任何凭据参数。给出任一即视为要求注册。
func (o registerOptions) provided() bool {
	return o.server != "" || o.username != "" || o.password != ""
}

func (o registerOptions) validate() error {
	if o.server == "" || o.username == "" || o.password == "" {
		return errors.New("--server, --user and --password are required")
	}

	return nil
}

// registerDevice 以账号密码登记本设备,并把结果写入本地状态。
func registerDevice(ctx context.Context, state *store.State, options registerOptions) error {
	deviceName := options.name

	if deviceName == "" {
		host, err := os.Hostname()
		if err != nil {
			return err
		}

		deviceName = host
	}

	registration, err := control.New(options.server).Register(ctx, control.RegisterRequest{
		Username:   options.username,
		Password:   options.password,
		DeviceName: deviceName,
		Platform:   runtime.GOOS,
		DeviceID:   state.DeviceID,
		Invite:     options.invite,
	})
	if err != nil {
		return err
	}

	state.Server = options.server
	state.DeviceID = registration.DeviceID
	state.Token = registration.Token

	if err := state.Save(); err != nil {
		return err
	}

	fmt.Println("device registered:", registration.DeviceID)

	for _, network := range registration.Networks {
		fmt.Printf("  network %s (%s)\n", network.Name, network.CIDR)
	}

	return nil
}

// register 登记本设备。携带 --invite 时同时完成该网络的加入。
func register(args []string) error {
	flags := flag.NewFlagSet("register", flag.ExitOnError)
	options := registerOptions{}
	flags.StringVar(&options.server, "server", "", "control plane URL")
	flags.StringVar(&options.username, "user", "", "account name")
	flags.StringVar(&options.password, "password", "", "account password")
	flags.StringVar(&options.invite, "invite", "", "invite code; also joins that network")
	flags.StringVar(&options.name, "name", "", "device name, defaults to the hostname")
	_ = flags.Parse(args)

	if err := options.validate(); err != nil {
		return err
	}

	state, err := store.Load()
	if err != nil {
		return err
	}

	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()

	return registerDevice(ctx, state, options)
}

// run 常驻运行。本地无令牌且提供了凭据时,先完成注册。
func run(args []string) error {
	flags := flag.NewFlagSet("run", flag.ExitOnError)
	interval := flags.Duration("interval", 30*time.Second, "sync interval")
	options := registerOptions{}
	flags.StringVar(&options.server, "server", "", "control plane URL; used to register when no token exists")
	flags.StringVar(&options.username, "user", "", "account name; used to register when no token exists")
	flags.StringVar(&options.password, "password", "", "account password; used to register when no token exists")
	flags.StringVar(&options.invite, "invite", "", "invite code; also joins that network")
	flags.StringVar(&options.name, "name", "", "device name, defaults to the hostname")
	_ = flags.Parse(args)

	state, err := store.Load()
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	switch {
	case options.provided():
		if err := options.validate(); err != nil {
			return err
		}

		if err := registerDevice(ctx, state, options); err != nil {
			return err
		}
	case state.Token == "":
		return errors.New("not registered: provide --server, --user and --password, or run csa register first")
	}

	client := control.New(state.Server)
	manager := wg.NewManager(wg.ExecRunner)

	fmt.Printf("%s starting sync: control plane %s, interval %s\n", timestamp(), state.Server, *interval)

	for {
		if err := cycle(ctx, client, manager, state); err != nil && ctx.Err() == nil {
			fmt.Fprintf(os.Stderr, "%s sync failed: %v\n", timestamp(), err)
		}

		select {
		case <-ctx.Done():
			fmt.Printf("%s stopped\n", timestamp())

			return nil
		case <-time.After(*interval):
		}
	}
}

// timestamp 为每轮输出加时间戳,使常驻运行时的进度可辨认。
func timestamp() string {
	return time.Now().Format("15:04:05")
}

func cycle(ctx context.Context, client *control.Client, manager wg.Manager, state *store.State) error {
	networks, err := client.Networks(ctx, state.Token)
	if err != nil {
		return err
	}

	if err := ensureAttached(ctx, client, state, networks); err != nil {
		return err
	}

	cfg, err := client.FetchConfig(ctx, state.Token)
	if err != nil {
		return err
	}

	result, err := reconcile.Apply(manager, state, cfg)
	if err != nil {
		return err
	}

	for _, name := range result.Created {
		fmt.Println("created interface:", name)
	}

	for _, name := range result.Deleted {
		fmt.Println("deleted interface:", name)
	}

	if err := client.Heartbeat(ctx, state.Token); err != nil {
		return err
	}

	fmt.Printf("%s sync complete: %d network(s)\n", timestamp(), len(cfg.Networks))

	return nil
}

// ensureKeyPair 复用已保存的私钥,缺失或无法解析时重新生成。
func ensureKeyPair(run wg.Runner, existing string) (wg.KeyPair, error) {
	if existing != "" {
		if publicKey, err := wg.PublicKey(run, existing); err == nil {
			return wg.KeyPair{PrivateKey: existing, PublicKey: publicKey}, nil
		}
	}

	return wg.GenerateKeyPair(run)
}

// ensureAttached 为尚未挂载的网络准备密钥并上报公钥,领取地址。
// 账号在管理面板上新加入的网络也由此处补齐,无需重新执行 register。
func ensureAttached(
	ctx context.Context,
	client *control.Client,
	state *store.State,
	networks []control.JoinedNetwork,
) error {
	for _, network := range networks {
		local, _ := state.Find(network.NetworkID)

		if network.Attached && local.PrivateKey != "" {
			continue
		}

		keys, err := ensureKeyPair(wg.ExecRunner, local.PrivateKey)
		if err != nil {
			return fmt.Errorf("generate key pair (wireguard-tools required): %w", err)
		}

		// 先落盘再上报:attach 失败时私钥不丢失,下次以同一公钥重试
		state.Upsert(store.Network{
			NetworkID:  network.NetworkID,
			Interface:  local.Interface,
			PrivateKey: keys.PrivateKey,
		})

		if err := state.Save(); err != nil {
			return err
		}

		ip, err := client.Attach(ctx, state.Token, network.NetworkID, keys.PublicKey)
		if err != nil {
			return err
		}

		fmt.Printf("attached network %s, assigned address %s\n", network.Name, ip)
	}

	return nil
}

// status 打印本地状态与本机网卡,供排障使用。
func status(args []string) error {
	_ = flag.NewFlagSet("status", flag.ExitOnError).Parse(args)

	state, err := store.Load()
	if err != nil {
		return err
	}

	fmt.Println("control plane:", state.Server)
	fmt.Println("device:", state.DeviceID)

	names, err := wg.InterfaceNames(wg.ExecRunner)
	if err != nil {
		return fmt.Errorf("list interfaces (wireguard-tools required): %w", err)
	}

	fmt.Println("interfaces:", strings.Join(names, ", "))

	for _, network := range state.Networks {
		fmt.Printf("  network %s -> interface %s\n", network.NetworkID, network.Interface)
	}

	return nil
}
