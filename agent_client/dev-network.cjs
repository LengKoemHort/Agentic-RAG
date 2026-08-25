#!/usr/bin/env node

/**
 * Custom Next.js dev server for network access
 * Disables WebSocket HMR to prevent 30-second reload issue
 */

const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const dotenv = require('dotenv');

dotenv.config({ path: path.join(__dirname, '.env') });

// Set environment variables to disable WebSocket-based HMR
process.env.FAST_REFRESH = 'false';
process.env.NEXT_TELEMETRY_DISABLED = '1';
process.env.WATCHPACK_POLLING = 'true';

const PORT = process.env.PORT || '3001';

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const results = [];

  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal && net.address.startsWith('192.168.')) {
        results.push(net.address);
      }
    }
  }

  return results;
}

console.log('Starting Next.js dev server for network access...');
console.log(`Local access: http://localhost:${PORT}`);
getLocalIPs().forEach((ip) => console.log(`LAN access: http://${ip}:${PORT}`));
console.log('Hot Module Replacement (HMR) is disabled to prevent auto-reload');
console.log('Manually refresh the page to see changes\n');

const child = spawn('npx', ['next', 'dev', '--webpack', '-H', '0.0.0.0', '-p', PORT], {
  stdio: 'inherit',
  shell: true,
});

child.on('error', (error) => {
  console.error('Failed to start server:', error);
  process.exit(1);
});

child.on('exit', (code) => {
  process.exit(code || 0);
});

process.on('SIGINT', () => {
  console.log('\nShutting down dev server...');
  child.kill('SIGINT');
});

process.on('SIGTERM', () => {
  child.kill('SIGTERM');
});
