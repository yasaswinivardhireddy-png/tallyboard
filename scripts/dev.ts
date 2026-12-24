import { spawn } from 'node:child_process';

/** Runs the API and the web app together. Both restart by themselves when a file changes. */
const isWindows = process.platform === 'win32';
const children = [
  spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--watch', 'apps/server/src/main.ts'], { stdio: 'inherit' }),
  spawn('npm', ['run', 'dev', '-w', '@tallyboard/web'], { stdio: 'inherit', shell: isWindows }),
];
const stop = () => {
  for (const child of children) child.kill();
};
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
for (const child of children) child.once('exit', stop);
