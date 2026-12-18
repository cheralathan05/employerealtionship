import { execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const isWin = process.platform === 'win32';

function runStep(cmd, args, label) {
  console.log(`\n[tekzow] ${label}...`);
  if (isWin && cmd === 'pnpm') {
    execFileSync('cmd.exe', ['/c', 'pnpm', ...args], { cwd: rootDir, stdio: 'inherit' });
  } else {
    execFileSync(cmd, args, { cwd: rootDir, stdio: 'inherit' });
  }
}

function spawnPnpm(args) {
  if (isWin) {
    return spawn('cmd.exe', ['/c', 'pnpm', ...args], { cwd: rootDir, stdio: 'inherit' });
  }
  return spawn('pnpm', args, { cwd: rootDir, stdio: 'inherit' });
}

// 1. Ensure local PostgreSQL 17 cluster & databases are running
runStep(
  'powershell',
  ['-ExecutionPolicy', 'Bypass', '-File', path.join(rootDir, 'scripts', 'db-start.ps1')],
  'Starting PostgreSQL 17 (127.0.0.1:5433)',
);

// 2. Ensure shared package is built so API, Admin, and Desktop have latest types/runtime
runStep('pnpm', ['--filter', '@tekzow/shared', 'build'], 'Building @tekzow/shared');

console.log('\n[tekzow] Launching API, Admin Web, Employee Desktop, and Windows Telemetry Agent...');
console.log('  - Central API:    http://localhost:4000/api');
console.log('  - Admin Portal:   http://localhost:3000/login');
console.log('  - Employee Web:   http://localhost:3000/employee');
console.log('  - Desktop App:    http://localhost:1420');
console.log('  - Windows Agent:  http://127.0.0.1:43111 (when on Windows)');
console.log('  - Admin Login:    admin@tekzow.com / TekzowAdmin!2026\n');

const procs = [spawnPnpm(['dev:api']), spawnPnpm(['dev:admin']), spawnPnpm(['dev:desktop'])];
if (isWin) {
  procs.push(
    spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(rootDir, 'scripts', 'windows-agent', 'agent.ps1')],
      { cwd: rootDir, stdio: 'inherit' },
    ),
  );
}

function shutdown() {
  for (const p of procs) {
    if (!p.killed) p.kill();
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

for (const p of procs) {
  p.on('exit', (code) => {
    if (code && code !== 0) {
      console.error(`[tekzow] Process exited with code ${code}`);
    }
  });
}
