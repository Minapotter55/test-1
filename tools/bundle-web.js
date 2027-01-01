// Packages web/ for places without internet.
//   node tools/bundle-web.js <folder>     app files + fonts (Windows and Android apps)
//   node tools/bundle-web.js <file.html>  everything in one file
const fs = require('fs');
const path = require('path');

module.exports = function bundle(out) {
  const root = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'web/index.html'), 'utf8');
  if (out.endsWith('.html')) {
    const libs = ['codes.js', 'scan.js'].map(f => `<script>${fs.readFileSync(path.join(root, 'web/vendor', f), 'utf8')}</script>`).join('\n');
    fs.writeFileSync(out, html.replace("<script>\n'use strict';", () => `${libs}\n<script>\n'use strict';`));
    return;
  }
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(path.join(out, 'vendor'), { recursive: true });
  for (const f of ['Tajawal-Regular.ttf', 'Tajawal-Bold.ttf']) fs.copyFileSync(path.join(root, 'assets/fonts', f), path.join(out, f));
  for (const f of fs.readdirSync(path.join(root, 'web/vendor'))) fs.copyFileSync(path.join(root, 'web/vendor', f), path.join(out, 'vendor', f));
  const fonts = `<style>
@font-face { font-family: "Tajawal"; font-weight: 400; src: url("Tajawal-Regular.ttf"); }
@font-face { font-family: "Tajawal"; font-weight: 700 800; src: url("Tajawal-Bold.ttf"); }
</style>`;
  const local = html.replace(/<link[^>]*fonts\.googleapis\.com[^>]*>\s*/g, '').replace('<style>', `${fonts}\n<style>`);
  if (local.includes('fonts.googleapis.com')) throw new Error('web font link not removed');
  fs.writeFileSync(path.join(out, 'index.html'), local);
};
if (require.main === module) module.exports(path.resolve(process.argv[2]));
