// Runs on a disposable Windows runner against installed executables only.
const { _electron }=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
(async()=>{
 const [mode,executablePath,source]=process.argv.slice(2); // source: run from a folder instead of an installed copy
 const app=await _electron.launch({executablePath,args:source?[source,'--no-sandbox']:[],timeout:60000});
 try{
  const page=await app.firstWindow();await page.waitForFunction(()=>typeof demo==='function');
  const file=path.join(await app.evaluate(({app})=>app.getPath('userData')),'data.json');
  const snapshot=path.join(process.env.RUNNER_TEMP,'legacy.json');
  if(mode==='old'){
   assert.equal(fs.existsSync(file),false);
   await page.evaluate(()=>{demo();cart=newCart();addToCart(db.products[0]);finishSale()});
   await page.waitForFunction(()=>JSON.parse(desktop.load()||'{}').sales?.length===9);
   fs.writeFileSync(snapshot,JSON.stringify({file,data:JSON.parse(fs.readFileSync(file))}));
  }else{
   const old=JSON.parse(fs.readFileSync(snapshot));
   assert.equal(file,old.file);assert.deepEqual(JSON.parse(fs.readFileSync(file)),old.data);
   assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(db))),old.data);
   assert.equal(await page.isVisible('#entryForm'),false);
   await page.evaluate(()=>{jump('sell');addToCart(db.products[0])});
   await page.click('[data-win=hold]');await page.reload();
   await page.evaluate(()=>jump('sell'));await page.click('[data-win=list]');await page.click('[data-resume]');
   await page.fill('#tender','١٬٥٠٠');await page.screenshot({path:'sale.png'});
   await page.click('[data-act=finish]');await page.click('#nextSale');
   assert.equal(await page.evaluate(()=>db.sales.length),10);
   await page.evaluate(()=>jump('products'));await page.click('[data-win=count]');
   await page.fill('#scanCount','20000001');await page.fill('#realQty','٢٥');await page.click('#stage');
   assert.match(await page.innerText('#diff'),/الفرق/);await page.click('#applyCount');
   assert.equal(await page.evaluate(()=>db.products[0].qty),25);
   // Excel both ways, and the second backup, inside the installed program
   const dir=fs.mkdtempSync(path.join(process.env.RUNNER_TEMP,'pos-')),xlsx=path.join(dir,'a.xlsx'),usb=path.join(dir,'usb');fs.mkdirSync(usb);
   await app.evaluate(({dialog},f)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:f});dialog.showOpenDialog=async()=>({canceled:false,filePaths:[f]})},xlsx);
   const head=['الاسم','الباركود','الشراء','البيع','الكمية'];
   assert.equal(await page.evaluate(r=>desktop.device('excel',r),[head,['صنف إكسل',6221033101234,4.5,6,12],['ناقص','55','1','0','2']]),true);
   await page.evaluate(()=>{winAction('goods')});await page.click('#importOK');
   assert.deepEqual(await page.evaluate(()=>{const p=db.products.at(-1);return [p.name,p.code,p.cost,p.price,p.qty]}),['صنف إكسل','6221033101234',4.5,6,12]);
   await page.evaluate(()=>jump('reports'));await page.evaluate(()=>winAction('excel'));assert(fs.statSync(xlsx).size>5000);
   assert(Array.isArray(await page.evaluate(()=>desktop.device('printers'))));
   await page.evaluate(f=>desktop.device('configure',{folder:f}),usb);
   await page.waitForTimeout(3600);assert.equal(JSON.parse(fs.readFileSync(path.join(usb,fs.readdirSync(usb).find(f=>/^ClientPro-\d/.test(f))))).sales.length,10);
   await page.evaluate(()=>desktop.device('configure',{}));
   const pw=require('crypto').randomUUID();
   await page.evaluate(async p=>{const u={name:'manager',id:uid(),role:'manager'};await setSecret(u,p);db.users=[u];save();render()},pw);
   await page.screenshot({path:'login.png'});await page.fill('[name=username]','manager');await page.fill('[name=password]',pw);
   await page.click('#entryForm button[type=submit]');
   await page.waitForFunction(()=>!locked());assert.equal(await page.isVisible('#settingsBtn'),false);
   console.log('Installed upgrade and desktop flows passed');
  }
 }finally{await app.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
