import path from 'node:path';

import { APP_NAME, APP_VERSION } from '../app.config';

const root = path.resolve(import.meta.dir, '..');
const webDist = path.join(root, 'web/dist');
/** 迁移目录随产物分发;内嵌后落在 `drizzle/…`(目录 asset 只保留 basename)。 */
const migrationsDir = path.join(root, 'server/drizzle');

/** Bun 的交叉编译目标名;未指定时按当前平台出本地产物,便于直接验证。 */
const hostTarget =
  process.platform === 'darwin'
    ? `bun-darwin-${process.arch}`
    : process.platform === 'win32'
      ? 'bun-windows-x64'
      : `bun-linux-${process.arch}`;

const target = process.env.TARGET ?? hostTarget;
const platform = target.replace(/^bun-/, '');
const outfile = path.join(root, 'dist-bin', `${APP_NAME}-${APP_VERSION}-${platform}`);

async function run(command: string[]) {
  console.log(`\n$ ${command.join(' ')}`);

  const exitCode = await Bun.spawn(command, {
    cwd: root,
    stdout: 'inherit',
    stderr: 'inherit',
  }).exited;

  if (exitCode !== 0) {
    console.error(`\nCommand failed with exit code ${exitCode}`);
    process.exit(exitCode);
  }
}

console.log('[1/2] Build frontend');
await run(['bun', 'run', '--filter', 'web', 'build']);

if (!(await Bun.file(path.join(webDist, 'index.html')).exists())) {
  console.error(`\n${webDist}/index.html is missing; no frontend assets to embed.`);
  process.exit(1);
}

console.log(`\n[2/2] Compile ${target} -> ${path.relative(root, outfile)}`);

const hasMigrations = await Bun.file(path.join(migrationsDir, 'meta/_journal.json')).exists();

if (!hasMigrations) {
  console.warn('\nserver/drizzle has no migrations; run `bun run --cwd server db:generate` first.');
}

// `--asset` 只保留 basename,所以前端在产物里是 `dist/...`;读取端从
// `Bun.embeddedFiles` 反推前缀,不写死目录名。
const result = await Bun.build({
  entrypoints: [path.join(root, 'server/src/main.ts')],
  target: 'bun',
  minify: true,
  sourcemap: 'none',
  compile: {
    target: target as never,
    outfile,
    assets: [webDist, ...(hasMigrations ? [migrationsDir] : [])],
  },
});

if (!result.success) {
  for (const message of result.logs) console.error(message);
  process.exit(1);
}

const size = (Bun.file(outfile).size / 1024 / 1024).toFixed(1);

console.log(`\nBuilt ${path.relative(root, outfile)} (${size} MB)`);
