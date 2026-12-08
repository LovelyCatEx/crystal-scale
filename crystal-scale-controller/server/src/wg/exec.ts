/**
 * 执行系统命令并返回 stdout;非零退出时抛出异常。
 * 抽象为类型,以便 wg 相关逻辑在未安装 wg 的平台上测试。
 */
export type Runner = (command: string[], stdin?: string) => Promise<string>;

/** 常驻子进程:创建后不等待退出,由调用方在需要时停止。 */
export type Daemon = { stop: () => void };

export type SpawnDaemon = (command: string[]) => Daemon;

export const spawnSystemDaemon: SpawnDaemon = (command) => {
  const proc = Bun.spawn(command, { stdout: 'ignore', stderr: 'ignore' });

  return { stop: () => void proc.kill() };
};

export const systemRunner: Runner = async (command, stdin) => {
  const proc = Bun.spawn(command, {
    stdin: stdin === undefined ? 'ignore' : new Blob([stdin]),
    stdout: 'pipe',
    stderr: 'pipe',
  });

  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;

  if (code !== 0) {
    throw new Error(`${command.join(' ')} exited with code ${code}: ${err.trim()}`);
  }

  return out;
};
