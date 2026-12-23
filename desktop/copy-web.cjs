// Copies the built web app next to the desktop shell.
const { cpSync, existsSync, rmSync } = require('node:fs');
const { join } = require('node:path');

const from = join(__dirname, '..', 'dist');
const to = join(__dirname, 'web');
if (!existsSync(join(from, 'index.html'))) {
  console.error('Build the web app first: run "npm run build" in the project folder.');
  process.exit(1);
}
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true });
