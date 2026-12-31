/**
 * Lightweight zero-dependency static dev server for Sumo Party frontend.
 * Mirrors Vercel clean URL rewrites locally so / , /controller , /social work identically.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');

require('./build.js');

const distDir = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT) || 5173;

const MIME = {
  '.html': 'text/html; charset=UTF-8',
  '.js': 'application/javascript; charset=UTF-8',
  '.css': 'text/css; charset=UTF-8',
  '.json': 'application/json; charset=UTF-8',
  '.webmanifest': 'application/manifest+json; charset=UTF-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ico': 'image/x-icon'
};

function resolveFile(reqPath) {
  let clean = decodeURIComponent(reqPath.split('?')[0]);
  if (clean === '/') clean = '/index.html';
  else if (clean === '/controller') clean = '/controller.html';
  else if (clean === '/social') clean = '/social.html';

  const candidate = path.normalize(path.join(distDir, clean));
  if (!candidate.startsWith(distDir)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;
  if (fs.existsSync(candidate + '.html')) return candidate + '.html';
  return path.join(distDir, 'index.html');
}

const server = http.createServer((req, res) => {
  const filePath = resolveFile(req.url || '/');
  if (!filePath || !fs.existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream' };
  if (ext === '.html' || ext === '.js' || ext === '.css' || ext === '.webmanifest') {
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, () => {
  console.log(`[sumo-party-frontend] Dev server running at http://localhost:${PORT}`);
});
