// Copies the shared web app and its fonts into desktop/app so it runs offline.
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(__dirname, 'app');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);
for (const f of ['Tajawal-Regular.ttf', 'Tajawal-Bold.ttf']) fs.copyFileSync(path.join(root, 'assets/fonts', f), path.join(out, f));
const fonts = `<style>
@font-face { font-family: "Tajawal"; font-weight: 400; src: url("Tajawal-Regular.ttf"); }
@font-face { font-family: "Tajawal"; font-weight: 700 800; src: url("Tajawal-Bold.ttf"); }
</style>`;
const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
const local = html.replace(/<link[^>]*fonts\.googleapis\.com[^>]*>\s*/g, '').replace('<style>', `${fonts}\n<style>`);
if (local.includes('fonts.googleapis.com')) throw new Error('web font link not removed');
fs.writeFileSync(path.join(out, 'index.html'), local);
