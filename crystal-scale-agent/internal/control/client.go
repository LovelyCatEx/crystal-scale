// Package control 是控制平面的 HTTP 客户端。
package control

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

// Hub 描述某个网络的中心节点。
type Hub struct {
	Endpoint  string `json:"endpoint"`
	PublicKey string `json:"pubkey"`
}

// Network 是本设备应接入的一个网络。
type Network struct {
	NetworkID string `json:"networkId"`
	// Address 形如 100.64.1.2/32。
	Address string `json:"address"`
	// CIDR 是该网络的网段,用作 hub peer 的 AllowedIPs。
	CIDR string `json:"cidr"`
	Hub  Hub    `json:"hub"`
}

// Config 是控制平面下发的期望状态。
type Config struct {
	DeviceID string    `json:"deviceId"`
	Networks []Network `json:"networks"`
}

// JoinedNetwork 是账号已加入的网络,以及本设备是否已挂载它。
type JoinedNetwork struct {
	NetworkID string `json:"networkId"`
	Name      string `json:"name"`
	CIDR      string `json:"cidr"`
	Attached  bool   `json:"attached"`
}

// Registration 是注册结果。
type Registration struct {
	DeviceID string          `json:"deviceId"`
	Token    string          `json:"token"`
	Networks []JoinedNetwork `json:"networks"`
}

// RegisterRequest 是注册请求。仅需账号与密码;携带邀请码时同时完成该网络的加入。
type RegisterRequest struct {
	Username   string `json:"username"`
	Password   string `json:"password"`
	DeviceName string `json:"deviceName"`
	Platform   string `json:"platform"`
	DeviceID   string `json:"deviceId,omitempty"`
	Invite     string `json:"invite,omitempty"`
}

// NetworkList 是设备可见的网络清单。
type NetworkList struct {
	DeviceID string          `json:"deviceId"`
	Networks []JoinedNetwork `json:"networks"`
}

// AttachRequest 将本设备挂载到某个已加入的网络。
type AttachRequest struct {
	NetworkID string `json:"networkId"`
	PublicKey string `json:"pubkey"`
}

// AttachResult 是挂载结果,返回该网络分配给本设备的地址。
type AttachResult struct {
	IP string `json:"ip"`
}

// Client 访问控制平面。
type Client struct {
	baseURL string
	http    *http.Client
}

// New 构造客户端。baseURL 形如 https://control.example。
func New(baseURL string) *Client {
	return &Client{
		baseURL: strings.TrimSuffix(baseURL, "/"),
		http:    &http.Client{Timeout: 30 * time.Second},
	}
}

func (c *Client) do(ctx context.Context, method, path, token string, body any, into any) error {
	var reader io.Reader

	if body != nil {
		encoded, err := json.Marshal(body)
		if err != nil {
			return err
		}

		reader = bytes.NewReader(encoded)
	}

	request, err := http.NewRequestWithContext(ctx, method, c.baseURL+path, reader)
	if err != nil {
		return err
	}

	if body != nil {
		request.Header.Set("content-type", "application/json")
	}

	if token != "" {
		request.Header.Set("authorization", "Bearer "+token)
	}

	response, err := c.http.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()

	if response.StatusCode < 200 || response.StatusCode >= 300 {
		message, _ := io.ReadAll(io.LimitReader(response.Body, 4096))

		return fmt.Errorf("%s %s: %s: %s", method, path, response.Status, strings.TrimSpace(string(message)))
	}

	if into == nil {
		return nil
	}

	return json.NewDecoder(response.Body).Decode(into)
}

// Register 以邀请码与账号密码注册本设备,返回设备令牌。
func (c *Client) Register(ctx context.Context, request RegisterRequest) (Registration, error) {
	var result Registration

	if err := c.do(ctx, http.MethodPost, "/api/register", "", request, &result); err != nil {
		return Registration{}, err
	}

	return result, nil
}

// FetchConfig 拉取本设备的期望状态。
func (c *Client) FetchConfig(ctx context.Context, token string) (Config, error) {
	var result Config

	if err := c.do(ctx, http.MethodGet, "/api/agent/config", token, nil, &result); err != nil {
		return Config{}, err
	}

	return result, nil
}

// Networks 拉取账号已加入的网络。
func (c *Client) Networks(ctx context.Context, token string) ([]JoinedNetwork, error) {
	var result NetworkList

	if err := c.do(ctx, http.MethodGet, "/api/agent/networks", token, nil, &result); err != nil {
		return nil, err
	}

	return result.Networks, nil
}

// Attach 将本设备挂载到指定网络,返回分配的地址。
func (c *Client) Attach(ctx context.Context, token, networkID, publicKey string) (string, error) {
	var result AttachResult

	request := AttachRequest{NetworkID: networkID, PublicKey: publicKey}

	if err := c.do(ctx, http.MethodPost, "/api/agent/attach", token, request, &result); err != nil {
		return "", err
	}

	return result.IP, nil
}

// Heartbeat 上报在线状态。
func (c *Client) Heartbeat(ctx context.Context, token string) error {
	return c.do(ctx, http.MethodPost, "/api/agent/heartbeat", token, nil, nil)
}
