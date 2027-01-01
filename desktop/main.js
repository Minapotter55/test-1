// ClientPro for Windows: the web app in its own window, with data kept in a
// file on this PC and a dated backup every day in Documents/ClientPro.
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');

const SMOKE = process.argv.includes('--smoke');
const KEEP_BACKUPS = 60;
if (SMOKE) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'clientpro-smoke-')));

const dataFile = () => path.join(app.getPath('userData'), 'data.json');
const backupDir = () => (SMOKE ? path.join(app.getPath('userData'), 'backups') : path.join(app.getPath('documents'), 'ClientPro'));
let win;

/** The saved data, or the previous copy if the last write was damaged. */
function readData() {
  for (const f of [dataFile(), `${dataFile()}.bak`]) {
    try {
      const text = fs.readFileSync(f, 'utf8');
      if (JSON.parse(text).v === 1) return text;
    } catch (e) {}
  }
  return null;
}

const storage=require('./windows');
const mirror=storage.install({app,dialog,ipcMain,getWin:()=>win,readData,backupDir});
function writeData(json){storage.commit(dataFile(),json)}

function dailyBackup(json) {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const dir = backupDir();
  fs.mkdirSync(dir, { recursive: true });
  storage.atomic(path.join(dir, `ClientPro-${day}.json`), json);
  const old = fs.readdirSync(dir).filter(f => /^ClientPro-\d{4}-\d\d-\d\d\.json$/.test(f)).sort().slice(0, -KEEP_BACKUPS);
  for (const f of old) fs.unlinkSync(path.join(dir, f));
}

ipcMain.on('load', e => { e.returnValue = readData(); });
ipcMain.on('save', (e, json) => {
  try { writeData(json); } catch (err) { console.error(err); e.returnValue=false;return; }
  // The seller goes on at once; the copies follow when there's a quiet moment.
  e.returnValue = true;
  pending = json; clearTimeout(backupTimer); backupTimer = setTimeout(flushBackup, 1000);
  mirror();
});
let pending = null, backupTimer;
function flushBackup() {
  clearTimeout(backupTimer);
  const json = pending; pending = null;
  if (!json) return;
  // Documents may not be writable, and an emptied app must not overwrite today's good backup.
  try { const d = JSON.parse(json); if (d.sales.length || d.products.length) dailyBackup(json); } catch (err) { console.error(err); }
}
app.on('before-quit', flushBackup);
/** Product photos next to the daily backups; written only when a photo changes. */
ipcMain.handle('save-photos', (e, json) => {
  try {
    fs.mkdirSync(backupDir(), { recursive: true });
    storage.atomic(path.join(backupDir(), 'ClientPro-photos.json'), json);mirror();
  } catch (err) { console.error(err); }
});
ipcMain.handle('save-file', async (e, name, text) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name) });
  if (r.canceled) return false;
  fs.writeFileSync(r.filePath, text);
  return true;
});
const pdf = () => win.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 } });
ipcMain.handle('save-pdf', async (e, name) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled) return false;
  fs.writeFileSync(r.filePath, await pdf());
  shell.openPath(r.filePath);
  return true;
});
ipcMain.handle('open-backups', () => {
  fs.mkdirSync(backupDir(), { recursive: true });
  return shell.openPath(backupDir());
});

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 420, minHeight: 600, show: false, title: 'ClientPro',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Links such as WhatsApp open in the default browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', e => e.preventDefault());
  if (!SMOKE) win.once('ready-to-show', () => { win.maximize(); win.show(); });
  return win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

/** CI check: sell something, reload, and make sure it's all still there. */
async function smoke() {
  const js = code => win.webContents.executeJavaScript(code);
  const errors = [];
  win.webContents.on('console-message', e => { if (e.level === 'error') errors.push(e.message); });
  await js(`document.querySelector("[data-win=guest]")?.click();demo(); cart = newCart(); addToCart(db.products[0]); finishSale(); true`);
  await new Promise(r => setTimeout(r, 1500));
  await win.loadFile(path.join(__dirname, 'app', 'index.html'));
  const count = await js('db.sales.length');
  await js(`location.hash = 'reports'; true`);
  await new Promise(r => setTimeout(r, 500));
  const bytes = (await pdf()).length;
  const font = await js(`document.fonts.ready.then(() => document.fonts.check('16px Tajawal'))`);
  const backups = fs.readdirSync(backupDir()).length;
  const ok = count === 9 && bytes > 5000 && font && backups === 1 && !errors.length;
  console.log('SMOKE', ok ? 'OK' : 'FAILED', JSON.stringify({ count, bytes, font, backups, errors }));
  app.exit(ok ? 0 : 1);
}

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    await createWindow();
    if (SMOKE) await smoke();
  }).catch(e => { console.error(e); app.exit(1); });
  app.on('window-all-closed', () => app.quit());
}
