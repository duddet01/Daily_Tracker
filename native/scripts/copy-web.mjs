// Copies the web app (the folder above) into www/ for the Android build,
// and adds Capacitor's runtime script so the app can talk to native plugins.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');            // the web app
const www = join(here, '..', 'www');
rmSync(www, { recursive: true, force: true });
mkdirSync(www, { recursive: true });
for (const item of ['index.html', 'manifest.webmanifest', 'icon.svg', 'css', 'js', 'fonts', 'images', 'icons']) {
  const src = join(root, item);
  if (existsSync(src)) cpSync(src, join(www, item), { recursive: true });
}
mkdirSync(join(www, 'js', 'vendor'), { recursive: true });
cpSync(join(here, '..', 'node_modules', '@capacitor', 'core', 'dist', 'capacitor.js'), join(www, 'js', 'vendor', 'capacitor.js'));
const indexPath = join(www, 'index.html');
let html = readFileSync(indexPath, 'utf8');
html = html.replace('<script src="js/icons.js"></script>', '<script src="js/vendor/capacitor.js"></script>\n<script src="js/icons.js"></script>');
if (!html.includes('js/vendor/capacitor.js')) throw new Error('could not add the Capacitor runtime to index.html');
writeFileSync(indexPath, html);
console.log('web app copied to', www);
