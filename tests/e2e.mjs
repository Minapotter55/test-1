// اختبارات التطبيق كامل في المتصفح (أندرويد متمثل بـ Capacitor وهمي).
// التشغيل: CHROMIUM_PATH=/path/to/chrome npm run test:e2e
import { chromium } from 'playwright-core';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const WWW = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'www');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const f = path.join(WWW, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
  if (!f.startsWith(WWW) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
});
await new Promise(r => server.listen(0, r));
const URL_ = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

let failed = 0, passed = 0;
const only = process.argv[2];
function eq(got, want, what) {
  if (JSON.stringify(got) === JSON.stringify(want)) return;
  throw new Error(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}
const ok = (v, what) => { if (!v) throw new Error(what); };

/** يفتح التطبيق ببيانات معينه. seed بتاخد البيانات الافتراضيه وتعدّل فيها */
async function open(seed, inbox = []) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(({ inbox }) => {
    const L = {}; window.__calls = []; window.__files = {}; window.__inbox = inbox;
    let pending = [];
    const mk = name => ({
      read: async ({ since, limit }) => { const rows = window.__inbox.filter(m => m.date > since).sort((a, b) => a.date - b.date).slice(0, limit); return { messages: rows, scanned: rows.length, lastDate: rows.length ? rows.at(-1).date : since }; },
      checkPermissions: async () => ({ sms: 'granted', display: 'granted', publicStorage: 'granted' }), requestPermissions: async () => ({ sms: 'granted', display: 'granted', publicStorage: 'granted' }),
      addListener: (ev, cb) => { L[name + ev] = cb; return Promise.resolve({ remove() {} }); },
      setStyle: async () => {}, update: async () => {}, share: async () => {}, exitApp() {}, openAppSettings: async () => {}, getLaunchUrl: async () => undefined,
      writeFile: async o => { if (window.__noDisk) throw new Error('no access'); window.__files[o.directory + '/' + o.path] = o.data; return { uri: 'file:///' + o.path }; },
      getPending: async () => ({ notifications: pending }), cancel: async ({ notifications }) => { window.__calls.push('cancel'); const ids = notifications.map(n => n.id); pending = pending.filter(n => !ids.includes(n.id)); },
      schedule: async ({ notifications }) => { window.__calls.push('schedule'); pending.push(...notifications.filter(n => n.schedule)); },
    });
    window.__fire = (n, ev, d) => L[n + ev] && L[n + ev](d);
    window.Capacitor = { isNativePlatform: () => true, registerPlugin: mk };
  }, { inbox });
  await page.goto(URL_);
  await page.evaluate(src => {
    const D = window.MasroofyDefaults;
    const d = { version: 1, accounts: JSON.parse(JSON.stringify(D.accounts)), categories: D.categories, txns: [], settings: { theme: 'light', defaultAccount: 'cash', currency: 'ج.م', autoSave: true, sms: { enabled: true, lastSync: Date.now() - 1000 } }, snacksMigrated: true };
    d.accounts.find(a => a.id === 'instapay').cards = ['4678'];
    (0, eval)('(' + src + ')')(d);
    localStorage.setItem('masroofy.v1', JSON.stringify(d));
    window.addEventListener('pagehide', e => e.stopImmediatePropagation(), true);
  }, (seed || (() => {})).toString());
  await page.reload(); await page.waitForSelector('#v-home .hero');
  const app = {
    page, errors,
    state: () => page.evaluate(() => JSON.parse(localStorage.getItem('masroofy.v1'))),
    say: async t => { await page.fill('#smartInput', t); await page.press('#smartInput', 'Enter'); await page.waitForTimeout(60); },
    sms: async (body, minsAgo = 0, address = 'NBE') => { await page.evaluate(m => window.__fire('SmsReader', 'sms', m), { address, body, date: Date.now() - minsAgo * 60e3 }); await page.waitForTimeout(60); },
    tab: async v => { await page.click(`[data-view="${v}"]`); await page.waitForTimeout(60); },
    close: async () => { eq(errors, [], 'page errors'); await ctx.close(); }
  };
  return app;
}
const queue = [];
function test(name, fn) { if (!only || name.includes(only)) queue.push([name, fn]); }
async function worker() {
  for (let t; (t = queue.shift());) {
    try { await t[1](); passed++; console.log('ok  ', t[0]); } catch (e) { failed++; console.log('FAIL', t[0], '\n    ', e.message.split('\n')[0]); }
  }
}
const atm = (amt, bal, t = '12:13') => `تم خصم ${amt} EGP من بطاقة الدفع المقدم رقم4678 عندBM KHARGA HOSPITAL      A يوم16/11/26 الساعة${t} المتاح${bal}EGP`;
const buy = (amt, bal, where = 'TALABAT') => `تم خصم ${amt} EGP من بطاقة الدفع المقدم رقم4678 عند${where}      A يوم16/11/26 المتاح${bal}EGP`;

