package wg

import (
	"bytes"
	"fmt"
	"os/exec"
	"strings"
)

// Runner 执行外部命令并返回标准输出。抽象为函数类型,以便在未安装 wg 的环境中测试。
// stdin 为空时不对标准输入写入。
type Runner func(stdin []byte, name string, args ...string) (string, error)

// ExecRunner 调用系统命令。非零退出时返回错误,错误信息包含标准错误。
func ExecRunner(stdin []byte, name string, args ...string) (string, error) {
	var stdout, stderr bytes.Buffer

	cmd := exec.Command(name, args...)
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	if len(stdin) > 0 {
		cmd.Stdin = bytes.NewReader(stdin)
	}

	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("%s %s: %w: %s",
			name, strings.Join(args, " "), err, strings.TrimSpace(stderr.String()))
	}

	return stdout.String(), nil
}
