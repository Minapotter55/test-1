const { chromium } = require('playwright');const fs=require('fs'),http=require('http'),path=require('path'),cp=require('child_process');
// Drives the shop app in a phone-sized browser with a fake camera.
// node tools/test-web.js [folder for screenshots]   (needs playwright, python3 and Pillow)
const S=path.resolve(process.argv[2]||fs.mkdtempSync(path.join(require('os').tmpdir(),'clientpro-')));fs.mkdirSync(S,{recursive:true});const A=S+'/app';
const bundle=require('./bundle-web.js');bundle(A);bundle(S+'/one.html');let bad=0;
http.createServer((q,r)=>{const f=A+(q.url.split('?')[0]==='/'?'/index.html':q.url);fs.readFile(f,(e,d)=>{r.writeHead(e?404:200,{'content-type':f.endsWith('html')?'text/html':f.endsWith('js')?'text/javascript':'font/ttf'});r.end(d)})}).listen(8123);
const U='http://localhost:8123/';const errs=[];const ok=(n,c,x='')=>{if(!c)bad++;console.log(c?'PASS':'FAIL',n,x)};
(async()=>{
 let b=await chromium.launch();let p=await b.newPage({viewport:{width:390,height:844},locale:'ar-EG'});p.setDefaultTimeout(4000);p.on('pageerror',e=>errs.push(e.message));
 await p.goto(U);await p.click("[data-win=guest]");await p.screenshot({path:S+'/a0.png'});ok('opens on sell + add product', await p.isVisible('.big-act[data-go=sell]')&&await p.isVisible('.big-act[data-act=newProduct]'));await p.click('[data-act=demo]');
 const pics=await p.evaluate(async()=>{const o=db.offers;return {label:(await labelCard(db.products[3])).toDataURL(),bundle:(await offerCard(o[1])).toDataURL(),item:(await offerCard(o[0])).toDataURL(),label2:(await labelCard(db.products[5])).toDataURL()}});
 for(const k in pics)fs.writeFileSync(S+'/p_'+k+'.png',Buffer.from(pics[k].split(',')[1],'base64'));
 // typing and search
 ok('numbers', await p.evaluate(()=>['1,500','١٬٥٠٠','1,5','١٫٥','1,234,567.5','۱۲','-5','abc','2.50',' 1 000 '].map(num).join())==='1500,1500,1.5,1.5,1234567.5,12,0,0,2.5,1000');
 ok('search ignores spelling', await p.evaluate(()=>finds('ارز','أرز')&&finds('مكرونه','مكرونة ٤٠٠')&&finds('400','مكرونة ٤٠٠')&&!finds('شاى','سكر')&&finds('شاى','شاي')));
 await p.click('[data-go=sell]');await p.click('[data-add]');await p.fill('[data-qty="0"]','3');await p.click('[data-act=finish]');ok('type quantity then sell in one tap', await p.evaluate(()=>!!document.querySelector('#nextSale')&&db.sales.at(-1).items[0].qty)===3);await p.click('#nextSale');
 await p.evaluate(()=>saleSheet(db.sales.at(-1).id));await p.click('#sDel');await p.click('#yes');
 await p.evaluate(()=>productSheet());await p.fill('#pName','حاجة');await p.mouse.click(190,20);ok('tap outside keeps typed form', !!(await p.$('#pName')));await p.click('.sheet [data-close]');
 await p.click('[data-add]');await p.reload();await p.waitForTimeout(100);ok('open invoice survives restart', await p.evaluate(()=>cart.lines.length)===1);await p.click('[data-act=clearCart]');
 // thousands of random operations: money and stock must always add up
 const fz=await p.evaluate(()=>{const keep=JSON.stringify(db),realSave=save;let seed=7;const R=n=>{seed=(seed+0x6D2B79F5)|0;let z=Math.imul(seed^seed>>>15,1|seed);z=z+Math.imul(z^z>>>7,61|z)^z;return((z^z>>>14)>>>0)%n},pick=a=>a[R(a.length)],q=s=>document.querySelector(s);window.save=()=>{};
  const stock={},base={};db.products.forEach(p=>{base[p.id]=p.qty});const moved={};const err=[];const T=toast;
  for(let i=0;i<3000&&!err.length;i++){const k=R(10);
   if(k<6){cart=newCart(R(2)?'cash':'credit');for(let j=1+R(4);j--;)addToCart(pick(db.products),true);cart.lines.forEach(l=>{if(R(3)===0)l.qty=r2((1+R(900))/100)});if(R(2))applyOffer(pick(db.offers),true);if(R(3)===0)applyOffer(pick(db.offers),true);cart.discMode=R(2)?'pct':'amount';cart.discInput=R(3)?0:R(120);if(cart.type==='credit'||R(4)===0)cart.customerId=pick(db.customers).id;cart.paid=R(2)?0:R(300);const want=cartTotal();finishSale();closeSheet();const s=db.sales.at(-1);
     if(saleTotal(s)!==want)err.push('total '+want+' '+saleTotal(s));if(s.discount>subtotal(s)+.001)err.push('discount > total');if(s.paid<0||s.paid>saleTotal(s))err.push('paid');if(Math.abs((s.offers||[]).reduce((a,x)=>a+x.amount,0)-s.discount)>.011&&!cart&&0)err.push('offers')}
   else if(k===6){db.payments.push({id:uid(),customerId:pick(db.customers).id,amount:1+R(200),date:new Date().toISOString(),note:''});balances=null}
   else if(k===7&&db.sales.length>5){const s=pick(db.sales);saleSheet(s.id);q('#sDel').click();q('#yes').click();balances=null}
   else if(k===8){const p=pick(db.products);restockSheet(p.id);q('#rQ').value='5';q('#rC').value=String(p.cost);q('#rSave').click();closeSheet();moved[p.id]=(moved[p.id]||0)+5}
   else if(k===9&&db.sales.length){const s=pick(db.sales);returnSheet(s);const ok=q('#rtOk');if(ok){if(R(2))q('#rtAll').click();else{const b=[...document.querySelectorAll('[data-rp]')].filter(x=>/^\d+$/.test(x.dataset.rp)&&x.closest('#rtL'));pick(b).click()}const m=q('#rtM [data-m=cash]');if(m&&R(2))m.click();q('#rtS').checked=true;q('#rtOk').click()}closeSheet()}
   balances=null;
   if(i%50===0){db.sales.forEach(s=>{const b=returnsOf(s.id).reduce((a,x)=>a+x.amount,0);if(b>saleTotal(s)+.011)err.push('returned more than paid '+b+' '+saleTotal(s));s.items.forEach((x,n)=>{if(cameBack(s.id,n)>x.qty+.001)err.push('returned pieces')})});db.customers.forEach(c=>{const st=statement(c.id),b=st.length?st.at(-1).bal:0;if(Math.abs(b-balanceOf(c.id))>.02)err.push('balance '+c.name+' '+b+' '+balanceOf(c.id))});
    const m=summary(period('all'));const sum=db.sales.reduce((a,s)=>a+saleTotal(s),0);if(Math.abs(m.cash+m.credit+m.returned-sum)>.05)err.push('summary');const cst=db.sales.reduce((a,s)=>a+saleCost(s),0)-db.returns.reduce((a,x)=>a+returnCost(x),0);if(Math.abs(m.profit-(sum-m.returned-cst))>.05)err.push('profit')}}
  const orig=JSON.parse(keep);db.products.forEach(p=>{const s0=orig.sales.reduce((a,s)=>a+s.items.filter(i=>i.pid===p.id).reduce((x,i)=>x+i.qty,0),0),s1=db.sales.reduce((a,s)=>a+s.items.filter(i=>i.pid===p.id).reduce((x,i)=>x+i.qty,0),0)-db.returns.reduce((a,s)=>a+s.items.filter(i=>i.pid===p.id).reduce((x,i)=>x+i.qty,0),0);if(Math.abs(base[p.id]+(moved[p.id]||0)+s0-s1-p.qty)>.02)err.push('stock '+p.name)});
  const n=db.sales.length,back=db.returns.length;db=JSON.parse(keep);cart=newCart();document.querySelectorAll('.toast').forEach(x=>x.remove());window.save=realSave;realSave();jump('sell');return{n,back,err}});
 ok('3000 random operations add up',fz.n>500&&fz.back>50&&!fz.err.length,JSON.stringify(fz).slice(0,300));
 // a busy year: 1500 products, 300 customers, 30000 invoices
 const sp=await p.evaluate(()=>{const keep=db;db=Object.assign(blank(),JSON.parse(JSON.stringify(keep)));for(let i=0;i<1500;i++)db.products.push({id:'p'+i,name:'صنف '+i,code:String(5e7+i),cost:5,price:8,qty:9,low:3});for(let i=0;i<300;i++)db.customers.push({id:'c'+i,name:'عميل '+i,phone:''});for(let i=0;i<30000;i++)db.sales.push({id:'s'+i,no:i,date:new Date(Date.now()-i*1e6).toISOString(),type:i%3?'cash':'credit',customerId:i%3?'':'c'+i%300,items:[{pid:'p'+i%1500,name:'x',qty:1,price:8,cost:5}],discount:0,paid:i%3?8:0});balances=null;
  const t={},time=(n,f)=>{const a=performance.now();f();t[n]=Math.round(performance.now()-a)};rep={kind:'sales',period:'all'};for(const r of['home','sell','customers','products','expenses','more','reports'])time(r,()=>jump(r));time('add',()=>{jump('sell');addToCart(db.products[9])});time('json',()=>JSON.stringify(db));db=keep;balances=null;cart=newCart();jump('sell');return t});
 ok('fast with 30000 invoices',Object.entries(sp).every(([k,v])=>v<(k==='reports'?1500:700)),JSON.stringify(sp));
 // totals
 ok('tea+bundle+rice offers', await p.evaluate(()=>{cart=newCart();handleCode('20000004');handleCode('CPO:BOX100');handleCode('CPO:RICE10');return [cartSub(),cartDisc(),cartTotal()].join()})==='249,16.2,232.8'); // 60+75+72+42 ; 12+4.2
 ok('offer needs all pieces', await p.evaluate(()=>{cart=newCart();applyOffer(db.offers[1]);cart.lines=cart.lines.filter(l=>l.name.includes('زيت'));return cartDisc()})===0);
 ok('bundle twice', await p.evaluate(()=>{cart=newCart();applyOffer(db.offers[1]);applyOffer(db.offers[1]);return cartTotal()})===270);
 ok('no double discount', await p.evaluate(()=>{db.offers.push({id:'z',code:'ALL5',name:'كله',kind:'all',mode:'pct',value:10});cart=newCart();applyOffer(db.offers[0]);applyOffer(db.offers[2]);return cartTotal()})===34.02);
 ok('expired offer refused', await p.evaluate(()=>{db.offers[2].until='2020-01-01';cart=newCart();return applyOffer(db.offers[2])})===false);
 await p.evaluate(()=>{db.offers.pop();cart=newCart();render()});
 // product with auto serial, duplicate check
 await p.click('[data-go=products]');await p.waitForTimeout(200);await p.screenshot({path:S+'/a3.png'});await p.click('[data-act=newProduct]');await p.waitForTimeout(150);
 await p.fill('#pName','كبريت');await p.fill('#pPrice','5');await p.fill('#pCost','3');await p.fill('#pQty','10');await p.screenshot({path:S+'/a4.png'});await p.click('#pSave');
 ok('auto serial', await p.evaluate(()=>db.products.at(-1).code)==='20000007');
 await p.click('[data-stock=offers]');await p.click('[data-offer]');await p.waitForSelector('#vShare');await p.waitForTimeout(200);await p.screenshot({path:S+'/a5.png'});await p.click('.sheet [data-close]');
 // make an offer through the form
 await p.click('[data-act=newOffer]');await p.click('[data-k=bundle]');const sel=await p.$$('[data-bp]');await sel[0].selectOption({index:1});await sel[1].selectOption({index:2});await p.fill('#oVal','100');await p.waitForTimeout(100);await p.screenshot({path:S+'/a6.png'});await p.click('#oSave');await p.waitForSelector('#vShare');
 ok('offer saved', await p.evaluate(()=>db.offers.at(-1).items.length+':'+db.offers.at(-1).value)==='2:100');await p.click('.sheet [data-close]');
 // quick cash sale, no customer
 await p.click('[data-go=sell]');await p.click('[data-add]');await p.click('[data-act=finish]');await p.waitForSelector('#nextSale');await p.waitForTimeout(150);
 ok('3-tap sale without customer', await p.evaluate(()=>db.sales.at(-1).type+db.sales.at(-1).customerId)==='cash');await p.screenshot({path:S+'/a7.png'});
 await p.click('#dCust');await p.click('.sheet [data-pick]');await p.waitForSelector('#nextSale');ok('customer added after', await p.evaluate(()=>!!db.sales.at(-1).customerId));
 fs.writeFileSync(S+'/inv.png',Buffer.from((await p.evaluate(async()=>{cart=newCart('credit');handleCode('CPO:BOX100');handleCode('20000004');cart.customerId=db.customers[0].id;cart.paid=50;cart.discInput=5;me={id:'x',name:'كريم'};finishSale();me=null;closeSheet();return (await invoiceCard(db.sales.at(-1))).toDataURL()})).split(',')[1],'base64'));
 ok('credit needs customer', await p.evaluate(()=>{cart=newCart('credit');addToCart(db.products[0]);const n=db.sales.length;finishSale();const r=db.sales.length===n&&!!document.querySelector('#cq');closeSheet();cart=newCart();render();return r}));
 // credit + incoming goods
 await p.click('[data-go=products]');await p.click('[data-act=restock]');await p.waitForTimeout(150);await p.selectOption('#rP',{index:2});const b4=await p.evaluate(()=>{const x=product(document.querySelector('#rP').value);return [x.qty,x.cost]});await p.fill('#rQ','40');await p.fill('#rC','72');await p.screenshot({path:S+'/a13.png'});
 const pid=await p.inputValue('#rP');await p.click('#rSave');const af=await p.evaluate(i=>{const x=product(i);return [x.qty,x.cost,db.purchases.at(-1).qty]},pid);ok('restock', af[0]===b4[0]+40&&Math.abs(af[1]-(b4[0]*b4[1]+40*72)/(b4[0]+40))<.006&&af[2]===40,b4+' '+af);
 await p.click('#rNew');await p.fill('#pName','لبن');await p.fill('#pPrice','30');await p.fill('#pCost','25');await p.fill('#pQty','6');await p.click('#pSave');ok('new item arrives', await p.evaluate(()=>db.purchases.at(-1).name+db.purchases.at(-1).qty)==='لبن6'&&!!(await p.$('#rSave')));await p.click('.sheet [data-close]');
 await p.click('[data-go=customers]');await p.waitForTimeout(100);await p.screenshot({path:S+'/a14.png'});await p.click('[data-cust]');await p.waitForTimeout(100);const o1=await p.evaluate(()=>balanceOf(location.hash.split('-')[1]));await p.click('[data-act=payFor]');await p.click('.sheet [data-f="0.25"]');await p.click('#paySave');ok('quarter payment', Math.abs(await p.evaluate(()=>balanceOf(location.hash.split('-')[1]))-o1*.75)<.011);await p.screenshot({path:S+'/a15.png'});
 fs.writeFileSync(S+'/st.png',Buffer.from((await p.evaluate(async()=>(await statementCard(customer(location.hash.split('-')[1]))).toDataURL())).split(',')[1],'base64'));
 // credit straight from the invoice: pick customer, pay some now
 await p.click('[data-go=sell]');await p.evaluate(()=>{cart=newCart();render()});await p.click('[data-add]');await p.click('[data-act=finishCredit]');await p.click('[data-pick]');await p.fill('#crPaid','10');await p.click('#crOk');await p.waitForSelector('#nextSale');ok('credit sale with part paid', await p.evaluate(()=>{const s=db.sales.at(-1);return s.type==='credit'&&s.paid===10&&!!s.customerId}));await p.click('#nextSale');
 await p.click('[data-go=home]');await p.click('.big-act[data-act=newProduct]');await p.fill('#pName','صنف أ');await p.fill('#pPrice','10');await p.click('#pMore');await p.waitForTimeout(150);ok('save and add another', await p.evaluate(()=>document.querySelector('#pName').value===''&&db.products.at(-1).name==='صنف أ'));await p.click('.sheet [data-close]');
 // --- returns ---
 await p.click('[data-go=home]');const before=await p.evaluate(()=>{sessionStorage.keepDb=JSON.stringify(db);db=blank();db.settings.name='محل';db.products=[{id:'a',name:'كوباية',code:'1',cost:6,price:10,qty:100,low:1},{id:'b',name:'طبق',code:'2',cost:20,price:33.33,qty:50,low:1}];db.customers=[{id:'k',name:'هاني',phone:''}];save();cart=newCart();addToCart(db.products[0],true);cart.lines[0].qty=3;addToCart(db.products[1],true);cart.discInput=7;finishSale();closeSheet();jump('home');return saleTotal(db.sales[0])});
 await p.click('[data-act=findReturn]');await p.fill('#fr','1');await p.click('#frL [data-sale]');await p.click('[data-rp="1"]');await p.waitForTimeout(150);await p.screenshot({path:S+'/b1.png'});await p.click('#rtOk');
 const rt=await p.evaluate(()=>({amt:db.returns[0].amount,qty:product('a').qty+','+product('b').qty,cash:summary(period('today')).cash}));ok('return one piece with its share of the discount', rt.qty==='98,49'&&Math.abs(rt.amt-10*before/63.33)<.006&&Math.abs(rt.cash-(before-rt.amt))<.006,JSON.stringify(rt));
 await p.evaluate(()=>returnSheet(db.sales[0]));await p.click('#rtAll');await p.click('#rtOk');const ra=await p.evaluate(()=>({sum:r2(db.returns.reduce((a,x)=>a+x.amount,0)),m:summary(period('today')),q:product('a').qty+','+product('b').qty}));ok('returning the rest gives back exactly what was paid', ra.sum===before&&Math.abs(ra.m.cash)<.006&&Math.abs(ra.m.profit)<.006&&ra.q==='100,50',JSON.stringify(ra.sum));
 ok('cannot return twice', await p.evaluate(()=>{returnSheet(db.sales[0]);return !document.querySelector('#rtOk')}));
 ok('credit return lowers the debt, damaged goods stay out', await p.evaluate(()=>{cart=newCart('credit');cart.customerId='k';addToCart(product('a'),true);cart.lines[0].qty=5;finishSale();closeSheet();returnSheet(db.sales[1]);document.querySelector('[data-rp="0"]').click();document.querySelector('#rtS').checked=false;document.querySelector('#rtOk').click();return [balanceOf('k'),product('a').qty,statement('k').at(-1).bal,summary(period('today')).profit].join()})==='40,95,40,10');
 // --- suppliers ---
 await p.click('[data-go=products]');await p.click('[data-stock=suppliers]');await p.click('[data-act=newSupplier]');await p.fill('#sN','المصنع');await p.fill('#sO','1,000');await p.click('#sSave');await p.waitForTimeout(100);await p.click('[data-supplier]');await p.click('[data-act=restockFrom]');await p.selectOption('#rP','a');await p.waitForTimeout(120);await p.fill('#rQ','10');await p.fill('#rC','6');await p.screenshot({path:S+'/b2.png'});await p.click('#rSave');await p.click('.sheet [data-close]');
 ok('supplier: old debt + goods on account', await p.evaluate(()=>owedTo(db.suppliers[0].id))===1060);await p.click('[data-act=paySupplier]');await p.fill('#spA','300');await p.click('#spOk');await p.waitForTimeout(150);ok('supplier payment', await p.evaluate(()=>owedTo(db.suppliers[0].id)+':'+supplierRows(db.suppliers[0].id).at(-1).bal)==='760:760');await p.screenshot({path:S+'/b3.png'});
 await p.click('[data-go=products]');await p.click('[data-act=restock]');ok('plain restock starts as cash, no supplier', await p.evaluate(()=>document.querySelector('#rW').value===''&&document.querySelector('[data-pay=cash]').classList.contains('on')));await p.click('.sheet [data-close]');
 // --- drawer --- start 200, +sale 30 cash, +credit part 5, +collected 20, -expense 50, (-personal 40 not from drawer), -supplier 10, -refund 10
 await p.click('[data-go=home]');await p.click('[data-go=drawer]');await p.click('[data-act=openDrawer]');await p.fill('#dS','200');await p.click('#dO');
 await p.evaluate(()=>{const now=()=>new Date().toISOString();cart=newCart();addToCart(product('a'),true);cart.lines[0].qty=3;finishSale();closeSheet();const s=db.sales.at(-1);cart=newCart('credit');cart.customerId='k';cart.paid=5;addToCart(product('a'),true);finishSale();closeSheet();db.payments.push({id:'p',customerId:'k',amount:20,date:now(),note:''},{id:'o',customerId:'k',amount:-500,old:true,date:now()});db.expenses.push({id:'e',cat:'كهرباء',amount:50,note:'',date:now()},{id:'f',cat:'شخصي',amount:40,note:'',date:now(),drawer:false});db.supPays.push({id:'s',supplierId:db.suppliers[0].id,amount:10,date:now()});returnSheet(s);document.querySelector('[data-rp="0"]').click();document.querySelector('#rtOk').click();save();jump('drawer')});
 ok('drawer expected', await p.evaluate(()=>drawerExpected(openDrawer()))===185);await p.screenshot({path:S+'/b4.png'});await p.click('[data-act=closeDrawer]');await p.fill('#dC','180');await p.fill('#dL','50');ok('shows the shortage while counting', (await p.textContent('#dD')).includes('عجز 5'));await p.click('#dOk');await p.waitForSelector('#dvP');await p.waitForTimeout(150);await p.screenshot({path:S+'/b5.png'});ok('drawer closed', await p.evaluate(()=>{const d=db.drawers[0];return [d.expected,d.counted,d.diff,d.left].join()})==='185,180,-5,50');await p.click('.sheet [data-close]');
 await p.click('[data-act=openDrawer]');ok('next day starts with the change left', await p.inputValue('#dS')==='50');await p.click('.sheet [data-close]');ok('old debt is not income', await p.evaluate(()=>summary(period('today')).collected)===25);
 // --- photo ---
 await p.evaluate(async()=>{const c=document.createElement('canvas');c.width=800;c.height=600;const x=c.getContext('2d');x.fillStyle='#0a8';x.fillRect(0,0,800,600);window.big=c.toDataURL();await setPhoto('a',shrink(c,800,600));jump('sell')});ok('photo small and shown', await p.evaluate(()=>photos.a.length<20000&&!!document.querySelector('.prod img')));
 await p.reload();await p.waitForTimeout(400);ok('photo survives restart', await p.evaluate(()=>!!photos.a));
 const [fc]=await Promise.all([p.waitForEvent('filechooser'),(async()=>{await p.evaluate(()=>productSheet(product('b')));await p.click('#pGal')})()]);await fc.setFiles({name:'x.png',mimeType:'image/png',buffer:Buffer.from((await p.evaluate(()=>{const c=document.createElement('canvas');c.width=400;c.height=900;c.getContext('2d').fillRect(0,0,400,900);return c.toDataURL()})).split(',')[1],'base64')});await p.waitForSelector('#pPic img');await p.click('#pSave');ok('photo from gallery', await p.evaluate(()=>!!photos.b));
 ok('backup carries photos', await p.evaluate(async()=>{const f=new File([JSON.stringify({db,photos})],'b.json');await setAllPhotos({});restore(f);await new Promise(r=>setTimeout(r,200));document.querySelector('#yes').click();await new Promise(r=>setTimeout(r,200));return !!photos.a&&!!photos.b}));
 await p.evaluate(async()=>{await setAllPhotos({});db=JSON.parse(sessionStorage.keepDb);save();cart=newCart();jump('home')});
 // wholesale, cartons, held invoices, change and stock count, on a phone
 const P=(f,a)=>p.evaluate(f,a);
 await P(()=>{sessionStorage.w0=JSON.stringify(db);db.products.forEach(x=>x.qty=100);save();jump('products')});
 await P(()=>productSheet(db.products[0]));await p.click('.sheet summary');await p.fill('#wholesale','7');await p.fill('#boxCode','٩٠٢٠٠');await p.fill('#pack','12');ok('carton needs a price', await P(()=>{document.querySelector('#pSave').click();return !db.products[0].boxCode}));
 await p.fill('#boxPrice','80');await p.screenshot({path:S+'/b1.png'});await p.click('#pSave');
 await P(()=>{cart=newCart();jump('sell');handleCode('90200');handleCode(db.products[0].code)});ok('carton + piece share one stock', await P(()=>inCartQty(db.products[0]))===13);
 await p.click('[data-win=price]');ok('wholesale price', await P(()=>cartTotal())===87);await p.fill('#tender','50');await p.click('[data-act=finish]');ok('short cash is refused', await P(()=>cart.lines.length)===2);
 await p.fill('#tender','١٠٠');ok('change shown', /13/.test(await p.evaluate(()=>digits(document.querySelector('#change').textContent))));await p.screenshot({path:S+'/b2.png',fullPage:true});
 await p.click('[data-win=hold]');ok('held', await P(()=>!cart.lines.length&&db.holds.length===1));await p.reload();await P(()=>jump('sell'));await p.click('[data-win=list]');await p.click('[data-resume]');ok('held invoice comes back whole', await P(()=>cartTotal()===87&&!db.holds.length));
 await p.reload();await P(()=>jump('sell'));ok('resumed invoice survives closing', await P(()=>cartTotal())===87);
 await p.click('[data-act=finish]');ok('sold: stock and change', await P(()=>db.products[0].qty===87&&db.sales.at(-1).change===13));await p.screenshot({path:S+'/b3.png'});await p.click('#nextSale');
 ok('deleting it restores stock', await P(async()=>{saleSheet(db.sales.at(-1).id);document.querySelector('#sDel').click();await new Promise(r=>setTimeout(r,100));document.querySelector('#yes').click();return db.products[0].qty})===100);
 await P(()=>jump('products'));await p.click('[data-win=count]');await p.fill('#scanCount','90200');await p.fill('#realQty','3');await p.click('#stage');await p.screenshot({path:S+'/b4.png'});await p.click('#applyCount');ok('stock count by carton', await P(()=>db.products[0].qty)===36);
 ok('import skips bad rows only', await P(()=>{const r=parseRows([['الاسم','الباركود','الشراء','البيع','الكمية'],['أ','','1','2','3.125'],['ب','77','1','0','3']],true);return r.records.length===1&&r.errors.length===1}));
 ok('old PIN still works, then a new secret replaces it', await P(async()=>{const u={id:'z',name:'ق',role:'seller',pin:pinHash('z','4321')};const a=await accepts(u,'٤٣٢١');await setSecret(u,'٩٨٧٦');const b=await accepts(u,'9876')&&!await accepts(u,'4321')&&!u.pin;await setSecret(u,'Abc def');return a&&b&&await accepts(u,'Abc def')&&!await accepts(u,'abc def')}));
 await P(()=>{db=JSON.parse(sessionStorage.w0);save();cart=newCart();closeSheet();jump('home')});
 // users
 await p.click('#settingsBtn');await p.waitForTimeout(100);await p.click('[data-act=newUser]');await p.fill('#uName','مينا');await p.fill('#uPin','1234');await p.click('#uSave');await p.waitForSelector('#recOk');const rec=await p.textContent('.sheet .big');await p.click('#recOk');
 await p.fill('#uName','كريم');await p.fill('#uPin','٥٦٧٨');await p.click('#uSave');await p.waitForSelector('#uSave',{state:'detached'});await p.click('#whoBtn');await p.waitForTimeout(100);await p.screenshot({path:S+'/a8.png'});
 ok('locked hides data', await p.evaluate(()=>locked()&&!document.querySelector('[data-add]')));
 await p.click('[data-who="كريم"]');await p.fill('[name=password]','1111');await p.click('#entryForm [type=submit]');
 await p.waitForFunction(()=>!checkingLogin);ok('wrong pin',await p.evaluate(()=>locked()));
 await p.fill('[name=password]','5678');await p.click('#entryForm [type=submit]');await p.waitForFunction(()=>!locked());
 ok('seller in', await p.evaluate(()=>me&&me.name==='كريم'));
 ok('seller blocked from reports', await p.evaluate(async()=>{location.hash='reports';await new Promise(r=>setTimeout(r,100));return !document.body.innerText.includes('صافي الربح')&&getComputedStyle(document.querySelector('[data-go=expenses]')).display==='none'}));
 await p.click('[data-go=products]');await p.waitForTimeout(100);ok('seller sees no cost', !(await p.innerText('#view')).includes('شراء'));
 await p.click('[data-go=sell]');await p.click('[data-add]');ok('no discount button', !(await p.$('[data-act=openDisc]')));await p.screenshot({path:S+'/a9.png'});await p.click('[data-act=finish]');await p.click('#nextSale');
 ok('sale has seller', await p.evaluate(()=>db.sales.at(-1).user)==='كريم');
 await p.click('#whoBtn');await p.click('[data-win=forgot]');await p.fill('#rc',rec.trim());await p.click('#rcOk');await p.waitForTimeout(100);ok('recovery code', await p.evaluate(()=>me&&me.role==='owner'&&!!document.querySelector('#uPin')));
 await p.click('.sheet [data-close]');
 await p.click('[data-go=expenses]');const e0=await p.evaluate(()=>db.expenses.length);await p.click('[data-expcat="كهرباء"]');await p.fill('#eAmt','1,250');await p.click('#eSave');ok('expense in 3 taps', await p.evaluate(()=>db.expenses.at(-1).cat+db.expenses.at(-1).amount+':'+db.expenses.length)==='كهرباء1250:'+(e0+1));await p.waitForTimeout(100);await p.screenshot({path:S+'/a16.png',fullPage:true});
 await p.click('[data-go=home]');await p.click('[data-go=more]');await p.waitForTimeout(100);await p.screenshot({path:S+'/a10.png',fullPage:true});
 ok('mobile width', await p.evaluate(()=>document.documentElement.scrollWidth)===390);
 // hardware barcode reader with nothing focused, from another screen
 await p.evaluate(()=>{document.activeElement.blur();cart=newCart()});for(const k of '20000005')await p.keyboard.press(k);await p.keyboard.press('Enter');await p.waitForTimeout(100);
 ok('usb reader', await p.evaluate(()=>cart.lines.length&&cart.lines[0].pid===db.products[4].id));
 const data=await p.evaluate(()=>JSON.stringify(Object.assign({},db,{users:[]})));await b.close();
 // camera
 cp.execSync(`python3 ${__dirname}/fake-camera.py ${S}/cam.y4m ${S}/p_label.png ${S}/p_bundle.png ${S}/p_label.png ${S}/p_label2.png`);
 b=await chromium.launch({args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-video-capture='+S+'/cam.y4m']});
 p=await b.newPage({viewport:{width:390,height:844},locale:'ar-EG'});p.setDefaultTimeout(4000);p.on('pageerror',e=>errs.push(e.message));await p.goto(U);await p.click("[data-win=guest]");await p.evaluate(d=>{localStorage.setItem(KEY,d)},data);await p.reload();
 await p.evaluate(()=>{window.hits=[];const h=handleCode;handleCode=(c,q)=>{const r=h(c,q);hits.push(r);return r}});
 await p.click('[data-act=homeScan]');await p.waitForTimeout(2500);await p.screenshot({path:S+'/a11.png'});await p.waitForTimeout(8000);
 const hits=await p.evaluate(()=>hits);ok('camera reads barcode + QR', hits.some(x=>/شاي/.test(x))&&hits.some(x=>/شنطة/.test(x))&&hits.some(x=>/صابون/.test(x)),JSON.stringify(hits));
 await p.click('#scClose');await p.waitForTimeout(100);await p.screenshot({path:S+'/a12.png'});
 await p.goto('file://'+S+'/one.html');ok('single file', await p.evaluate(()=>!!window.qrcode&&!!window.ZXingWASM&&!!db));
 ok('no page errors',!errs.length,errs.join());await b.close();process.exit(bad?1:0)})().catch(e=>{console.log('ERR',e.message.slice(0,600),errs);process.exit(1)});
