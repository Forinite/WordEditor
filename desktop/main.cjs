const { app, BrowserWindow, net, protocol, session, shell } = require('electron');
const { join, normalize, sep } = require('node:path');
const { pathToFileURL } = require('node:url');

const WEB = join(__dirname, 'web');
const ORIGIN = 'app://mingyin';
const SMOKE = process.argv.includes('--smoke-test');

// A real origin (rather than file://) gives the app storage, fetch and microphone access.
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
  "media-src 'self' blob: data:", "connect-src 'self' blob:", "font-src 'self'", "object-src 'none'", "base-uri 'none'",
].join('; ');

async function serve(request) {
  const url = new URL(request.url);
  const file = normalize(join(WEB, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)));
  if (url.host !== 'mingyin' || !file.startsWith(WEB + sep)) return new Response('Not found', { status: 404 });
  try {
    const res = await net.fetch(pathToFileURL(file).toString());
    const headers = new Headers(res.headers);
    headers.set('Content-Security-Policy', CSP);
    return new Response(res.body, { status: res.status, headers });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

function open() {
  const win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 380, minHeight: 560, show: !SMOKE, backgroundColor: '#dfece4', autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(ORIGIN)) e.preventDefault();
  });
  void win.loadURL(`${ORIGIN}/index.html`);
  if (SMOKE) smoke(win);
}

/** Used in CI: start, check that a name was rendered from the recordings, and exit. */
function smoke(win) {
  const fail = (why) => {
    console.error(`Smoke test failed: ${why}`);
    app.exit(1);
  };
  setTimeout(() => fail('timed out'), 30000);
  win.webContents.on('did-finish-load', async () => {
    const strokes = await win.webContents.executeJavaScript(
      `new Promise((ok) => { const t = setInterval(() => { const n = document.querySelectorAll('.ink').length; if (n) { clearInterval(t); ok(n); } }, 100); })`,
    );
    if (strokes !== 3) fail(`expected 3 syllables, drew ${strokes}`);
    else {
      console.log('Smoke test passed: 3 syllables rendered.');
      app.exit(0);
    }
  });
}

app.whenReady().then(() => {
  protocol.handle('app', serve);
  const allowed = new Set(['media', 'clipboard-sanitized-write', 'clipboard-read']);
  session.defaultSession.setPermissionRequestHandler((wc, permission, done) => done(wc.getURL().startsWith(ORIGIN) && allowed.has(permission)));
  session.defaultSession.setPermissionCheckHandler((_wc, permission, origin) => origin.startsWith(ORIGIN) && allowed.has(permission));
  open();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) open();
  });
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
