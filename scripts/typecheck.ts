import { spawnSync } from 'node:child_process';

/** Checks the types of every package and reports all problems, not only those of the first package. */
const PROJECTS = ['packages/core', 'apps/server', 'apps/web', 'apps/mobile', 'e2e'];
const results = PROJECTS.map((project) => {
  const { status } = spawnSync('npx', ['tsc', '-p', project], { stdio: 'inherit', shell: process.platform === 'win32' });
  console.log(`${status === 0 ? 'ok    ' : 'failed'} ${project}`);
  return status;
});
process.exit(results.every((status) => status === 0) ? 0 : 1);
