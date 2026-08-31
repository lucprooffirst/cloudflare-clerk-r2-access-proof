import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const projectDirectory = fileURLToPath(new URL('../', import.meta.url));
const wranglerBinary = fileURLToPath(new URL('../node_modules/.bin/wrangler', import.meta.url));
const wranglerStateDirectory = fileURLToPath(new URL('../.wrangler/local-smoke', import.meta.url));
const port = 40_000 + (process.pid % 20_000);
const origin = `http://127.0.0.1:${port}`;
let output = '';

const server = spawn(
  wranglerBinary,
  [
    'dev',
    '.wrangler/build/index.js',
    '--no-bundle',
    '--assets',
    'public',
    '--ip',
    '127.0.0.1',
    '--port',
    String(port),
    '--log-level',
    'error',
    '--show-interactive-dev-session=false',
  ],
  {
    cwd: projectDirectory,
    env: {
      ...process.env,
      CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: 'false',
      WRANGLER_SEND_METRICS: 'false',
      WRANGLER_WRITE_LOGS: 'false',
      XDG_CACHE_HOME: `${wranglerStateDirectory}/cache`,
      XDG_CONFIG_HOME: `${wranglerStateDirectory}/config`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
);

server.stdout.on('data', (chunk) => {
  output += chunk.toString();
});
server.stderr.on('data', (chunk) => {
  output += chunk.toString();
});

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitUntilReady() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (server.exitCode !== null) {
      throw new Error(`Wrangler exited early with code ${server.exitCode}.\n${output}`);
    }

    try {
      const response = await fetch(origin);
      if (response.ok) return;
    } catch {
      // The socket is expected to refuse connections while workerd starts.
    }

    await delay(100);
  }

  throw new Error(`Wrangler did not become ready.\n${output}`);
}

async function stopServer() {
  if (server.exitCode !== null) return;
  server.kill('SIGTERM');
  await Promise.race([
    new Promise((resolve) => server.once('exit', resolve)),
    delay(2_000),
  ]);
}

try {
  await waitUntilReady();

  const collection = await fetch(`${origin}/api/documents?scope=homeowner`, {
    method: 'POST',
  });
  assert.equal(collection.status, 405);
  assert.equal(collection.headers.get('Allow'), 'GET');

  const item = await fetch(`${origin}/api/documents/board/minutes.pdf`, {
    method: 'POST',
  });
  assert.equal(item.status, 405);
  assert.equal(item.headers.get('Allow'), 'GET, PUT');

  console.log('Pages router smoke test passed: collection and item routes are distinct.');
} finally {
  await stopServer();
}
