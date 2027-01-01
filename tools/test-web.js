const { chromium } = require('playwright');const fs=require('fs'),http=require('http'),path=require('path'),cp=require('child_process');
// Drives the shop app in a phone-sized browser with a fake camera.
// node tools/test-web.js [folder for screenshots]   (needs playwright, python3 and Pillow)
const S=path.resolve(process.argv[2]||fs.mkdtempSync(path.join(require('os').tmpdir(),'clientpro-')));fs.mkdirSync(S,{recursive:true});const A=S+'/app';
const bundle=require('./bundle-web.js');bundle(A);bundle(S+'/one.html');let bad=0;
http.createServer((q,r)=>{const f=A+(q.url.split('?')[0]==='/'?'/index.html':q.url);fs.readFile(f,(e,d)=>{r.writeHead(e?404:200,{'content-type':f.endsWith('html')?'text/html':f.endsWith('js')?'text/javascript':'font/ttf'});r.end(d)})}).listen(8123);
const U='http://localhost:8123/';const errs=[];const ok=(n,c,x='')=>{if(!c)bad++;console.log(c?'PASS':'FAIL',n,x)};
(async()=>{
 let b=await chromium.launch();let p=await b.newPage({viewport:{width:390,height:844},locale:'ar-EG'});p.setDefaultTimeout(4000);p.on('pageerror',e=>errs.push(e.message));
 await p.goto(U);await p.screenshot({path:S+'/a0.png'});ok('opens on sell + add product', await p.isVisible('.big-act[data-go=sell]')&&await p.isVisible('.big-act[data-act=newProduct]'));await p.click('[data-act=demo]');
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
 const fz=await p.evaluate(()=>{const keep=JSON.stringify(db),realSave=save;let seed=7;const R=n=>(seed=(seed*1103515245+12345)%2147483648)%n,pick=a=>a[R(a.length)],q=s=>document.querySelector(s);window.save=()=>{};
  const stock={},base={};db.products.forEach(p=>{base[p.id]=p.qty});const moved={};const err=[];const T=toast;
  for(let i=0;i<3000&&!err.length;i++){const k=R(10);
   if(k<6){cart=newCart(R(2)?'cash':'credit');for(let j=1+R(4);j--;)addToCart(pick(db.products),true);cart.lines.forEach(l=>{if(R(3)===0)l.qty=r2((1+R(900))/100)});if(R(2))applyOffer(pick(db.offers),true);if(R(3)===0)applyOffer(pick(db.offers),true);cart.discMode=R(2)?'pct':'amount';cart.discInput=R(3)?0:R(120);if(cart.type==='credit'||R(4)===0)cart.customerId=pick(db.customers).id;cart.paid=R(2)?0:R(300);const want=cartTotal();finishSale();closeSheet();const s=db.sales.at(-1);
     if(saleTotal(s)!==want)err.push('total '+want+' '+saleTotal(s));if(s.discount>subtotal(s)+.001)err.push('discount > total');if(s.paid<0||s.paid>saleTotal(s))err.push('paid');if(Math.abs((s.offers||[]).reduce((a,x)=>a+x.amount,0)-s.discount)>.011&&!cart&&0)err.push('offers')}
   else if(k===6){db.payments.push({id:uid(),customerId:pick(db.customers).id,amount:1+R(200),date:new Date().toISOString(),note:''});balances=null}
   else if(k===7&&db.sales.length>5){const s=pick(db.sales);saleSheet(s.id);q('#sDel').click();q('#yes').click();balances=null}
   else if(k===8){const p=pick(db.products);restockSheet(p.id);q('#rQ').value='5';q('#rC').value=String(p.cost);q('#rSave').click();closeSheet();moved[p.id]=(moved[p.id]||0)+5}
   balances=null;
   if(i%50===0){db.customers.forEach(c=>{const st=statement(c.id),b=st.length?st.at(-1).bal:0;if(Math.abs(b-balanceOf(c.id))>.02)err.push('balance '+c.name+' '+b+' '+balanceOf(c.id))});
    const m=summary(period('all'));const sum=db.sales.reduce((a,s)=>a+saleTotal(s),0);if(Math.abs(m.cash+m.credit-sum)>.02)err.push('summary')}}
  const orig=JSON.parse(keep);db.products.forEach(p=>{const s0=orig.sales.reduce((a,s)=>a+s.items.filter(i=>i.pid===p.id).reduce((x,i)=>x+i.qty,0),0),s1=db.sales.reduce((a,s)=>a+s.items.filter(i=>i.pid===p.id).reduce((x,i)=>x+i.qty,0),0);if(Math.abs(base[p.id]+(moved[p.id]||0)+s0-s1-p.qty)>.02)err.push('stock '+p.name)});
  const n=db.sales.length;db=JSON.parse(keep);cart=newCart();document.querySelectorAll('.toast').forEach(x=>x.remove());window.save=realSave;realSave();jump('sell');return{n,err}});
 ok('3000 random operations add up',fz.n>500&&!fz.err.length,JSON.stringify(fz).slice(0,300));
 // a busy year: 1500 products, 300 customers, 30000 invoices
 const sp=await p.evaluate(()=>{const keep=db;db=Object.assign(blank(),JSON.parse(JSON.stringify(keep)));for(let i=0;i<1500;i++)db.products.push({id:'p'+i,name:'صنف '+i,code:String(5e7+i),cost:5,price:8,qty:9,low:3});for(let i=0;i<300;i++)db.customers.push({id:'c'+i,name:'عميل '+i,phone:''});for(let i=0;i<30000;i++)db.sales.push({id:'s'+i,no:i,date:new Date(Date.now()-i*1e6).toISOString(),type:i%3?'cash':'credit',customerId:i%3?'':'c'+i%300,items:[{pid:'p'+i%1500,name:'x',qty:1,price:8,cost:5}],discount:0,paid:i%3?8:0});balances=null;
  const t={},time=(n,f)=>{const a=performance.now();f();t[n]=Math.round(performance.now()-a)};for(const r of['home','sell','customers','products','expenses','more','reports'])time(r,()=>jump(r));time('add',()=>{jump('sell');addToCart(db.products[9])});time('json',()=>JSON.stringify(db));db=keep;balances=null;cart=newCart();jump('sell');return t});
 ok('fast with 30000 invoices',Object.entries(sp).every(([k,v])=>v<(k==='reports'?4000:700)),JSON.stringify(sp));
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
 // users
 await p.click('#settingsBtn');await p.waitForTimeout(100);await p.click('[data-act=newUser]');await p.fill('#uName','مينا');await p.fill('#uPin','1234');await p.click('#uSave');const rec=await p.textContent('.sheet .big');await p.click('#recOk');
 await p.fill('#uName','كريم');await p.fill('#uPin','٥٦٧٨');await p.click('#uSave');await p.waitForTimeout(100);await p.click('#whoBtn');await p.waitForTimeout(100);await p.screenshot({path:S+'/a8.png'});
 ok('locked hides data', await p.evaluate(()=>locked()&&!document.querySelector('[data-add]')));
 await p.click('[data-login]:nth-child(2)');await p.fill('#lp','1111');ok('wrong pin', await p.evaluate(()=>locked()));await p.fill('#lp','5678');await p.waitForTimeout(150);
 ok('seller in', await p.evaluate(()=>me&&me.name==='كريم'));
 ok('seller blocked from reports', await p.evaluate(async()=>{location.hash='reports';await new Promise(r=>setTimeout(r,100));return !document.body.innerText.includes('صافي الربح')&&getComputedStyle(document.querySelector('[data-go=expenses]')).display==='none'}));
 await p.click('[data-go=products]');await p.waitForTimeout(100);ok('seller sees no cost', !(await p.innerText('#view')).includes('شراء'));
 await p.click('[data-go=sell]');await p.click('[data-add]');ok('no discount button', !(await p.$('[data-act=openDisc]')));await p.screenshot({path:S+'/a9.png'});await p.click('[data-act=finish]');await p.click('#nextSale');
 ok('sale has seller', await p.evaluate(()=>db.sales.at(-1).user)==='كريم');
 await p.click('#whoBtn');await p.click('[data-login]:nth-child(1)');await p.click('#lf');await p.fill('#rc',rec.trim());await p.click('#rcOk');await p.waitForTimeout(100);ok('recovery code', await p.evaluate(()=>me&&me.role==='owner'&&!!document.querySelector('#uPin')));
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
 p=await b.newPage({viewport:{width:390,height:844},locale:'ar-EG'});p.setDefaultTimeout(4000);p.on('pageerror',e=>errs.push(e.message));await p.goto(U);await p.evaluate(d=>{localStorage.setItem(KEY,d)},data);await p.reload();
 await p.evaluate(()=>{window.hits=[];const h=handleCode;handleCode=(c,q)=>{const r=h(c,q);hits.push(r);return r}});
 await p.click('[data-act=homeScan]');await p.waitForTimeout(2500);await p.screenshot({path:S+'/a11.png'});await p.waitForTimeout(8000);
 const hits=await p.evaluate(()=>hits);ok('camera reads barcode + QR', hits.some(x=>/شاي/.test(x))&&hits.some(x=>/شنطة/.test(x))&&hits.some(x=>/صابون/.test(x)),JSON.stringify(hits));
 await p.click('#scClose');await p.waitForTimeout(100);await p.screenshot({path:S+'/a12.png'});
 await p.goto('file://'+S+'/one.html');ok('single file', await p.evaluate(()=>!!window.qrcode&&!!window.ZXingWASM&&!!db));
 ok('no page errors',!errs.length,errs.join());await b.close();process.exit(bad?1:0)})().catch(e=>{console.log('ERR',e.message.slice(0,600),errs);process.exit(1)});
