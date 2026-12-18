import { spawn } from 'node:child_process';

const publicPort = String(process.env.PORT ?? '3000');
const apiPort = String(process.env.API_PORT ?? '4000');
const apiInternalUrl = `http://127.0.0.1:${apiPort}`;

const children = [];
let shuttingDown = false;

function stopAll(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      child.kill('SIGTERM');
    }
  }
  setTimeout(() => process.exit(code), 1500).unref();
}

function launch(name, command, args, env) {
  const child = spawn(command, args, {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  });
  children.push(child);

  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`[start-all] ${name} exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`);
      stopAll(typeof code === 'number' && code !== 0 ? code : 1);
    }
  });

  return child;
}

// Start NestJS API on internal port (clear PORT so it never collides with Next.js public port)
const apiEnv = {
  ...process.env,
  API_PORT: apiPort,
};
delete apiEnv.PORT;

console.log(`[start-all] Starting @tekzow/api on internal port ${apiPort}...`);
launch('api', 'pnpm', ['--filter', '@tekzow/api', 'start'], apiEnv);

// Start Next.js Admin/Employee portal on Render's public $PORT
const adminEnv = {
  ...process.env,
  PORT: publicPort,
  API_INTERNAL_URL: apiInternalUrl,
};

console.log(`[start-all] Starting @tekzow/admin on 0.0.0.0:${publicPort} (API proxy -> ${apiInternalUrl})...`);
launch('admin', 'pnpm', ['--filter', '@tekzow/admin', 'start', '--', '-H', '0.0.0.0', '-p', publicPort], adminEnv);

process.on('SIGTERM', () => stopAll(0));
process.on('SIGINT', () => stopAll(0));
