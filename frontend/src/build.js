/**
 * Static build helper for Sumo Party frontend on Vercel.
 * Reads VITE_SERVER_URL / SERVER_URL / BACKEND_URL from process.env (or local .env),
 * outputs ready-to-deploy static files to frontend/dist/, and injects dist/shared/config.js.
 */
const fs = require('fs');
const path = require('path');

const frontendRoot = path.resolve(__dirname, '..');
const publicDir = path.join(frontendRoot, 'public');
const distDir = path.join(frontendRoot, 'dist');

function readLocalDotEnv() {
  const envFile = path.join(frontendRoot, '.env');
  if (!fs.existsSync(envFile)) return;
  const lines = fs.readFileSync(envFile, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const k = trimmed.slice(0, eq).trim();
    let v = trimmed.slice(eq + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
      v = v.slice(1, -1);
    }
    if (process.env[k] === undefined) {
      process.env[k] = v;
    }
  }
}

function copyDirRecursive(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const dstPath = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

readLocalDotEnv();

const rawServerUrl =
  process.env.VITE_SERVER_URL ||
  process.env.SERVER_URL ||
  process.env.BACKEND_URL ||
  '';
const serverUrl = String(rawServerUrl).trim().replace(/\/+$/, '');

if (fs.existsSync(distDir)) {
  fs.rmSync(distDir, { recursive: true, force: true });
}
copyDirRecursive(publicDir, distDir);

// Keep frontend/public/shared/sumo-physics.js & dist/shared/sumo-physics.js synced with canonical backend module when present
const backendPhysics = path.resolve(frontendRoot, '..', 'backend', 'services', 'sumo-physics.js');
if (fs.existsSync(backendPhysics)) {
  fs.copyFileSync(backendPhysics, path.join(publicDir, 'shared', 'sumo-physics.js'));
  fs.copyFileSync(backendPhysics, path.join(distDir, 'shared', 'sumo-physics.js'));
}

// Ensure root "/" serves index.html cleanly on Vercel while keeping host.html available too
const hostHtml = path.join(publicDir, 'host.html');
if (fs.existsSync(hostHtml)) {
  fs.copyFileSync(hostHtml, path.join(distDir, 'index.html'));
  fs.copyFileSync(hostHtml, path.join(frontendRoot, 'index.html'));
}

// Generate runtime config overlay right before shared/config.js executes
const baseConfigPath = path.join(publicDir, 'shared', 'config.js');
const baseConfigSrc = fs.readFileSync(baseConfigPath, 'utf8');
const envBanner = `window.SUMO_CONFIG = Object.assign({}, window.SUMO_CONFIG || {}, { SERVER_URL: ${JSON.stringify(serverUrl)} });\n`;
fs.writeFileSync(path.join(distDir, 'shared', 'config.js'), envBanner + baseConfigSrc, 'utf8');

// Safely strip CSS comments & redundant blank lines in dist/shared/*.css
for (const cssName of ['fonts.css', 'theme.css', 'arena.css']) {
  const cssPath = path.join(distDir, 'shared', cssName);
  if (fs.existsSync(cssPath)) {
    const raw = fs.readFileSync(cssPath, 'utf8');
    const compact = raw
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\s*\n\s*/g, '\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
    fs.writeFileSync(cssPath, compact, 'utf8');
  }
}

console.log(
  `[sumo-party-frontend] Built dist/ cleanly (${serverUrl ? 'SERVER_URL=' + serverUrl : 'runtime relative/localhost fallback'}).`
);
