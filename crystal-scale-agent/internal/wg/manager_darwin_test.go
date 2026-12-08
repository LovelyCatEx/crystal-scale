//go:build darwin

package wg

import (
	"errors"
	"os"
	"strings"
	"testing"
)

func newTestManager(run Runner) *darwinManager {
	return &darwinManager{run: run, daemons: map[string]*os.Process{}, routes: map[string]string{}}
}

func TestEnsureRouteInstallsOnce(t *testing.T) {
	var calls []string

	run := func(stdin []byte, name string, args ...string) (string, error) {
		calls = append(calls, strings.Join(append([]string{name}, args...), " "))

		return "", nil
	}

	m := newTestManager(run)

	for range 2 {
		if err := m.ensureRoute("utun6", "100.64.1.0/24"); err != nil {
			t.Fatalf("ensureRoute: %v", err)
		}
	}

	// -ifscope 使同一网段可在多个接口上各持一条路由,缺之则与 hub 的网段冲突
	want := "route -n add -net 100.64.1.0/24 -ifscope utun6 -interface utun6"
	if len(calls) != 1 || calls[0] != want {
		t.Fatalf("期望只下发一次 %q,实际 %v", want, calls)
	}
}

const netstatTable = `Routing tables

Internet:
Destination        Gateway            Flags               Netif Expire
default            192.168.40.1       UGScg                 en0
100.64.1/24        link#22            UScI                utun6
100.64.1/24        utun4              USc                 utun4
`

func TestEnsureRouteAcceptsExistingScopedRoute(t *testing.T) {
	run := func(stdin []byte, name string, args ...string) (string, error) {
		if name == "netstat" {
			return netstatTable, nil
		}

		return "", errors.New("route: writing to routing socket: File exists")
	}

	m := newTestManager(run)

	if err := m.ensureRoute("utun6", "100.64.1.0/24"); err != nil {
		t.Fatalf("路由已存在时应视为成功: %v", err)
	}

	if m.routes["utun6"] != "100.64.1.0/24" {
		t.Fatalf("未记录已安装的路由: %v", m.routes)
	}
}

func TestEnsureRouteRejectsMissingRoute(t *testing.T) {
	// 路由表中只有指向 utun4 的条目时,utun6 的路由并未安装
	const onlyHub = "100.64.1/24        utun4              USc                 utun4"

	run := func(stdin []byte, name string, args ...string) (string, error) {
		if name == "netstat" {
			return onlyHub, nil
		}

		return "", errors.New("route: writing to routing socket: File exists")
	}

	m := newTestManager(run)

	if err := m.ensureRoute("utun6", "100.64.1.0/24"); err == nil {
		t.Fatal("本网卡无对应路由时不应视为成功")
	}
}