/* ---------- الرسايل: مفيش عمليه حقيقيه تضيع ---------- */
test('sms: two equal ATM withdrawals are both recorded', async () => {
  const a = await open(); await a.sms(atm(2000, 8000), 30); await a.sms(atm(2000, 6000, '12:15'), 28);
  eq((await a.state()).txns.map(t => [t.type, t.amount]), [['transfer', 2000], ['transfer', 2000]], 'txns'); await a.close();
});
test('sms: a purchase equal to a recent withdrawal is recorded', async () => {
  const a = await open(); await a.sms(atm(500, 8000), 60); await a.sms(buy(500, 7500), 10);
  eq((await a.state()).txns.map(t => t.type), ['transfer', 'expense'], 'types'); await a.close();
});
test('sms: identical text at different times is two purchases, same message twice is one', async () => {
  const body = 'تم خصم 20 EGP من بطاقة الدفع المقدم رقم4678 عندMETRO';
  const a = await open(); await a.sms(body, 300); await a.sms(body, 5); await a.sms(body, 5);
  eq((await a.state()).txns.length, 2, 'count'); await a.close();
});
test('sms: both sides of an own-number transfer give one transfer', async () => {
  const a = await open(d => { d.accounts.find(x => x.id === 'wallet').ownIds = ['01012345678']; });
  await a.sms('تم تحويل 750 جنيه لرقم 01012345678 بنجاح عن طريق انستاباي', 10, 'InstaPay');
  await a.sms('تم استلام مبلغ 750 جنيه من رقم 01099999999 ، رصيدك الحالي 1500 جنيه', 9, 'VF-Cash');
  eq((await a.state()).txns.map(t => [t.type, t.accountId, t.toAccountId]), [['transfer', 'instapay', 'wallet']], 'txns'); await a.close();
});
test('sms: a withdrawal already said by voice is not doubled', async () => {
  const a = await open(); await a.say('سحبت 2000 من انستاباي'); await a.sms(atm(2000, 8000), 0);
  eq((await a.state()).txns.length, 1, 'count'); await a.close();
});

/* ---------- الأرقام ---------- */
test('numbers: thousands separators are understood everywhere', async () => {
  const a = await open(); await a.tab('set');
  await a.page.fill('#setBudget', '8,000'); await a.page.dispatchEvent('#setBudget', 'change');
  await a.say('دفعت 1,250.50 هدوم');
  let s = await a.state(); eq([s.budget.monthly, s.txns[0].amount], [8000, 1250.5], 'budget, amount');
  await a.tab('acc'); await a.page.click('[data-edit-acc="wallet"]'); await a.page.click('#adEdit'); await a.page.fill('#aBal', '2,469.05'); await a.page.click('#aSave'); await a.page.waitForTimeout(60);
  s = await a.state(); eq(s.accounts.find(x => x.id === 'wallet').initial, 2469.05, 'balance');
  await a.close();
});

