import os from 'node:os';
import path from 'node:path';

/** 数据目录:数据库与 hub 密钥都落在这里,可用 `CRYSTAL_SCALE_HOME` 覆盖。 */
export function dataDir(): string {
  return process.env.CRYSTAL_SCALE_HOME ?? path.join(os.homedir(), '.crystal-scale');
}
