/* مصروفي: منطق التطبيق */
(function () {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const clone = o => JSON.parse(JSON.stringify(o));
  const KEY = 'masroofy.v1';
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const plugins = {};
  function plugin(name) {
    if (!isNative) return null;
    if (!plugins[name]) plugins[name] = Cap.registerPlugin ? Cap.registerPlugin(name) : (Cap.Plugins || {})[name];
    return plugins[name];
  }

  const ACC_TYPES = { cash: 'كاش', wallet: 'محفظة موبايل', instapay: 'انستاباي / بنك', bank: 'حساب بنكي', other: 'تاني' };
  const ACC_COLORS = { cash: '#1E9E4A', wallet: '#E0364F', instapay: '#0866FF', bank: '#7B61FF', other: '#7A8BA8' };
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const DAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

  /* ---------- الحفظ ---------- */
  const SMS_DEFAULTS = { enabled: false, lastSync: 0, review: false, minAmount: 0, atmMode: 'transfer', pair: true, ignored: [], senderMap: {}, senderNames: {}, hiddenSenders: [] };
  const NOTIFY_DEFAULTS = {
    enabled: false, budget: true, big: 0, lastCheck: 0, sent: {},
    reminders: [
      { id: 'r_cash', nid: 7101, title: 'صرفت كاش النهارده؟', body: 'دوس وقول اللي دفعته عشان يتسجل', kind: 'daily', hour: 22, minute: 0, weekday: 6, day: 1, action: 'voice', on: true },
      { id: 'r_week', nid: 7102, title: 'راجع مصاريف الأسبوع', body: 'شوف صرفت على إيه الأسبوع ده', kind: 'weekly', hour: 20, minute: 0, weekday: 6, day: 1, action: 'open', on: false }
    ]
  };
  function fresh() {
    return {
      version: 1,
      accounts: clone(MasroofyDefaults.accounts),
      categories: clone(MasroofyDefaults.categories),
      txns: [],
      budget: { monthly: 0 },
      settings: { theme: 'system', defaultAccount: 'cash', currency: 'ج.م', voiceLang: 'ar-EG', autoSave: true, sms: clone(SMS_DEFAULTS), notify: clone(NOTIFY_DEFAULTS), backup: {} },
      smsSeen: [], smsRules: [], smsPending: [],
      debts: [], gameyas: [], goals: [], catBudgets: {}, limits: [], clients: []
    };
  }
  // بيانات محفوظه (أو نسخه احتياطيه قديمه) + أي حاجه جديده ناقصاها
  function hydrate(d) {
    const f = fresh();
    return migrate(Object.assign(f, d, { settings: Object.assign(f.settings, d.settings || {}), budget: Object.assign(f.budget, d.budget || {}) }));
  }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        return hydrate(JSON.parse(raw));
      }
    } catch (e) { /* storage غير متاح */ }
    return fresh();
  }
  // تصنيفات جديده بتتضاف للبيانات القديمه من غير ما نلمس اللي المستخدم عدّله
  function migrate(d) {
    MasroofyDefaults.categories.forEach((c, i) => {
      if (!d.categories.some(x => x.id === c.id)) {
        const fbIdx = d.categories.findIndex(x => x.kind === c.kind && x.fallback);
        d.categories.splice(fbIdx >= 0 ? fbIdx : d.categories.length, 0, clone(c));
      }
    });
    d.settings.sms = Object.assign(clone(SMS_DEFAULTS), d.settings.sms || {});
    d.smsSeen = d.smsSeen || [];
    if (!d.smsSeenAt) d.smsSeenAt = Date.now();
    d.smsRules = d.smsRules || [];
    d.smsPending = d.smsPending || [];
    d.debts = d.debts || []; d.gameyas = d.gameyas || []; d.goals = d.goals || []; d.catBudgets = d.catBudgets || {}; d.limits = d.limits || []; d.clients = d.clients || [];
    // أول مره السناكس يتضاف: كلماته تتشال من «أكل وشرب» عشان تروح للسناكس
    if (!d.snacksMigrated) {
      const sn = d.categories.find(c => c.id === 'snacks'), food = d.categories.find(c => c.id === 'food');
      if (sn && food) { const set = new Set(sn.keywords.map(k => MasroofyParser.normalize(k))); food.keywords = (food.keywords || []).filter(k => !set.has(MasroofyParser.normalize(k))); }
      d.snacksMigrated = true;
    }
    d.settings.sms.senderMap = d.settings.sms.senderMap || {};
    d.settings.sms.senderNames = d.settings.sms.senderNames || {};
    d.settings.sms.hiddenSenders = d.settings.sms.hiddenSenders || [];
    d.settings.notify = Object.assign(clone(NOTIFY_DEFAULTS), d.settings.notify || {});
    d.settings.backup = d.settings.backup || {};
    // الكروت اللي كانت متسجله قبل كده نعتبرها انت اللي كاتبها
    d.accounts.forEach(a => { if (!a.manualCards) a.manualCards = (a.cards || []).slice(); });
    return d;
  }
  let S = load();
  // الحفظ بيتجمع: كل الـ save() في نفس الخطوه = كتابه واحده بعدها على طول، وبيتكتب كمان لما التطبيق يروح الخلفيه.
  let dirty = false, saveTimer = null, storageFull = false;
  let dataVer = 0;
  const memo = new Map(); let memoVer = -1;
  function cached(key, fn) { if (memoVer !== dataVer) { memo.clear(); memoVer = dataVer; } if (!memo.has(key)) memo.set(key, fn()); return memo.get(key); }
  function markDirty() { dataVer++; dirty = true; if (!saveTimer) saveTimer = setTimeout(flushSave, 0); }
  function save() { markDirty(); pushWidget(); }
  function flushSave() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!dirty) return true;
    dirty = false;
    try { localStorage.setItem(KEY, JSON.stringify(S)); if (storageFull) { storageFull = false; render(); } return true; } catch (e) { /* المساحه اتملت؟ نصغّر ونجرب تاني */ }
    if (compactState(true)) { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { /* لسه مليانه */ } }
    dirty = true;
    if (!storageFull) { storageFull = true; render(); }
    toast('⚠️ مساحة التخزين اتملت وآخر تعديلاتك مش متحفظة. اعمل نسخة احتياطية دلوقتي', 'نسخة احتياطية', exportJson);
    return false;
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushSave(); });
  window.addEventListener('pagehide', flushSave);

  // نص الرساله الكامل بيتشال من العمليات القديمه (أكبر حاجه في البيانات). بنسيب أرقام الكروت لو فيها كارتين.
  const SMS_KEEP_DAYS = 60;
  function compactState(aggressive) {
    const cutoff = iso(new Date(Date.now() - (aggressive ? 14 : SMS_KEEP_DAYS) * 86400e3));
    let n = 0;
    S.txns.forEach(t => {
      if (!t.sms || t.date >= cutoff) return;
      if (!t.smsCards && window.MasroofySms) { const cs = MasroofySms.cardsIn(t.sms).map(x => x.card + ':' + x.role); if (cs.length >= 2) t.smsCards = cs; }
      delete t.sms; n++;
    });
    if (aggressive && S.smsSeen.length > 1500) { S.smsSeen = S.smsSeen.slice(-1500); n++; }
    return n > 0;
  }

  // ويدجت الشاشه الرئيسيه (أندرويد): صرف النهارده والشهر
  let widgetTimer;
  function pushWidget() {
    clearTimeout(widgetTimer);
    widgetTimer = setTimeout(() => {
      const W = plugin('Widget'); if (!W) return;
      const day = iso(new Date()), mon = day.slice(0, 7);
      const exp = S.txns.filter(myExp);
      const sum = list => list.reduce((x, t) => x + t.amount, 0);
      const monthSum = sum(exp.filter(t => t.date.slice(0, 7) === mon));
      let line2 = `الشهر ${fmt(monthSum)}`;
      if (S.budget.monthly > 0) { const left = S.budget.monthly - monthSum; line2 += left >= 0 ? ` · فاضل ${fmt(left)}` : ' · عديت الميزانية'; }
      else line2 += ` · رصيدك ${fmt(S.accounts.reduce((x, a) => x + balance(a.id), 0))}`;
      if (S.smsPending.length) line2 = `📩 ${S.smsPending.length} مستنية موافقتك · ` + line2;
      checkAlerts();
      const d = new Date();
      const data = {
        day, month: mon, todayText: fmt(sum(exp.filter(t => t.date === day))), line2, currency: S.settings.currency,
        dateText: `صرفت النهارده · ${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`,
        budgetPct: S.budget.monthly > 0 ? String(Math.round(monthSum / S.budget.monthly * 100)) : '-1'
      };
      // أهم 3 حسابات: اللي فيهم فلوس الأول، بنفس ترتيبك
      const accs = S.accounts.map((a, i) => ({ a, b: balance(a.id), i })).sort((x, y) => (y.b !== 0) - (x.b !== 0) || x.i - y.i).slice(0, 3);
      for (let k = 1; k <= 3; k++) { const x = accs[k - 1]; data['acc' + k + 'n'] = x ? x.a.name : ''; data['acc' + k + 'v'] = x ? fmt(x.b) : ''; }
      const r = W.update(data);
      if (r && r.catch) r.catch(() => {});
    }, 400);
  }

  /* ---------- أدوات ---------- */
  const fmt = n => {
    const v = Math.round((+n || 0) * 100) / 100;
    return v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  };
  const money = n => `<span class="num">${fmt(n)}</span>`;
  const today = () => iso(new Date());
  function iso(d) { const z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
  const accById = id => S.accounts.find(a => a.id === id);
  const catById = id => S.categories.find(c => c.id === id);
  let cur = new Date(); cur = { y: cur.getFullYear(), m: cur.getMonth() };
  const monthKey = (y, m) => y + '-' + String(m + 1).padStart(2, '0');
  const inMonth = t => t.date.slice(0, 7) === monthKey(cur.y, cur.m);

  const CLIENT_CATS = ['ads', 'client_in'];
  const myExp = t => t.type === 'expense' && !t.clientId;
  const myInc = t => t.type === 'income' && !t.clientId;
  function balanceMap() {
    return cached('balances', () => {
      const m = new Map(S.accounts.map(a => [a.id, +a.initial || 0]));
      const add = (id, v) => { if (m.has(id)) m.set(id, m.get(id) + v); };
      S.txns.forEach(t => {
        if (t.type === 'expense') add(t.accountId, -t.amount);
        else if (t.type === 'income') add(t.accountId, t.amount);
        else if (t.type === 'transfer') { add(t.accountId, -t.amount); add(t.toAccountId, t.amount); }
      });
      return m;
    });
  }
  function balance(accId) {
    const a = accById(accId); let b = a ? +a.initial || 0 : 0;
    S.txns.forEach(t => {
      if (t.type === 'expense' && t.accountId === accId) b -= t.amount;
      else if (t.type === 'income' && t.accountId === accId) b += t.amount;
      else if (t.type === 'transfer') { if (t.accountId === accId) b -= t.amount; if (t.toAccountId === accId) b += t.amount; }
    });
    return b;
  }
  function dayLabel(d) {
    const t = today(); const y = new Date(); y.setDate(y.getDate() - 1);
    if (d === t) return 'النهارده';
    if (d === iso(y)) return 'امبارح';
    const dt = new Date(d + 'T00:00:00');
    return `${DAYS[dt.getDay()]} ${dt.getDate()} ${MONTHS[dt.getMonth()]}`;
  }

  /* ---------- الثيم ---------- */
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  function applyTheme() {
    const t = S.settings.theme;
    if (t === 'system') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', t);
    const dark = t === 'dark' || (t === 'system' && mq.matches);
    const meta = $('meta[name="theme-color"]'); if (meta) meta.content = dark ? '#0A111C' : '#F3F6FB';
    const sb = plugin('StatusBar');
    if (sb && sb.setStyle) sb.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
  }
  mq.addEventListener && mq.addEventListener('change', applyTheme);

  /* ---------- التنقل ---------- */
  let view = 'home';
  function go(v) {
    view = v; sel = null; txShown = 0;
    $$('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.view === v)));
    ['home', 'tx', 'acc', 'plan', 'set'].forEach(k => { $('#v-' + k).hidden = k !== v; });
    $('#monthNav').style.visibility = (v === 'home' || v === 'tx') ? 'visible' : 'hidden';
    render();
    window.scrollTo({ top: 0 });
  }
  $$('.tab').forEach(b => b.addEventListener('click', () => go(b.dataset.view)));
  $('#mPrev').addEventListener('click', () => { sel = null; txShown = 0; cur.m--; if (cur.m < 0) { cur.m = 11; cur.y--; } render(); });
  $('#mNext').addEventListener('click', () => { sel = null; txShown = 0; cur.m++; if (cur.m > 11) { cur.m = 0; cur.y++; } render(); });

  function render() {
    $('#monthLabel').textContent = `${MONTHS[cur.m]} ${cur.y}`;
    if (view === 'home') renderHome();
    if (view === 'tx') renderTx();
    if (view === 'acc') renderAcc();
    if (view === 'plan') renderPlan();
    if (view === 'set') renderSet();
  }

  /* ---------- الداشبورد ---------- */
  function monthStats() {
    const list = S.txns.filter(inMonth);
    let spent = 0, income = 0; const byCat = {};
    list.forEach(t => {
      if (myExp(t)) { spent += t.amount; byCat[t.categoryId] = (byCat[t.categoryId] || 0) + t.amount; }
      if (myInc(t)) income += t.amount;
    });
    return { list, spent, income, byCat };
  }

  function renderHome() {
    const el = $('#v-home');
    const { list, spent, income, byCat } = monthStats();
    const bals = balanceMap();
    const total = S.accounts.reduce((s, a) => s + (bals.get(a.id) || 0), 0);
    const cur$ = esc(S.settings.currency);
    const hasAny = S.txns.length > 0;

    let html = `
      <div class="hero">
        <div class="label">إجمالي فلوسك في كل الحسابات${clientsHeld() > 0 ? ` <span class="held">· منهم ${fmt(clientsHeld())} فلوس عملاء</span>` : ''}</div>
        <div class="big">${money(total)}<small>${cur$}</small></div>
        <div class="hero-row">
          <div><div class="k">صرفت الشهر ده</div><div class="v num">${fmt(spent)}</div></div>
          <div><div class="k">دخل الشهر ده</div><div class="v num">${fmt(income)}</div></div>
          <div><div class="k">الصافي</div><div class="v num">${income - spent >= 0 ? '' : '−'}${fmt(Math.abs(income - spent))}</div></div>
        </div>
      </div>
      <div class="accounts-strip">
        ${S.accounts.map(a => `<button class="acc-chip" data-acc="${esc(a.id)}"><span class="n"><span class="acc-dot" style="background:${ACC_COLORS[a.type] || ACC_COLORS.other}"></span>${esc(a.name)}</span><span class="b">${money(bals.get(a.id) || 0)}</span></button>`).join('')}
      </div>`;

    if (S.budget.monthly > 0) {
      const pct = spent / S.budget.monthly * 100;
      const cls = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : '';
      const d = new Date(); const isCur = d.getFullYear() === cur.y && d.getMonth() === cur.m;
      const daysIn = new Date(cur.y, cur.m + 1, 0).getDate();
      const left = S.budget.monthly - spent;
      const perDay = isCur && left > 0 ? left / (daysIn - d.getDate() + 1) : 0;
      html += `<div class="card">
        <div class="card-head"><h2>الميزانية الشهرية</h2><span class="sub">${money(spent)} من ${money(S.budget.monthly)}</span></div>
        <div class="budget-bar"><i class="${cls}" style="width:${Math.min(100, pct).toFixed(1)}%"></i></div>
        <div class="budget-meta"><span>${left >= 0 ? `فاضل ${money(left)} ${cur$}` : `عديت الميزانية بـ ${money(-left)} ${cur$}`}</span><span>${perDay ? `تقدر تصرف ${money(perDay)} في اليوم` : `${Math.round(pct)}%`}</span></div>
      </div>`;
    }

    if (storageFull) html += `<div class="card warn-card"><b>⚠️ مساحة التخزين اتملت</b><p class="hint">آخر تعديلاتك مش متحفظة. اعمل نسخة احتياطية، وبعدين صغّر البيانات (نص الرسايل القديمة بس هيتشال، العمليات نفسها مش هتتلمس).</p>
      <div class="actions"><button class="btn primary" id="sfBackup">نسخة احتياطية</button><button class="btn" id="sfCompact">صغّر البيانات</button></div></div>`;
    const ownPairs = findOwnPairs(2 * 86400e3);
    const ownN = ownPairs.length + ownCardSingles().length;
    if (ownN) html += `<button class="card pend-card" id="fixPairs"><span>⇄ لقيت <b class="num">${ownN}</b> ${ownN === 1 ? 'تحويل' : 'تحويلات'} بين حساباتك متسجلين مصروف أو دخل</span><span class="link">صلّح</span></button>`;
    const dbl = findDoubles().length;
    if (dbl) html += `<button class="card pend-card" id="dblOpen"><span>🔁 <b class="num">${dbl}</b> ${dbl === 1 ? 'عملية ممكن تكون متسجلة' : 'عمليات ممكن تكون متسجلة'} مرتين</span><span class="link">راجع</span></button>`;
    html += backupNudge();
    html += limitsCard(true);

    if (S.smsPending.length) {
      html += `<button class="card pend-card" id="pendOpen"><span>📩 <b class="num">${S.smsPending.length}</b> ${S.smsPending.length === 1 ? 'عملية' : 'عمليات'} من الرسايل مستنية موافقتك</span><span class="link">راجع</span></button>`;
    }

    if (!hasAny) {
      html += `<div class="card empty">
        <h2>ابدأ سجّل أول مصروف</h2>
        <div>دوس على المايك وقول اللي دفعته، أو اكتبه في الخانة تحت. التطبيق هيعرف المبلغ والتصنيف والحساب لوحده.</div>
        <div class="examples">
          ${['دفعت 120 جنيه أكل من الكاش', 'اوبر 85 انستاباي', 'قبضت المرتب 15000 على انستاباي', 'سحبت 2000 من انستاباي', 'قهوة 60 و بنزين 400'].map(x => `<button data-example="${esc(x)}">«${esc(x)}»</button>`).join('')}
        </div>
        <button class="btn small" id="loadDemo">جرّب ببيانات تجريبية</button>
      </div>`;
      el.innerHTML = html; bindHome(el); return;
    }

    // الصرف حسب التصنيف
    const cats = Object.entries(byCat).map(([id, v]) => ({ id, c: catById(id) || { name: 'محذوف', color: '#7A8BA8', icon: '•' }, v })).sort((a, b) => b.v - a.v);
    html += `<div class="card">
      <div class="card-head"><h2>صرفت على إيه؟</h2><button class="link" id="openReport">تقرير ${MONTHS[cur.m]}</button></div>
      ${cats.length ? `<div class="donut-wrap">${donut(cats, spent)}<div class="legend">${cats.slice(0, 7).map(x => `<div class="legend-row" data-legend-cat="${esc(x.id)}" role="button" tabindex="0"><span class="sw" style="background:${x.c.color}"></span><span class="nm">${esc(x.c.icon)} ${esc(x.c.name)}</span><span><span class="num">${fmt(x.v)}</span> <span class="pc num">${Math.round(x.v / spent * 100)}%</span></span></div>`).join('')}</div></div>` : `<div class="hint">مفيش مصاريف في الشهر ده.</div>`}
    </div>`;

    html += `<div class="card"><div class="card-head"><h2>الصرف اليومي</h2><span class="sub">متوسط ${money(spent / dayCountForAvg())} في اليوم</span></div>${dailyBars()}</div>`;

    html += `<div class="card"><div class="card-head"><h2>آخر العمليات</h2><button class="link" id="seeAll">عرض الكل</button></div><div class="list">${latestTxns(S.txns, 6).map(txRow).join('')}</div></div>`;
    el.innerHTML = html; bindHome(el);
  }
  function dayCountForAvg() {
    const d = new Date();
    if (d.getFullYear() === cur.y && d.getMonth() === cur.m) return d.getDate();
    return new Date(cur.y, cur.m + 1, 0).getDate();
  }
  function bindHome(el) {
    bindLimits(el);
    const fp = $('#fixPairs', el); if (fp) fp.addEventListener('click', fixTransfersSheet);
    const db = $('#dblOpen', el); if (db) db.addEventListener('click', doublesSheet);
    const bo = $('#bkOn', el); if (bo) bo.addEventListener('click', () => toggleAutoBackup(true));
    const bl = $('#bkLater', el); if (bl) bl.addEventListener('click', () => { S.settings.backup.asked = Date.now(); save(); render(); });
    const sfb = $('#sfBackup', el); if (sfb) sfb.addEventListener('click', exportJson);
    const sfc = $('#sfCompact', el); if (sfc) sfc.addEventListener('click', () => { compactState(true); dirty = true; toast(flushSave() ? 'اتحفظ ✓ صغّرنا البيانات' : 'لسه مليانة، اعمل نسخة احتياطية وامسح رسايل قديمة من الإعدادات'); render(); });
    $$('[data-example]', el).forEach(b => b.addEventListener('click', () => { $('#smartInput').value = b.dataset.example; handleText(b.dataset.example); }));
    const demo = $('#loadDemo', el); if (demo) demo.addEventListener('click', loadDemo);
    const pend = $('#pendOpen', el); if (pend) pend.addEventListener('click', pendingSheet);
    const all = $('#seeAll', el); if (all) all.addEventListener('click', () => go('tx'));
    const rpt = $('#openReport', el); if (rpt) rpt.addEventListener('click', () => monthReport());
    $$('[data-tx]', el).forEach(b => b.addEventListener('click', () => openTxSheet(S.txns.find(t => t.id === b.dataset.tx))));
    $$('[data-acc]', el).forEach(b => b.addEventListener('click', () => openAccDetails(b.dataset.acc)));
    $$('[data-legend-cat]', el).forEach(b => b.addEventListener('click', () => { txFilter = { type: 'expense', acc: '', cat: b.dataset.legendCat, q: '' }; go('tx'); }));
  }

  function donut(cats, total) {
    const R = 60, r = 40, cx = 75, cy = 75; let a0 = -Math.PI / 2; let paths = '';
    if (cats.length === 1) {
      paths = `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${cats[0].c.color}" stroke-width="${R - r}"/>`;
    } else cats.forEach(x => {
      const a1 = a0 + (x.v / total) * Math.PI * 2; const gap = 0.012;
      const s = a0 + gap, e = a1 - gap; if (e <= s) { a0 = a1; return; }
      const large = e - s > Math.PI ? 1 : 0;
      const p = (rad, ang) => `${(cx + rad * Math.cos(ang)).toFixed(2)} ${(cy + rad * Math.sin(ang)).toFixed(2)}`;
      paths += `<path d="M${p(R, s)} A${R} ${R} 0 ${large} 1 ${p(R, e)} L${p(r, e)} A${r} ${r} 0 ${large} 0 ${p(r, s)} Z" fill="${x.c.color}"/>`;
      a0 = a1;
    });
    return `<svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label="توزيع المصاريف">${paths}
      <text x="75" y="70" text-anchor="middle" class="chart-text" style="font-size:11px">إجمالي</text>
      <text x="75" y="90" text-anchor="middle" style="font-size:17px;font-weight:700;fill:var(--fg);font-family:var(--font-display)">${fmt(total)}</text></svg>`;
  }

  function dailyBars() {
    const days = new Date(cur.y, cur.m + 1, 0).getDate();
    const vals = Array(days).fill(0);
    S.txns.filter(t => inMonth(t) && myExp(t)).forEach(t => { vals[+t.date.slice(8, 10) - 1] += t.amount; });
    const max = Math.max(...vals, 1);
    const nice = niceMax(max);
    const W = 320, H = 130, padL = 34, padB = 18, padT = 8;
    const bw = (W - padL - 4) / days;
    const now = new Date(); const isCur = now.getFullYear() === cur.y && now.getMonth() === cur.m;
    let g = '';
    [0, .5, 1].forEach(f => {
      const y = padT + (H - padT - padB) * (1 - f);
      g += `<line x1="${padL}" x2="${W}" y1="${y}" y2="${y}" class="chart-grid"/><text x="${padL - 6}" y="${y + 3}" text-anchor="end" class="chart-text">${shortNum(nice * f)}</text>`;
    });
    // الأيام من الشمال لليمين زي أي تقويم أرقام
    vals.forEach((v, i) => {
      const h = (H - padT - padB) * (v / nice);
      const x = padL + 2 + i * bw;
      const today = isCur && i + 1 === now.getDate();
      if (v > 0) g += `<rect x="${(x + bw * 0.15).toFixed(1)}" y="${(H - padB - h).toFixed(1)}" width="${(bw * 0.7).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${today ? 'var(--blue-2)' : 'var(--blue)'}" opacity="${today ? 1 : 0.8}"><title>${i + 1}: ${fmt(v)}</title></rect>`;
      if ((i + 1) % 5 === 0 || i === 0) g += `<text x="${(x + bw / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" class="chart-text">${i + 1}</text>`;
    });
    return `<div style="direction:ltr"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="الصرف اليومي">${g}</svg></div>`;
  }
  function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
  function shortNum(v) { return v >= 1000 ? (v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 }) + 'k' : String(Math.round(v)); }

  // أحدث n عمليات في لفه واحده (بدل ترتيب كل العمليات)
  function latestTxns(list, n) {
    const top = [];
    list.forEach(t => {
      if (top.length < n || sortTx(t, top[top.length - 1]) < 0) {
        let i = top.length; while (i > 0 && sortTx(t, top[i - 1]) < 0) i--;
        top.splice(i, 0, t); if (top.length > n) top.pop();
      }
    });
    return top;
  }
  const sortTx = (a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt);
  function txRow(t, selSet) {
    if (!(selSet instanceof Set)) selSet = null;
    const c = catById(t.categoryId); const a = accById(t.accountId); const to = accById(t.toAccountId);
    const checked = selSet && selSet.has(t.id);
    const icon = t.type === 'transfer' ? '⇄' : (c ? c.icon : '•');
    const title = t.type === 'transfer' ? `تحويل ${a ? a.name : ''} ← ${to ? to.name : ''}` : (t.note || (c ? c.name : ''));
    const sub = t.type === 'transfer' ? (t.note || dayLabel(t.date)) : `${c ? c.name : ''} · ${a ? a.name : ''}`;
    const sign = t.type === 'expense' ? '−' : t.type === 'income' ? '+' : '';
    const ic = selSet ? `<span class="tx-ic tx-check${checked ? ' on' : ''}" aria-hidden="true">${checked ? '✓' : ''}</span>`
      : `<span class="tx-ic" style="${c && t.type !== 'transfer' ? `background:color-mix(in srgb, ${c.color} 16%, var(--surface))` : ''}">${esc(icon)}</span>`;
    return `<button class="tx${checked ? ' selected' : ''}" data-tx="${esc(t.id)}"${selSet ? ` role="checkbox" aria-checked="${!!checked}"` : ''}>${ic}
      <span class="tx-main"><div class="tx-t">${esc(title)}${t.source === 'voice' ? ' <span class="pill">🎙</span>' : t.source === 'sms' ? ' <span class="pill">📩</span>' : ''}</div><div class="tx-s">${esc(sub)}</div></span>
      <span class="tx-a ${t.type} num">${sign}${fmt(t.amount)}</span></button>`;
  }

  /* ---------- العمليات ---------- */
  let txFilter = { type: 'all', acc: '', cat: '', q: '' };
  let sel = null; // Set فيها العمليات المتحدده لما وضع التحديد شغال
  let longFired = false, ignoreClickUntil = 0;
  // الضغطه الطويله بتخلص بـ click لازم نتجاهله، بس الضغطات اللي بعده تشتغل عادي
  document.addEventListener('pointerup', () => { if (longFired) { longFired = false; ignoreClickUntil = Date.now() + 350; } }, true);
  const TX_PAGE = 150; // القايمه بتترسم على دفعات وانت نازل
  let txList = [], txShown = 0, txMore = null, txSearchTimer;
  const searchText = new WeakMap(); // نص البحث لكل عمليه بيتجهز مره واحده
  function txHay(t) {
    const c = catById(t.categoryId), a = accById(t.accountId), to = accById(t.toAccountId);
    const raw = [t.note, t.merchant, c && c.name, a && a.name, to && to.name, t.clientId && clientName(t.clientId), t.amount].filter(Boolean).join(' ');
    const m = searchText.get(t);
    if (m && m.raw === raw) return m.v;
    const v = MasroofyParser.normalize(raw); searchText.set(t, { raw, v }); return v;
  }
  function txMatches() {
    const q = MasroofyParser.normalize(txFilter.q), key = monthKey(cur.y, cur.m);
    return S.txns.filter(t => t.date.slice(0, 7) === key
      && (txFilter.type === 'all' || t.type === txFilter.type)
      && (!txFilter.acc || t.accountId === txFilter.acc || t.toAccountId === txFilter.acc)
      && (!txFilter.cat || t.categoryId === txFilter.cat)
      && (!q || txHay(t).includes(q))).sort(sortTx);
  }
  function selbarHtml() {
    const total = txList.reduce((s, t) => s + (sel.has(t.id) ? t.amount : 0), 0);
    return `<button class="btn small" id="selCancel">إلغاء</button>
      <div class="selinfo"><b class="num">${sel.size}</b> متحدد${sel.size ? ` · <span class="num">${fmt(total)}</span>` : ''}</div>
      <button class="btn small" id="selAll" ${txList.length ? '' : 'disabled'}>${txList.length && sel.size === txList.length ? 'شيل الكل' : 'تحديد الكل'}</button>
      <button class="btn small danger" id="selDel" ${sel.size ? '' : 'disabled'}>حذف</button>`;
  }
  function renderTx() {
    const el = $('#v-tx');
    txList = txMatches();
    if (sel) { const ids = new Set(txList.map(t => t.id)); [...sel].forEach(id => { if (!ids.has(id)) sel.delete(id); }); }
    // شريط التصنيفات: كل تصنيفات التطبيق (حسب نوع الفلتر)، واللي فيها عمليات الشهر ده الأول ومعاها إجماليها
    const catSum = {}, key = monthKey(cur.y, cur.m);
    S.txns.forEach(t => { if (t.categoryId && t.date.slice(0, 7) === key && (!txFilter.acc || t.accountId === txFilter.acc)) catSum[t.categoryId] = (catSum[t.categoryId] || 0) + t.amount; });
    const catList = S.categories
      .filter(c => c.id === txFilter.cat || (txFilter.type === 'all' ? true : txFilter.type === c.kind))
      .map((c, i) => ({ c, v: catSum[c.id] || 0, i }))
      .sort((a, b) => (b.c.id === txFilter.cat) - (a.c.id === txFilter.cat) || (b.v > 0) - (a.v > 0) || b.v - a.v || a.i - b.i);
    const typeChips = [['all', 'الكل'], ['expense', 'مصاريف'], ['income', 'دخل'], ['transfer', 'تحويلات']];
    el.innerHTML = `
      ${sel ? `<div class="selbar">${selbarHtml()}</div>`
      : `<div class="search-row"><input class="search" id="txSearch" type="search" placeholder="دوّر: أكل، اوبر، 150…" value="${esc(txFilter.q)}"><button class="btn small" id="selStart">تحديد</button></div>`}
      <div class="filters">${typeChips.map(([k, n]) => `<button class="chip" data-ft="${k}" aria-pressed="${txFilter.type === k}">${n}</button>`).join('')}
        ${S.accounts.map(a => `<button class="chip" data-fa="${esc(a.id)}" aria-pressed="${txFilter.acc === a.id}">${esc(a.name)}</button>`).join('')}</div>
      ${catList.length ? `<div class="filters">${catList.map(({ c, v }) => `<button class="chip${v ? '' : ' dim'}" data-fc="${esc(c.id)}" aria-pressed="${txFilter.cat === c.id}">${esc(c.icon)} ${esc(c.name)}${v ? ` <span class="num">${fmt(v)}</span>` : ''}</button>`).join('')}</div>` : ''}
      <div id="txBody"></div>`;
    renderTxBody(Math.max(TX_PAGE, txShown));
    const s = $('#txSearch', el);
    // الخانه نفسها مبتتلمسش وانت بتكتب، عشان الكيبورد العربي ميتلخبطش. القايمه بس بتتحدث.
    if (s) s.addEventListener('input', () => {
      txFilter.q = s.value; clearTimeout(txSearchTimer);
      txSearchTimer = setTimeout(() => { if (view !== 'tx' || sel) return; txList = txMatches(); renderTxBody(TX_PAGE); }, 120);
    });
    const startSel = $('#selStart', el); if (startSel) startSel.onclick = () => { if (!txList.length) return; sel = new Set(); renderTx(); };
    if (sel) bindSelbar();
    const refilter = () => { txShown = 0; renderTx(); };
    $$('[data-ft]', el).forEach(b => b.addEventListener('click', () => { txFilter.type = b.dataset.ft; const c = catById(txFilter.cat); if (c && txFilter.type !== 'all' && c.kind !== txFilter.type) txFilter.cat = ''; refilter(); }));
    $$('[data-fa]', el).forEach(b => b.addEventListener('click', () => { txFilter.acc = txFilter.acc === b.dataset.fa ? '' : b.dataset.fa; refilter(); }));
    $$('[data-fc]', el).forEach(b => b.addEventListener('click', () => { txFilter.cat = txFilter.cat === b.dataset.fc ? '' : b.dataset.fc; refilter(); }));
  }
  function bindSelbar() {
    $('#selCancel').onclick = () => { sel = null; renderTx(); };
    $('#selAll').onclick = () => { if (sel.size === txList.length) sel.clear(); else txList.forEach(t => sel.add(t.id)); renderTx(); };
    $('#selDel').onclick = () => deleteSelected();
  }
  function renderTxBody(count) {
    const body = $('#txBody'); if (!body) return;
    if (txMore) { txMore.disconnect(); txMore = null; }
    txShown = 0;
    const c = catById(txFilter.cat);
    body.innerHTML = `${c ? `<div class="hint" style="margin-bottom:10px">إجمالي «${esc(c.name)}» في ${MONTHS[cur.m]}: <b class="num">${fmt(txList.reduce((s, t) => s + t.amount, 0))}</b> ${esc(S.settings.currency)} · ${txList.length} ${txList.length === 1 ? 'عملية' : 'عمليات'}</div>` : ''}
      <div class="card" style="padding-block:4px 8px" id="txCard">${txList.length ? '' : `<div class="empty">مفيش عمليات في ${MONTHS[cur.m]}${txFilter.q || txFilter.acc || txFilter.cat || txFilter.type !== 'all' ? ' بالفلتر ده' : ''}.</div>`}</div><div id="txEnd"></div>`;
    appendTx(count);
    if (txShown < txList.length && window.IntersectionObserver) {
      txMore = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) appendTx(TX_PAGE); }, { rootMargin: '800px' });
      txMore.observe($('#txEnd'));
    }
  }
  function appendTx(count) {
    const from = txShown, part = txList.slice(from, window.IntersectionObserver ? from + count : undefined);
    if (!part.length) return;
    let html = '', day = from ? txList[from - 1].date : null;
    const flush = () => { if (html) { $('#txCard').insertAdjacentHTML('beforeend', html); html = ''; } };
    for (let i = 0; i < part.length;) {
      let j = i; while (j < part.length && part[j].date === part[i].date) j++;
      const d = part[i].date;
      if (d !== day) {
        const out = txList.reduce((s, t) => s + (t.date === d && myExp(t) ? t.amount : 0), 0);
        html += `<div class="day-head"><span>${dayLabel(d)}</span><span>${out ? '−' + money(out) : ''}</span></div>`;
      }
      html += `<div class="list">${part.slice(i, j).map(t => txRow(t, sel)).join('')}</div>`;
      i = j; day = d;
    }
    flush();
    txShown = from + part.length;
    if (txShown >= txList.length && txMore) { txMore.disconnect(); txMore = null; }
  }
  // مستمع واحد للقايمه كلها بدل 7 لكل صف
  (() => {
    const box = $('#v-tx'); let timer, x0, y0;
    const rowOf = e => e.target.closest('[data-tx]');
    box.addEventListener('click', e => {
      const row = rowOf(e); if (!row || Date.now() < ignoreClickUntil) return;
      const t = S.txns.find(x => x.id === row.dataset.tx); if (!t) return;
      if (!sel) return openTxSheet(t);
      sel.has(t.id) ? sel.delete(t.id) : sel.add(t.id);
      row.outerHTML = txRow(t, sel);
      $('.selbar', box).innerHTML = selbarHtml(); bindSelbar();
    });
    // ضغطه طويله على أي عمليه تبدأ التحديد بيها
    box.addEventListener('pointerdown', e => {
      clearTimeout(timer); const row = rowOf(e); if (!row || sel) return;
      x0 = e.clientX; y0 = e.clientY;
      timer = setTimeout(() => { longFired = true; sel = new Set([row.dataset.tx]); if (navigator.vibrate) navigator.vibrate(15); renderTx(); }, 480);
    });
    box.addEventListener('pointermove', e => { if (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10) clearTimeout(timer); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => box.addEventListener(ev, () => clearTimeout(timer)));
    box.addEventListener('contextmenu', e => { if (rowOf(e)) e.preventDefault(); });
  })();

  async function deleteSelected() {
    const ids = new Set(sel);
    const items = S.txns.filter(t => ids.has(t.id));
    if (!items.length) return;
    const total = items.reduce((s, t) => s + t.amount, 0);
    if (!(await confirmSheet(`تمسح ${items.length} ${items.length === 1 ? 'عملية' : 'عمليات'}؟`, `إجمالي ${fmt(total)} ${S.settings.currency}. أرصدة الحسابات هتتعدل على كده.`, 'امسح'))) return;
    S.txns = S.txns.filter(t => !ids.has(t.id));
    sel = null; save(); render();
    toast(`اتمسح ${items.length} ${items.length === 1 ? 'عملية' : 'عمليات'}`, 'تراجع', () => { S.txns.push(...items); save(); render(); toast('رجعت ✓'); });
  }

  /* ---------- الحسابات ---------- */
  function renderAcc() {
    const el = $('#v-acc');
    const bals = balanceMap();
    const total = S.accounts.reduce((s, a) => s + (bals.get(a.id) || 0), 0);
    el.innerHTML = `
      <div class="card">
        <div class="card-head"><h2>حساباتك</h2><span class="sub">الإجمالي ${money(total)} ${esc(S.settings.currency)}</span></div>
        <div class="list">${S.accounts.map(a => `
          <button class="tx" data-edit-acc="${esc(a.id)}"><span class="tx-ic" style="background:color-mix(in srgb, ${ACC_COLORS[a.type] || ACC_COLORS.other} 16%, var(--surface));color:${ACC_COLORS[a.type] || ACC_COLORS.other}">${accIcon(a.type)}</span>
          <span class="tx-main"><div class="tx-t">${esc(a.name)}</div><div class="tx-s">${(sp => sp ? `صرفت منه ${fmt(sp)} في ${MONTHS[cur.m]}` : `مصرفتش منه حاجة في ${MONTHS[cur.m]}`)(S.txns.filter(t => inMonth(t) && myExp(t) && t.accountId === a.id).reduce((x, t) => x + t.amount, 0))}${a.id === S.settings.defaultAccount ? ' · الافتراضي' : ''}</div></span>
          <span class="tx-a num">${fmt(bals.get(a.id) || 0)}</span></button>`).join('')}</div>
      </div>
      <div class="actions"><button class="btn" id="cashCount">عدّ الكاش اللي معاك</button><button class="btn" id="fixTr">صلّح التحويلات بين حساباتك</button></div>
      <div class="actions"><button class="btn primary" id="addAcc">+ حساب جديد</button><button class="btn" id="doTransfer">⇄ تحويل بين حساباتك</button></div>
      <p class="hint">الرصيد = الرصيد الافتتاحي + الدخل − المصاريف ± التحويلات. عدّل الرصيد الافتتاحي لو عايز الرقم يطابق اللي معاك فعلاً.</p>`;
    $$('[data-edit-acc]', el).forEach(b => b.addEventListener('click', () => openAccDetails(b.dataset.editAcc)));
    $('#addAcc', el).addEventListener('click', () => openAccSheet(null));
    $('#doTransfer', el).addEventListener('click', () => openTxSheet({ type: 'transfer' }));
    $('#cashCount', el).addEventListener('click', cashCountSheet);
    $('#fixTr', el).addEventListener('click', fixTransfersSheet);
  }
  // تفاصيل الحساب: صرفت منه على إيه في الشهر، وآخر عملياته
  function openAccDetails(accId, ym) {
    const a = accById(accId); if (!a) return;
    ym = ym || { y: cur.y, m: cur.m };
    const key = monthKey(ym.y, ym.m);
    const mine = t => t.accountId === a.id || t.toAccountId === a.id;
    const all = S.txns.filter(mine).sort(sortTx);
    const month = all.filter(t => t.date.slice(0, 7) === key);
    const spent = month.filter(t => myExp(t) && t.accountId === a.id);
    const spentSum = spent.reduce((x, t) => x + t.amount, 0);
    const inSum = month.filter(t => myInc(t) && t.accountId === a.id).reduce((x, t) => x + t.amount, 0);
    const outTr = month.filter(t => t.type === 'transfer' && t.accountId === a.id).reduce((x, t) => x + t.amount, 0);
    const inTr = month.filter(t => t.type === 'transfer' && t.toAccountId === a.id).reduce((x, t) => x + t.amount, 0);
    const byCat = {};
    spent.forEach(t => { byCat[t.categoryId] = byCat[t.categoryId] || { v: 0, n: 0 }; byCat[t.categoryId].v += t.amount; byCat[t.categoryId].n++; });
    const used = Object.entries(byCat).map(([id, x]) => ({ c: catById(id) || { id, name: 'محذوف', icon: '•', color: '#7A8BA8' }, id, ...x })).sort((p, q) => q.v - p.v);
    const unused = S.categories.filter(c => c.kind === 'expense' && !byCat[c.id]);
    const lastOut = all.find(t => t.type === 'expense' && t.accountId === a.id);
    const max = used.length ? used[0].v : 1;
    const prev = ym.m === 0 ? { y: ym.y - 1, m: 11 } : { y: ym.y, m: ym.m - 1 };
    const next = ym.m === 11 ? { y: ym.y + 1, m: 0 } : { y: ym.y, m: ym.m + 1 };
    openSheet(`<div class="acc-head"><h3>${esc(a.name)}</h3><div class="num acc-bal">${fmt(balance(a.id))} <small>${esc(S.settings.currency)}</small></div></div>
      <div class="month mini-month"><button id="adNext" aria-label="الشهر اللي بعده"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M9 6l6 6-6 6"/></svg></button><span>${MONTHS[ym.m]} ${ym.y}</span><button id="adPrev" aria-label="الشهر اللي قبله"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg></button></div>
      <div class="acc-stats">
        <div><div class="k">صرفت منه</div><div class="v num">${fmt(spentSum)}</div></div>
        <div><div class="k">دخل عليه</div><div class="v num">${fmt(inSum)}</div></div>
        <div><div class="k">حوّلت منه</div><div class="v num">${fmt(outTr)}</div></div>
        <div><div class="k">حوّلت عليه</div><div class="v num">${fmt(inTr)}</div></div>
      </div>
      <div class="sec-title">صرفت منه على إيه؟</div>
      ${used.length ? used.map(x => `<button class="cat-bar" data-adcat="${esc(x.id)}">
          <span class="cb-top"><span>${esc(x.c.icon)} ${esc(x.c.name)} <span class="cb-n">· ${x.n} ${x.n === 1 ? 'عملية' : 'عمليات'}</span></span><b class="num">${fmt(x.v)}</b></span>
          <span class="cb-track"><i style="width:${(x.v / max * 100).toFixed(1)}%;background:${x.c.color}"></i></span></button>`).join('')
        : `<p class="hint">مصرفتش حاجة من الحساب ده في ${MONTHS[ym.m]}.${lastOut ? ` آخر صرف منه: ${esc(dayLabel(lastOut.date))} (${fmt(lastOut.amount)} على ${esc((catById(lastOut.categoryId) || {}).name || '')}).` : ''}</p>`}
      ${used.length && unused.length ? `<p class="hint">مصرفتش منه على: ${unused.map(c => esc(c.icon + ' ' + c.name)).join('، ')}</p>` : ''}
      <div class="sec-title">آخر عملياته</div>
      ${all.length ? `<div class="list">${all.slice(0, 6).map(t => txRow(t)).join('')}</div>` : '<p class="hint">مفيش عمليات على الحساب ده لسه.</p>'}
      <div class="actions" style="margin-top:12px"><button class="btn" id="adEdit">تعديل الحساب</button><button class="btn primary" id="adAll">كل عملياته</button></div>`, sh => {
      $('#adPrev', sh).onclick = () => openAccDetails(a.id, prev);
      $('#adNext', sh).onclick = () => openAccDetails(a.id, next);
      $('#adEdit', sh).onclick = () => openAccSheet(a);
      $('#adAll', sh).onclick = () => { closeSheet(); cur = { y: ym.y, m: ym.m }; txFilter = { type: 'all', acc: a.id, cat: '', q: '' }; go('tx'); };
      $$('[data-adcat]', sh).forEach(b => b.onclick = () => { closeSheet(); cur = { y: ym.y, m: ym.m }; txFilter = { type: 'expense', acc: a.id, cat: b.dataset.adcat, q: '' }; go('tx'); });
      $$('[data-tx]', sh).forEach(b => b.onclick = () => openTxSheet(S.txns.find(t => t.id === b.dataset.tx)));
    });
  }

  function accIcon(type) {
    const p = { cash: '<path d="M3 7h18v10H3z"/><circle cx="12" cy="12" r="2.5"/>', wallet: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>', instapay: '<path d="M3 10l9-6 9 6M5 10v8M19 10v8M9.5 10v8M14.5 10v8M3 20h18"/>', bank: '<path d="M3 10l9-6 9 6M5 10v8M19 10v8M3 20h18"/>', other: '<circle cx="12" cy="12" r="8"/>' }[type] || '<circle cx="12" cy="12" r="8"/>';
    return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  }

  /* ---------- الإعدادات ---------- */
  function renderSet() {
    const el = $('#v-set');
    el.innerHTML = `
      <div class="card"><div class="card-head"><h2>الشكل</h2></div>
        <div class="seg" id="themeSeg">${[['system', 'زي الموبايل'], ['light', 'فاتح'], ['dark', 'دارك']].map(([k, n]) => `<button data-theme-opt="${k}" aria-pressed="${S.settings.theme === k}">${n}</button>`).join('')}</div>
      </div>
      <div class="card"><div class="card-head"><h2>الإعدادات العامة</h2></div>
        <div class="field"><label for="setBudget">الميزانية الشهرية (${esc(S.settings.currency)})</label><input class="input num" id="setBudget" inputmode="decimal" value="${S.budget.monthly || ''}" placeholder="مثلاً 8000"></div>
        <div class="field"><label for="setDefAcc">الحساب الافتراضي لما متقولش الحساب</label><select class="input" id="setDefAcc">${S.accounts.map(a => `<option value="${esc(a.id)}" ${a.id === S.settings.defaultAccount ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="setCur">العملة</label><input class="input" id="setCur" value="${esc(S.settings.currency)}"></div>
        <div class="set-row"><div><div class="t">حفظ مباشر بعد الصوت</div><div class="d">لو مقفولة، هيوريك العملية تراجعها الأول</div></div><button class="btn small" id="setAuto">${S.settings.autoSave ? 'شغّال' : 'مقفول'}</button></div>
      </div>
      <div class="card"><div class="card-head"><h2>التصنيفات</h2><button class="link" id="addCat">+ تصنيف</button></div>
        <div class="list">${S.categories.map(c => `<button class="tx" data-edit-cat="${esc(c.id)}"><span class="tx-ic" style="background:color-mix(in srgb, ${c.color} 16%, var(--surface))">${esc(c.icon)}</span><span class="tx-main"><div class="tx-t">${esc(c.name)}</div><div class="tx-s">${c.kind === 'income' ? 'دخل' : 'مصروف'} · ${(c.keywords || []).length} كلمة بيتعرف بيها</div></span><span></span></button>`).join('')}</div>
      </div>
      ${smsCard()}
      ${notifyCard()}
      <div class="card"><div class="card-head"><h2>البيانات</h2></div>
        <div class="actions" style="flex-wrap:wrap"><button class="btn" id="expCsv">تصدير Excel (CSV)</button><button class="btn" id="expJson">نسخة احتياطية (JSON)</button></div>
        <div class="actions" style="flex-wrap:wrap"><button class="btn" id="impJson">استرجاع نسخة احتياطية</button><button class="btn danger" id="wipe">مسح كل البيانات</button></div>
        ${isNative ? `<div class="set-row"><div><div class="t">نسخة تلقائية كل أسبوع</div><div class="d">${S.settings.backup.failed ? '⚠️ آخر محاولة فشلت' : S.settings.backup.last ? `آخر نسخة: ${esc(dayLabel(iso(new Date(S.settings.backup.last))))} في Documents/Masroofy` : 'في مجلد Documents/Masroofy على الموبايل'}</div></div><button class="btn small ${S.settings.backup.auto ? 'primary' : ''}" id="bkAuto">${S.settings.backup.auto ? 'شغّالة' : 'مقفولة'}</button></div>` : ''}
        <p class="hint">البيانات متخزنة على موبايلك بس. لو الموبايل ضاع، النسخة التلقائية بتضيع معاه، فابعت نسخة لنفسك على الواتساب أو الدرايف كل فترة.</p>
      </div>
      <div class="card"><div class="card-head"><h2>إزاي تتكلم معاه</h2></div>
        <p class="hint">قول المبلغ والحاجة، والحساب لو مش الافتراضي:<br>
        <code>دفعت 120 أكل</code> · <code>اوبر 85 انستاباي</code> · <code>اشتريت هدوم بألف ونص من فودافون كاش</code><br>
        أكتر من حاجة مرة واحدة: <code>قهوة 60 و بنزين 400</code><br>
        دخل: <code>قبضت المرتب 15000 على انستاباي</code> · تحويل: <code>سحبت 2000 من انستاباي</code><br>
        تاريخ: <code>امبارح دفعت 30 ميكروباص</code><br>
        لو غيرت تصنيف حاجة سجلتها بالصوت، التطبيق بيتعلم ويحطها صح المرة الجاية.</p>
      </div>
      <p class="hint" style="text-align:center">مصروفي 1.0</p>`;
    $$('[data-theme-opt]', el).forEach(b => b.addEventListener('click', () => { S.settings.theme = b.dataset.themeOpt; save(); applyTheme(); renderSet(); }));
    $('#setBudget', el).addEventListener('change', e => { S.budget.monthly = Math.max(0, numIn(e.target.value)); save(); toast('اتحفظت الميزانية'); });
    $('#setDefAcc', el).addEventListener('change', e => { S.settings.defaultAccount = e.target.value; save(); });
    $('#setCur', el).addEventListener('change', e => { S.settings.currency = e.target.value.trim() || 'ج.م'; save(); });
    $('#setAuto', el).addEventListener('click', () => { S.settings.autoSave = !S.settings.autoSave; save(); renderSet(); });
    $$('[data-edit-cat]', el).forEach(b => b.addEventListener('click', () => openCatSheet(catById(b.dataset.editCat))));
    $('#addCat', el).addEventListener('click', () => openCatSheet(null));
    bindSmsCard(el);
    bindNotifyCard(el);
    const ba = $('#bkAuto', el); if (ba) ba.addEventListener('click', () => toggleAutoBackup(!S.settings.backup.auto));
    $('#expCsv', el).addEventListener('click', exportCsv);
    $('#expJson', el).addEventListener('click', exportJson);
    $('#impJson', el).addEventListener('click', () => $('#importFile').click());
    $('#wipe', el).addEventListener('click', async () => {
      if (await confirmSheet('تمسح كل البيانات؟', 'كل العمليات والحسابات هتتمسح ومش هترجع. اعمل نسخة احتياطية الأول لو محتاجها.', 'امسح كله')) { S = fresh(); save(); applyTheme(); scheduleReminders(); toast('اتمسح كل حاجة'); go('home'); }
    });
  }

  /* ---------- الشيتات ---------- */
  function openSheet(html, onMount) {
    const host = $('#sheetHost');
    host.innerHTML = `<div class="scrim" id="scrim"><div class="sheet" role="dialog" aria-modal="true"><div class="grip"></div>${html}</div></div>`;
    const scrim = $('#scrim');
    scrim.addEventListener('click', e => { if (e.target === scrim) closeSheet(); });
    document.body.style.overflow = 'hidden';
    onMount && onMount($('.sheet', host));
  }
  function closeSheet() { $('#sheetHost').innerHTML = ''; document.body.style.overflow = ''; }
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

  function confirmSheet(title, body, okText) {
    return new Promise(res => {
      openSheet(`<h3>${esc(title)}</h3><p class="hint" style="font-size:14px">${esc(body)}</p><div class="actions"><button class="btn" id="cNo">إلغاء</button><button class="btn danger" id="cYes">${esc(okText)}</button></div>`, sh => {
        $('#cNo', sh).onclick = () => { closeSheet(); res(false); };
        $('#cYes', sh).onclick = () => { closeSheet(); res(true); };
      });
    });
  }

  function openTxSheet(tx, opts = {}) {
    const isNew = !tx || !tx.id;
    const d = Object.assign({ type: 'expense', amount: '', categoryId: null, accountId: S.settings.defaultAccount, toAccountId: null, date: today(), note: '' }, tx || {});
    if (d.type === 'transfer' && !d.toAccountId) d.toAccountId = (S.accounts.find(a => a.id !== d.accountId) || {}).id;
    const draw = sh => {
      const cats = S.categories.filter(c => c.kind === d.type);
      if (d.type !== 'transfer' && !cats.some(c => c.id === d.categoryId)) d.categoryId = (cats.find(c => c.fallback) || cats[0] || {}).id;
      sh.innerHTML = `<div class="grip"></div><h3>${isNew ? 'عملية جديدة' : 'تعديل العملية'}</h3>
        <div class="field"><div class="seg">${[['expense', 'مصروف'], ['income', 'دخل'], ['transfer', 'تحويل']].map(([k, n]) => `<button data-type="${k}" aria-pressed="${d.type === k}">${n}</button>`).join('')}</div></div>
        <div class="field"><label for="fAmount">المبلغ (${esc(S.settings.currency)})</label><input class="input amount-input" id="fAmount" inputmode="decimal" placeholder="0" value="${d.amount === '' || d.amount == null ? '' : d.amount}"></div>
        ${d.type === 'transfer' ? `<div class="row2">
            <div class="field"><label for="fAcc">من</label><select class="input" id="fAcc">${accOptions(d.accountId)}</select></div>
            <div class="field"><label for="fTo">إلى</label><select class="input" id="fTo">${accOptions(d.toAccountId)}</select></div></div>`
          : `<div class="field"><span class="lbl">التصنيف</span><div class="cat-grid">${cats.map(c => `<button class="cat-btn" data-cat="${esc(c.id)}" aria-pressed="${d.categoryId === c.id}"><span>${esc(c.icon)}</span><span>${esc(c.name)}</span></button>`).join('')}</div></div>
            <div class="field"><label for="fAcc">${d.type === 'income' ? 'دخل على' : 'دفعت من'}</label><select class="input" id="fAcc">${accOptions(d.accountId)}</select></div>
            ${CLIENT_CATS.includes(d.categoryId) || d.clientId ? clientField(d) : ''}`}
        <div class="row2">
          <div class="field"><label for="fDate">التاريخ</label><input class="input" type="date" id="fDate" value="${esc(d.date)}"></div>
          <div class="field"><label for="fNote">ملاحظة</label><input class="input" id="fNote" value="${esc(d.note)}" placeholder="مثلاً: غدا مع الشغل"></div>
        </div>
        ${d.sms ? `<div class="field"><span class="lbl">الرسالة اللي اتسجلت منها</span><div class="sms-box">${esc(d.sms)}</div></div>` : ''}
        ${!isNew && d.type !== 'transfer' && S.accounts.length > 1 ? `<div class="actions"><button class="btn small" id="fOwn">⇄ ده تحويل بين حساباتي</button></div>` : ''}
        ${!isNew && ((d.type === 'expense' && d.categoryId === 'transfer_out') || (d.type === 'income' && d.categoryId === 'transfer_in')) && !S.debts.some(x => x.txnId === d.id || (x.payments || []).some(p => p.txnId === d.id)) ? `<div class="actions"><button class="btn small" id="fDebt">${d.type === 'expense' ? 'دي سلفة اديتها؟' : 'دي سلفة خدتها؟'}</button></div>` : ''}
        <div class="actions">${isNew ? '' : '<button class="btn danger" id="fDel">حذف</button>'}<button class="btn primary" id="fSave">${isNew ? 'حفظ' : 'حفظ التعديل'}</button></div>`;
      const cl = $('#fClient', sh);
      if (cl) cl.onchange = () => { $('#fClientNew', sh).hidden = cl.value !== '__new'; if (cl.value === '__new') $('#fClientNew', sh).focus(); };
      const sync = () => { if ($('#fClient', sh)) { d.clientId = $('#fClient', sh).value; d.newClient = ($('#fClientNew', sh).value || '').trim(); } d.amount = $('#fAmount', sh).value; d.accountId = $('#fAcc', sh).value; d.date = $('#fDate', sh).value || today(); d.note = $('#fNote', sh).value; if ($('#fTo', sh)) d.toAccountId = $('#fTo', sh).value; };
      $$('[data-type]', sh).forEach(b => b.onclick = () => { sync(); d.type = b.dataset.type; if (d.type === 'transfer' && (!d.toAccountId || d.toAccountId === d.accountId)) d.toAccountId = (S.accounts.find(a => a.id !== d.accountId) || {}).id; draw(sh); });
      $$('[data-cat]', sh).forEach(b => b.onclick = () => { const was = CLIENT_CATS.includes(d.categoryId); d.categoryId = b.dataset.cat; if (was !== CLIENT_CATS.includes(d.categoryId)) { sync(); draw(sh); return; } $$('[data-cat]', sh).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
      $('#fSave', sh).onclick = () => {
        sync();
        const amt = parseFloat(MasroofyParser.wordsToNumbers(MasroofyParser.normalize(String(d.amount))).replace(/[^\d.]/g, ''));
        if (!(amt > 0)) { $('#fAmount', sh).focus(); toast('اكتب المبلغ الأول'); return; }
        if (d.type === 'transfer' && d.accountId === d.toAccountId) { toast('اختار حسابين مختلفين'); return; }
        if (d.clientId === '__new') { if (!d.newClient) { toast('اكتب اسم العميل'); return; } d.clientId = addClient(d.newClient).id; }
        if (d.type === 'income' && d.categoryId === 'client_in' && !d.clientId) { toast('اختار العميل اللي بعت الفلوس'); return; }
        const rec = { id: d.id || uid(), type: d.type, amount: amt, categoryId: d.type === 'transfer' ? null : d.categoryId, accountId: d.accountId, toAccountId: d.type === 'transfer' ? d.toAccountId : null, date: d.date, note: d.note.trim(), createdAt: d.createdAt || new Date().toISOString(), source: d.source || 'manual', text: d.text };
        ['sms', 'merchant', 'time', 'smsFrom', 'smsCard', 'got'].forEach(k => { if (d[k] != null) rec[k] = d[k]; });
        rec.clientId = d.type !== 'transfer' && d.clientId ? d.clientId : undefined;
        rec.adsMine = d.type === 'expense' && d.categoryId === 'ads' && !rec.clientId ? true : undefined;
        if (!isNew) {
          const old = S.txns.find(t => t.id === rec.id);
          if (old && old.categoryId !== rec.categoryId && rec.categoryId) {
            if (old.source === 'sms' && old.merchant) upsertRule(old.merchant, rec.categoryId);
            else if (old.source === 'voice' || old.source === 'sms') learn(Object.assign({}, rec, { note: old.merchant || rec.note }));
          }
          const accChanged = old && old.source === 'sms' && old.accountId !== rec.accountId;
          const snapshot = old ? { smsFrom: old.smsFrom, smsCard: old.smsCard } : null;
          Object.assign(old, rec);
          save(); closeSheet(); render();
          if (!(accChanged && offerRemember(snapshot, rec.accountId))) toast('اتعدلت ✓');
          opts.onSaved && opts.onSaved(rec);
          return;
        } else S.txns.push(rec);
        save(); closeSheet(); render(); toast((isNew ? 'اتسجلت ✓' : 'اتعدلت ✓') + (isNew ? limitNotice([rec]) : ''));
        opts.onSaved && opts.onSaved(rec);
      };
      const own = $('#fOwn', sh); if (own) own.onclick = () => convertToTransferSheet(S.txns.find(t => t.id === d.id));
      const asDebt = $('#fDebt', sh);
      if (asDebt) asDebt.onclick = () => debtSheet(null, { dir: d.type === 'expense' ? 'lent' : 'borrowed', person: String(d.merchant || d.note || '').replace(/^تحويل (لـ|من) /, ''), amount: d.amount, date: d.date, txnId: d.id });
      const del = $('#fDel', sh);
      if (del) del.onclick = () => { const i = S.txns.findIndex(t => t.id === d.id); const [removed] = S.txns.splice(i, 1); save(); closeSheet(); render(); toast('اتحذفت', 'تراجع', () => { S.txns.push(removed); save(); render(); }); };
    };
    openSheet('', sh => { draw(sh); if (isNew && !d.amount) setTimeout(() => { const a = $('#fAmount', sh); a && a.focus(); }, 250); });
  }
  const accOptions = sel => S.accounts.map(a => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');

  // لما المستخدم يصحح تصنيف عملية صوتيه، نحفظ الكلمه عشان المره الجايه
  function learn(rec) {
    const words = MasroofyParser.normalize(rec.note || '').split(' ').filter(w => w.length > 1).slice(0, 3);
    const phrase = words.join(' ');
    if (!phrase) return;
    S.categories.forEach(c => { if (c.keywords) c.keywords = c.keywords.filter(k => MasroofyParser.normalize(k) !== phrase); });
    const c = catById(rec.categoryId); if (c) { c.keywords = c.keywords || []; c.keywords.push(phrase); }
  }

  function openAccSheet(acc) {
    const isNew = !acc;
    const a = Object.assign({ name: '', type: 'wallet', initial: 0, keywords: [] }, acc || {});
    openSheet(`<h3>${isNew ? 'حساب جديد' : 'تعديل الحساب'}</h3>
      <div class="field"><label for="aName">اسم الحساب</label><input class="input" id="aName" value="${esc(a.name)}" placeholder="مثلاً: فودافون كاش، بنك مصر، الحصالة"></div>
      <div class="field"><label for="aType">النوع</label><select class="input" id="aType">${Object.entries(ACC_TYPES).map(([k, n]) => `<option value="${k}" ${a.type === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="field"><label for="aInit">الرصيد الافتتاحي (اللي كان فيه قبل ما تبدأ تسجل)</label><input class="input num" id="aInit" inputmode="decimal" value="${a.initial || ''}" placeholder="0"></div>
      ${!isNew ? `<div class="field"><label for="aBal">أو اكتب الرصيد الحالي الفعلي وهو يظبط الافتتاحي</label><input class="input num" id="aBal" inputmode="decimal" placeholder="${fmt(balance(a.id))}"></div>` : ''}
      ${!isNew && (a.smsSenders || []).length ? `<div class="field"><span class="lbl">بيتسجل تلقائي من رسايل</span><div style="display:flex;gap:6px;flex-wrap:wrap">${a.smsSenders.map(sd => `<button class="chip" data-unlink="${esc(sd)}">${esc(senderLabel(sd))} ✕</button>`).join('')}</div><div class="hint">دوس على أي واحدة عشان تفصلها عن الحساب ده.</div></div>` : ''}
      ${!isNew && a.smsBalance != null ? `<div class="field"><span class="lbl">آخر رصيد في رسالة البنك (${esc(dayLabel(iso(new Date(a.smsBalanceAt))))})</span><div style="display:flex;gap:10px;align-items:center;justify-content:space-between"><b class="num" style="font-size:18px">${fmt(a.smsBalance)}</b>${Math.abs(a.smsBalance - balanceAt(a.id, a.smsBalanceAt)) > 0.5 ? '<button class="btn small" id="aSync">ظبط رصيدي عليه</button>' : '<span class="pill">مطابق ✓</span>'}</div></div>` : ''}
      <div class="field"><label for="aCards">آخر 4 أرقام من الكروت أو الحساب (لو أكتر من واحد افصل بفاصلة)</label><input class="input num" id="aCards" inputmode="numeric" value="${esc((a.cards || []).join('، '))}" placeholder="مثلاً 4678"><div class="hint">أي رسالة فيها الرقم ده هتتسجل على الحساب ده، حتى لو سحبت من ماكينة بنك تاني.</div></div>
      <div class="field"><label for="aOwn">أرقامك أو عناوينك على الحساب ده</label><input class="input" id="aOwn" value="${esc((a.ownIds || []).join('، '))}" placeholder="مثلاً: 01012345678، mina@instapay"><div class="hint">أي تحويل للرقم ده أو منه هيتسجل «تحويل بين حساباتك» مش مصروف ولا دخل.</div></div>
      <div class="field"><label for="aKw">كلمات بتقولها عن الحساب ده (افصل بفاصلة)</label><input class="input" id="aKw" value="${esc((a.keywords || []).join('، '))}" placeholder="مثلاً: بنك مصر، الفيزا"></div>
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="aDel">حذف</button>'}<button class="btn primary" id="aSave">حفظ</button></div>`, sh => {
      $$('[data-unlink]', sh).forEach(b => b.onclick = () => { acc.smsSenders = acc.smsSenders.filter(x => x !== b.dataset.unlink); b.remove(); save(); toast('اتفصلت. الرسايل الجاية منها هتروح لحساب لوحدها'); });
      const sync = $('#aSync', sh);
      if (sync) sync.onclick = () => { acc.initial += acc.smsBalance - balanceAt(acc.id, acc.smsBalanceAt); acc.calibrated = true; save(); closeSheet(); render(); toast('الرصيد بقى زي البنك ✓'); };
      $('#aSave', sh).onclick = () => {
        const name = $('#aName', sh).value.trim(); if (!name) { toast('اكتب اسم الحساب'); return; }
        const rec = isNew ? { id: uid() } : acc;
        rec.name = name; rec.type = $('#aType', sh).value;
        const newInit = parseNum($('#aInit', sh).value);
        if (!isNew && Math.abs(newInit - (+rec.initial || 0)) > 0.001) rec.calibrated = false;
        rec.initial = newInit;
        rec.keywords = $('#aKw', sh).value.split(/[،,]/).map(s => s.trim()).filter(Boolean);
        rec.ownIds = $('#aOwn', sh).value.split(/[،,\n]/).map(s => s.trim()).filter(Boolean);
        const cards = [...new Set((N($('#aCards', sh).value).match(/\d+/g) || []).map(x => x.slice(-4)).filter(x => x.length === 4))];
        if (isNew) S.accounts.push(rec);
        let movedCards = 0;
        (rec.cards || []).filter(c => !cards.includes(c)).forEach(c => { rec.cards = rec.cards.filter(x => x !== c); rec.manualCards = (rec.manualCards || []).filter(x => x !== c); });
        cards.forEach(c => { movedCards += linkCard(c, rec.id); });
        if (movedCards) setTimeout(() => toast(`اتنقل ${movedCards} عملية للحساب ده حسب رقم الكارت`), 2300);
        const bal = $('#aBal', sh) && $('#aBal', sh).value.trim();
        if (/\d/.test(N(bal))) { const target = parseNum(bal); rec.initial += target - balance(rec.id); }
        save(); closeSheet(); render(); toast('اتحفظ الحساب');
      };
      const del = $('#aDel', sh);
      if (del) del.onclick = async () => {
        if (S.accounts.length <= 1) { toast('لازم يفضل حساب واحد على الأقل'); return; }
        const n = S.txns.filter(t => t.accountId === acc.id || t.toAccountId === acc.id).length;
        const finish = msg => {
          S.accounts = S.accounts.filter(x => x.id !== acc.id);
          if (S.settings.defaultAccount === acc.id) S.settings.defaultAccount = S.accounts[0].id;
          save(); closeSheet(); render(); toast(msg);
        };
        if (!n) { if (await confirmSheet(`تحذف «${acc.name}»؟`, 'الحساب فاضي ومفيش عليه عمليات.', 'احذف')) finish('اتحذف الحساب'); return; }
        const others = S.accounts.filter(x => x.id !== acc.id);
        openSheet(`<h3>تحذف «${esc(acc.name)}»؟</h3>
          <p class="hint" style="font-size:14px">عليه <b class="num">${n}</b> عملية. لو الحساب ده اتعمل غلط، انقل عملياته لحسابك الصح.</p>
          <div class="field"><label for="mvTo">انقل العمليات لـ</label><select class="input" id="mvTo">${others.map(x => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select></div>
          <div style="display:grid;gap:8px"><button class="btn primary" id="mvGo">انقل العمليات واحذف الحساب</button><button class="btn danger" id="mvDel">احذفه بعملياته</button><button class="btn" id="mvNo">إلغاء</button></div>`, sh2 => {
          $('#mvNo', sh2).onclick = closeSheet;
          $('#mvDel', sh2).onclick = () => { S.txns = S.txns.filter(t => t.accountId !== acc.id && t.toAccountId !== acc.id); finish('اتحذف الحساب بعملياته'); };
          $('#mvGo', sh2).onclick = () => {
            const to = $('#mvTo', sh2).value; const target = accById(to);
            S.txns.forEach(t => { if (t.accountId === acc.id) t.accountId = to; if (t.toAccountId === acc.id) t.toAccountId = to; });
            S.txns = S.txns.filter(t => !(t.type === 'transfer' && t.accountId === t.toAccountId));
            target.smsSenders = [...new Set((target.smsSenders || []).concat(acc.smsSenders || []))];
            target.cards = [...new Set((target.cards || []).concat(acc.cards || []))];
            finish(`اتنقلت العمليات لـ «${esc(target.name)}» واتحذف الحساب`);
          };
        });
      };
    });
  }

  function openCatSheet(cat) {
    const isNew = !cat;
    const c = Object.assign({ name: '', icon: '🏷️', kind: 'expense', color: '#0866FF', keywords: [] }, cat || {});
    const colors = ['#0866FF', '#00A3A3', '#E8A317', '#E0457B', '#2BA84A', '#7B61FF', '#F26B38', '#37B4F0', '#C2410C', '#7A8BA8'];
    openSheet(`<h3>${isNew ? 'تصنيف جديد' : 'تعديل التصنيف'}</h3>
      <div class="row2"><div class="field"><label for="cName">الاسم</label><input class="input" id="cName" value="${esc(c.name)}" placeholder="مثلاً: القطة"></div>
      <div class="field"><label for="cIcon">أيقونة (إيموجي)</label><input class="input" id="cIcon" value="${esc(c.icon)}" maxlength="4" style="text-align:center"></div></div>
      <div class="field"><label for="cKind">النوع</label><select class="input" id="cKind"><option value="expense" ${c.kind === 'expense' ? 'selected' : ''}>مصروف</option><option value="income" ${c.kind === 'income' ? 'selected' : ''}>دخل</option></select></div>
      <div class="field"><span class="lbl">اللون</span><div style="display:flex;gap:8px;flex-wrap:wrap" id="cColors">${colors.map(x => `<button data-color="${x}" aria-label="لون" style="width:30px;height:30px;border-radius:50%;background:${x};border:3px solid ${x === c.color ? 'var(--fg)' : 'transparent'}"></button>`).join('')}</div></div>
      <div class="field"><label for="cKw">الكلمات اللي لما تقولها تتحط هنا (افصل بفاصلة)</label><textarea class="input" id="cKw" rows="3">${esc((c.keywords || []).join('، '))}</textarea></div>
      <div class="actions">${isNew || c.fallback ? '' : '<button class="btn danger" id="cDel">حذف</button>'}<button class="btn primary" id="cSave">حفظ</button></div>`, sh => {
      $$('[data-color]', sh).forEach(b => b.onclick = () => { c.color = b.dataset.color; $$('[data-color]', sh).forEach(x => x.style.borderColor = x === b ? 'var(--fg)' : 'transparent'); });
      $('#cSave', sh).onclick = () => {
        const name = $('#cName', sh).value.trim(); if (!name) { toast('اكتب اسم التصنيف'); return; }
        const rec = isNew ? { id: uid() } : cat;
        Object.assign(rec, { name, icon: $('#cIcon', sh).value.trim() || '🏷️', kind: $('#cKind', sh).value, color: c.color, keywords: $('#cKw', sh).value.split(/[،,\n]/).map(s => s.trim()).filter(Boolean) });
        if (isNew) S.categories.push(rec);
        save(); closeSheet(); render(); toast('اتحفظ التصنيف');
      };
      const del = $('#cDel', sh);
      if (del) del.onclick = async () => {
        const fb = S.categories.find(x => x.kind === cat.kind && x.fallback && x.id !== cat.id);
        const n = S.txns.filter(t => t.categoryId === cat.id).length;
        if (await confirmSheet(`تحذف «${cat.name}»؟`, n ? `الـ ${n} عملية اللي فيه هيتنقلوا لـ «${fb ? fb.name : 'تاني'}».` : 'مفيش عمليات في التصنيف ده.', 'احذف')) {
          S.txns.forEach(t => { if (t.categoryId === cat.id) t.categoryId = fb ? fb.id : null; });
          S.categories = S.categories.filter(x => x.id !== cat.id);
          save(); render(); toast('اتحذف التصنيف');
        }
      };
    });
  }

  /* ---------- التوست ---------- */
  let toastTimer;
  function toast(msg, actionText, action, secondText, second) {
    clearTimeout(toastTimer);
    const host = $('#toastHost');
    host.innerHTML = `<div class="toast" role="status"><div class="toast-inner"><div class="msg">${msg}</div>${actionText ? `<button id="tA">${esc(actionText)}</button>` : ''}${secondText ? `<button id="tB">${esc(secondText)}</button>` : ''}</div></div>`;
    if (actionText) $('#tA').onclick = () => { host.innerHTML = ''; action(); };
    if (secondText) $('#tB').onclick = () => { host.innerHTML = ''; second(); };
    toastTimer = setTimeout(() => { host.innerHTML = ''; }, actionText ? 6000 : 2200);
  }

  /* ---------- الإدخال الذكي ---------- */
  function parseCtx() { return { accounts: S.accounts, categories: S.categories, defaultAccountId: S.settings.defaultAccount, today: new Date() }; }

  const draftToTxn = d => ({ id: uid(), clientId: d.clientId, adsMine: d.adsMine, type: d.type, amount: d.amount, categoryId: d.categoryId, accountId: d.accountId, toAccountId: d.toAccountId, date: d.date, note: d.note, createdAt: new Date().toISOString(), source: 'voice', text: d.text });

  function handleText(text) {
    text = (text || '').trim(); if (!text) return;
    if (voiceDebt(text)) return;
    if (window.MasroofySms && MasroofySms.looksLikeSms(text)) {
      const msg = { address: '', body: text, date: Date.now() };
      const check = analyzeSms(msg, { dry: true, pasted: true });
      if (check.skip) { toast('مش هتتسجل: ' + esc(check.skip), 'إعدادات', () => smsControlSheet()); return; }
      const added = ingestSms([msg], { pasted: true });
      $('#smartInput').value = '';
      if (added.length) announceSms(added); else toast('الرسالة دي اتسجلت قبل كده');
      return;
    }
    const drafts = MasroofyParser.parse(text, parseCtx());
    if (!drafts.length) return;
    const complete = drafts.filter(d => d.amount > 0);
    if (!complete.length) { openTxSheet(Object.assign({}, drafts[0], { amount: '', source: 'voice' })); toast('مسمعتش المبلغ، كمّله هنا'); return; }
    complete.forEach(d => {
      const t = N(d.text || '');
      if (CLIENT_CATS.includes(d.categoryId) || /عميل/.test(t)) { const c = clientIn(d.text || text); if (c) d.clientId = c.id; }
      if (d.categoryId === 'ads' && !d.clientId && /(^|\s)(ليا|ليه انا|بتاعي|بتاعتي|لنفسي|لصفحتي)(\s|$)/.test(t)) d.adsMine = true;
    });
    if (!S.settings.autoSave) { reviewDrafts(complete, text); return; }
    const recs = complete.map(draftToTxn);
    S.txns.push(...recs); save(); render();
    $('#smartInput').value = '';
    const r = recs[0]; const c = catById(r.categoryId); const a = accById(r.accountId);
    const msg = recs.length > 1 ? `اتسجلوا ${recs.length} عمليات · ${fmt(recs.reduce((s, x) => s + x.amount, 0))} ${esc(S.settings.currency)}`
      : r.type === 'transfer' ? `تحويل ${fmt(r.amount)} من ${esc(a.name)} لـ ${esc(accById(r.toAccountId).name)} ✓`
      : `${esc(c ? c.icon + ' ' + c.name : '')} · <b class="num">${fmt(r.amount)}</b> · ${esc(a ? a.name : '')}${CLIENT_CATS.includes(r.categoryId) ? ' · ' + (r.clientId ? 'فلوس ' + esc(clientName(r.clientId)) : 'فلوسي') : ''} ✓`;
    toast(msg + limitNotice(recs), 'تراجع', () => { S.txns = S.txns.filter(t => !recs.includes(t)); save(); render(); toast('اتلغت'); },
      recs.length > 1 ? 'راجع' : 'عدّل', () => recs.length > 1 ? reviewDrafts(recs, text, true) : openTxSheet(recs[0]));
    if (complete.length < drafts.length) setTimeout(() => toast('في جزء مفهمتش مبلغه، ضيفه يدوي'), 6200);
  }

  function reviewDrafts(items, text, saved) {
    const html = `<h3>${saved ? 'العمليات اللي اتسجلت' : 'راجع قبل الحفظ'}</h3><p class="hint">«${esc(text)}»</p>
      ${items.map((d, i) => { const c = catById(d.categoryId); const a = accById(d.accountId); const to = accById(d.toAccountId);
        return `<button class="parsed-item" data-i="${i}"><span class="tx-ic">${d.type === 'transfer' ? '⇄' : esc(c ? c.icon : '•')}</span><span class="tx-main"><div class="tx-t">${esc(d.type === 'transfer' ? 'تحويل' : (c ? c.name : ''))}${d.note ? ' · ' + esc(d.note) : ''}</div><div class="tx-s">${esc(a ? a.name : '')}${to ? ' ← ' + esc(to.name) : ''} · ${dayLabel(d.date)}</div></span><span class="tx-a ${d.type} num">${fmt(d.amount)}</span></button>`; }).join('')}
      <p class="hint">دوس على أي عملية عشان تعدلها.</p>
      <div class="actions">${saved ? '<button class="btn primary" id="rOk">تمام</button>' : '<button class="btn" id="rNo">إلغاء</button><button class="btn primary" id="rOk">احفظ الكل</button>'}</div>`;
    openSheet(html, sh => {
      $$('[data-i]', sh).forEach(b => b.onclick = () => {
        const d = items[+b.dataset.i];
        if (saved) openTxSheet(d);
        else openTxSheet(Object.assign({}, d, { source: 'voice' }), { onSaved: rec => { items.splice(+b.dataset.i, 1); if (items.length) setTimeout(() => reviewDrafts(items, text), 50); } });
      });
      $('#rOk', sh).onclick = () => {
        if (!saved) { S.txns.push(...items.map(draftToTxn)); save(); render(); toast('اتسجل ✓'); $('#smartInput').value = ''; }
        closeSheet();
      };
      const no = $('#rNo', sh); if (no) no.onclick = closeSheet;
    });
  }

  $('#smartForm').addEventListener('submit', e => { e.preventDefault(); handleText($('#smartInput').value); $('#smartInput').blur(); });
  $('#addBtn').addEventListener('click', () => openTxSheet(null));

  /* ---------- الصوت ---------- */
  const micBtn = $('#micBtn');
  let rec = null;
  micBtn.addEventListener('click', async () => {
    if (rec) { try { rec.stop(); } catch (e) { /* ignore */ } return; }
    const SR = plugin('SpeechRecognition');
    if (SR) return nativeListen(SR);
    const WebSR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!WebSR) return noVoice();
    webListen(WebSR);
  });

  async function nativeListen(SR) {
    try {
      const av = await SR.available();
      if (!av.available) { toast('التعرف على الصوت مش متاح. نزّل تطبيق Google من المتجر وجرب تاني.'); return; }
      const perm = await SR.requestPermissions();
      if (perm && perm.speechRecognition && perm.speechRecognition !== 'granted') { toast('محتاج إذن المايك عشان يسمعك'); return; }
      micBtn.classList.add('listening');
      const res = await SR.start({ language: S.settings.voiceLang, maxResults: 1, prompt: 'قول اللي دفعته…', partialResults: false, popup: true });
      micBtn.classList.remove('listening');
      const text = res && res.matches && res.matches[0];
      if (text) { $('#smartInput').value = text; handleText(text); }
    } catch (e) {
      micBtn.classList.remove('listening');
      toast('مسمعتش حاجة، جرب تاني');
    }
  }

  function webListen(WebSR) {
    rec = new WebSR();
    rec.lang = S.settings.voiceLang; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
    let finalText = '';
    openSheet(`<div class="listen-panel"><div class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></div><div class="live" id="live">سامعك… قول اللي دفعته</div><button class="btn" id="stopL">خلصت</button></div>`, sh => { $('#stopL', sh).onclick = () => { try { rec && rec.stop(); } catch (e) { /* ignore */ } }; });
    micBtn.classList.add('listening');
    rec.onresult = e => {
      let interim = ''; finalText = '';
      for (let i = 0; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript; }
      const live = $('#live'); if (live) live.textContent = finalText + interim;
    };
    rec.onerror = e => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { rec = null; closeSheet(); micBtn.classList.remove('listening'); noVoice(true); }
    };
    rec.onend = () => {
      micBtn.classList.remove('listening'); rec = null;
      const live = $('#live'); const text = (finalText || (live && live.textContent !== 'سامعك… قول اللي دفعته' ? live.textContent : '')).trim();
      closeSheet();
      if (text) { $('#smartInput').value = text; handleText(text); }
    };
    try { rec.start(); } catch (e) { rec = null; closeSheet(); micBtn.classList.remove('listening'); noVoice(); }
  }

  function noVoice(denied) {
    const inp = $('#smartInput'); inp.focus();
    toast(denied ? 'المايك مقفول للتطبيق ده. استخدم مايك الكيبورد 🎙 واتكلم في الخانة.' : 'اضغط على مايك الكيبورد 🎙 واتكلم، وبعدين دوس إرسال.');
  }

  /* ---------- التصدير والاستيراد ---------- */
  function exportCsv() {
    const typeName = { expense: 'مصروف', income: 'دخل', transfer: 'تحويل' };
    const rows = [['التاريخ', 'النوع', 'المبلغ', 'التصنيف', 'الحساب', 'إلى حساب', 'ملاحظة', 'فلوس مين', 'الطريقة']];
    S.txns.slice().sort((a, b) => a.date.localeCompare(b.date)).forEach(t => {
      const c = catById(t.categoryId), a = accById(t.accountId), to = accById(t.toAccountId);
      rows.push([t.date, typeName[t.type], t.amount, c ? c.name : '', a ? a.name : '', to ? to.name : '', t.note || '', t.clientId ? clientName(t.clientId) : '', t.source === 'voice' ? 'صوت' : t.source === 'sms' ? 'رسالة' : 'يدوي']);
    });
    const csv = '﻿' + rows.map(r => r.map(v => { v = String(v); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\r\n');
    shareFile(`masroofy-${today()}.csv`, csv, 'text/csv');
  }
  function exportJson() { shareFile(`masroofy-backup-${today()}.json`, JSON.stringify(S, null, 1), 'application/json'); }

  // كل أسبوع في مجلد Documents/Masroofy على الموبايل (بيفضل موجود حتى لو التطبيق اتمسح). من غير نص الرسايل.
  async function writeBackup() {
    const FS = plugin('Filesystem'); if (!FS) return false;
    const name = `masroofy-${today()}-${String(Date.now()).slice(-5)}.json`;
    const data = JSON.stringify(Object.assign({}, S, { txns: S.txns.map(t => { const c = Object.assign({}, t); delete c.sms; return c; }), smsPending: S.smsPending.map(t => { const c = Object.assign({}, t); delete c.sms; return c; }) }));
    try {
      await FS.writeFile({ path: 'Masroofy/' + name, data, directory: 'DOCUMENTS', encoding: 'utf8', recursive: true });
      Object.assign(S.settings.backup, { last: Date.now(), file: name, failed: false });
    } catch (e) { S.settings.backup.failed = true; }
    markDirty();
    return !S.settings.backup.failed;
  }
  function autoBackup() {
    const b = S.settings.backup;
    if (isNative && b.auto && S.txns.length && Date.now() - (b.last || 0) > 7 * 86400e3) writeBackup().then(() => { if (view === 'set' || S.settings.backup.failed) render(); });
  }
  async function toggleAutoBackup(on) {
    S.settings.backup.auto = on; S.settings.backup.asked = Date.now(); save();
    if (on) toast(await writeBackup() ? 'اتعملت أول نسخة في Documents/Masroofy ✓ وهتتعمل كل أسبوع' : 'مقدرتش أكتب الملف على الموبايل. استخدم «نسخة احتياطية» وابعتها لنفسك');
    render();
  }
  function backupNudge() {
    const b = S.settings.backup;
    if (!isNative || S.txns.length < 20) return '';
    if (b.auto && b.failed) return '<div class="card warn-card"><b>⚠️ النسخة الاحتياطية التلقائية مش بتتعمل</b><p class="hint">اعمل نسخة بنفسك من الإعدادات وابعتها لنفسك.</p></div>';
    if (b.auto || (b.asked && Date.now() - b.asked < 30 * 86400e3)) return '';
    return `<div class="card"><b>بياناتك على الموبايل ده بس</b><p class="hint">لو التطبيق اتمسح هتروح. أعمل نسخة احتياطية لوحدي كل أسبوع في مجلد Documents على الموبايل؟</p>
      <div class="actions"><button class="btn" id="bkLater">مش دلوقتي</button><button class="btn primary" id="bkOn">شغّلها</button></div></div>`;
  }

  async function shareFile(name, content, mime) {
    const FS = plugin('Filesystem'), SH = plugin('Share');
    if (FS && SH) {
      try {
        const r = await FS.writeFile({ path: name, data: content, directory: 'CACHE', encoding: 'utf8' });
        await SH.share({ title: name, files: [r.uri], dialogTitle: 'احفظ أو ابعت الملف' });
        return;
      } catch (e) { if (String(e && e.message).toLowerCase().includes('cancel')) return; }
    }
    try {
      const file = new File([content], name, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] }) && /iphone|ipad|android/i.test(navigator.userAgent)) { await navigator.share({ files: [file], title: name }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try {
      const url = URL.createObjectURL(new Blob([content], { type: mime + ';charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast('اتحمل الملف ' + esc(name), 'مش لاقيه؟', () => showCopy(content));
    } catch (e) { showCopy(content); }
  }
  function showCopy(content) {
    openSheet(`<h3>انسخ البيانات</h3><p class="hint">لو الملف متحملش، انسخ النص ده والصقه في ملف أو ابعته لنفسك.</p><textarea class="input" id="copyArea" rows="8" readonly style="direction:ltr;font-size:12px">${esc(content)}</textarea><div class="actions"><button class="btn primary" id="doCopy">نسخ</button></div>`, sh => {
      $('#doCopy', sh).onclick = () => { const ta = $('#copyArea', sh); (navigator.clipboard ? navigator.clipboard.writeText(content) : Promise.reject()).then(() => toast('اتنسخ ✓')).catch(() => { ta.select(); toast('النص متحدد، انسخه'); }); };
    });
  }

  $('#importFile').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (!Array.isArray(d.txns) || !Array.isArray(d.accounts)) throw new Error('bad');
      if (await confirmSheet('تسترجع النسخة دي؟', `فيها ${d.txns.length} عملية و${d.accounts.length} حساب. البيانات الحالية هتتبدل بيها.`, 'استرجع')) {
        S = hydrate(d); save(); applyTheme(); scheduleReminders(); render(); toast('اترجعت البيانات ✓');
      }
    } catch (err) { toast('الملف ده مش نسخة احتياطية من مصروفي'); }
  });

  /* ---------- بيانات تجريبيه ---------- */
  function loadDemo() {
    const now = new Date(); const y = now.getFullYear(), m = now.getMonth(), D = now.getDate();
    const day = n => iso(new Date(y, m, Math.max(1, Math.min(D, n))));
    S.accounts.forEach(a => { a.initial = { cash: 3500, wallet: 800, instapay: 4000 }[a.id] || 0; });
    const lines = [[1, 'قبضت المرتب 15000 على انستاباي'], [1, 'دفعت الايجار 4000 من انستاباي'], [2, 'سحبت 2000 من انستاباي'], [3, 'سوبر ماركت 650'], [4, 'اوبر 85 انستاباي'], [5, 'كشري 60'], [6, 'فاتورة النت 250 فودافون كاش'], [7, 'قهوة 75 و بنزين 400'], [8, 'صيدلية 180'], [9, 'هدوم 1200 انستاباي'], [10, 'سينما 220'], [11, 'طلبات 310 فودافون كاش'], [12, 'ميكروباص 20'], [13, 'كورس 900 انستاباي'], [14, 'فراخ وخضار 540'], [16, 'جالي 3000 من عميل على فودافون كاش'], [17, 'غدا 190'], [19, 'كهربا 430'], [21, 'اوبر 120 انستاباي'], [23, 'هدية 500'], [25, 'سوبر ماركت 820']];
    lines.forEach(([n, text]) => {
      if (n > D && D > 3) return;
      MasroofyParser.parse(text, Object.assign(parseCtx(), { today: new Date(day(n) + 'T12:00:00') })).forEach(d => { if (d.amount) S.txns.push(Object.assign({ id: uid(), createdAt: new Date().toISOString(), source: 'voice' }, d, { date: day(n) })); });
    });
    save(); render(); toast('دي بيانات تجريبية. امسحها من الإعدادات لما تبدأ بجد.');
  }

  /* ---------- رسايل البنك والمحافظ ---------- */
  const N = s => MasroofyParser.normalize(s);
  function senderLabel(id) {
    const custom = (S.settings.sms.senderNames || {})[id];
    if (custom) return custom;
    const p = MasroofySms.PROVIDERS.find(x => x.id === id);
    return p ? p.name : id.replace(/^sender:/, '');
  }
  // الرصيد لحد لحظه معينه (عشان نقارنه برصيد رسالة البنك)
  function balanceAt(accId, ms) {
    const a = accById(accId); let b = a ? +a.initial || 0 : 0;
    S.txns.forEach(t => {
      const tm = t.time || Date.parse(t.date + 'T23:59:59');
      if (tm > ms) return;
      if (t.type === 'expense' && t.accountId === accId) b -= t.amount;
      else if (t.type === 'income' && t.accountId === accId) b += t.amount;
      else if (t.type === 'transfer') { if (t.accountId === accId) b -= t.amount; if (t.toAccountId === accId) b += t.amount; }
    });
    return b;
  }
  let createdAccounts = [];
  const pidFor = (address, provider) => provider ? provider.id : 'sender:' + (address || '').trim();
  const cardOwner = card => card ? S.accounts.find(x => (x.cards || []).includes(card)) : null;
  const manualCardOwner = card => card ? S.accounts.find(x => (x.manualCards || []).includes(card)) : null;
  function accountForSms(address, provider, pasted, dry, card) {
    const manual = manualCardOwner(card);
    if (manual) return manual;
    const chosen = accById((S.settings.sms.senderMap || {})[pidFor(address, provider)]);
    if (chosen) return chosen;
    const byCard = cardOwner(card);
    if (byCard) return byCard;
    const a = accountForSender(address, provider, pasted, dry);
    // أول مره الكارت يظهر بيتربط بالحساب ده، وتقدر تغيّره من «تحكم في الرسايل» أو من الحساب نفسه
    if (card && !dry && a && a.id) { a.cards = a.cards || []; if (!a.cards.includes(card)) a.cards.push(card); }
    return a;
  }
  function accountForSender(address, provider, pasted, dry) {
    if (!provider && pasted) return accById(S.settings.defaultAccount) || S.accounts[0];
    const pid = pidFor(address, provider);
    const linked = x => (x.smsSenders || []).filter(k => k !== 'instapay');
    let a = S.accounts.find(x => (x.smsSenders || []).includes(pid));
    if (!a && provider && provider.id === 'instapay') a = S.accounts.find(x => x.type === 'instapay');
    if (!a && provider) {
      const pn = N(provider.name);
      // نفس نوع الحساب بس: محفظه لمحفظه، بنك لبنك/انستاباي (عشان «فودافون كاش» متروحش للكاش اللي في إيدك)
      const fits = x => provider.type === 'wallet' ? x.type === 'wallet' : ['bank', 'instapay', 'other'].includes(x.type);
      a = S.accounts.find(x => fits(x) && !linked(x).length && [x.name].concat(x.keywords || []).some(k => { const kk = N(k); return kk.length > 3 && (kk === pn || kk.includes(pn) || pn.includes(kk)); }));
    }
    if (!a && provider) {
      const def = provider.type === 'wallet' ? 'wallet' : (provider.type === 'bank' ? 'instapay' : null);
      a = S.accounts.find(x => x.id === def && !linked(x).length);
    }
    if (dry) return a || { id: null, isNew: true, name: provider ? provider.name : (address || 'حساب من الرسايل') };
    if (!a) {
      a = { id: uid(), name: provider ? provider.name : (address || 'حساب من الرسايل'), type: provider ? provider.type : 'bank', initial: 0, keywords: provider ? [provider.name] : [], smsSenders: [] };
      if (!ACC_TYPES[a.type]) a.type = 'other';
      S.accounts.push(a); createdAccounts.push(a.name);
    }
    a.smsSenders = a.smsSenders || [];
    if (!a.smsSenders.includes(pid)) a.smsSenders.push(pid);
    S.settings.sms.hiddenSenders = (S.settings.sms.hiddenSenders || []).filter(x => x !== pid);
    return a;
  }

  function categoryForSms(p, body) {
    const kind = p.kind === 'expense' ? 'expense' : 'income';
    if (kind === 'income') {
      if (/(refund|استرداد|مرتجع|reversal)/i.test(N(body))) return 'refund';
      if (/(مرتب|راتب|salary|payroll)/.test(N(body))) return 'salary';
    }
    // التصنيف من اسم المحل الأول، ولو مفيش محل من نص الرساله من غير جملة الرصيد
    const text = p.merchant || N(MasroofySms.spaced(body)).replace(/(رصيد|balance|avl|available|المتاح).*$/, '');
    const learned = text && MasroofyParser.findCategory(text, S.categories, kind);
    if (learned && !(p.isTransfer && !p.merchant)) return learned.id;
    if (p.isTransfer) return kind === 'expense' ? 'transfer_out' : 'transfer_in';
    const fb = S.categories.find(c => c.kind === kind && c.fallback);
    return fb ? fb.id : null;
  }

  // قواعد المستخدم: أطول كلمه بتكسب
  function ruleFor(text) {
    const t = N(text);
    return S.smsRules.slice().sort((a, b) => b.match.length - a.match.length).find(r => { const m = N(r.match); return m && t.includes(m); }) || null;
  }
  function upsertRule(match, categoryId) {
    match = String(match || '').trim(); if (!match) return null;
    let r = S.smsRules.find(x => N(x.match) === N(match));
    if (r) r.categoryId = categoryId; else { r = { id: uid(), match, categoryId }; S.smsRules.push(r); }
    return r;
  }

  // بيقرر الرساله هتتسجل إزاي، أو ليه مش هتتسجل. dry = تجربه من غير ما يعمل حسابات أو يربط جهات
  function analyzeSms(m, opts = {}) {
    const st = S.settings.sms;
    if (!opts.pasted && MasroofySms.isPhoneSender(m.address)) return { skip: 'رسالة من رقم موبايل عادي، مش من بنك أو محفظة' };
    let p = MasroofySms.parse(m);
    if (!p) return { skip: 'مفيهاش عملية فلوس واضحة (ممكن تكون كود أو عرض أو رصيد بس)' };
    const pid = pidFor(m.address, p.provider);
    if ((st.ignored || []).includes(pid)) return { skip: `رسايل «${senderLabel(pid)}» متجاهلة من إعداداتك`, p };
    if (st.minAmount > 0 && p.amount < st.minAmount) return { skip: `المبلغ ${fmt(p.amount)} أقل من الحد اللي حطيته (${fmt(st.minAmount)})`, p };
    const rule = ruleFor((p.merchant || '') + ' ' + m.body);
    if (rule && rule.categoryId === '__ignore') return { skip: `قاعدتك «${rule.match}»: متسجلهاش`, p, rule };
    if (p.card && (st.ignored || []).includes('card:' + p.card)) return { skip: `الكارت اللي آخره ${p.card} متجاهل من إعداداتك`, p };
    if (rule && rule.categoryId === '__atm') p = Object.assign({}, p, { kind: 'atm', isTransfer: false });
    const acc = accountForSms(m.address, p.provider, opts.pasted, opts.dry, p.card);
    const base = { id: uid(), amount: p.amount, date: iso(p.date), time: p.time, createdAt: new Date().toISOString(), source: 'sms', sms: m.body, merchant: p.merchant || '', smsFrom: pid, smsCard: p.card || null };
    let rec;
    if (p.kind === 'atm') {
      const cash = S.accounts.find(a => a.type === 'cash' && a.id !== acc.id);
      rec = cash && st.atmMode !== 'expense' ? Object.assign(base, { type: 'transfer', accountId: acc.id, toAccountId: cash.id, categoryId: null, note: 'سحب من الماكينة' })
        : Object.assign(base, { type: 'expense', accountId: acc.id, categoryId: 'other', note: 'سحب من الماكينة' });
      if (p.merchant) base.note += ' · ' + p.merchant;
    } else {
      const type = p.kind === 'expense' ? 'expense' : 'income';
      const note = p.merchant ? (p.isTransfer ? (type === 'expense' ? 'تحويل لـ ' : 'تحويل من ') + p.merchant : p.merchant) : (p.isTransfer ? (type === 'expense' ? 'تحويل' : 'تحويل جالك') : '');
      rec = Object.assign(base, { type, accountId: acc.id, toAccountId: null, categoryId: categoryForSms(p, m.body), note });
    }
    if (rec.type !== 'transfer') {
      const oc = ownCardTransfer(m.body);
      if (oc) Object.assign(rec, { type: 'transfer', accountId: oc.from.id, toAccountId: oc.to.id, categoryId: null, note: 'تحويل بين حساباتك' });
    }
    if (rec.type !== 'transfer' && p.isTransfer) {
      const own = ownAccountFor((p.merchant || '') + ' ' + m.body, acc.id);
      if (own) Object.assign(rec, rec.type === 'expense' ? { type: 'transfer', toAccountId: own.id } : { type: 'transfer', accountId: own.id, toAccountId: acc.id }, { categoryId: null, note: 'تحويل بين حساباتك' });
    }
    if (rule && rule.categoryId !== '__atm' && rec.type !== 'transfer') { const rc = catById(rule.categoryId); if (rc && rc.kind === rec.type) rec.categoryId = rc.id; }
    return { rec, acc, p, pid, rule };
  }

  // نفس نص الرساله ممكن ييجي مرتين لعمليتين مختلفتين، فالتكرار = نفس النص في نفس الوقت (± 10 دقايق)
  function seenIndex() {
    const m = new Map();
    S.smsSeen.forEach(x => { const [k, min] = x.split('@'); if (!m.has(k)) m.set(k, []); m.get(k).push(min ? +min : null); });
    return m;
  }
  function wasSeen(index, key, date, anyTime) {
    const mins = index.get(key); if (!mins) return false;
    const at = date / 60e3;
    // المتسجل قبل ما نحفظ الوقت (null): بيتحسب للرسايل اللي قبل التحديث بس
    return anyTime || mins.some(x => x == null ? date <= S.smsSeenAt : Math.abs(x - at) <= 10);
  }

  function ingestSms(messages, opts = {}) {
    createdAccounts = [];
    const seen = seenIndex();
    const added = [], pending = [];
    const seenBefore = S.smsSeen.length;
    const review = S.settings.sms.review && !opts.pasted;
    messages.slice().sort((a, b) => a.date - b.date).forEach(m => {
      if (!opts.pasted && MasroofySms.isPhoneSender(m.address)) return; // رسايل الناس العاديه
      const key = MasroofySms.keyOf(m);
      if (wasSeen(seen, key, m.date, opts.pasted)) return;
      const a = analyzeSms(m, opts);
      if (!a.p) return;
      const min = Math.round(m.date / 60e3);
      if (!seen.has(key)) seen.set(key, []);
      seen.get(key).push(min); S.smsSeen.push(key + '@' + min);
      if (a.skip) return;
      const { rec, acc, p } = a;
      if (p.balance != null && (!acc.smsBalanceAt || p.time >= acc.smsBalanceAt)) { acc.smsBalance = p.balance; acc.smsBalanceAt = p.time; }
      const side = p.kind === 'income' ? 'i' : 'o';
      if (dupOfTransfer(rec, side)) return; // الطرف التاني لتحويل متسجل خلاص
      if (rec.type === 'transfer') rec.got = p.kind === 'atm' ? 'oi' : side;
      if (review) { S.smsPending.push(rec); pending.push(rec); }
      else { S.txns.push(rec); added.push(rec); }
    });
    if (S.smsSeen.length > 4000) S.smsSeen = S.smsSeen.slice(-3000);
    if (S.settings.sms.pair) pairOwnTransfers(added);
    calibrate(added);
    if (added.length || pending.length || S.smsSeen.length !== seenBefore) { compactState(false); save(); }
    const inTxns = new Set(S.txns);
    const out = added.filter(r => inTxns.has(r));
    out.pending = pending;
    return out;
  }

  // العمليات اللي مستنيه موافقتك
  function approvePending(list) {
    list.forEach(r => S.txns.push(r));
    S.smsPending = S.smsPending.filter(x => !list.includes(x));
    if (S.settings.sms.pair) pairOwnTransfers(list);
    calibrate(list);
    save();
  }
  function pendingSheet() {
    const items = S.smsPending;
    if (!items.length) { closeSheet(); render(); return; }
    $('#toastHost').innerHTML = '';
    openSheet(`<h3>مستنية موافقتك (<span class="num">${items.length}</span>)</h3>
      <p class="hint">✓ تسجلها، ✕ تتجاهلها، أو دوس على العملية نفسها عشان تعدلها قبل ما تتسجل.</p>
      ${items.map((d, i) => { const c = catById(d.categoryId); const a = accById(d.accountId); const to = accById(d.toAccountId);
        return `<div class="pend-row"><button class="parsed-item" data-pedit="${i}"><span class="tx-ic">${d.type === 'transfer' ? '⇄' : esc(c ? c.icon : '•')}</span><span class="tx-main"><div class="tx-t">${esc(d.note || (c ? c.name : ''))}</div><div class="tx-s">${esc(c ? c.name + ' · ' : '')}${esc(a ? a.name : '')}${to ? ' ← ' + esc(to.name) : ''} · ${esc(dayLabel(d.date))}</div></span><span class="tx-a ${d.type} num">${d.type === 'expense' ? '−' : d.type === 'income' ? '+' : ''}${fmt(d.amount)}</span></button>
          <button class="icon-btn sm ok" data-pok="${i}" aria-label="سجّلها">✓</button><button class="icon-btn sm no" data-pno="${i}" aria-label="تجاهلها">✕</button></div>`; }).join('')}
      <div class="actions"><button class="btn" id="pNo">تجاهل الكل</button><button class="btn primary" id="pOk">سجّل الكل</button></div>`, sh => {
      $$('[data-pok]', sh).forEach(b => b.onclick = () => { approvePending([items[+b.dataset.pok]]); toast('اتسجلت ✓'); pendingSheet(); });
      $$('[data-pno]', sh).forEach(b => b.onclick = () => { S.smsPending.splice(+b.dataset.pno, 1); save(); pendingSheet(); });
      $$('[data-pedit]', sh).forEach(b => b.onclick = () => {
        const d = items[+b.dataset.pedit];
        openTxSheet(Object.assign({}, d, { id: undefined }), { onSaved: () => { S.smsPending = S.smsPending.filter(x => x !== d); save(); setTimeout(pendingSheet, 60); } });
      });
      $('#pOk', sh).onclick = () => { const n = items.length; approvePending(items.slice()); closeSheet(); render(); toast(`اتسجل ${n} ${n === 1 ? 'عملية' : 'عمليات'} ✓`); };
      $('#pNo', sh).onclick = () => { S.smsPending = []; save(); closeSheet(); render(); toast('اتجاهلت'); };
    });
  }

  // ===== التحويل بين حساباتك =====
  // بيوصل في رسالتين (خصم من حساب وإيداع في حساب تاني)، فلازم يتجمعوا في عملية تحويل واحده
  const tTime = t => {
    if (t.time) return t.time;
    const c = Date.parse(t.createdAt || '');
    return c && iso(new Date(c)) === t.date ? c : Date.parse(t.date + 'T12:00:00');
  };
  const TRANSFER_WORDS = /(تحويل|حواله|transfer|instapay|انستا ?باي|ipn|استلام|received|sent|ارسال|وارد)/i;
  const transferish = t => (t.type === 'expense' && (t.categoryId === 'transfer_out' || TRANSFER_WORDS.test(N((t.note || '') + ' ' + (t.sms || '')))))
    || (t.type === 'income' && (t.categoryId === 'transfer_in' || t.categoryId === 'other_in' || TRANSFER_WORDS.test(N((t.note || '') + ' ' + (t.sms || '')))));
  const closeAmounts = (a, b) => Math.abs(a - b) <= Math.max(2, Math.min(a, b) * 0.01); // بنسيب مكان لرسوم التحويل
  function debtLinkedIds() { return cached('debtIds', () => { const ids = new Set(); (S.debts || []).forEach(d => { if (d.txnId) ids.add(d.txnId); (d.payments || []).forEach(x => x.txnId && ids.add(x.txnId)); }); return ids; }); }
  function debtLinked(t) { return debtLinkedIds().has(t.id); }
  // «شكلها تحويل؟» بتتحسب مره واحده لكل عمليه، وتتعاد بس لو نوعها أو كلامها اتغير
  const xferMemo = new WeakMap();
  function transferishCached(t) {
    const sig = t.type + '|' + t.categoryId + '|' + (t.note || '') + '|' + (t.sms ? t.sms.length : 0);
    const m = xferMemo.get(t);
    if (m && m.sig === sig) return m.v;
    const v = transferish(t); xferMemo.set(t, { sig, v }); return v;
  }

  // بيدوّر على أزواج: مصروف من حساب + دخل في حساب تاني بنفس المبلغ تقريباً وفي نفس الوقت تقريباً
  function findOwnPairs(windowMs, mustInclude) {
    if (!mustInclude) return cached('pairs' + windowMs, () => computeOwnPairs(windowMs));
    return computeOwnPairs(windowMs, mustInclude);
  }
  function computeOwnPairs(windowMs, mustInclude) {
    const debts = debtLinkedIds();
    const outs = [], ins = [];
    S.txns.forEach(t => {
      if ((t.type !== 'expense' && t.type !== 'income') || debts.has(t.id) || !transferishCached(t)) return;
      (t.type === 'expense' ? outs : ins).push(t);
    });
    // الإيداعات مترتبه بالوقت، ولكل خصم بندوّر في الشباك اللي حواليه بس
    const insT = ins.map(t => ({ t, time: tTime(t) })).sort((a, b) => a.time - b.time);
    const used = new Set(), pairs = [];
    outs.map(t => ({ t, time: tTime(t) })).sort((a, b) => a.time - b.time).forEach(({ t: out, time }) => {
      let lo = 0, hi = insT.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (insT[mid].time < time - windowMs) lo = mid + 1; else hi = mid; }
      let best = null, bestDt = Infinity;
      for (let i = lo; i < insT.length && insT[i].time <= time + windowMs; i++) {
        const inc = insT[i].t;
        if (used.has(inc.id) || inc.accountId === out.accountId || !closeAmounts(out.amount, inc.amount)) continue;
        const dt = Math.abs(insT[i].time - time);
        if (dt < bestDt) { best = inc; bestDt = dt; }
      }
      if (!best) return;
      if (mustInclude && !mustInclude.includes(out) && !mustInclude.includes(best)) return;
      used.add(best.id); pairs.push({ out, inc: best });
    });
    return pairs;
  }
  function mergePair(out, inc) {
    const fee = Math.round((out.amount - inc.amount) * 100) / 100;
    Object.assign(out, { type: 'transfer', toAccountId: inc.accountId, categoryId: null, amount: Math.min(out.amount, inc.amount), note: 'تحويل بين حساباتك', got: 'oi', sms: out.sms || inc.sms });
    S.txns = S.txns.filter(t => t !== inc);
    // لو الخصم أكبر من اللي وصل، الفرق رسوم تحويل
    if (fee > 0.009) S.txns.push({ id: uid(), type: 'expense', amount: fee, categoryId: 'bills', accountId: out.accountId, toAccountId: null, date: out.date, time: out.time, note: 'رسوم تحويل', createdAt: new Date().toISOString(), source: out.source || 'manual' });
  }
  function pairOwnTransfers(added) {
    if (!added.length) return;
    findOwnPairs(3 * 3600e3, added).forEach(x => mergePair(x.out, x.inc));
  }

  // أرقامك/عناوينك على كل حساب: أي تحويل ليها أو منها يبقى تحويل بين حساباتك
  const digits = x => (N(String(x || '')).match(/\d/g) || []).join('');
  function ownAccountFor(text, exceptId) {
    const tN = N(text || ''), tD = digits(text);
    return S.accounts.find(a => a.id !== exceptId && (a.ownIds || []).some(id => {
      const d = digits(id);
      if (d.length >= 8) return tD.includes(d.slice(-8));
      const n = N(id); return n.length >= 3 && tN.includes(n);
    })) || null;
  }
  // رساله فيها رقمين كروت ليك على حسابين مختلفين = تحويل بين حساباتك (من مين لمين)
  function ownCardTransfer(body, saved) {
    const found = saved ? saved.map(x => { const [card, role] = x.split(':'); return { card, role }; }) : MasroofySms.cardsIn(body || '');
    const list = found.map(x => Object.assign({}, x, { acc: cardOwner(x.card) })).filter(x => x.acc);
    if (new Set(list.map(x => x.acc.id)).size < 2) return null;
    const to = list.find(x => x.role === 'to');
    const from = list.find(x => x.role === 'from' && (!to || x.acc.id !== to.acc.id)) || list.find(x => !to || x.acc.id !== to.acc.id);
    const dest = to || list.find(x => x.acc.id !== from.acc.id);
    return from && dest && from.acc.id !== dest.acc.id ? { from: from.acc, to: dest.acc } : null;
  }

  // التحويل الواحد بييجي عليه رسالتين بالكتير: خصم (o) وإضافه (i). got بيقول وصل منهم إيه،
  // عشان الرساله التانيه بس هي اللي تتعدّى، ومفيش سحبه أو عمليه تانيه بنفس المبلغ تضيع.
  const gotSide = (t, side) => (t.got != null ? t.got : t.source === 'sms' ? 'oi' : '').includes(side);
  function dupOfTransfer(rec, side) {
    if (rec.type !== 'transfer' && !transferish(rec)) return false; // شراء عادي عمره ما يبقى تكرار لتحويل
    const time = tTime(rec);
    const t = S.txns.concat(S.smsPending).find(t => t.type === 'transfer' && t.id !== rec.id && !gotSide(t, side) && closeAmounts(t.amount, rec.amount)
      && (rec.type === 'transfer' ? t.accountId === rec.accountId && t.toAccountId === rec.toAccountId : rec.type === 'income' ? t.toAccountId === rec.accountId : t.accountId === rec.accountId)
      && Math.abs(tTime(t) - time) <= 3 * 3600e3);
    if (!t) return false;
    t.got = (t.got || '') + side;
    return true;
  }

  // قلتها بصوتك (أو كتبتها) وكمان جت برساله: نفس المبلغ بالظبط في خلال 3 ساعات. بنسأل، مبنمسحش لوحدنا.
  function findDoubles() {
    return cached('doubles', () => {
      const from = Date.now() - 30 * 86400e3, debts = debtLinkedIds();
      const recent = S.txns.filter(t => t.type === 'expense' && !t.notDouble && tTime(t) >= from);
      const byAmount = new Map();
      recent.forEach(t => { if (t.source === 'sms' && !debts.has(t.id)) { if (!byAmount.has(t.amount)) byAmount.set(t.amount, []); byAmount.get(t.amount).push(t); } });
      const used = new Set(), out = [];
      recent.forEach(mine => {
        if (mine.source === 'sms') return;
        const best = (byAmount.get(mine.amount) || []).filter(x => !used.has(x.id) && Math.abs(tTime(x) - tTime(mine)) <= 3 * 3600e3).sort((a, b) => Math.abs(tTime(a) - tTime(mine)) - Math.abs(tTime(b) - tTime(mine)))[0];
        if (best) { used.add(best.id); out.push({ mine, sms: best }); }
      });
      return out;
    });
  }
  // بنسيب تصنيفك وملاحظتك، وناخد الحساب والوقت من رسالة البنك
  function mergeDouble({ mine, sms }) {
    ['accountId', 'date', 'time', 'sms', 'merchant', 'smsFrom', 'smsCard'].forEach(k => { if (sms[k] != null) mine[k] = sms[k]; });
    if (!mine.clientId && sms.clientId) mine.clientId = sms.clientId;
    mine.source = 'sms';
    S.txns = S.txns.filter(t => t !== sms);
  }
  function doublesSheet() {
    const list = findDoubles();
    if (!list.length) { closeSheet(); render(); return; }
    const line = t => `${esc((catById(t.categoryId) || {}).name || '')}${t.note ? ' · ' + esc(t.note) : ''} · ${esc((accById(t.accountId) || {}).name || '')}`;
    openSheet(`<h3>متسجلة مرتين؟</h3>
      <p class="hint">نفس المبلغ اتسجل منك ومن رسالة البنك في وقت قريب. لو نفس العملية، ادمجهم: بيفضل تصنيفك، والحساب بيتاخد من الرسالة.</p>
      ${list.map((x, i) => `<div class="dbl"><div><b class="num">${fmt(x.mine.amount)}</b> <span class="cb-n">${esc(S.settings.currency)} · ${esc(dayLabel(x.mine.date))}</span></div>
        <div class="tx-s">${x.mine.source === 'voice' ? '🎙' : '✍️'} ${line(x.mine)}</div><div class="tx-s">📩 ${line(x.sms)}</div>
        <div class="actions"><button class="btn small" data-dkeep="${i}">لأ، عمليتين</button><button class="btn small primary" data-dmerge="${i}">نفس العملية، ادمجهم</button></div></div>`).join('')}`, sh => {
      $$('[data-dmerge]', sh).forEach(b => b.onclick = () => {
        const before = S.txns.map(t => Object.assign({}, t));
        mergeDouble(list[+b.dataset.dmerge]); save(); render(); doublesSheet();
        toast('اتدمجوا ✓', 'تراجع', () => { S.txns = before; save(); closeSheet(); render(); });
      });
      $$('[data-dkeep]', sh).forEach(b => b.onclick = () => { list[+b.dataset.dkeep].mine.notDouble = true; save(); render(); doublesSheet(); });
    });
  }

  // أول مره حساب يتربط برسايل فيها رصيد، نظبط رصيده الافتتاحي على رصيد البنك
  function calibrate(added) {
    S.accounts.forEach(a => {
      if (a.calibrated || a.smsBalance == null || !added.some(r => r.accountId === a.id || r.toAccountId === a.id)) return;
      if (+a.initial === 0) a.initial = a.smsBalance - balanceAt(a.id, a.smsBalanceAt);
      a.calibrated = true;
    });
  }

  function announceSms(added) {
    render();
    if (!added.length && added.pending && added.pending.length) {
      const n = added.pending.length;
      toast(`📩 ${n === 1 ? 'عملية جديدة' : n + ' عمليات جديدة'} من الرسايل مستنية موافقتك`, 'راجع', pendingSheet);
      return;
    }
    if (!added.length) return;
    const total = added.reduce((s, r) => s + r.amount, 0);
    const extra = createdAccounts.length ? ` · حساب جديد: ${createdAccounts.map(esc).join('، ')}` : '';
    const r = added[0]; const c = catById(r.categoryId); const a = accById(r.accountId);
    const msg = added.length === 1
      ? `📩 ${r.type === 'transfer' ? 'تحويل' : esc(c ? c.name : '')} · <b class="num">${fmt(r.amount)}</b> · ${esc(a ? a.name : '')}${extra}`
      : `📩 اتسجل ${added.length} عمليات من الرسايل${extra}`;
    toast(msg + limitNotice(added), 'راجع', () => added.length === 1 ? openTxSheet(added[0]) : reviewDrafts(added, 'من رسايل البنك والمحافظ', true));
  }

  const smsPlugin = () => plugin('SmsReader');
  const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); };
  let syncing = false;
  async function smsSync(opts = {}) {
    const R = smsPlugin();
    if (!R || !S.settings.sms.enabled || syncing) return;
    syncing = true;
    try {
      const since = opts.since != null ? opts.since : (S.settings.sms.lastSync || monthStart());
      // دفعات من الأقدم للأحدث لحد ما نخلص، عشان مفيش رسالة تتعدّى
      const PAGE = 1000;
      let cursor = since, newest = since;
      const added = []; added.pending = [];
      for (let page = 0; page < 30; page++) {
        const res = await R.read({ since: cursor, limit: PAGE });
        const msgs = ((res && res.messages) || []).filter(m => +m.date > cursor);
        const scanned = res && res.scanned != null ? +res.scanned : msgs.length;
        const last = res && res.lastDate != null ? +res.lastDate : msgs.reduce((m, x) => Math.max(m, +x.date || 0), cursor);
        if (msgs.length) { const got = ingestSms(msgs); added.push(...got); added.pending.push(...got.pending); }
        newest = Math.max(newest, last);
        if (scanned < PAGE || last <= cursor) break;
        cursor = last;
        await new Promise(r => setTimeout(r, 0)); // نسيب الشاشه ترد بين الدفعات
      }
      const prevSync = S.settings.sms.lastSync || 0;
      S.settings.sms.lastSync = Math.max(prevSync, newest);
      if (S.settings.sms.lastSync !== prevSync) markDirty();
      if (added.length || added.pending.length) announceSms(added); else if (opts.manual) toast('مفيش رسايل جديدة');
    } catch (e) {
      if (String(e && (e.code || e.message)).includes('PERMISSION')) { S.settings.sms.enabled = false; save(); if (opts.manual) smsGuide(); }
    } finally { syncing = false; }
  }

  async function enableSms() {
    const R = smsPlugin(); if (!R) return;
    let st = {};
    try { st = await R.checkPermissions(); if (st.sms !== 'granted') st = await R.requestPermissions(); } catch (e) { /* ignore */ }
    if (st.sms !== 'granted') { smsGuide(); return; }
    const since = await pickSince('تسجّل الرسايل من إمتى؟', 'الرسايل اللي بعد كده هتتسجل لوحدها.');
    if (since == null) return;
    S.settings.sms.enabled = true; save();
    await smsSync({ since, manual: true });
    if (view === 'set') renderSet();
  }

  // اختيار بداية سحب الرسايل
  function pickSince(title, hint) {
    const d = new Date();
    const opts = [
      ['today', 'من النهارده بس', new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()],
      ['month', 'من أول الشهر ده', monthStart()],
      ['last', 'من أول الشهر اللي فات', new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime()]
    ];
    return new Promise(res => {
      openSheet(`<h3>${esc(title)}</h3><p class="hint">${esc(hint)}</p>
        <div style="display:grid;gap:8px;margin-bottom:12px">${opts.map(([k, n]) => `<button class="btn" data-since="${k}">${n}</button>`).join('')}</div>
        <div class="actions"><button class="btn" id="sCancel">إلغاء</button></div>`, sh => {
        $$('[data-since]', sh).forEach(b => b.onclick = () => { closeSheet(); res(opts.find(o => o[0] === b.dataset.since)[2]); });
        $('#sCancel', sh).onclick = () => { closeSheet(); res(null); };
      });
    });
  }

  // مسح اللي اتسجل من الرسايل (كله، أو القديم بس)
  function clearSmsSheet() {
    const all = S.txns.filter(t => t.source === 'sms');
    const ms = monthStart();
    const old = all.filter(t => (t.time || Date.parse(t.date)) < ms);
    openSheet(`<h3>مسح اللي اتسجل من الرسايل</h3>
      <p class="hint" style="font-size:14px">اتسجل من الرسايل <b class="num">${all.length}</b> عملية، منهم <b class="num">${old.length}</b> قبل الشهر ده. العمليات اللي سجلتها بإيدك أو بالصوت مش هتتلمس.</p>
      <div style="display:grid;gap:8px;margin-bottom:12px">
        <button class="btn" id="cOld" ${old.length ? '' : 'disabled'}>امسح اللي قبل الشهر ده بس</button>
        <button class="btn danger" id="cAll" ${all.length ? '' : 'disabled'}>امسح كل اللي جه من الرسايل</button>
      </div>
      <div class="actions"><button class="btn" id="cCancel">إلغاء</button></div>`, sh => {
      $('#cCancel', sh).onclick = closeSheet;
      $('#cOld', sh).onclick = () => doClear(old, false);
      $('#cAll', sh).onclick = () => doClear(all, true);
    });
  }
  function doClear(list, everything) {
    const backup = { txns: S.txns.map(t => Object.assign({}, t)), accounts: clone(S.accounts), smsSeen: S.smsSeen.slice(), sms: clone(S.settings.sms), def: S.settings.defaultAccount };
    const gone = new Set(list.map(t => t.id));
    S.txns = S.txns.filter(t => !gone.has(t.id));
    if (everything) { S.smsSeen = []; S.settings.sms.lastSync = Date.now(); }
    // الحسابات اللي اتعملت من الرسايل وفضيت تتشال، والباقي رصيده يتظبط على آخر رسالة بنك
    const keep = new Set(MasroofyDefaults.accounts.map(a => a.id));
    S.accounts = S.accounts.filter(a => keep.has(a.id) || !(a.smsSenders || []).length || S.txns.some(t => t.accountId === a.id || t.toAccountId === a.id));
    if (!accById(S.settings.defaultAccount)) S.settings.defaultAccount = S.accounts[0].id;
    S.accounts.forEach(a => {
      if (everything) a.smsSenders = [];
      if (a.calibrated && a.smsBalance != null) {
        if (everything) { a.initial = 0; a.calibrated = false; delete a.smsBalance; delete a.smsBalanceAt; }
        else { a.initial = 0; a.initial = a.smsBalance - balanceAt(a.id, a.smsBalanceAt); }
      }
    });
    save(); closeSheet(); render();
    toast(`اتمسح ${list.length} عملية`, 'تراجع', () => {
      const b = backup;
      S.txns = b.txns; S.accounts = b.accounts; S.smsSeen = b.smsSeen; S.settings.sms = b.sms; S.settings.defaultAccount = b.def;
      save(); render(); toast('رجعت ✓');
    });
  }

  function smsGuide() {
    openSheet(`<h3>محتاج إذن الرسايل</h3>
      <p class="hint" style="font-size:14px">أندرويد بيقفل إذن الرسايل للتطبيقات اللي اتثبتت من ملف APK. افتحه مرة واحدة كده:</p>
      <ol class="hint steps">
        <li>دوس «افتح إعدادات التطبيق» تحت.</li>
        <li>دوس على النقط التلاتة ⋮ فوق، واختار <b>«السماح بالإعدادات المقيدة»</b> (Allow restricted settings)، وأكد ببصمتك.</li>
        <li>ادخل <b>الأذونات ← الرسائل القصيرة (SMS)</b> واختار «سماح».</li>
        <li>ارجع للتطبيق ودوس «شغّل قراءة الرسايل» تاني.</li>
      </ol>
      <p class="hint">لو مش لاقي «السماح بالإعدادات المقيدة»: ادخل على الأذونات على طول، وأول ما تحاول تفعل الرسايل هيطلع لك تنبيه، ارجع بعده للنقط التلاتة هتلاقيه ظهر.</p>
      <div class="actions"><button class="btn" id="gClose">بعدين</button><button class="btn primary" id="gOpen">افتح إعدادات التطبيق</button></div>`, sh => {
      $('#gClose', sh).onclick = closeSheet;
      $('#gOpen', sh).onclick = () => { closeSheet(); const R = smsPlugin(); R && R.openAppSettings().catch(() => {}); };
    });
  }

  function smsCard() {
    const st = S.settings.sms;
    const linked = S.accounts.filter(a => (a.smsSenders || []).length);
    if (!isNative) {
      return `<div class="card"><div class="card-head"><h2>رسايل البنك والمحافظ</h2></div>
        <p class="hint">التسجيل التلقائي من الرسايل شغال على نسخة الأندرويد. على الآيفون أبل مش بتسمح لأي تطبيق يقرا الرسايل، فانسخ رسالة البنك أو المحفظة والصقها في خانة الكتابة تحت، وهو هيعرف المبلغ والحساب ويسجلها.</p>
        <div class="actions"><button class="btn" id="smsCtl">تحكم في الرسايل</button></div></div>`;
    }
    return `<div class="card"><div class="card-head"><h2>رسايل البنك والمحافظ</h2><span class="pill">${st.enabled ? 'شغّال ✓' : 'مقفول'}</span></div>
      <p class="hint">أي رسالة خصم أو إيداع أو تحويل أو سحب من البنك، فودافون كاش، اورنج كاش، اتصالات كاش، وي باي أو انستاباي بتتسجل لوحدها في الحساب الصح. رسايل الأكواد والعروض بيتجاهلها.</p>
      ${st.enabled ? `<div class="set-row"><div><div class="t">آخر تحديث</div><div class="d">${st.lastSync ? esc(dayLabel(iso(new Date(st.lastSync)))) + ' ' + new Date(st.lastSync).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' }) : '—'}</div></div><button class="btn small" id="smsNow">حدّث دلوقتي</button></div>
        <div class="set-row"><div><div class="t">الحسابات المربوطة</div><div class="d">${linked.length ? linked.map(a => esc(a.name)).join('، ') : 'لسه مفيش رسايل اتقرت'}</div></div></div>
        <div class="actions"><button class="btn" id="smsMonth">اسحب رسايل قديمة</button><button class="btn" id="smsOff">وقّف</button></div>`
      : `<div class="actions"><button class="btn primary" id="smsOn">شغّل قراءة الرسايل</button></div>`}
      ${S.smsPending.length ? `<div class="set-row"><div><div class="t">مستنية موافقتك</div><div class="d"><span class="num">${S.smsPending.length}</span> عملية</div></div><button class="btn small primary" id="smsPend">راجع</button></div>` : ''}
      <div class="actions"><button class="btn" id="smsCtl">تحكم في الرسايل</button></div>
      ${S.txns.some(t => t.source === 'sms') ? '<div class="actions"><button class="btn danger" id="smsClear">امسح اللي اتسجل من الرسايل</button></div>' : ''}
    </div>`;
  }
  function bindSmsCard(el) {
    const on = $('#smsOn', el); if (on) on.onclick = enableSms;
    const now = $('#smsNow', el); if (now) now.onclick = async () => { await smsSync({ manual: true }); renderSet(); };
    const month = $('#smsMonth', el); if (month) month.onclick = async () => { const since = await pickSince('تسحب الرسايل من إمتى؟', 'الرسايل اللي اتسجلت قبل كده مش هتتكرر.'); if (since == null) return; await smsSync({ since, manual: true }); renderSet(); };
    const clr = $('#smsClear', el); if (clr) clr.onclick = clearSmsSheet;
    const ctl = $('#smsCtl', el); if (ctl) ctl.onclick = () => smsControlSheet();
    const pnd = $('#smsPend', el); if (pnd) pnd.onclick = pendingSheet;
    const off = $('#smsOff', el); if (off) off.onclick = () => { S.settings.sms.enabled = false; save(); renderSet(); toast('وقفت قراءة الرسايل'); };
  }

  // يربط الكارت بحساب ويشيله من أي حساب تاني، وينقل عملياته القديمه
  function linkCard(cd, accId) {
    S.accounts.forEach(a => { a.cards = (a.cards || []).filter(x => x !== cd); a.manualCards = (a.manualCards || []).filter(x => x !== cd); });
    const a = accById(accId); a.cards = a.cards || []; a.cards.push(cd); a.manualCards = a.manualCards || []; a.manualCards.push(cd);
    let moved = 0;
    S.txns.forEach(t => {
      if (t.smsCard !== cd) return;
      if (t.type === 'transfer') { if (t.accountId !== a.id && t.toAccountId !== a.id) { t.accountId = a.id; moved++; } }
      else if (t.accountId !== a.id) { t.accountId = a.id; moved++; }
    });
    return moved;
  }

  function moveSenderTxns(pid, accId, card) {
    let moved = 0;
    S.txns.forEach(t => {
      if (t.source !== 'sms') return;
      const mine = (card && t.smsCard === card) || (t.smsFrom === pid && !(t.smsCard && manualCardOwner(t.smsCard) && manualCardOwner(t.smsCard).id !== accId));
      if (!mine) return;
      if (t.type === 'transfer') { if (t.accountId !== accId && t.toAccountId !== accId) { t.accountId = accId; moved++; } }
      else if (t.accountId !== accId) { t.accountId = accId; moved++; }
    });
    return moved;
  }

  // لما تغيّر حساب عمليه جت من رساله، نسألك تخلي رسايل الجهه/الكارت ده تروح هناك دايماً
  function offerRemember(old, accId) {
    const pid = old.smsFrom, card = old.smsCard;
    if (!pid && !card) return false;
    const a = accById(accId); if (!a) return false;
    const label = card && pid ? `«${senderLabel(pid)}» (كارت ${card})` : card ? `كارت ${card}` : `«${senderLabel(pid)}»`;
    toast(`اتعدلت ✓ · تخلي رسايل ${esc(label)} تتسجل دايماً على «${esc(a.name)}»؟`, 'أيوه، دايماً', () => {
      const before = { txns: S.txns.map(t => Object.assign({}, t)), accounts: clone(S.accounts), map: clone(S.settings.sms.senderMap) };
      if (card) linkCard(card, a.id);
      if (pid) S.settings.sms.senderMap[pid] = a.id;
      const moved = moveSenderTxns(pid, a.id, card);
      save(); render();
      toast(`تمام، رسايل ${esc(label)} هتروح لـ «${esc(a.name)}»${moved ? ` · واتنقل ${moved} عملية قديمة` : ''}`, 'تراجع', () => {
        S.txns = before.txns; S.accounts = before.accounts; S.settings.sms.senderMap = before.map; save(); render(); toast('رجعت ✓');
      });
    });
    return true;
  }

  function smsControlSheet(keepTest) {
    const st = S.settings.sms;
    const owner = pid => accById((st.senderMap || {})[pid]) || S.accounts.find(a => (a.smsSenders || []).includes(pid));
    const cards = [...new Set([].concat(...S.accounts.map(a => a.cards || []), (st.ignored || []).filter(x => x.startsWith('card:')).map(x => x.slice(5))))];
    const accOpts = sel => S.accounts.map(a => `<option value="${esc(a.id)}" ${sel === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('');
    const hidden = st.hiddenSenders || [];
    const pids = [...new Set([].concat(...S.accounts.map(a => a.smsSenders || []), (st.ignored || []).filter(x => !x.startsWith('card:')), Object.keys(st.senderMap || {}), S.txns.map(t => t.smsFrom).filter(x => x && !hidden.includes(x))))];
    const catOpts = sel => `<optgroup label="مصاريف">${S.categories.filter(c => c.kind === 'expense').map(c => `<option value="${esc(c.id)}" ${sel === c.id ? 'selected' : ''}>${esc(c.icon + ' ' + c.name)}</option>`).join('')}</optgroup>
      <optgroup label="دخل">${S.categories.filter(c => c.kind === 'income').map(c => `<option value="${esc(c.id)}" ${sel === c.id ? 'selected' : ''}>${esc(c.icon + ' ' + c.name)}</option>`).join('')}</optgroup>
      <option value="__atm" ${sel === '__atm' ? 'selected' : ''}>🏧 سحب من الماكينة (للكاش)</option>
      <option value="__ignore" ${sel === '__ignore' ? 'selected' : ''}>🚫 متسجلهاش</option>`;
    const ruleLabel = r => r.categoryId === '__atm' ? '🏧 سحب من الماكينة' : r.categoryId === '__ignore' ? '🚫 متسجلهاش' : (c => c ? esc(c.icon + ' ' + c.name) : 'تصنيف محذوف')(catById(r.categoryId));
    const testVal = keepTest || { body: '', from: '' };
    openSheet(`<h3>تحكم في الرسايل</h3>

      <div class="sec-title">طريقة التسجيل</div>
      <div class="set-row"><div><div class="t">اسألني قبل ما يسجل</div><div class="d">الرسايل الجديدة تستنى موافقتك بدل ما تتسجل على طول</div></div><button class="btn small ${st.review ? 'primary' : ''}" id="cReview">${st.review ? 'شغّال' : 'مقفول'}</button></div>
      <div class="set-row"><div><div class="t">تجاهل المبالغ الصغيرة</div><div class="d">زي رسوم التحويل (جنيه أو اتنين). سيبها فاضية عشان يسجل كله</div></div><input class="input num mini" id="cMin" inputmode="decimal" placeholder="مثلاً 5" value="${st.minAmount || ''}"></div>
      <div class="set-row"><div><div class="t">السحب من الماكينة</div><div class="d">يتسجل إزاي</div></div><select class="input mini" id="cAtm"><option value="transfer" ${st.atmMode !== 'expense' ? 'selected' : ''}>تحويل للكاش اللي معايا</option><option value="expense" ${st.atmMode === 'expense' ? 'selected' : ''}>مصروف</option></select></div>
      <div class="set-row"><div><div class="t">التحويل بين حساباتي</div><div class="d">خصم من حساب وإيداع في حساب تاني بنفس المبلغ خلال ربع ساعة = تحويل واحد</div></div><button class="btn small ${st.pair ? 'primary' : ''}" id="cPair">${st.pair ? 'شغّال' : 'مقفول'}</button></div>

      <div class="sec-title">الكروت</div>
      <p class="hint">كل كارت أو حساب بيتعرف من آخر 4 أرقام في الرسالة، وعملياته بتروح للحساب اللي تختاره هنا مهما كانت الماكينة أو البنك اللي سحبت منه.</p>
      ${cards.length ? cards.map(cd => { const o = cardOwner(cd); const ign = (st.ignored || []).includes('card:' + cd);
        return `<div class="card-row"><div class="card-info"><div class="t">كارت <span class="num">•••• ${esc(cd)}</span></div><div class="d">${S.txns.filter(t => t.smsCard === cd).length} عملية</div></div>
          <select class="input mini" data-card="${esc(cd)}">${o || ign ? '' : '<option value="" selected>اختار حساب</option>'}${S.accounts.map(a => `<option value="${esc(a.id)}" ${!ign && o && o.id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="__ignore" ${ign ? 'selected' : ''}>🚫 تجاهل رسايله</option></select>
          <button class="icon-btn sm" data-cedit="${esc(cd)}" aria-label="تعديل رقم الكارت">✎</button><button class="icon-btn sm no" data-cdel="${esc(cd)}" aria-label="شيل الكارت">✕</button></div>`; }).join('')
        : '<p class="hint">لسه مفيش كروت. ضيف كارت تحت، أو أول رسالة فيها رقم كارت هيظهر هنا لوحده.</p>'}
      <div class="rule-add"><input class="input num" id="cNew" inputmode="numeric" maxlength="4" placeholder="آخر 4 أرقام، مثلاً 3195"><select class="input" id="cNewAcc">${accOpts(S.settings.defaultAccount)}</select><button class="btn small primary" id="cAdd">ضيف كارت</button></div>

      <div class="sec-title">الجهات</div>
      ${pids.length ? pids.map(pid => { const o = owner(pid); const ign = (st.ignored || []).includes(pid);
        return `<div class="card-row"><div class="card-info"><div class="t">${esc(senderLabel(pid))}</div><div class="d">${S.txns.filter(t => t.smsFrom === pid).length} عملية</div></div>
          <select class="input mini" data-sender="${esc(pid)}">${o || ign ? '' : '<option value="" selected>اختار حساب</option>'}${S.accounts.map(a => `<option value="${esc(a.id)}" ${!ign && o && o.id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="__ignore" ${ign ? 'selected' : ''}>🚫 تجاهل رسايلها</option></select>
          <button class="icon-btn sm" data-sedit="${esc(pid)}" aria-label="تعديل الجهة">✎</button><button class="icon-btn sm no" data-sdel="${esc(pid)}" aria-label="شيل الجهة">✕</button></div>`; }).join('')
        : '<p class="hint">لسه مفيش جهات. أول ما رسالة من بنك أو محفظة تتقري هتظهر هنا، وتقدر تختار تروح لأنهي حساب أو تتجاهلها.</p>'}

      <div class="sec-title">قواعدك</div>
      <p class="hint">لو اسم المحل أو نص الرسالة فيه الكلمة، يتحط في التصنيف ده أو ميتسجلش خالص. ولما تغيّر تصنيف عملية جت من رسالة، القاعدة بتتعمل لوحدها.</p>
      ${S.smsRules.length ? S.smsRules.map(r => `<div class="set-row"><div><div class="t">«${esc(r.match)}»</div><div class="d">← ${ruleLabel(r)}</div></div><button class="btn small danger" data-rdel="${esc(r.id)}">حذف</button></div>`).join('') : ''}
      <div class="rule-add"><input class="input" id="rMatch" placeholder="كلمة، مثلاً: CARREFOUR أو اسم شخص"><select class="input" id="rCat">${catOpts('food')}</select><button class="btn small primary" id="rAdd">ضيف</button></div>

      <div class="sec-title">جرّب رسالة</div>
      <p class="hint">الصق رسالة وشوف هتتقري إزاي من غير ما تتسجل.</p>
      <textarea class="input" id="tBody" rows="3" placeholder="الصق الرسالة هنا">${esc(testVal.body)}</textarea>
      <div class="rule-add"><input class="input" id="tFrom" placeholder="اسم المرسل، مثلاً CIB (اختياري)" value="${esc(testVal.from)}"><button class="btn small primary" id="tRun">جرّب</button></div>
      <div id="tOut"></div>

      <div class="actions" style="margin-top:14px"><button class="btn primary" id="cDone">تمام</button></div>`, sh => {
      const redraw = () => { const sc = sh.scrollTop; smsControlSheet({ body: $('#tBody', sh).value, from: $('#tFrom', sh).value }); const n = $('.sheet'); if (n) n.scrollTop = sc; };
      $('#cDone', sh).onclick = () => { closeSheet(); render(); };
      $('#cReview', sh).onclick = () => { st.review = !st.review; save(); redraw(); };
      $('#cPair', sh).onclick = () => { st.pair = !st.pair; save(); redraw(); };
      $('#cMin', sh).onchange = e => { st.minAmount = Math.max(0, numIn(e.target.value)); save(); toast(st.minAmount ? `هيتجاهل أي مبلغ أقل من ${fmt(st.minAmount)}` : 'هيسجل كل المبالغ'); };
      $('#cAtm', sh).onchange = e => { st.atmMode = e.target.value; save(); toast('اتحفظ. ده للرسايل الجاية'); };
      // تعديل جهه: اسمها اللي يظهر والحساب
      $$('[data-sedit]', sh).forEach(b => b.onclick = () => {
        const pid = b.dataset.sedit; const o = owner(pid); const ign = (st.ignored || []).includes(pid);
        openSheet(`<h3>تعديل الجهة</h3>
          <div class="field"><label for="seName">الاسم اللي يظهر</label><input class="input" id="seName" value="${esc(senderLabel(pid))}"></div>
          <div class="field"><label for="seAcc">رسايلها تتسجل على</label><select class="input" id="seAcc">${S.accounts.map(a => `<option value="${esc(a.id)}" ${!ign && o && o.id === a.id ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}<option value="__ignore" ${ign ? 'selected' : ''}>🚫 تجاهل رسايلها</option></select></div>
          <p class="hint">المرسل في الرسايل: <span class="num">${esc(pid.replace(/^sender:/, ''))}</span></p>
          <div class="actions"><button class="btn" id="seNo">رجوع</button><button class="btn primary" id="seOk">حفظ</button></div>`, sh2 => {
          $('#seNo', sh2).onclick = () => smsControlSheet();
          $('#seOk', sh2).onclick = () => {
            const name = $('#seName', sh2).value.trim();
            const def = (() => { const p0 = MasroofySms.PROVIDERS.find(x => x.id === pid); return p0 ? p0.name : pid.replace(/^sender:/, ''); })();
            if (name && name !== def) st.senderNames[pid] = name; else delete st.senderNames[pid];
            const target = $('#seAcc', sh2).value;
            S.accounts.forEach(a => { a.smsSenders = (a.smsSenders || []).filter(x => x !== pid); });
            st.ignored = (st.ignored || []).filter(x => x !== pid); delete st.senderMap[pid];
            let moved = 0;
            if (target === '__ignore') st.ignored.push(pid);
            else { const a = accById(target); a.smsSenders = a.smsSenders || []; a.smsSenders.push(pid); st.senderMap[pid] = a.id; moved = moveSenderTxns(pid, a.id); }
            save(); toast(`اتعدلت «${esc(senderLabel(pid))}»${moved ? ` · اتنقل ${moved} عملية` : ''}`); smsControlSheet();
          };
        });
      });
      // شيل جهه: عملياتها القديمه زي ما هي، ولو جت منها رساله تانيه هترجع تظهر
      $$('[data-sdel]', sh).forEach(b => b.onclick = () => {
        const pid = b.dataset.sdel;
        const before = JSON.stringify({ accounts: S.accounts, sms: st });
        S.accounts.forEach(a => { a.smsSenders = (a.smsSenders || []).filter(x => x !== pid); });
        st.ignored = (st.ignored || []).filter(x => x !== pid); delete st.senderMap[pid]; delete st.senderNames[pid];
        if (!st.hiddenSenders.includes(pid)) st.hiddenSenders.push(pid);
        save(); redraw();
        toast(`اتشالت «${esc(senderLabel(pid))}»`, 'تراجع', () => { const b2 = JSON.parse(before); S.accounts = b2.accounts; S.settings.sms = b2.sms; save(); smsControlSheet(); });
      });
      $$('[data-sender]', sh).forEach(sel => sel.onchange = () => {
        const pid = sel.dataset.sender, target = sel.value; if (!target) return;
        S.accounts.forEach(a => { a.smsSenders = (a.smsSenders || []).filter(x => x !== pid); });
        st.ignored = (st.ignored || []).filter(x => x !== pid);
        delete st.senderMap[pid];
        if (target === '__ignore') { st.ignored.push(pid); save(); toast(`مش هيسجل رسايل «${esc(senderLabel(pid))}» تاني`); return redraw(); }
        const a = accById(target); a.smsSenders = a.smsSenders || []; a.smsSenders.push(pid);
        st.senderMap[pid] = a.id;
        const moved = moveSenderTxns(pid, a.id);
        save(); toast(`رسايل «${esc(senderLabel(pid))}» هتروح لـ «${esc(a.name)}»${moved ? ` · اتنقل ${moved} عملية قديمة` : ''}`); redraw();
      });
      $$('[data-card]', sh).forEach(sel => sel.onchange = () => {
        const cd = sel.dataset.card, target = sel.value; if (!target) return;
        st.ignored = (st.ignored || []).filter(x => x !== 'card:' + cd);
        if (target === '__ignore') { S.accounts.forEach(a => { a.cards = (a.cards || []).filter(x => x !== cd); a.manualCards = (a.manualCards || []).filter(x => x !== cd); }); st.ignored.push('card:' + cd); save(); toast(`مش هيسجل رسايل الكارت ${esc(cd)} تاني`); return redraw(); }
        const moved = linkCard(cd, target);
        save(); toast(`الكارت ${esc(cd)} بقى على «${esc(accById(target).name)}»${moved ? ` · اتنقل ${moved} عملية` : ''}`); redraw();
      });
      // إضافه كارت
      $('#cAdd', sh).onclick = () => {
        const cd = (N($('#cNew', sh).value).match(/\d/g) || []).join('');
        if (cd.length !== 4) { toast('اكتب آخر 4 أرقام من الكارت'); $('#cNew', sh).focus(); return; }
        const accId = $('#cNewAcc', sh).value;
        if (cardOwner(cd) && cardOwner(cd).id === accId) { toast(`الكارت ${esc(cd)} موجود فعلاً على الحساب ده`); return; }
        st.ignored = (st.ignored || []).filter(x => x !== 'card:' + cd);
        const moved = linkCard(cd, accId);
        save(); toast(`اتضاف الكارت ${esc(cd)} على «${esc(accById(accId).name)}»${moved ? ` · اتنقل ${moved} عملية` : ''}`); redraw();
      };
      // شيل كارت: الرسايل الجايه بيه هترجع للاختيار التلقائي، وعملياته القديمه زي ما هي
      $$('[data-cdel]', sh).forEach(b => b.onclick = () => {
        const cd = b.dataset.cdel;
        const before = JSON.stringify({ accounts: S.accounts, ignored: st.ignored });
        S.accounts.forEach(a => { a.cards = (a.cards || []).filter(x => x !== cd); a.manualCards = (a.manualCards || []).filter(x => x !== cd); });
        st.ignored = (st.ignored || []).filter(x => x !== 'card:' + cd);
        save(); redraw();
        toast(`اتشال الكارت ${esc(cd)}`, 'تراجع', () => { const b2 = JSON.parse(before); S.accounts = b2.accounts; st.ignored = b2.ignored; save(); redraw(); });
      });
      // تعديل رقم كارت (لو اتكتب غلط أو الكارت اتجدد)
      $$('[data-cedit]', sh).forEach(b => b.onclick = () => {
        const old = b.dataset.cedit; const o = cardOwner(old);
        const back = () => smsControlSheet({ body: '', from: '' });
        openSheet(`<h3>تعديل الكارت ${esc(old)}</h3>
          <div class="field"><label for="ceNum">آخر 4 أرقام</label><input class="input num amount-input" id="ceNum" inputmode="numeric" maxlength="4" value="${esc(old)}"></div>
          <div class="field"><label for="ceAcc">على حساب</label><select class="input" id="ceAcc">${accOpts(o ? o.id : S.settings.defaultAccount)}</select></div>
          <label class="check-row"><input type="checkbox" id="ceMove" checked> العمليات القديمة اللي جت بالرقم ده تاخد الرقم الجديد</label>
          <div class="actions"><button class="btn" id="ceNo">رجوع</button><button class="btn primary" id="ceOk">حفظ</button></div>`, sh2 => {
          $('#ceNo', sh2).onclick = back;
          $('#ceOk', sh2).onclick = () => {
            const cd = (N($('#ceNum', sh2).value).match(/\d/g) || []).join('');
            if (cd.length !== 4) { toast('اكتب آخر 4 أرقام من الكارت'); return; }
            const accId = $('#ceAcc', sh2).value;
            const ign = (st.ignored || []).includes('card:' + old);
            S.accounts.forEach(a => { a.cards = (a.cards || []).filter(x => x !== old); a.manualCards = (a.manualCards || []).filter(x => x !== old); });
            if ($('#ceMove', sh2).checked) S.txns.forEach(t => { if (t.smsCard === old) t.smsCard = cd; });
            st.ignored = (st.ignored || []).filter(x => x !== 'card:' + old && x !== 'card:' + cd);
            let moved = 0;
            if (ign) st.ignored.push('card:' + cd); else moved = linkCard(cd, accId);
            save(); toast(`اتعدل الكارت ${esc(old)} لـ ${esc(cd)} على «${esc(accById(accId).name)}»${moved ? ` · اتنقل ${moved} عملية` : ''}`);
            back();
          };
        });
      });
      $$('[data-rdel]', sh).forEach(b => b.onclick = () => { S.smsRules = S.smsRules.filter(r => r.id !== b.dataset.rdel); save(); redraw(); });
      $('#rAdd', sh).onclick = () => {
        const match = $('#rMatch', sh).value.trim(); const cat = $('#rCat', sh).value;
        if (N(match).length < 2) { toast('اكتب كلمة من حرفين على الأقل'); return; }
        upsertRule(match, cat);
        // نطبّقها على اللي اتسجل قبل كده من الرسايل
        let n = 0; const c = catById(cat);
        if (c) S.txns.forEach(t => { if (t.source === 'sms' && t.type === c.kind && t.categoryId !== c.id && N((t.merchant || '') + ' ' + (t.sms || '')).includes(N(match))) { t.categoryId = c.id; n++; } });
        // قاعدة سحب: العمليات القديمه اللي فيها الكلمه تبقى تحويل للكاش
        if (cat === '__atm') { const cash = S.accounts.find(a => a.type === 'cash'); if (cash) S.txns.forEach(t => { if (t.source === 'sms' && t.type === 'expense' && t.accountId !== cash.id && N((t.merchant || '') + ' ' + (t.sms || '')).includes(N(match))) { Object.assign(t, { type: 'transfer', toAccountId: cash.id, categoryId: null, note: 'سحب من الماكينة' + (t.merchant ? ' · ' + t.merchant : '') }); n++; } }); }
        save(); toast(cat === '__ignore' ? 'الرسايل الجاية اللي فيها الكلمة دي مش هتتسجل' : `اتضافت القاعدة${n ? ` واتطبقت على ${n} عملية قديمة` : ''}`); redraw();
      };
      $('#tRun', sh).onclick = () => {
        const body = $('#tBody', sh).value.trim(); const from = $('#tFrom', sh).value.trim();
        const out = $('#tOut', sh);
        if (!body) { out.innerHTML = '<div class="test-out">الصق رسالة الأول.</div>'; return; }
        const a = analyzeSms({ address: from, body, date: Date.now() }, { dry: true, pasted: !from });
        if (a.skip) { out.innerHTML = `<div class="test-out bad">✕ مش هتتسجل: ${esc(a.skip)}</div>`; return; }
        const r = a.rec; const c = catById(r.categoryId); const to = accById(r.toAccountId);
        const typeName = { expense: 'مصروف', income: 'دخل', transfer: 'تحويل' }[r.type];
        out.innerHTML = `<div class="test-out good">✓ هتتسجل كده:<br>
          <b>${typeName}</b> · <b class="num">${fmt(r.amount)}</b> ${esc(S.settings.currency)}<br>
          ${r.type === 'transfer' ? `من «${esc(a.acc.name)}» لـ «${esc(to ? to.name : '')}»` : `${esc(c ? c.icon + ' ' + c.name : '')} · ${r.type === 'income' ? 'على' : 'من'} «${esc(a.acc.name)}»${a.acc.isNew ? ' (هيتعمل حساب جديد)' : ''}`}<br>
          ${r.note ? `ملاحظة: ${esc(r.note)}<br>` : ''}${a.p.balance != null ? `الرصيد في الرسالة: <span class="num">${fmt(a.p.balance)}</span><br>` : ''}${a.rule ? `بسبب قاعدتك «${esc(a.rule.match)}»` : ''}</div>`;
      };
      if (keepTest && keepTest.body) $('#tRun', sh).onclick();
    });
  }

  // أزرار الويدجت بتفتح التطبيق بلينك: masroofy://voice أو masroofy://add
  let lastWidget = { a: '', t: 0 };
  function handleWidgetUrl(url) {
    const a = String(url || '').replace(/^masroofy:\/\//, '').replace(/\/+$/, '');
    if (!/^(voice|add|open)$/.test(a)) return;
    const now = Date.now();
    if (a === lastWidget.a && now - lastWidget.t < 2000) return;
    lastWidget = { a, t: now };
    closeSheet();
    if (a === 'voice') { if (view !== 'home') go('home'); setTimeout(() => { if (!micBtn.classList.contains('listening')) micBtn.click(); }, 400); }
    else if (a === 'add') setTimeout(() => openTxSheet(null), 150);
  }

  /* ---------- التنبيهات ---------- */
  const notifPlugin = () => plugin('LocalNotifications');
  const WEEKDAYS = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت']; // weekday في الإشعارات: 1 = الأحد
  function timeLabel(h, m) { const pm = h >= 12; const hh = h % 12 || 12; return `${hh}:${String(m).padStart(2, '0')} ${pm ? 'م' : 'ص'}`; }
  function reminderLabel(r) {
    const t = timeLabel(r.hour, r.minute);
    if (r.kind === 'weekly') return `كل أسبوع يوم ${WEEKDAYS[(r.weekday || 1) - 1]} ${t}`;
    if (r.kind === 'monthly') return `يوم ${r.day} كل شهر ${t}`;
    if (r.kind === 'once') return `مرة واحدة ${r.date || ''} ${t}`;
    return `كل يوم ${t}`;
  }

  // بيمسح كل التنبيهات المتسجله ويسجل اللي شغّال من جديد
  async function scheduleReminders() {
    const LN = notifPlugin(); if (!LN) return;
    const nt = S.settings.notify;
    try {
      const list = !nt.enabled ? [] : nt.reminders.filter(r => r.on).map(r => {
        const n = { id: r.nid, title: r.title, body: r.body || 'دوس عشان تفتح مصروفي', extra: { url: 'masroofy://' + (r.action === 'voice' ? 'voice' : 'open') }, schedule: { allowWhileIdle: true } };
        if (r.kind === 'once') {
          const at = new Date(`${r.date}T${String(r.hour).padStart(2, '0')}:${String(r.minute).padStart(2, '0')}:00`);
          if (!(at > new Date())) return null;
          n.schedule.at = at;
        } else {
          const on = { hour: r.hour, minute: r.minute };
          if (r.kind === 'weekly') on.weekday = r.weekday;
          if (r.kind === 'monthly') on.day = r.day;
          n.schedule.on = on;
        }
        return n;
      }).filter(Boolean);
      const pending = ((await LN.getPending()) || {}).notifications || [];
      const sig = JSON.stringify(list), same = pending.length === list.length && list.every(n => pending.some(x => x.id === n.id));
      if (same && nt.sig === sig) return;
      if (pending.length) await LN.cancel({ notifications: pending.map(n => ({ id: n.id })) });
      if (list.length) await LN.schedule({ notifications: list });
      nt.sig = sig; markDirty();
    } catch (e) { /* ignore */ }
  }

  async function notifyNow(title, body, url) {
    const LN = notifPlugin(); if (!LN || !S.settings.notify.enabled) return;
    try { await LN.schedule({ notifications: [{ id: 8000 + Math.floor(Math.random() * 100000), title, body, extra: { url: url || 'masroofy://open' } }] }); } catch (e) { /* ignore */ }
  }

  // بعد كل حفظ: الميزانيه عدّت 80% أو 100%؟ وفيه مصروف كبير جديد؟
  function checkAlerts() {
    const nt = S.settings.notify;
    if (!nt.enabled || !notifPlugin()) return;
    const mon = iso(new Date()).slice(0, 7);
    if (!nt.sent || nt.sent.month !== mon) nt.sent = { month: mon };
    let changed = false;
    if (nt.budget && S.budget.monthly > 0) {
      const spent = S.txns.filter(t => myExp(t) && t.date.slice(0, 7) === mon).reduce((x, t) => x + t.amount, 0);
      const pct = spent / S.budget.monthly * 100;
      if (pct >= 100 && !nt.sent.b100) { nt.sent.b100 = nt.sent.b80 = true; changed = true; notifyNow('عديت ميزانية الشهر', `صرفت ${fmt(spent)} من ${fmt(S.budget.monthly)} ${S.settings.currency}`); }
      else if (pct >= 80 && !nt.sent.b80) { nt.sent.b80 = true; changed = true; notifyNow(`صرفت ${Math.round(pct)}% من ميزانية الشهر`, `فاضل ${fmt(S.budget.monthly - spent)} ${S.settings.currency}`); }
    }
    if (nt.budget) {
      S.limits.filter(l => l.on !== false && l.amount > 0).forEach(l => {
        const key = l.id + '_' + periodStart(l.period);
        const v = limitSpent(l), pct = v / l.amount * 100;
        if (pct >= 100 && !nt.sent['l100_' + key]) { nt.sent['l100_' + key] = nt.sent['l80_' + key] = true; changed = true; notifyNow(`عديت ليميت ${l.name} ${PERIOD_NOW[l.period]}`, `صرفت ${fmt(v)} من ${fmt(l.amount)} ${S.settings.currency}`); }
        else if (pct >= 80 && !nt.sent['l80_' + key]) { nt.sent['l80_' + key] = true; changed = true; notifyNow(`${l.name}: صرفت ${Math.round(pct)}% من الليميت`, `فاضلك ${fmt(l.amount - v)} ${PERIOD_NOW[l.period]}`); }
      });
      const by = monthSpentByCat(mon);
      Object.entries(S.catBudgets || {}).forEach(([id, b]) => {
        const c = catById(id); if (!c || !(b > 0)) return;
        const v = by[id] || 0, pct = v / b * 100;
        if (pct >= 100 && !nt.sent['c100_' + id]) { nt.sent['c100_' + id] = nt.sent['c80_' + id] = true; changed = true; notifyNow(`عديت ميزانية ${c.name}`, `صرفت ${fmt(v)} من ${fmt(b)} ${S.settings.currency}`); }
        else if (pct >= 80 && !nt.sent['c80_' + id]) { nt.sent['c80_' + id] = true; changed = true; notifyNow(`${c.icon} ${c.name}: صرفت ${Math.round(pct)}% من ميزانيته`, `فاضل ${fmt(b - v)} ${S.settings.currency}`); }
      });
    }
    const since = nt.lastCheck || 0;
    const fresh = S.txns.filter(t => t.type === 'expense' && Date.parse(t.createdAt || 0) > since);
    if (nt.big > 0) fresh.filter(t => t.amount >= nt.big).slice(0, 3).forEach(t => {
      const c = catById(t.categoryId), a = accById(t.accountId);
      notifyNow(`مصروف كبير: ${fmt(t.amount)} ${S.settings.currency}`, `${c ? c.name : ''}${t.note ? ' · ' + t.note : ''}${a ? ' · من ' + a.name : ''}`);
    });
    const newest = S.txns.reduce((m, t) => Math.max(m, Date.parse(t.createdAt || 0) || 0), since);
    if (newest > since) { nt.lastCheck = newest; changed = true; }
    if (changed) markDirty();
  }

  async function enableNotifications() {
    const LN = notifPlugin(); if (!LN) return false;
    let st = {};
    try { st = await LN.checkPermissions(); if (st.display !== 'granted') st = await LN.requestPermissions(); } catch (e) { /* ignore */ }
    if (st.display !== 'granted') {
      openSheet(`<h3>محتاج إذن الإشعارات</h3><p class="hint" style="font-size:14px">افتح إعدادات التطبيق ← الإشعارات ← فعّلها، وارجع شغّل التنبيهات تاني.</p>
        <div class="actions"><button class="btn" id="nClose">بعدين</button><button class="btn primary" id="nOpen">افتح إعدادات التطبيق</button></div>`, sh => {
        $('#nClose', sh).onclick = closeSheet;
        $('#nOpen', sh).onclick = () => { closeSheet(); const R = smsPlugin(); R && R.openAppSettings && R.openAppSettings().catch(() => {}); };
      });
      return false;
    }
    return true;
  }

  function notifyCard() {
    const nt = S.settings.notify;
    if (!isNative) return `<div class="card"><div class="card-head"><h2>التنبيهات</h2></div><p class="hint">التنبيهات شغالة على نسخة الأندرويد بس.</p></div>`;
    return `<div class="card"><div class="card-head"><h2>التنبيهات</h2><button class="btn small ${nt.enabled ? 'primary' : ''}" id="nMain">${nt.enabled ? 'شغّالة' : 'مقفولة'}</button></div>
      ${nt.enabled ? '' : '<p class="hint">شغّلها عشان يفكرك تسجل الكاش وينبهك لو قربت تخلص الميزانية.</p>'}
      <div class="set-row"><div><div class="t">تنبيه الميزانية</div><div class="d">${S.budget.monthly > 0 || Object.keys(S.catBudgets || {}).length ? 'الشهرية وكل تصنيف: لما توصل 80% ولما تعدّيها' : 'حط ميزانية شهرية فوق، أو ميزانية لكل تصنيف من «خططي»'}</div></div><button class="btn small ${nt.budget ? 'primary' : ''}" id="nBudget">${nt.budget ? 'شغّال' : 'مقفول'}</button></div>
      <div class="set-row"><div><div class="t">تنبيه المصروف الكبير</div><div class="d">أي مصروف أكبر من المبلغ ده. فاضي = مقفول</div></div><input class="input num mini" id="nBig" inputmode="decimal" placeholder="مثلاً 1000" value="${nt.big || ''}"></div>
      <div class="sec-title" style="border-top:0;padding-top:0">التذكيرات</div>
      ${nt.reminders.length ? nt.reminders.map(r => `<div class="card-row ${r.on ? '' : 'off'}"><div class="card-info"><div class="t">${esc(r.title)}</div><div class="d">${esc(reminderLabel(r))}${r.action === 'voice' ? ' · يفتح المايك' : ''}</div></div>
          <button class="btn small ${r.on ? 'primary' : ''}" data-rtog="${esc(r.id)}">${r.on ? 'شغّال' : 'مقفول'}</button>
          <button class="icon-btn sm" data-redit="${esc(r.id)}" aria-label="تعديل التذكير">✎</button><button class="icon-btn sm no" data-rrem="${esc(r.id)}" aria-label="امسح التذكير">✕</button></div>`).join('')
        : '<p class="hint">مفيش تذكيرات.</p>'}
      <div class="actions"><button class="btn primary" id="nAdd">+ ضيف تذكير</button><button class="btn" id="nTest">جرّب إشعار</button></div>
      <p class="hint">لو التذكير بيتأخر، اعمل للتطبيق استثناء من توفير البطارية.</p>
    </div>`;
  }

  function bindNotifyCard(el) {
    const nt = S.settings.notify;
    const main = $('#nMain', el); if (!main) return;
    const after = () => { save(); scheduleReminders(); renderSet(); };
    main.onclick = async () => {
      if (!nt.enabled) { if (!(await enableNotifications())) return; nt.enabled = true; nt.lastCheck = Date.now(); toast('التنبيهات اشتغلت ✓'); }
      else { nt.enabled = false; toast('التنبيهات اتقفلت'); }
      after();
    };
    $('#nBudget', el).onclick = () => { nt.budget = !nt.budget; after(); };
    $('#nBig', el).onchange = e => { nt.big = Math.max(0, numIn(e.target.value)); nt.lastCheck = Date.now(); save(); toast(nt.big ? `هينبهك على أي مصروف من ${fmt(nt.big)} وأكتر` : 'تنبيه المصروف الكبير اتقفل'); };
    $$('[data-rtog]', el).forEach(b => b.onclick = async () => {
      const r = nt.reminders.find(x => x.id === b.dataset.rtog); r.on = !r.on;
      if (r.on && !nt.enabled) { if (await enableNotifications()) { nt.enabled = true; nt.lastCheck = Date.now(); } }
      after();
    });
    $$('[data-redit]', el).forEach(b => b.onclick = () => reminderSheet(nt.reminders.find(x => x.id === b.dataset.redit)));
    $$('[data-rrem]', el).forEach(b => b.onclick = () => {
      const i = nt.reminders.findIndex(x => x.id === b.dataset.rrem); const [gone] = nt.reminders.splice(i, 1);
      after(); toast(`اتمسح «${esc(gone.title)}»`, 'تراجع', () => { nt.reminders.splice(i, 0, gone); after(); });
    });
    $('#nAdd', el).onclick = () => reminderSheet(null);
    $('#nTest', el).onclick = async () => {
      if (!nt.enabled) { if (!(await enableNotifications())) return; nt.enabled = true; nt.lastCheck = Date.now(); after(); }
      await notifyNow('ده إشعار تجربة من مصروفي', 'التنبيهات شغالة ✓');
      toast('اتبعت إشعار. شوف شريط الإشعارات');
    };
  }

  function reminderSheet(r) {
    const nt = S.settings.notify;
    const isNew = !r;
    const d = Object.assign({ title: '', body: '', kind: 'daily', hour: 21, minute: 0, weekday: 6, day: 1, date: iso(new Date()), action: 'open', on: true }, r || {});
    const pad = n => String(n).padStart(2, '0');
    const draw = () => openSheet(`<h3>${isNew ? 'تذكير جديد' : 'تعديل التذكير'}</h3>
      <div class="field"><label for="rmTitle">التذكير</label><input class="input" id="rmTitle" value="${esc(d.title)}" placeholder="مثلاً: ادفع الإيجار، اشحن الرصيد"></div>
      <div class="field"><span class="lbl">بيتكرر</span><div class="seg">${[['daily', 'كل يوم'], ['weekly', 'كل أسبوع'], ['monthly', 'كل شهر'], ['once', 'مرة']].map(([k, n]) => `<button data-kind="${k}" aria-pressed="${d.kind === k}">${n}</button>`).join('')}</div></div>
      <div class="row2">
        ${d.kind === 'weekly' ? `<div class="field"><label for="rmWd">اليوم</label><select class="input" id="rmWd">${WEEKDAYS.map((w, i) => `<option value="${i + 1}" ${d.weekday === i + 1 ? 'selected' : ''}>${w}</option>`).join('')}</select></div>` : ''}
        ${d.kind === 'monthly' ? `<div class="field"><label for="rmDay">يوم كام في الشهر</label><input class="input num" id="rmDay" type="number" min="1" max="28" value="${d.day}"></div>` : ''}
        ${d.kind === 'once' ? `<div class="field"><label for="rmDate">التاريخ</label><input class="input" id="rmDate" type="date" value="${esc(d.date || iso(new Date()))}"></div>` : ''}
        <div class="field"><label for="rmTime">الساعة</label><input class="input" id="rmTime" type="time" value="${pad(d.hour)}:${pad(d.minute)}"></div>
      </div>
      <div class="field"><label for="rmBody">رسالة تحت العنوان (اختياري)</label><input class="input" id="rmBody" value="${esc(d.body || '')}" placeholder="مثلاً: 4000 من انستاباي ١"></div>
      <div class="field"><span class="lbl">لما تدوس عليه</span><div class="seg">${[['open', 'يفتح التطبيق'], ['voice', 'يفتح المايك']].map(([k, n]) => `<button data-act="${k}" aria-pressed="${d.action === k}">${n}</button>`).join('')}</div></div>
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="rmDel">امسح</button>'}<button class="btn primary" id="rmSave">حفظ</button></div>`, sh => {
      const sync = () => {
        d.title = $('#rmTitle', sh).value; d.body = $('#rmBody', sh).value;
        const [h, m] = ($('#rmTime', sh).value || '21:00').split(':').map(Number); d.hour = h; d.minute = m;
        if ($('#rmWd', sh)) d.weekday = +$('#rmWd', sh).value;
        if ($('#rmDay', sh)) d.day = Math.min(28, Math.max(1, +$('#rmDay', sh).value || 1));
        if ($('#rmDate', sh)) d.date = $('#rmDate', sh).value;
      };
      $$('[data-kind]', sh).forEach(b => b.onclick = () => { sync(); d.kind = b.dataset.kind; draw(); });
      $$('[data-act]', sh).forEach(b => b.onclick = () => { d.action = b.dataset.act; $$('[data-act]', sh).forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
      $('#rmSave', sh).onclick = async () => {
        sync();
        if (!d.title.trim()) { toast('اكتب التذكير'); $('#rmTitle', sh).focus(); return; }
        if (d.kind === 'once' && !(new Date(`${d.date}T${pad(d.hour)}:${pad(d.minute)}:00`) > new Date())) { toast('اختار وقت جاي مش فات'); return; }
        d.title = d.title.trim();
        if (isNew) { d.id = uid(); d.nid = 7200 + Math.floor(Math.random() * 90000); d.on = true; nt.reminders.push(d); }
        else Object.assign(r, d);
        if (!nt.enabled) { if (await enableNotifications()) { nt.enabled = true; nt.lastCheck = Date.now(); } }
        save(); await scheduleReminders(); closeSheet(); if (view === 'set') renderSet();
        toast(`${isNew ? 'اتضاف' : 'اتعدل'} التذكير: ${esc(reminderLabel(d))}${nt.enabled ? '' : ' (التنبيهات مقفولة)'}`);
      };
      const del = $('#rmDel', sh);
      if (del) del.onclick = () => { nt.reminders = nt.reminders.filter(x => x.id !== r.id); save(); scheduleReminders(); closeSheet(); renderSet(); toast('اتمسح التذكير'); };
    });
    draw();
  }

  /* ---------- الليميتس: حد للصرف على حاجه معينه (تصنيف أو كلمات) في اليوم/الأسبوع/الشهر ---------- */
  const PERIODS = { day: 'اليوم', week: 'الأسبوع', month: 'الشهر' };
  const PERIOD_NOW = { day: 'النهارده', week: 'الأسبوع ده', month: 'الشهر ده' };
  function periodStart(period, now) {
    now = now || new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (period === 'week') d.setDate(d.getDate() - ((d.getDay() + 1) % 7)); // الأسبوع بيبدأ السبت
    if (period === 'month') d.setDate(1);
    return iso(d);
  }
  function limitMatches(l, t) {
    if (!myExp(t)) return false;
    if (l.catId && t.categoryId === l.catId) return true;
    const words = (l.words || []).map(w => N(w)).filter(Boolean);
    if (!words.length) return false;
    const hay = ' ' + N([t.note, t.merchant, t.text].filter(Boolean).join(' ')) + ' ';
    return words.some(w => hay.includes(w));
  }
  function limitSpent(l, now) {
    const from = periodStart(l.period, now), to = iso(now || new Date());
    return S.txns.filter(t => t.date >= from && t.date <= to && limitMatches(l, t)).reduce((x, t) => x + t.amount, 0);
  }
  function limitTarget(l) {
    const c = l.catId && catById(l.catId);
    return [c ? c.icon + ' ' + c.name : '', (l.words || []).length ? '«' + l.words.join('، ') + '»' : ''].filter(Boolean).join(' + ');
  }
  function limitRow(l, compact) {
    const v = limitSpent(l), pct = l.amount > 0 ? v / l.amount * 100 : 0;
    const color = pct >= 100 ? 'var(--bad)' : pct >= 80 ? 'var(--warn)' : 'var(--blue)';
    return `<button class="cat-bar lim-row ${l.on === false ? 'off' : ''}" data-limit="${esc(l.id)}">
      <span class="cb-top"><span>${esc(l.name)} <span class="cb-n">· ${PERIOD_NOW[l.period]}</span></span><span><b class="num">${fmt(v)}</b> <span class="cb-n">من ${fmt(l.amount)}</span></span></span>
      <span class="cb-track"><i style="width:${Math.min(100, pct).toFixed(1)}%;background:${color}"></i></span>
      ${compact ? '' : `<span class="cb-n">${v > l.amount ? `⚠️ عديت الليميت بـ ${fmt(v - l.amount)}` : `فاضل ${fmt(l.amount - v)}`}${l.on === false ? ' · متوقف' : ''}</span>`}</button>`;
  }
  // بعد ما عمليه تتسجل: لو قربت أو عدّت ليميت نقولك على طول
  function limitNotice(recs) {
    const hits = [];
    S.limits.filter(l => l.on !== false && l.amount > 0).forEach(l => {
      if (!recs.some(r => limitMatches(l, r))) return;
      const v = limitSpent(l), pct = v / l.amount * 100;
      if (pct >= 100) hits.push(`⚠️ عديت ليميت ${esc(l.name)} ${PERIOD_NOW[l.period]} (${fmt(v)} من ${fmt(l.amount)})`);
      else if (pct >= 80) hits.push(`${esc(l.name)}: فاضلك ${fmt(l.amount - v)} ${PERIOD_NOW[l.period]}`);
    });
    return hits.length ? '<br>' + hits.join('<br>') : '';
  }

  function limitSheet(l, preset) {
    const isNew = !l;
    const d = Object.assign({ name: '', catId: '', words: [], amount: '', period: 'week', on: true }, preset || {}, l || {});
    const draw = () => openSheet(`<h3>${isNew ? 'ليميت جديد' : 'تعديل الليميت'}</h3>
      <div class="field"><label for="lmName">الاسم</label><input class="input" id="lmName" value="${esc(d.name)}" placeholder="مثلاً: سناكس، قهوة، سجاير"></div>
      <div class="field"><label for="lmCat">على تصنيف</label><select class="input" id="lmCat"><option value="">— من غير تصنيف —</option>${S.categories.filter(c => c.kind === 'expense').map(c => `<option value="${esc(c.id)}" ${d.catId === c.id ? 'selected' : ''}>${esc(c.icon + ' ' + c.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="lmWords">و/أو أي عملية فيها الكلام ده (افصل بفاصلة)</label><input class="input" id="lmWords" value="${esc((d.words || []).join('، '))}" placeholder="مثلاً: قهوه، ستاربكس، كوستا"></div>
      <div class="row2"><div class="field"><label for="lmAmount">الحد</label><input class="input num" id="lmAmount" inputmode="decimal" value="${d.amount}" placeholder="مثلاً 300"></div>
        <div class="field"><span class="lbl">في</span><div class="seg">${Object.entries(PERIODS).map(([k, n]) => `<button data-per="${k}" aria-pressed="${d.period === k}">${n}</button>`).join('')}</div></div></div>
      <p class="hint" id="lmInfo"></p>
      ${isNew ? '' : `<label class="check-row"><input type="checkbox" id="lmOn" ${d.on !== false ? 'checked' : ''}> شغّال</label>`}
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="lmDel">امسح</button>'}<button class="btn primary" id="lmSave">حفظ</button></div>`, sh => {
      const sync = () => { d.name = $('#lmName', sh).value.trim(); d.catId = $('#lmCat', sh).value; d.words = $('#lmWords', sh).value.split(/[،,]/).map(x => x.trim()).filter(Boolean); d.amount = $('#lmAmount', sh).value; };
      const info = () => { sync(); const tmp = { catId: d.catId, words: d.words, period: d.period }; const v = (d.catId || d.words.length) ? limitSpent(tmp) : 0; $('#lmInfo', sh).textContent = d.catId || d.words.length ? `صرفت عليها ${fmt(v)} ${PERIOD_NOW[d.period]}.` : 'اختار تصنيف أو اكتب كلام عشان نعرف نحسب.'; };
      ['#lmCat', '#lmWords'].forEach(x => $(x, sh).addEventListener('input', info)); $('#lmCat', sh).addEventListener('change', info); info();
      $('#lmCat', sh).addEventListener('change', () => { const c = catById($('#lmCat', sh).value); if (c && !$('#lmName', sh).value.trim()) $('#lmName', sh).value = c.name; });
      $$('[data-per]', sh).forEach(b => b.onclick = () => { sync(); d.period = b.dataset.per; draw(); });
      $('#lmSave', sh).onclick = () => {
        sync();
        const amount = numIn(d.amount);
        if (!d.catId && !d.words.length) { toast('اختار تصنيف أو اكتب كلام'); return; }
        if (!(amount > 0)) { toast('اكتب الحد'); return; }
        const name = d.name || (catById(d.catId) || {}).name || d.words[0];
        const rec = { name, catId: d.catId, words: d.words, amount, period: d.period, on: $('#lmOn', sh) ? $('#lmOn', sh).checked : true };
        if (isNew) S.limits.push(Object.assign({ id: uid() }, rec)); else Object.assign(l, rec);
        save(); closeSheet(); render(); toast(`${isNew ? 'اتضاف' : 'اتعدل'} ليميت ${esc(name)}: ${fmt(amount)} في ${PERIODS[d.period]}`);
      };
      const del = $('#lmDel', sh);
      if (del) del.onclick = () => { const i = S.limits.indexOf(l); S.limits.splice(i, 1); save(); closeSheet(); render(); toast(`اتمسح ليميت ${esc(l.name)}`, 'تراجع', () => { S.limits.splice(i, 0, l); save(); render(); }); };
    });
    draw();
  }

  function limitsCard(compact) {
    const list = S.limits;
    if (compact && !list.length) return '';
    return `<div class="card">
      <div class="card-head"><h2>الليميتس</h2><button class="link" id="${compact ? 'limGo' : 'limAdd'}">${compact ? 'كلهم' : '+ ليميت'}</button></div>
      ${list.length ? list.filter(l => !compact || l.on !== false).map(l => limitRow(l, compact)).join('')
        : `<p class="hint">حط حد لأي حاجة بتصرف عليها كتير، في اليوم أو الأسبوع أو الشهر. هينبهك أول ما تقرب منه.</p>
           <div class="actions"><button class="btn" id="limSnacks">🍫 ليميت للسناكس</button><button class="btn" id="limCoffee">☕ ليميت للقهوة</button></div>`}
    </div>`;
  }
  function bindLimits(el) {
    $$('[data-limit]', el).forEach(b => b.onclick = () => limitSheet(S.limits.find(l => l.id === b.dataset.limit)));
    const add = $('#limAdd', el); if (add) add.onclick = () => limitSheet(null);
    const goP = $('#limGo', el); if (goP) goP.onclick = () => go('plan');
    const sn = $('#limSnacks', el); if (sn) sn.onclick = () => limitSheet(null, { name: 'سناكس', catId: 'snacks', amount: 300, period: 'week' });
    const cf = $('#limCoffee', el); if (cf) cf.onclick = () => limitSheet(null, { name: 'قهوة', words: ['قهوه', 'كافيه', 'ستاربكس', 'كوستا', 'coffee'], amount: 400, period: 'month' });
  }

  /* ---------- خططي: ميزانية التصنيفات، السلف، الجمعيات، الأهداف ---------- */
  const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate();
  const ymOf = d => d.slice(0, 7);
  const ymAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const ymDiff = (a, b) => { const [ay, am] = a.split('-').map(Number); const [by, bm] = b.split('-').map(Number); return (by - ay) * 12 + (bm - am); };
  const ymLabel = ym => { const [y, m] = ym.split('-').map(Number); return `${MONTHS[m - 1]} ${y}`; };
  // بيفهم 8,000 و ٨٠٠٠ و «ألف ونص»، وبيحافظ على السالب
  const parseNum = v => (/^\s*[-−]/.test(String(v || '')) ? -1 : 1) * numIn(v);
  const numIn = v => parseFloat(MasroofyParser.wordsToNumbers(N(String(v || ''))).replace(/[^\d.]/g, '')) || 0;
  const accOptsNone = (sel, noneLabel) => `<option value="">${esc(noneLabel)}</option>` + S.accounts.map(a => `<option value="${esc(a.id)}" ${a.id === sel ? 'selected' : ''}>${esc(a.name)}</option>`).join('');

  function monthSpentByCat(ym) {
    const o = {};
    S.txns.forEach(t => { if (myExp(t) && ymOf(t.date) === ym) o[t.categoryId] = (o[t.categoryId] || 0) + t.amount; });
    return o;
  }
  function projection(ym, spent) {
    const now = new Date(); const curYm = iso(now).slice(0, 7);
    if (ym !== curYm) return null;
    const d = now.getDate(); const dim = daysInMonth(now.getFullYear(), now.getMonth());
    return d >= 3 ? spent / d * dim : null;
  }
  const debtPaid = d => (d.payments || []).reduce((x, p) => x + p.amount, 0);
  const debtLeft = d => Math.max(0, d.amount - debtPaid(d));
  // تسجيل حركه على حساب (اختياري) للسلف والجمعيات
  function addTxn(type, amount, accountId, categoryId, note, date) {
    if (!accountId) return null;
    const t = { id: uid(), type, amount, categoryId, accountId, toAccountId: null, date: date || today(), note, createdAt: new Date().toISOString(), source: 'manual' };
    S.txns.push(t); return t.id;
  }

  function renderPlan() {
    const el = $('#v-plan');
    const ym = iso(new Date()).slice(0, 7);
    const spentBy = monthSpentByCat(ym);
    const budgets = S.catBudgets || {};
    const budgeted = S.categories.filter(c => c.kind === 'expense' && budgets[c.id] > 0);
    const totalSpent = Object.values(spentBy).reduce((x, v) => x + v, 0);
    const proj = projection(ym, totalSpent);
    const open = S.debts.filter(d => debtLeft(d) > 0.009);
    const lent = open.filter(d => d.dir === 'lent').reduce((x, d) => x + debtLeft(d), 0);
    const owed = open.filter(d => d.dir === 'borrowed').reduce((x, d) => x + debtLeft(d), 0);
    const closedN = S.debts.length - open.length;
    const cur$ = esc(S.settings.currency);
    const bar = (v, max, color) => `<span class="cb-track"><i style="width:${Math.min(100, max > 0 ? v / max * 100 : 0).toFixed(1)}%;background:${color}"></i></span>`;

    el.innerHTML = limitsCard(false) + clientsCard() + `
      <div class="card">
        <div class="card-head"><h2>ميزانية التصنيفات</h2><button class="link" id="pbEdit">${budgeted.length ? 'عدّل' : '+ حط ميزانيات'}</button></div>
        <div class="plan-sum"><div><div class="k">صرفت الشهر ده</div><div class="v num">${fmt(totalSpent)}</div></div>${proj ? `<div><div class="k">بالمعدل ده هتقفل الشهر على</div><div class="v num">${fmt(Math.round(proj))}</div></div>` : ''}</div>
        ${budgeted.length ? budgeted.map(c => { const v = spentBy[c.id] || 0, b = budgets[c.id], pct = v / b * 100;
          const p = projection(ym, v); const color = pct >= 100 ? 'var(--bad)' : pct >= 80 ? 'var(--warn)' : c.color;
          return `<button class="cat-bar" data-pcat="${esc(c.id)}"><span class="cb-top"><span>${esc(c.icon)} ${esc(c.name)} <span class="cb-n">· ${Math.round(pct)}%</span></span><span><b class="num">${fmt(v)}</b> <span class="cb-n">من ${fmt(b)}</span></span></span>${bar(v, b, color)}
            <span class="cb-n">${v > b ? `عديتها بـ ${fmt(v - b)}` : `فاضل ${fmt(b - v)}`}${p && p > b && v <= b ? ` · بالمعدل ده هتعديها بـ ${fmt(Math.round(p - b))}` : ''}</span></button>`; }).join('')
          : '<p class="hint">حط حد لكل تصنيف (زي الأكل 3,000 والمواصلات 800) وهينبهك لما تقرب منه، ويقولك هتقفل الشهر على كام.</p>'}
      </div>

      <div class="card">
        <div class="card-head"><h2>السلف</h2><button class="link" id="pdAdd">+ سلفة</button></div>
        <div class="plan-sum"><div><div class="k">ليك عند الناس</div><div class="v num" style="color:var(--good)">${fmt(lent)}</div></div><div><div class="k">عليك للناس</div><div class="v num" style="color:var(--bad)">${fmt(owed)}</div></div></div>
        ${open.length ? `<div class="list">${open.sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999')).map(d => {
          const late = d.due && d.due < today();
          return `<button class="tx" data-debt="${esc(d.id)}"><span class="tx-ic" style="background:color-mix(in srgb, ${d.dir === 'lent' ? 'var(--good)' : 'var(--bad)'} 14%, var(--surface))">${d.dir === 'lent' ? '📤' : '📥'}</span>
            <span class="tx-main"><div class="tx-t">${esc(d.person)}</div><div class="tx-s">${d.dir === 'lent' ? 'سلفته' : 'سلّفني'} ${fmt(d.amount)}${debtPaid(d) ? ` · رجع ${fmt(debtPaid(d))}` : ''}${d.due ? ` · ${late ? '⚠️ ميعادها فات ' : 'ميعادها '}${esc(dayLabel(d.due))}` : ''}</div></span>
            <span class="tx-a num" style="color:${d.dir === 'lent' ? 'var(--good)' : 'var(--bad)'}">${fmt(debtLeft(d))}</span></button>`; }).join('')}</div>`
          : '<p class="hint">مفيش سلف مفتوحة. سجّل بالصوت: «سلفت أحمد 500» أو «استلفت من محمد 300».</p>'}
        ${closedN ? `<button class="link" id="pdClosed">${closedN} سلفة اتقفلت</button>` : ''}
      </div>

      <div class="card">
        <div class="card-head"><h2>الجمعيات</h2><button class="link" id="pgAdd">+ جمعية</button></div>
        ${S.gameyas.length ? S.gameyas.map(g => {
          const idx = ymDiff(g.start, ym) + 1; const total = g.monthly * g.count;
          const paidN = (g.prePaid || 0) + Object.keys(g.paid || {}).length; const turnYm = ymAdd(g.start, g.myTurn - 1);
          const status = idx < 1 ? `بتبدأ ${ymLabel(g.start)}` : idx > g.count ? 'خلصت' : `الشهر ${idx} من ${g.count}`;
          const paidThis = g.paid && g.paid[ym];
          return `<div class="gam">
            <div class="gam-top"><div><div class="tx-t">🤝 ${esc(g.name)}</div><div class="tx-s">${status} · القسط ${fmt(g.monthly)} · دورك ${ymLabel(turnYm)}${g.received ? ' ✓ قبضت' : ''}</div></div><button class="icon-btn sm" data-gedit="${esc(g.id)}" aria-label="تعديل">✎</button></div>
            ${bar(paidN, g.count, 'var(--blue)')}
            <div class="tx-s">دفعت ${paidN} من ${g.count} قسط (${fmt(paidN * g.monthly)} من ${fmt(total)})</div>
            <div class="actions">${idx >= 1 && idx <= g.count ? (paidThis ? `<span class="pill">قسط ${MONTHS[new Date().getMonth()]} اتدفع ✓</span>` : `<button class="btn small primary" data-gpay="${esc(g.id)}">ادفع قسط الشهر</button>`) : ''}
              ${!g.received && idx >= g.myTurn ? `<button class="btn small" data-grecv="${esc(g.id)}">قبضت ${fmt(total)}</button>` : ''}</div>
          </div>`; }).join('')
          : '<p class="hint">سجّل جمعيتك: القسط، عدد الشهور، ودورك. هيفكرك بالقسط ويقولك دورك إمتى.</p>'}
      </div>

      <div class="card">
        <div class="card-head"><h2>أهداف الادخار</h2><button class="link" id="poAdd">+ هدف</button></div>
        ${S.goals.length ? S.goals.map(g => { const pct = g.target > 0 ? g.saved / g.target * 100 : 0;
          const monthsLeft = g.deadline ? Math.max(1, ymDiff(ym, ymOf(g.deadline)) + 1) : 0; const need = Math.max(0, g.target - g.saved);
          return `<button class="cat-bar" data-goal="${esc(g.id)}"><span class="cb-top"><span>🎯 ${esc(g.name)} <span class="cb-n">· ${Math.round(pct)}%</span></span><span><b class="num">${fmt(g.saved)}</b> <span class="cb-n">من ${fmt(g.target)}</span></span></span>${bar(g.saved, g.target, 'var(--good)')}
            <span class="cb-n">${need <= 0 ? 'وصلت للهدف 🎉' : `فاضل ${fmt(need)}${monthsLeft ? ` · محتاج تحوش ${fmt(Math.ceil(need / monthsLeft))} في الشهر لحد ${esc(ymLabel(ymOf(g.deadline)))}` : ''}`}</span></button>`; }).join('')
          : '<p class="hint">عايز تحوش لحاجة؟ حط المبلغ والميعاد، وهيقولك محتاج تحوش كام كل شهر.</p>'}
      </div>`;

    bindLimits(el);
    bindClients(el);
    $('#pbEdit', el).onclick = catBudgetSheet;
    $$('[data-pcat]', el).forEach(b => b.onclick = () => { cur = { y: new Date().getFullYear(), m: new Date().getMonth() }; txFilter = { type: 'expense', acc: '', cat: b.dataset.pcat, q: '' }; go('tx'); });
    $('#pdAdd', el).onclick = () => debtSheet(null);
    $$('[data-debt]', el).forEach(b => b.onclick = () => debtSheet(S.debts.find(d => d.id === b.dataset.debt)));
    const cl = $('#pdClosed', el); if (cl) cl.onclick = closedDebtsSheet;
    $('#pgAdd', el).onclick = () => gameyaSheet(null);
    $$('[data-gedit]', el).forEach(b => b.onclick = () => gameyaSheet(S.gameyas.find(g => g.id === b.dataset.gedit)));
    $$('[data-gpay]', el).forEach(b => b.onclick = () => gameyaPay(S.gameyas.find(g => g.id === b.dataset.gpay)));
    $$('[data-grecv]', el).forEach(b => b.onclick = () => gameyaReceive(S.gameyas.find(g => g.id === b.dataset.grecv)));
    $('#poAdd', el).onclick = () => goalSheet(null);
    $$('[data-goal]', el).forEach(b => b.onclick = () => goalSheet(S.goals.find(g => g.id === b.dataset.goal)));
  }

  function catBudgetSheet() {
    const ym = iso(new Date()).slice(0, 7);
    const spentBy = monthSpentByCat(ym);
    const lastBy = monthSpentByCat(ymAdd(ym, -1));
    openSheet(`<h3>ميزانية كل تصنيف في الشهر</h3>
      <p class="hint">سيب الخانة فاضية لو مش عايز حد للتصنيف ده. جنب كل واحد اللي صرفته الشهر اللي فات عشان تقيس عليه.</p>
      ${S.categories.filter(c => c.kind === 'expense').map(c => `<div class="set-row"><div><div class="t">${esc(c.icon)} ${esc(c.name)}</div><div class="d">الشهر ده ${fmt(spentBy[c.id] || 0)} · اللي فات ${fmt(lastBy[c.id] || 0)}</div></div>
        <input class="input num mini" data-cb="${esc(c.id)}" inputmode="decimal" placeholder="بدون حد" value="${(S.catBudgets || {})[c.id] || ''}"></div>`).join('')}
      <div class="actions"><button class="btn" id="cbNo">إلغاء</button><button class="btn primary" id="cbOk">حفظ</button></div>`, sh => {
      $('#cbNo', sh).onclick = closeSheet;
      $('#cbOk', sh).onclick = () => {
        S.catBudgets = {};
        $$('[data-cb]', sh).forEach(i => { const v = numIn(i.value); if (v > 0) S.catBudgets[i.dataset.cb] = v; });
        save(); closeSheet(); render(); toast('اتحفظت الميزانيات ✓');
      };
    });
  }

  // ---------- السلف ----------
  function debtSheet(debt, preset) {
    const isNew = !debt;
    const d = Object.assign({ dir: 'lent', person: '', amount: '', date: today(), due: '', note: '', accountId: S.settings.defaultAccount }, preset || {}, debt || {});
    const draw = () => openSheet(`<h3>${isNew ? 'سلفة جديدة' : esc(d.person)}</h3>
      ${isNew ? `<div class="field"><div class="seg"><button data-dir="lent" aria-pressed="${d.dir === 'lent'}">أنا سلّفت حد</button><button data-dir="borrowed" aria-pressed="${d.dir === 'borrowed'}">حد سلّفني</button></div></div>` : `<div class="plan-sum"><div><div class="k">${d.dir === 'lent' ? 'سلفته' : 'سلّفني'}</div><div class="v num">${fmt(d.amount)}</div></div><div><div class="k">${d.dir === 'lent' ? 'لسه عليه' : 'لسه عليك'}</div><div class="v num">${fmt(debtLeft(d))}</div></div></div>`}
      <div class="row2"><div class="field"><label for="dPerson">الاسم</label><input class="input" id="dPerson" value="${esc(d.person)}" placeholder="مثلاً: أحمد"></div>
        <div class="field"><label for="dAmount">المبلغ</label><input class="input num" id="dAmount" inputmode="decimal" value="${d.amount}" placeholder="0"></div></div>
      <div class="row2"><div class="field"><label for="dDate">التاريخ</label><input class="input" type="date" id="dDate" value="${esc(d.date)}"></div>
        <div class="field"><label for="dDue">ميعاد الرجوع (اختياري)</label><input class="input" type="date" id="dDue" value="${esc(d.due || '')}"></div></div>
      <div class="field"><label for="dNote">ملاحظة</label><input class="input" id="dNote" value="${esc(d.note || '')}"></div>
      ${isNew && !d.txnId ? `<div class="field"><label for="dAcc">${d.dir === 'lent' ? 'الفلوس طلعت من' : 'الفلوس دخلت على'}</label><select class="input" id="dAcc">${accOptsNone(d.accountId, 'متسجلهاش على حساب')}</select></div>` : ''}
      ${!isNew && (d.payments || []).length ? `<div class="sec-title">اللي رجع</div>${d.payments.map(p => `<div class="set-row"><div><div class="t num">${fmt(p.amount)}</div><div class="d">${esc(dayLabel(p.date))}${p.accountId && accById(p.accountId) ? ' · ' + esc(accById(p.accountId).name) : ''}</div></div><button class="icon-btn sm no" data-pdel="${esc(p.id)}" aria-label="امسح الدفعة">✕</button></div>`).join('')}` : ''}
      ${!isNew && debtLeft(d) > 0 ? `<div class="actions"><button class="btn primary" id="dPay">${d.dir === 'lent' ? 'رجّعلي جزء/كله' : 'رجّعت جزء/كله'}</button></div>` : ''}
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="dDel">امسح</button>'}<button class="btn ${isNew ? 'primary' : ''}" id="dSave">${isNew ? 'سجّل' : 'حفظ التعديل'}</button></div>`, sh => {
      const sync = () => { d.person = $('#dPerson', sh).value.trim(); d.amount = $('#dAmount', sh).value; d.date = $('#dDate', sh).value || today(); d.due = $('#dDue', sh).value; d.note = $('#dNote', sh).value.trim(); if ($('#dAcc', sh)) d.accountId = $('#dAcc', sh).value; };
      $$('[data-dir]', sh).forEach(b => b.onclick = () => { sync(); d.dir = b.dataset.dir; draw(); });
      $('#dSave', sh).onclick = () => {
        sync();
        const amt = numIn(d.amount);
        if (!d.person) { toast('اكتب الاسم'); return; }
        if (!(amt > 0)) { toast('اكتب المبلغ'); return; }
        if (isNew) {
          const rec = { id: uid(), dir: d.dir, person: d.person, amount: amt, date: d.date, due: d.due || '', note: d.note, payments: [], createdAt: new Date().toISOString() };
          rec.txnId = d.txnId || addTxn(d.dir === 'lent' ? 'expense' : 'income', amt, d.accountId, d.dir === 'lent' ? 'transfer_out' : 'transfer_in', (d.dir === 'lent' ? 'سلفة لـ ' : 'سلفة من ') + d.person, d.date);
          S.debts.push(rec);
        } else Object.assign(debt, { person: d.person, amount: amt, date: d.date, due: d.due || '', note: d.note });
        save(); closeSheet(); render(); toast(isNew ? `اتسجلت السلفة ${d.dir === 'lent' ? 'لـ' : 'من'} ${esc(d.person)} ✓` : 'اتعدلت ✓');
      };
      const pay = $('#dPay', sh); if (pay) pay.onclick = () => debtPaySheet(debt);
      $$('[data-pdel]', sh).forEach(b => b.onclick = () => { debt.payments = debt.payments.filter(p => p.id !== b.dataset.pdel); save(); debtSheet(debt); render(); });
      const del = $('#dDel', sh);
      if (del) del.onclick = async () => {
        if (!(await confirmSheet(`تمسح سلفة ${debt.person}؟`, 'العمليات اللي اتسجلت على الحسابات بسببها هتفضل زي ما هي، وتقدر تمسحها من العمليات.', 'امسح'))) return;
        S.debts = S.debts.filter(x => x.id !== debt.id); save(); render(); toast('اتمسحت السلفة');
      };
    });
    draw();
  }
  function debtPaySheet(debt) {
    const left = debtLeft(debt);
    openSheet(`<h3>${debt.dir === 'lent' ? `${esc(debt.person)} رجّعلك` : `رجّعت لـ ${esc(debt.person)}`}</h3>
      <div class="field"><label for="ppAmount">المبلغ (باقي ${fmt(left)})</label><input class="input amount-input" id="ppAmount" inputmode="decimal" value="${left}"></div>
      <div class="row2"><div class="field"><label for="ppDate">التاريخ</label><input class="input" type="date" id="ppDate" value="${today()}"></div>
        <div class="field"><label for="ppAcc">${debt.dir === 'lent' ? 'دخلت على' : 'طلعت من'}</label><select class="input" id="ppAcc">${accOptsNone(S.settings.defaultAccount, 'متسجلهاش على حساب')}</select></div></div>
      <div class="actions"><button class="btn" id="ppNo">رجوع</button><button class="btn primary" id="ppOk">سجّل</button></div>`, sh => {
      $('#ppNo', sh).onclick = () => debtSheet(debt);
      $('#ppOk', sh).onclick = () => {
        const amt = numIn($('#ppAmount', sh).value); if (!(amt > 0)) { toast('اكتب المبلغ'); return; }
        const date = $('#ppDate', sh).value || today(); const acc = $('#ppAcc', sh).value;
        const txnId = addTxn(debt.dir === 'lent' ? 'income' : 'expense', amt, acc, debt.dir === 'lent' ? 'transfer_in' : 'transfer_out', (debt.dir === 'lent' ? 'رجوع سلفة من ' : 'سداد سلفة لـ ') + debt.person, date);
        debt.payments = debt.payments || []; debt.payments.push({ id: uid(), amount: amt, date, accountId: acc || null, txnId });
        save(); closeSheet(); render();
        toast(debtLeft(debt) <= 0.009 ? `السلفة مع ${esc(debt.person)} اتقفلت ✓` : `اتسجل · لسه ${fmt(debtLeft(debt))}`);
      };
    });
  }
  function closedDebtsSheet() {
    const closed = S.debts.filter(d => debtLeft(d) <= 0.009);
    openSheet(`<h3>سلف اتقفلت</h3><div class="list">${closed.map(d => `<button class="tx" data-debt="${esc(d.id)}"><span class="tx-ic">${d.dir === 'lent' ? '📤' : '📥'}</span><span class="tx-main"><div class="tx-t">${esc(d.person)}</div><div class="tx-s">${d.dir === 'lent' ? 'سلفته' : 'سلّفني'} · ${esc(dayLabel(d.date))}</div></span><span class="tx-a num">${fmt(d.amount)}</span></button>`).join('')}</div>`, sh => {
      $$('[data-debt]', sh).forEach(b => b.onclick = () => debtSheet(S.debts.find(d => d.id === b.dataset.debt)));
    });
  }
  // «سلفت أحمد 500» / «استلفت من محمد 300»
  function voiceDebt(text) {
    const t = N(text);
    const lent = /(^|\s)(سلفت|سلفته|سلفتها|اديت سلفه|ادتله سلفه)(\s|$)/.test(t);
    const borrowed = /(^|\s)(استلفت|اتسلفت|اقترضت|خدت سلفه|سلفني|سلفتني)(\s|$)/.test(t);
    if (!lent && !borrowed) return false;
    const conv = MasroofyParser.wordsToNumbers(t);
    const m = conv.match(/\d+(?:\.\d+)?/);
    const amount = m ? parseFloat(m[0]) : 0;
    const drafts = MasroofyParser.parse(text, parseCtx());
    const accHit = drafts[0] && drafts[0].accountId;
    const accNames = S.accounts.flatMap(a => [a.name].concat(a.keywords || [])).map(N).filter(k => k.length > 1);
    let rest = ' ' + conv.replace(/\d+(?:\.\d+)?/g, ' ') + ' ';
    accNames.sort((a, b) => b.length - a.length).forEach(k => { rest = rest.split(' ' + k + ' ').join(' '); });
    const stop = new Set(['سلفت', 'سلفته', 'سلفتها', 'اديت', 'ادتله', 'سلفه', 'استلفت', 'اتسلفت', 'اقترضت', 'خدت', 'سلفني', 'سلفتني', 'من', 'ل', 'لـ', 'جنيه', 'جنيهات', 'ج', 'انا', 'النهارده', 'امبارح', 'على', 'علي', 'ب', 'و']);
    const personN = rest.split(/\s+/).filter(w => w && !stop.has(w)).map(w => w.replace(/^(ل|لل)(?=\S{3,})/, '')).slice(0, 3);
    // نرجّع الاسم بكتابته الأصليه (أحمد مش احمد)
    const orig = String(text).trim().split(/\s+/);
    const person = personN.map(w => { const o = orig.find(x => N(x) === w || N(x).replace(/^(ل|لل)/, '') === w); return o ? o.replace(/^(ل|لل)(?=\S{3,})/, '') : w; }).join(' ');
    const preset = { dir: lent ? 'lent' : 'borrowed', person, amount: amount || '', accountId: accHit || S.settings.defaultAccount };
    if (!amount || !person) { debtSheet(null, preset); toast('كمّل بيانات السلفة'); return true; }
    const rec = { id: uid(), dir: preset.dir, person, amount, date: today(), due: '', note: '', payments: [], createdAt: new Date().toISOString() };
    rec.txnId = addTxn(lent ? 'expense' : 'income', amount, preset.accountId, lent ? 'transfer_out' : 'transfer_in', (lent ? 'سلفة لـ ' : 'سلفة من ') + person, today());
    S.debts.push(rec); save(); render();
    $('#smartInput').value = '';
    const a = accById(preset.accountId);
    toast(`${lent ? '📤 سلفة لـ' : '📥 سلفة من'} ${esc(person)} · <b class="num">${fmt(amount)}</b>${a ? ' · ' + esc(a.name) : ''} ✓`, 'عدّل', () => debtSheet(rec), 'تراجع', () => { S.debts = S.debts.filter(x => x !== rec); S.txns = S.txns.filter(x => x.id !== rec.txnId); save(); render(); toast('اتلغت'); });
    return true;
  }

  // ---------- الجمعيات ----------
  function gameyaSheet(g) {
    const isNew = !g;
    const d = Object.assign({ name: 'الجمعية', monthly: '', count: 10, start: iso(new Date()).slice(0, 7), myTurn: 1, accountId: S.settings.defaultAccount }, g || {});
    openSheet(`<h3>${isNew ? 'جمعية جديدة' : 'تعديل الجمعية'}</h3>
      <div class="row2"><div class="field"><label for="gName">الاسم</label><input class="input" id="gName" value="${esc(d.name)}"></div>
        <div class="field"><label for="gMonthly">القسط الشهري</label><input class="input num" id="gMonthly" inputmode="decimal" value="${d.monthly}" placeholder="مثلاً 1000"></div></div>
      <div class="row2"><div class="field"><label for="gCount">عدد الشهور</label><input class="input num" id="gCount" type="number" min="2" max="60" value="${d.count}"></div>
        <div class="field"><label for="gTurn">دورك الشهر رقم</label><input class="input num" id="gTurn" type="number" min="1" max="60" value="${d.myTurn}"></div></div>
      <div class="row2"><div class="field"><label for="gStart">بدأت شهر</label><input class="input" id="gStart" type="month" value="${esc(d.start)}"></div>
        <div class="field"><label for="gAcc">القسط بيتدفع من</label><select class="input" id="gAcc">${accOptsNone(d.accountId, 'متسجلهاش على حساب')}</select></div></div>
      <div class="field"><label for="gPre">دفعت كام قسط قبل الشهر ده؟</label><input class="input num" id="gPre" type="number" min="0" max="60" value="${g ? (g.prePaid || 0) : Math.max(0, ymDiff(d.start, iso(new Date()).slice(0, 7)))}"></div>
      <p class="hint" id="gInfo"></p>
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="gDel">امسح</button>'}<button class="btn primary" id="gSave">حفظ</button></div>`, sh => {
      const info = () => { const n = +$('#gCount', sh).value || 0, mo = numIn($('#gMonthly', sh).value), turn = +$('#gTurn', sh).value || 1, st = $('#gStart', sh).value || d.start;
        $('#gInfo', sh).textContent = n && mo ? `هتقبض ${fmt(n * mo)} في ${ymLabel(ymAdd(st, turn - 1))}، وآخر قسط ${ymLabel(ymAdd(st, n - 1))}.` : ''; };
      ['#gCount', '#gMonthly', '#gTurn', '#gStart'].forEach(s => $(s, sh).addEventListener('input', info)); info();
      // لما تغيّر شهر البدايه، عدد الأقساط اللي فاتت يتظبط لوحده (لو جمعيه جديده)
      if (!g) $('#gStart', sh).addEventListener('input', () => { $('#gPre', sh).value = Math.max(0, ymDiff($('#gStart', sh).value || d.start, iso(new Date()).slice(0, 7))); });
      $('#gSave', sh).onclick = () => {
        const rec = { name: $('#gName', sh).value.trim() || 'الجمعية', monthly: numIn($('#gMonthly', sh).value), count: Math.max(2, +$('#gCount', sh).value || 0), myTurn: Math.max(1, +$('#gTurn', sh).value || 1), start: $('#gStart', sh).value || d.start, accountId: $('#gAcc', sh).value, prePaid: Math.max(0, +$('#gPre', sh).value || 0) };
        if (!(rec.monthly > 0)) { toast('اكتب القسط'); return; }
        if (rec.myTurn > rec.count) { toast('دورك لازم يكون جوه عدد الشهور'); return; }
        if (isNew) S.gameyas.push(Object.assign({ id: uid(), paid: {}, received: false }, rec)); else Object.assign(g, rec);
        save(); closeSheet(); render(); toast('اتحفظت الجمعية ✓');
      };
      const del = $('#gDel', sh);
      if (del) del.onclick = async () => { if (await confirmSheet(`تمسح «${g.name}»؟`, 'الأقساط اللي اتسجلت كمصاريف هتفضل في العمليات.', 'امسح')) { S.gameyas = S.gameyas.filter(x => x !== g); save(); render(); toast('اتمسحت'); } };
    });
  }
  function gameyaPay(g) {
    const ym = iso(new Date()).slice(0, 7);
    g.paid = g.paid || {};
    g.paid[ym] = addTxn('expense', g.monthly, g.accountId, 'gameya', `قسط ${g.name} (${ymLabel(ym)})`) || true;
    save(); render(); toast(`اتدفع قسط ${esc(g.name)} ✓`, 'تراجع', () => { const id = g.paid[ym]; delete g.paid[ym]; S.txns = S.txns.filter(t => t.id !== id); save(); render(); });
  }
  function gameyaReceive(g) {
    const total = g.monthly * g.count;
    g.received = addTxn('income', total, g.accountId, 'gameya_in', `قبض ${g.name}`) || true;
    save(); render(); toast(`مبروك 🎉 قبضت ${fmt(total)}`, 'تراجع', () => { const id = g.received; g.received = false; S.txns = S.txns.filter(t => t.id !== id); save(); render(); });
  }

  // ---------- الأهداف ----------
  function goalSheet(g) {
    const isNew = !g;
    const d = Object.assign({ name: '', target: '', saved: 0, deadline: '' }, g || {});
    openSheet(`<h3>${isNew ? 'هدف جديد' : esc(d.name)}</h3>
      <div class="field"><label for="oName">بتحوش لإيه؟</label><input class="input" id="oName" value="${esc(d.name)}" placeholder="مثلاً: موبايل جديد، المصيف"></div>
      <div class="row2"><div class="field"><label for="oTarget">المبلغ المطلوب</label><input class="input num" id="oTarget" inputmode="decimal" value="${d.target}"></div>
        <div class="field"><label for="oDeadline">لحد إمتى (اختياري)</label><input class="input" id="oDeadline" type="date" value="${esc(d.deadline || '')}"></div></div>
      ${isNew ? `<div class="field"><label for="oSaved">معاك فيه كام لحد دلوقتي</label><input class="input num" id="oSaved" inputmode="decimal" value=""></div>` : `
        <div class="plan-sum"><div><div class="k">حوّشت</div><div class="v num">${fmt(d.saved)}</div></div><div><div class="k">فاضل</div><div class="v num">${fmt(Math.max(0, d.target - d.saved))}</div></div></div>
        <div class="rule-add"><input class="input num" id="oMove" inputmode="decimal" placeholder="المبلغ"><button class="btn small primary" id="oAddM">+ حوّشت</button><button class="btn small" id="oSubM">− سحبت</button></div>`}
      <div class="actions">${isNew ? '' : '<button class="btn danger" id="oDel">امسح</button>'}<button class="btn ${isNew ? 'primary' : ''}" id="oSave">${isNew ? 'ضيف الهدف' : 'حفظ التعديل'}</button></div>`, sh => {
      $('#oSave', sh).onclick = () => {
        const name = $('#oName', sh).value.trim(), target = numIn($('#oTarget', sh).value);
        if (!name) { toast('اكتب الهدف'); return; } if (!(target > 0)) { toast('اكتب المبلغ المطلوب'); return; }
        if (isNew) S.goals.push({ id: uid(), name, target, saved: numIn(($('#oSaved', sh) || {}).value), deadline: $('#oDeadline', sh).value });
        else Object.assign(g, { name, target, deadline: $('#oDeadline', sh).value });
        save(); closeSheet(); render(); toast('اتحفظ الهدف ✓');
      };
      const mv = sign => () => { const v = numIn($('#oMove', sh).value); if (!(v > 0)) { toast('اكتب المبلغ'); return; } g.saved = Math.max(0, g.saved + sign * v); save(); render(); goalSheet(g); toast(g.saved >= g.target ? 'وصلت للهدف 🎉' : `بقى معاك ${fmt(g.saved)}`); };
      if ($('#oAddM', sh)) { $('#oAddM', sh).onclick = mv(1); $('#oSubM', sh).onclick = mv(-1); }
      const del = $('#oDel', sh);
      if (del) del.onclick = async () => { if (await confirmSheet(`تمسح «${g.name}»؟`, 'هيتمسح الهدف بس.', 'امسح')) { S.goals = S.goals.filter(x => x !== g); save(); render(); } };
    });
  }

  // ---------- تقرير الشهر ----------
  function monthReport(ym) {
    ym = ym || monthKey(cur.y, cur.m);
    const prev = ymAdd(ym, -1);
    const inM = (t, k) => ymOf(t.date) === k;
    const exp = S.txns.filter(t => myExp(t) && inM(t, ym));
    const expPrev = S.txns.filter(t => myExp(t) && inM(t, prev));
    const inc = S.txns.filter(t => myInc(t) && inM(t, ym)).reduce((x, t) => x + t.amount, 0);
    const spent = exp.reduce((x, t) => x + t.amount, 0), spentPrev = expPrev.reduce((x, t) => x + t.amount, 0);
    const by = monthSpentByCat(ym), byPrev = monthSpentByCat(prev);
    const cats = Object.keys(Object.assign({}, by, byPrev)).map(id => ({ c: catById(id) || { name: 'محذوف', icon: '•', color: '#7A8BA8' }, v: by[id] || 0, p: byPrev[id] || 0 })).filter(x => x.v || x.p).sort((a, b) => b.v - a.v);
    const places = {};
    exp.forEach(t => { const k = (t.merchant || t.note || '').trim(); if (!k || /^تحويل/.test(k)) return; const key = N(k); places[key] = places[key] || { name: k, v: 0, n: 0 }; places[key].v += t.amount; places[key].n++; });
    const topPlaces = Object.values(places).sort((a, b) => b.v - a.v).slice(0, 5);
    const biggest = exp.slice().sort((a, b) => b.amount - a.amount).slice(0, 5);
    const accs = {}; exp.forEach(t => { accs[t.accountId] = (accs[t.accountId] || 0) + t.amount; });
    const [y, m] = ym.split('-').map(Number);
    const isCur = ym === iso(new Date()).slice(0, 7);
    const days = isCur ? new Date().getDate() : daysInMonth(y, m - 1);
    const spendDays = new Set(exp.map(t => t.date)).size;
    const proj = projection(ym, spent);
    const change = (v, p) => p > 0 ? Math.round((v - p) / p * 100) : null;
    const chg = change(spent, spentPrev);
    const chip = c => c == null ? '' : `<span class="chg ${c > 0 ? 'up' : 'down'}">${c > 0 ? '▲' : '▼'} ${Math.abs(c)}%</span>`;
    openSheet(`<h3>تقرير ${ymLabel(ym)}</h3>
      <div class="acc-stats">
        <div><div class="k">صرفت</div><div class="v num">${fmt(spent)} ${chip(chg)}</div></div>
        <div><div class="k">دخل</div><div class="v num">${fmt(inc)}</div></div>
        <div><div class="k">متوسط اليوم</div><div class="v num">${fmt(Math.round(spent / Math.max(1, days)))}</div></div>
        <div><div class="k">${proj ? 'هتقفل الشهر على' : 'الصافي'}</div><div class="v num">${proj ? fmt(Math.round(proj)) : fmt(inc - spent)}</div></div>
      </div>
      <p class="hint">${chg == null ? 'مفيش بيانات الشهر اللي فات عشان نقارن.' : `صرفت ${chg > 0 ? 'أكتر' : 'أقل'} من ${ymLabel(prev)} بـ ${fmt(Math.abs(spent - spentPrev))} (${Math.abs(chg)}%).`} صرفت في ${spendDays} يوم من ${days}${days - spendDays > 0 ? `، و${days - spendDays} يوم مصرفتش فيهم حاجة` : ''}.</p>
      <div class="sec-title">التصنيفات مقارنة بالشهر اللي فات</div>
      ${cats.length ? cats.map(x => `<div class="rep-row"><span>${esc(x.c.icon)} ${esc(x.c.name)}</span><span><b class="num">${fmt(x.v)}</b> ${chip(change(x.v, x.p))}</span></div>`).join('') : '<p class="hint">مفيش مصاريف.</p>'}
      ${topPlaces.length ? `<div class="sec-title">أكتر أماكن صرفت فيها</div>${topPlaces.map(p => `<div class="rep-row"><span>${esc(p.name)} <span class="cb-n">· ${p.n} مرة</span></span><b class="num">${fmt(p.v)}</b></div>`).join('')}` : ''}
      ${biggest.length ? `<div class="sec-title">أكبر 5 مصاريف</div><div class="list">${biggest.map(t => txRow(t)).join('')}</div>` : ''}
      ${Object.keys(accs).length ? `<div class="sec-title">صرفت من أنهي حساب</div>${Object.entries(accs).sort((a, b) => b[1] - a[1]).map(([id, v]) => `<div class="rep-row"><span>${esc((accById(id) || { name: 'محذوف' }).name)}</span><b class="num">${fmt(v)}</b></div>`).join('')}` : ''}
      <div class="actions" style="margin-top:12px"><button class="btn" id="rpPrev">${esc(ymLabel(prev))}</button><button class="btn primary" id="rpOk">تمام</button></div>`, sh => {
      $('#rpOk', sh).onclick = closeSheet;
      $('#rpPrev', sh).onclick = () => monthReport(prev);
      $$('[data-tx]', sh).forEach(b => b.onclick = () => openTxSheet(S.txns.find(t => t.id === b.dataset.tx)));
    });
  }

  // ---------- عدّ الكاش ----------
  function cashCountSheet() {
    const cashAccs = S.accounts.filter(a => a.type === 'cash');
    const list = cashAccs.length ? cashAccs : S.accounts;
    let accId = list[0].id;
    const draw = () => openSheet(`<h3>عدّ الكاش اللي معاك</h3>
      <p class="hint">عدّ الفلوس اللي في إيدك فعلاً واكتبها، والتطبيق يقولك الفرق ويسجله.</p>
      ${list.length > 1 ? `<div class="field"><label for="ccAcc">الحساب</label><select class="input" id="ccAcc">${list.map(a => `<option value="${esc(a.id)}" ${a.id === accId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>` : ''}
      <div class="plan-sum"><div><div class="k">التطبيق فاكر إن معاك</div><div class="v num">${fmt(balance(accId))}</div></div></div>
      <div class="field"><label for="ccReal">معاك كام فعلاً؟</label><input class="input amount-input" id="ccReal" inputmode="decimal" placeholder="0"></div>
      <div id="ccOut"></div>`, sh => {
      const s2 = $('#ccAcc', sh); if (s2) s2.onchange = () => { accId = s2.value; draw(); };
      const inp = $('#ccReal', sh); setTimeout(() => inp.focus(), 200);
      inp.addEventListener('input', () => {
        const real = numIn(inp.value); const app = balance(accId); const diff = Math.round((app - real) * 100) / 100;
        const out = $('#ccOut', sh);
        if (inp.value.trim() === '') { out.innerHTML = ''; return; }
        if (Math.abs(diff) < 0.01) { out.innerHTML = '<div class="test-out good">مظبوط ✓ مفيش فرق.</div>'; return; }
        if (diff > 0) {
          out.innerHTML = `<div class="test-out bad">فيه <b class="num">${fmt(diff)}</b> صرفتهم ومش متسجلين.</div>
            <div class="field"><label for="ccCat">سجّلهم على</label><select class="input" id="ccCat">${S.categories.filter(c => c.kind === 'expense').map(c => `<option value="${esc(c.id)}" ${c.fallback ? 'selected' : ''}>${esc(c.icon + ' ' + c.name)}</option>`).join('')}</select></div>
            <div class="actions"><button class="btn" id="ccAdj">ظبط الرصيد بس</button><button class="btn primary" id="ccRec">سجّلهم مصروف</button></div>`;
          $('#ccRec', sh).onclick = () => { addTxn('expense', diff, accId, $('#ccCat', sh).value, 'مصاريف كاش مش متسجلة'); save(); closeSheet(); render(); toast(`اتسجل ${fmt(diff)} مصروف ✓`); };
        } else {
          out.innerHTML = `<div class="test-out good">معاك <b class="num">${fmt(-diff)}</b> زيادة عن المتسجل.</div>
            <div class="actions"><button class="btn" id="ccAdj">ظبط الرصيد بس</button><button class="btn primary" id="ccRec">سجّلهم دخل</button></div>`;
          $('#ccRec', sh).onclick = () => { addTxn('income', -diff, accId, (S.categories.find(c => c.kind === 'income' && c.fallback) || {}).id, 'كاش زيادة عن المتسجل'); save(); closeSheet(); render(); toast(`اتسجل ${fmt(-diff)} دخل ✓`); };
        }
        $('#ccAdj', sh).onclick = () => { const a = accById(accId); a.initial = (+a.initial || 0) - diff; save(); closeSheet(); render(); toast('الرصيد بقى زي اللي معاك ✓'); };
      });
    });
    draw();
  }

  // يحوّل مصروف أو دخل لتحويل بين حساباتك، ويمسح الطرف التاني لو اتسجل
  function convertToTransferSheet(t) {
    if (!t) return;
    const isOut = t.type === 'expense';
    const others = S.accounts.filter(a => a.id !== t.accountId);
    const guess = (() => {
      const m = S.txns.filter(x => x !== t && x.type === (isOut ? 'income' : 'expense') && x.accountId !== t.accountId && closeAmounts(x.amount, t.amount) && Math.abs(tTime(x) - tTime(t)) <= 2 * 86400e3)
        .sort((a, b) => Math.abs(tTime(a) - tTime(t)) - Math.abs(tTime(b) - tTime(t)))[0];
      return m || null;
    })();
    const recip = String(t.merchant || '').trim();
    let otherId = guess ? guess.accountId : (others[0] || {}).id;
    const draw = () => openSheet(`<h3>تحويل بين حساباتك</h3>
      <p class="hint" style="font-size:14px"><b class="num">${fmt(t.amount)}</b> ${isOut ? 'طلعوا من' : 'دخلوا'} «${esc((accById(t.accountId) || {}).name || '')}»</p>
      <div class="field"><label for="ctAcc">${isOut ? 'راحوا لـ' : 'جم من'}</label><select class="input" id="ctAcc">${others.map(a => `<option value="${esc(a.id)}" ${a.id === otherId ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></div>
      ${(() => { const g = guess && guess.accountId === otherId ? guess : null; return g ? `<label class="check-row"><input type="checkbox" id="ctDup" checked> امسح ${g.type === 'income' ? 'الدخل' : 'المصروف'} اللي اتسجل على «${esc(accById(g.accountId).name)}» بـ ${fmt(g.amount)} (${esc(dayLabel(g.date))}) لأنه نفس التحويل</label>` : ''; })()}
      ${recip && !ownAccountFor(recip) ? `<label class="check-row"><input type="checkbox" id="ctRemember" checked> افتكر إن «${esc(recip)}» حسابك، عشان التحويلات الجاية تتسجل صح لوحدها</label>` : ''}
      <div class="actions"><button class="btn" id="ctNo">إلغاء</button><button class="btn primary" id="ctOk">حوّلها لتحويل</button></div>`, sh => {
      $('#ctAcc', sh).onchange = e => { otherId = e.target.value; draw(); };
      $('#ctNo', sh).onclick = closeSheet;
      $('#ctOk', sh).onclick = () => {
        const before = { txns: S.txns.map(t => Object.assign({}, t)), accounts: clone(S.accounts) };
        const other = accById(otherId);
        const dup = $('#ctDup', sh) && $('#ctDup', sh).checked ? guess : null;
        if (dup) S.txns = S.txns.filter(x => x !== dup);
        Object.assign(t, isOut ? { toAccountId: other.id } : { accountId: other.id, toAccountId: t.accountId }, { type: 'transfer', categoryId: null, note: 'تحويل بين حساباتك', got: dup ? 'oi' : t.source === 'sms' ? (isOut ? 'o' : 'i') : '' });
        if (dup && dup.sms && !t.sms) t.sms = dup.sms;
        if ($('#ctRemember', sh) && $('#ctRemember', sh).checked) { const target = other; target.ownIds = target.ownIds || []; if (!target.ownIds.includes(recip)) target.ownIds.push(recip); }
        save(); closeSheet(); render();
        toast(`بقت تحويل بين حساباتك ✓${dup ? ' · واتمسح التكرار' : ''}`, 'تراجع', () => { S.txns = before.txns; S.accounts = before.accounts; save(); render(); });
      };
    });
    draw();
  }

  // يلاقي كل التحويلات بين حساباتك اللي اتسجلت مصروف ودخل، وتصلّحهم مره واحده
  const cardsMemo = new WeakMap();
  function cardsOfTxn(t) {
    if (!t.sms) return t.smsCards || null;
    const m = cardsMemo.get(t);
    if (m && m.sms === t.sms) return m.v;
    const v = MasroofySms.cardsIn(t.sms).map(x => x.card + ':' + x.role); cardsMemo.set(t, { sms: t.sms, v }); return v;
  }
  function ownCardSingles(exclude) {
    if (!exclude) return cached('singles', () => ownCardSinglesNow(findOwnPairs(2 * 86400e3)));
    return ownCardSinglesNow(exclude);
  }
  function ownCardSinglesNow(exclude) {
    const skip = new Set((exclude || []).flatMap(x => [x.out.id, x.inc.id]));
    const debts = debtLinkedIds();
    return S.txns.filter(t => t.type !== 'transfer' && (t.sms || t.smsCards) && !skip.has(t.id) && !debts.has(t.id)).map(t => { const cs = cardsOfTxn(t); return { t, oc: cs && cs.length >= 2 ? ownCardTransfer(null, cs) : null }; }).filter(x => x.oc);
  }
  function fixTransfersSheet() {
    const pairs = findOwnPairs(2 * 86400e3);
    const singles = ownCardSingles(pairs);
    if (!pairs.length && !singles.length) { toast('مفيش تحويلات متكررة ✓ كله مظبوط'); return; }
    openSheet(`<h3>تحويلات بين حساباتك</h3>
      <p class="hint" style="font-size:14px">دول ${pairs.length + singles.length === 1 ? 'تحويل' : (pairs.length + singles.length) + ' تحويلات'} بين حساباتك اتسجلوا مصروف أو دخل. لما تصلّحهم، هيبقى كل واحد تحويل واحد ومش هيتحسب صرف ولا دخل.</p>
      ${pairs.map((x, i) => `<label class="pair-row"><input type="checkbox" data-pair="${i}" checked>
        <span><b class="num">${fmt(x.inc.amount)}</b> من «${esc((accById(x.out.accountId) || {}).name || '')}» لـ «${esc((accById(x.inc.accountId) || {}).name || '')}»<br><span class="cb-n">${esc(dayLabel(x.out.date))}${x.out.amount !== x.inc.amount ? ` · رسوم ${fmt(x.out.amount - x.inc.amount)}` : ''}</span></span></label>`).join('')}
      ${singles.map((x, i) => `<label class="pair-row"><input type="checkbox" data-single="${i}" checked>
        <span><b class="num">${fmt(x.t.amount)}</b> من «${esc(x.oc.from.name)}» لـ «${esc(x.oc.to.name)}»<br><span class="cb-n">${esc(dayLabel(x.t.date))} · اتسجل ${x.t.type === 'expense' ? 'مصروف' : 'دخل'}، والرسالة فيها كروتك الاتنين</span></span></label>`).join('')}
      <div class="actions"><button class="btn" id="fxNo">إلغاء</button><button class="btn primary" id="fxOk">صلّح المتعلّم عليهم</button></div>`, sh => {
      $('#fxNo', sh).onclick = closeSheet;
      $('#fxOk', sh).onclick = () => {
        const before = S.txns.map(t => Object.assign({}, t));
        const chosen = $$('[data-pair]', sh).filter(c => c.checked).map(c => pairs[+c.dataset.pair]);
        chosen.forEach(x => mergePair(x.out, x.inc));
        const ones = $$('[data-single]', sh).filter(c => c.checked).map(c => singles[+c.dataset.single]);
        ones.forEach(x => Object.assign(x.t, { got: x.t.type === 'expense' ? 'o' : 'i', type: 'transfer', accountId: x.oc.from.id, toAccountId: x.oc.to.id, categoryId: null, note: 'تحويل بين حساباتك' }));
        // لو الرسالتين (الخصم والإضافه) اتسجلوا الاتنين، يفضل تحويل واحد
        ones.forEach(x => { if (S.txns.includes(x.t) && dupOfTransfer(x.t, x.t.got)) S.txns = S.txns.filter(t => t !== x.t); });
        chosen.push(...ones);
        save(); closeSheet(); render();
        toast(`اتصلّح ${chosen.length} ${chosen.length === 1 ? 'تحويل' : 'تحويلات'} ✓`, 'تراجع', () => { S.txns = before; save(); render(); });
      };
    });
  }

  /* ---------- العملاء والإعلانات ---------- */
  const clientName = id => (S.clients.find(c => c.id === id) || { name: 'عميل محذوف' }).name;
  function addClient(name) { const c = { id: uid(), name: name.trim() }; S.clients.push(c); return c; }
  function clientIn(text) {
    const t = ' ' + N(text) + ' ';
    return S.clients.slice().sort((a, b) => b.name.length - a.name.length).find(c => { const n = N(c.name); return n.length > 1 && (t.includes(' ' + n + ' ') || t.includes(' ل' + n + ' ') || t.includes(' لل' + n + ' ')); }) || null;
  }
  function clientStats(id) {
    let got = 0, spent = 0, n = 0;
    S.txns.forEach(t => { if (t.clientId !== id) return; if (t.type === 'income') got += t.amount; else if (t.type === 'expense') { spent += t.amount; n++; } });
    return { got, spent, left: got - spent, n };
  }
  // فلوس العملاء اللي لسه معاك (استلمتها ومتصرفتش)
  function clientsHeld() { return cached('clientsHeld', () => S.clients.reduce((x, c) => x + Math.max(0, clientStats(c.id).left), 0)); }
  function clientField(d) {
    return `<div class="field"><label for="fClient">${d.type === 'income' ? 'الفلوس دي من أنهي عميل؟' : 'فلوس مين؟'}</label>
      <select class="input" id="fClient">${d.type === 'expense' ? `<option value="" ${!d.clientId ? 'selected' : ''}>فلوسي (الإعلان ليا)</option>` : (!d.clientId ? '<option value="" selected>اختار العميل</option>' : '')}
        ${S.clients.map(c => `<option value="${esc(c.id)}" ${d.clientId === c.id ? 'selected' : ''}>فلوس العميل: ${esc(c.name)}</option>`).join('')}<option value="__new">+ عميل جديد…</option></select>
      <input class="input" id="fClientNew" placeholder="اسم العميل" hidden>
      ${d.type === 'expense' ? '<div class="hint">فلوس العميل مبتتحسبش من صرفك، بتتخصم من رصيد العميل.</div>' : '<div class="hint">مبتتحسبش دخل ليك، بتتحط في رصيد العميل للإعلانات.</div>'}</div>`;
  }

  function clientsCard() {
    const ym = iso(new Date()).slice(0, 7);
    const unassigned = S.txns.filter(t => t.type === 'expense' && t.categoryId === 'ads' && !t.clientId && !t.adsMine && ymOf(t.date) === ym);
    const rows = S.clients.map(c => ({ c, st: clientStats(c.id) }));
    return `<div class="card">
      <div class="card-head"><h2>العملاء والإعلانات</h2><button class="link" id="clAdd">+ عميل</button></div>
      ${rows.length ? `<div class="plan-sum"><div><div class="k">فلوس عملاء معاك</div><div class="v num">${fmt(clientsHeld())}</div></div><div><div class="k">إعلاناتك الشهر ده (فلوسك)</div><div class="v num">${fmt(S.txns.filter(t => myExp(t) && t.categoryId === 'ads' && ymOf(t.date) === ym).reduce((x, t) => x + t.amount, 0))}</div></div></div>
        <div class="list">${rows.map(({ c, st }) => `<button class="tx" data-client="${esc(c.id)}"><span class="tx-ic">💼</span>
          <span class="tx-main"><div class="tx-t">${esc(c.name)}</div><div class="tx-s">استلمت ${fmt(st.got)} · اتصرف ${fmt(st.spent)} على ${st.n} إعلان</div></span>
          <span class="tx-a num" style="color:${st.left < 0 ? 'var(--bad)' : 'var(--good)'}">${st.left < 0 ? '−' : ''}${fmt(Math.abs(st.left))}</span></button>`).join('')}</div>`
        : '<p class="hint">ضيف عملاءك، وكل ما تسجل إعلان اختار «فلوسي» أو «فلوس عميل». فلوس العملاء مش هتتحسب من صرفك، وهتعرف كل عميل فاضله كام.</p>'}
      ${unassigned.length ? `<button class="card pend-card" id="clAssign" style="margin-top:8px"><span>📣 ${unassigned.length} ${unassigned.length === 1 ? 'إعلان' : 'إعلانات'} الشهر ده متحددش هي فلوس مين</span><span class="link">حدد</span></button>` : ''}
    </div>`;
  }
  function bindClients(el) {
    const add = $('#clAdd', el); if (add) add.onclick = () => clientSheet(null);
    $$('[data-client]', el).forEach(b => b.onclick = () => clientSheet(S.clients.find(c => c.id === b.dataset.client)));
    const as = $('#clAssign', el); if (as) as.onclick = assignAdsSheet;
  }

  function clientSheet(c) {
    const isNew = !c;
    if (isNew) {
      openSheet(`<h3>عميل جديد</h3><div class="field"><label for="clName">اسم العميل</label><input class="input" id="clName" placeholder="مثلاً: عيادة د. أحمد"></div>
        <div class="actions"><button class="btn" id="clNo">إلغاء</button><button class="btn primary" id="clOk">ضيف</button></div>`, sh => {
        setTimeout(() => $('#clName', sh).focus(), 200);
        $('#clNo', sh).onclick = closeSheet;
        $('#clOk', sh).onclick = () => { const n = $('#clName', sh).value.trim(); if (!n) { toast('اكتب اسم العميل'); return; } const nc = addClient(n); save(); render(); clientSheet(nc); toast(`اتضاف ${esc(n)} ✓`); };
      });
      return;
    }
    const st = clientStats(c.id);
    const list = S.txns.filter(t => t.clientId === c.id).sort(sortTx).slice(0, 20);
    openSheet(`<h3>💼 ${esc(c.name)}</h3>
      <div class="acc-stats">
        <div><div class="k">استلمت منه</div><div class="v num">${fmt(st.got)}</div></div>
        <div><div class="k">اتصرف على إعلاناته</div><div class="v num">${fmt(st.spent)}</div></div>
      </div>
      <div class="test-out ${st.left < 0 ? 'bad' : 'good'}" style="margin-top:8px">${st.left < 0 ? `صرفت على إعلاناته ${fmt(-st.left)} من جيبك زيادة عن اللي بعته` : `فاضله معاك ${fmt(st.left)}`}</div>
      <div class="actions" style="margin-top:10px"><button class="btn primary" id="clGot">+ استلمت منه فلوس</button><button class="btn" id="clAd">+ إعلان ليه</button></div>
      ${list.length ? `<div class="sec-title">آخر حركاته</div><div class="list">${list.map(t => txRow(t)).join('')}</div>` : ''}
      <div class="sec-title">العميل</div>
      <div class="rule-add"><input class="input" id="clRename" value="${esc(c.name)}"><button class="btn small" id="clSaveName">حفظ الاسم</button><button class="btn small danger" id="clDel">امسح</button></div>`, sh => {
      $('#clGot', sh).onclick = () => openTxSheet({ type: 'income', categoryId: 'client_in', clientId: c.id, note: 'فلوس إعلانات من ' + c.name });
      $('#clAd', sh).onclick = () => openTxSheet({ type: 'expense', categoryId: 'ads', clientId: c.id, note: 'إعلان ' + c.name });
      $$('[data-tx]', sh).forEach(b => b.onclick = () => openTxSheet(S.txns.find(t => t.id === b.dataset.tx)));
      $('#clSaveName', sh).onclick = () => { const n = $('#clRename', sh).value.trim(); if (!n) return; c.name = n; save(); render(); clientSheet(c); toast('اتحفظ ✓'); };
      $('#clDel', sh).onclick = async () => {
        const n = S.txns.filter(t => t.clientId === c.id).length;
        if (!(await confirmSheet(`تمسح «${c.name}»؟`, n ? `عليه ${n} حركة. هتفضل موجودة بس هتتحسب عليك (فلوسك).` : 'مفيش حركات عليه.', 'امسح'))) return;
        S.txns.forEach(t => { if (t.clientId === c.id) delete t.clientId; });
        S.clients = S.clients.filter(x => x !== c); save(); render(); toast('اتمسح العميل');
      };
    });
  }

  // إعلانات جت من الرسايل (فيسبوك/ميتا...) ومتحددش هي فلوس مين
  function assignAdsSheet() {
    const ym = iso(new Date()).slice(0, 7);
    const list = S.txns.filter(t => t.type === 'expense' && t.categoryId === 'ads' && !t.clientId && !t.adsMine && ymOf(t.date) === ym);
    const opts = `<option value="">فلوسي</option>${S.clients.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}`;
    openSheet(`<h3>الإعلانات دي فلوس مين؟</h3>
      ${list.map(t => `<div class="card-row"><div class="card-info"><div class="t num">${fmt(t.amount)}</div><div class="d">${esc(dayLabel(t.date))}${t.note ? ' · ' + esc(t.note) : ''}</div></div><select class="input mini" data-assign="${esc(t.id)}">${opts}</select></div>`).join('')}
      ${S.clients.length ? '' : '<p class="hint">مفيش عملاء لسه. ضيف عميل الأول من «+ عميل».</p>'}
      <div class="actions"><button class="btn" id="asNo">بعدين</button><button class="btn primary" id="asOk">حفظ</button></div>`, sh => {
      $('#asNo', sh).onclick = closeSheet;
      $('#asOk', sh).onclick = () => {
        $$('[data-assign]', sh).forEach(sel => { const t = S.txns.find(x => x.id === sel.dataset.assign); if (!t) return; if (sel.value) t.clientId = sel.value; else t.adsMine = true; });
        save(); closeSheet(); render(); toast('اتحفظ ✓');
      };
    });
  }

  /* ---------- تشغيل ---------- */
  if (compactState(false)) markDirty();
  applyTheme();
  go('home');
  if ('serviceWorker' in navigator && !isNative && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  if (isNative) {
    const App = plugin('App');
    if (App && App.addListener) {
      App.addListener('backButton', () => { if ($('#scrim')) closeSheet(); else if (sel) { sel = null; renderTx(); } else if (view !== 'home') go('home'); else App.exitApp(); });
      let lastResumeSync = 0;
      App.addListener('resume', () => { if (Date.now() - lastResumeSync > 20000) { lastResumeSync = Date.now(); smsSync(); } pushWidget(); });
      App.addListener('pause', () => flushSave());
      App.addListener('appUrlOpen', e => handleWidgetUrl(e && e.url));
      const LN = notifPlugin();
      if (LN && LN.addListener) LN.addListener('localNotificationActionPerformed', e => { const u = e && e.notification && e.notification.extra && e.notification.extra.url; if (u) handleWidgetUrl(u); });
      scheduleReminders();
      if (App.getLaunchUrl) App.getLaunchUrl().then(r => r && handleWidgetUrl(r.url)).catch(() => {});
    }
    const R = smsPlugin();
    if (R && R.addListener) R.addListener('sms', m => { if (!S.settings.sms.enabled) return; const added = ingestSms([m]); if (added.length || added.pending.length) announceSms(added); });
    smsSync();
    pushWidget();
    setTimeout(autoBackup, 4000);
  }
})();
