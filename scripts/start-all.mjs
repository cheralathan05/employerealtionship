import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';

const publicPort = Number(process.env.PORT ?? 3000);

function pickInternalPort(preferred, avoid) {
  let port = preferred;
  while (avoid.includes(port)) {
    port += 1;
  }
  return port;
}

const apiPort = pickInternalPort(Number(process.env.API_PORT ?? 4000), [publicPort]);
const adminPort = pickInternalPort(Number(process.env.ADMIN_INTERNAL_PORT ?? 3001), [
  publicPort,
  apiPort,
]);
const apiInternalUrl = `http://127.0.0.1:${apiPort}`;

const children = [];
let shuttingDown = false;
let gatewayServer = null;

function stopAll(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  if (gatewayServer) {
    try {
      gatewayServer.close();
    } catch {
      // ignore
    }
  }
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
      console.error(
        `[start-all] ${name} exited (code=${code ?? 'null'}, signal=${signal ?? 'null'})`,
      );
      stopAll(typeof code === 'number' && code !== 0 ? code : 1);
    }
  });

  return child;
}

function shouldRouteToApi(urlPath = '/') {
  const pathname = urlPath.split('?')[0] ?? '/';
  if (pathname === '/socket.io' || pathname.startsWith('/socket.io/')) {
    return true;
  }
  // Keep Next.js-owned API routes on the admin server
  if (
    pathname === '/api/agent/windows' ||
    pathname.startsWith('/api/agent/windows/') ||
    pathname === '/api/runtime-config' ||
    pathname.startsWith('/api/runtime-config/')
  ) {
    return false;
  }
  return pathname === '/api' || pathname.startsWith('/api/');
}

function appendForwardedFor(existing, remoteAddress) {
  if (!remoteAddress) return existing;
  return existing ? `${existing}, ${remoteAddress}` : remoteAddress;
}

function proxyHttp(req, res, targetPort) {
  const headers = { ...req.headers };
  const forwardedFor = appendForwardedFor(
    headers['x-forwarded-for'],
    req.socket?.remoteAddress,
  );
  if (forwardedFor) {
    headers['x-forwarded-for'] = forwardedFor;
  }
  if (!headers['x-forwarded-proto']) {
    headers['x-forwarded-proto'] = 'http';
  }
  if (!headers['x-forwarded-host'] && headers.host) {
    headers['x-forwarded-host'] = headers.host;
  }

  const upstreamReq = http.request(
    {
      hostname: '127.0.0.1',
      port: targetPort,
      method: req.method,
      path: req.url,
      headers,
    },
    (upstreamRes) => {
      if (!res.headersSent) {
        res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers);
      }
      upstreamRes.pipe(res);
    },
  );

  upstreamReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          message: 'Service is starting or temporarily restarting. Please try again in a moment.',
          code: err?.code ?? 'UPSTREAM_UNREACHABLE',
        }),
      );
    } else if (!res.destroyed) {
      res.destroy(err);
    }
  });

  req.on('error', () => {
    if (!upstreamReq.destroyed) {
      upstreamReq.destroy();
    }
  });

  res.on('close', () => {
    if (!res.writableEnded && !upstreamReq.destroyed) {
      upstreamReq.destroy();
    }
  });

  req.pipe(upstreamReq);
}

function proxyUpgrade(req, socket, head, targetPort) {
  const upstreamSocket = net.connect(targetPort, '127.0.0.1', () => {
    let rawRequest = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      rawRequest += `${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`;
    }
    rawRequest += '\r\n';
    upstreamSocket.write(rawRequest);
    if (head && head.length > 0) {
      upstreamSocket.write(head);
    }
    socket.pipe(upstreamSocket);
    upstreamSocket.pipe(socket);
  });

  const destroyBoth = () => {
    if (!socket.destroyed) socket.destroy();
    if (!upstreamSocket.destroyed) upstreamSocket.destroy();
  };

  upstreamSocket.on('error', destroyBoth);
  socket.on('error', destroyBoth);
}

// 1. Start NestJS API directly via node (avoid keeping extra pnpm parent processes in 512 MB containers)
const apiEnv = {
  ...process.env,
  API_PORT: String(apiPort),
  NODE_OPTIONS: process.env.API_NODE_OPTIONS || '--max-old-space-size=200',
};
delete apiEnv.PORT;

console.log(`[start-all] Starting @tekzow/api on 127.0.0.1:${apiPort}...`);
launch('api', process.execPath, ['apps/api/dist/src/main.js'], apiEnv);

// 2. Start Next.js Admin/Employee portal directly via Next CLI
const adminEnv = {
  ...process.env,
  HOSTNAME: '127.0.0.1',
  PORT: String(adminPort),
  API_INTERNAL_URL: apiInternalUrl,
  NODE_OPTIONS: process.env.ADMIN_NODE_OPTIONS || '--max-old-space-size=200',
};

console.log(`[start-all] Starting @tekzow/admin on 127.0.0.1:${adminPort}...`);
launch(
  'admin',
  process.execPath,
  ['apps/admin/node_modules/next/dist/bin/next', 'start', 'apps/admin', '-H', '127.0.0.1', '-p', String(adminPort)],
  adminEnv,
);

// 3. Public HTTP + WebSocket reverse proxy on Render's $PORT
gatewayServer = http.createServer((req, res) => {
  const targetPort = shouldRouteToApi(req.url) ? apiPort : adminPort;
  proxyHttp(req, res, targetPort);
});

gatewayServer.on('upgrade', (req, socket, head) => {
  const targetPort = shouldRouteToApi(req.url) ? apiPort : adminPort;
  proxyUpgrade(req, socket, head, targetPort);
});

gatewayServer.listen(publicPort, '0.0.0.0', () => {
  console.log(
    `[start-all] Gateway listening on 0.0.0.0:${publicPort} (/api + /socket.io -> :${apiPort}, web -> :${adminPort})`,
  );
});

process.on('SIGTERM', () => stopAll(0));
process.on('SIGINT', () => stopAll(0));