/* ---------- الاسترجاع ---------- */
test('backup: restoring an old backup brings new fields and categories', async () => {
  const a = await open(); await a.tab('set');
  const old = { version: 1, accounts: [{ id: 'cash', name: 'كاش', type: 'cash', initial: 5 }], categories: [{ id: 'food', kind: 'expense', name: 'أكل', icon: 'x', color: '#000000', keywords: ['شيبسي'] }, { id: 'other', kind: 'expense', name: 'تاني', icon: 'x', color: '#000000', fallback: true }], txns: [], settings: { defaultAccount: 'cash', sms: { enabled: false } } };
  await a.page.setInputFiles('#importFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
  await a.page.click('#cYes'); await a.page.waitForTimeout(80);
  const s = await a.state(); ok(s.categories.some(c => c.id === 'snacks') && s.categories.some(c => c.id === 'ads'), 'missing new categories');
  ok(s.settings.sms.senderMap && s.settings.notify, 'missing settings');
  await a.page.click('#smsCtl'); await a.close();
});

/* ---------- العملاء ---------- */
test('clients: client is kept when "ask before saving" is on', async () => {
  const a = await open(d => { d.settings.autoSave = false; d.clients = [{ id: 'c1', name: 'عيادة النور' }]; });
  await a.say('دفعت 1200 اعلان لعيادة النور'); await a.page.click('#rOk'); await a.page.waitForTimeout(60);
  eq((await a.state()).txns.map(t => [t.categoryId, t.clientId]), [['ads', 'c1']], 'txn'); await a.close();
});

/* ---------- البحث والقايمه ---------- */
const many = d => { const now = new Date(); for (let i = 0; i < 700; i++) d.txns.push({ id: 't' + i, type: 'expense', amount: 10 + i, categoryId: 'food', accountId: 'cash', date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`, note: i % 2 ? 'طلبات' : 'كشري', merchant: i === 6 ? 'SPINNEYS' : '', createdAt: new Date(now - i * 1000).toISOString(), source: 'manual' }); };
test('search: typing keeps the same input and filters', async () => {
  const a = await open(many); await a.tab('tx');
  await a.page.evaluate(() => { document.querySelector('#txSearch').__same = true; });
  await a.page.click('#txSearch'); await a.page.keyboard.type('طلبات', { delay: 30 }); await a.page.waitForTimeout(350);
  eq(await a.page.evaluate(() => { const s = document.querySelector('#txSearch'); return [!!s.__same, s.value, document.activeElement === s]; }), [true, 'طلبات', true], 'input');
  ok(!(await a.page.textContent('#v-tx .list')).includes('كشري'), 'not filtered');
  await a.page.fill('#txSearch', 'spinneys'); await a.page.waitForTimeout(350); eq(await a.page.locator('#v-tx .tx').count(), 1, 'merchant search');
  await a.close();
});
test('list: long months render in parts, select all still covers everything', async () => {
  const a = await open(many); await a.tab('tx');
  const first = await a.page.locator('#v-tx .tx').count(); ok(first <= 200, 'rendered ' + first);
  await a.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await a.page.waitForTimeout(400);
  ok(await a.page.locator('#v-tx .tx').count() > first, 'did not grow');
  await a.page.click('#selStart'); await a.page.click('#selAll'); ok((await a.page.textContent('.selinfo')).includes('700'), 'select all');
  await a.page.click('#selDel'); await a.page.click('#cYes'); await a.page.waitForTimeout(80); eq((await a.state()).txns.length, 0, 'deleted');
  await a.close();
});

/* ---------- متسجله مرتين ---------- */
test('doubles: voice + bank message are offered, merge keeps my category and the bank account', async () => {
  const a = await open(); await a.say('دفعت 75 قهوة'); await a.sms(buy(75, 900, 'XYZ STORE'), 2); await a.sms(buy(60, 800), 1);
  await a.tab('home'); await a.page.click('#dblOpen'); await a.page.click('[data-dmerge="0"]'); await a.page.waitForTimeout(80);
  const s = await a.state(); eq(s.txns.map(t => [t.amount, t.categoryId, t.accountId]), [[75, 'food', 'instapay'], [60, 'food', 'instapay']], 'txns');
  await a.page.click('#tA'); await a.page.waitForTimeout(80); eq((await a.state()).txns.length, 3, 'undo');
  await a.tab('home'); await a.page.click('#dblOpen'); await a.page.click('[data-dkeep="0"]'); await a.page.waitForTimeout(80);
  eq([(await a.state()).txns.length, await a.page.locator('#dblOpen').count()], [3, 0], 'kept, not asked again'); await a.close();
});

/* ---------- نسخه احتياطيه وتذكيرات ---------- */
test('backup: weekly backup is opt-in, has no SMS text, and reports failure', async () => {
  const a = await open(many); eq(await a.page.evaluate(() => Object.keys(window.__files).length), 0, 'nothing before asking');
  await a.sms(buy(33, 100)); await a.tab('home'); await a.page.click('#bkOn'); await a.page.waitForTimeout(80);
  const f = await a.page.evaluate(() => Object.entries(window.__files)); eq(f.length, 1, 'one file'); ok(f[0][0].startsWith('DOCUMENTS/Masroofy/'), f[0][0]);
  const d = JSON.parse(f[0][1]); eq([d.txns.length, d.txns.some(t => t.sms)], [701, false], 'content');
  ok((await a.state()).txns.some(t => t.sms), 'app keeps its own text');
  await a.page.evaluate(() => { window.__noDisk = true; }); await a.tab('set'); await a.page.click('#bkAuto'); await a.page.click('#bkAuto'); await a.page.waitForTimeout(80);
  await a.tab('home'); ok((await a.page.textContent('#v-home')).includes('مش بتتعمل'), 'failure not shown'); await a.close();
});
test('reminders: unchanged reminders are not rescheduled', async () => {
  const a = await open(d => { d.settings.notify = { enabled: true }; }); await a.page.waitForTimeout(80);
  eq(await a.page.evaluate(() => window.__calls), ['schedule'], 'first run');
  await a.tab('set'); await a.page.click('[data-rtog="r_week"]'); await a.page.waitForTimeout(80);
  eq(await a.page.evaluate(() => window.__calls), ['schedule', 'cancel', 'schedule'], 'after change');
  await a.page.click('#nBudget'); await a.page.waitForTimeout(80);
  eq(await a.page.evaluate(() => window.__calls.length), 3, 'unrelated change'); await a.close();
});

/* ---------- كل الشاشات بتفتح ---------- */
test('smoke: every tab and main sheet opens, day totals and long press work', async () => {
  const a = await open(many);
  for (const v of ['tx', 'acc', 'plan', 'set', 'home']) await a.tab(v);
  await a.page.click('#openReport'); await a.page.keyboard.press('Escape');
  await a.tab('set'); await a.page.click('#smsCtl'); await a.page.keyboard.press('Escape');
  await a.tab('tx'); ok(/−\d/.test(await a.page.textContent('.day-head')), 'day total');
  const box = await a.page.locator('#v-tx .tx').first().boundingBox();
  await a.page.mouse.move(box.x + 60, box.y + 20); await a.page.mouse.down(); await a.page.waitForTimeout(600); await a.page.mouse.up(); await a.page.waitForTimeout(400);
  ok((await a.page.textContent('.selinfo')).startsWith('1'), 'long press'); await a.page.locator('#v-tx .tx').nth(1).click(); ok((await a.page.textContent('.selinfo')).startsWith('2'), 'tap adds');
  await a.page.click('#selCancel'); await a.page.locator('#v-tx .tx').nth(1).click(); ok(await a.page.locator('#fAmount').count(), 'tap opens'); await a.close();
});

await Promise.all([1, 2, 3, 4].map(worker)); // كل اختبار في متصفح منفصل، فبيشتغلوا مع بعض
await browser.close(); server.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
