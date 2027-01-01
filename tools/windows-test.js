const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm'),path=require('node:path');
const {commit}=require('../desktop/windows');
const dir=fs.mkdtempSync(path.join(require('os').tmpdir(),'win-check-'));
const file=path.join(dir,'data.json');
commit(file,'{"v":1,"sales":[1]}');
for(const phase of ['before','after']){
 const run=require('node:child_process').spawnSync(process.execPath,['-e',`
 const fs=require('fs'),rename=fs.renameSync;
 fs.renameSync=function(a,b){if(b===process.argv[1]){
  if(process.argv[2]==='after')rename(a,b);
  process.kill(process.pid,'SIGKILL');return;
 }rename(a,b)};
 require('./desktop/windows').commit(process.argv[1],'{"v":1,"sales":[1,2]}')`,file,phase],{cwd:path.join(__dirname,'..')});
 assert.notEqual(run.status,0);assert.deepEqual(JSON.parse(fs.readFileSync(file)).sales,phase==='before'?[1]:[1,2]);
 assert.deepEqual(JSON.parse(fs.readFileSync(file+'.bak')).sales,[1]);
}
console.log('PASS process killed before and after atomic rename');
const html=fs.readFileSync(path.join(__dirname,'../web/index.html'),'utf8');
const source=html.split('<script>')[1].split('</script>')[0];
const store=new Map(),elem={classList:{add(){},toggle(){}},addEventListener(){}};
let saved;
const desk={prefs:()=>({}),onError(){},load:()=>saved,save:v=>(saved=v,true)};
const ctx={MutationObserver:class{observe(){}},window:{clientproDesktop:desk,addEventListener(){}},document:{body:elem,querySelector:()=>elem,addEventListener(){},querySelectorAll:()=>[]},assert,console,structuredClone,localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}};
vm.runInNewContext(source.slice(0,source.lastIndexOf('\nrender();'))+'\n('+test.toString()+')()',ctx);
function test(){
 render=jump=toast=doneSheet=()=>{};
 db=blank();const p={name:'صنف',id:'p',qty:50000,price:10,wholesale:8,cost:4,boxCode:'902',code:'123',pack:12,boxPrice:90};
 db.products=[p];cart=newCart();cart.bulk=true;
 addToCart(p,true);handleCode('902',true);assert.equal(cartTotal(),98);
 cart.tender='١٠٠';finishSale();assert.equal(db.sales[0].change,2);assert.equal(p.qty,49987);
 assert.equal(load().sales[0].items[0].pack,12);
 cart=newCart();addToCart(p,true);cart.tender='2';finishSale();assert.equal(db.sales.length,1);
 holdNow();assert.equal(held().length,1);assert.equal(load().holds[0].cart.lines[0].price,10);
 const h=['الاسم','الباركود','الشراء','البيع','الكمية'];
 const rows=parseRows([h,['صنف','123','4','6','1'],['جديد','890','5','6','١٬٥٠٠'],['مكرر','890','4','5','1'],['خطأ','888','4','5','x']],true);
 assert.equal(rows.errors.length,3);assert.equal(rows.records.length,1);
 assert.equal(parseRows([['الاسم','الهاتف','الرصيد'],['عميل','','150']],false).records.length,1);
 db.users=[{id:'m',role:'manager'}];me=db.users[0];assert(supervises()&&!isOwner()&&canDiscount()&&canReturn());
 me.role='seller';assert(!supervises());assert(loginView().includes('password'));
 db.users=[];me=null;db.customers=[{id:'c',name:'عميل'}];
 let seed=42,total=98,debt=0,stock=49987;
 const rnd=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
 save=()=>{balances=null};
 for(let i=0;i<3000;i++){
  const credit=rnd(2),bulk=rnd(2),box=rnd(3)===0,qty=1+rnd(3);
  cart=newCart(credit?'credit':'cash');cart.bulk=bulk;cart.customerId=credit?'c':'';
  for(let j=0;j<qty;j++)handleCode(box?'902':'123',true);
  const value=qty*(box?90:bulk?8:10);
  if(credit){cart.paid=rnd(value+1);debt+=value-cart.paid}
  stock-=qty*(box?12:1);total+=value;finishSale();
  assert.equal(p.qty,stock);assert.equal(saleTotal(db.sales.at(-1)),value);
  if(i%50===0)assert.equal(balanceOf('c'),debt);
 }
 assert.equal(balanceOf('c'),debt);assert.equal(db.sales.reduce((n,s)=>n+saleTotal(s),0),total);
 console.log('PASS roles, Excel validation, holds, change, 3000 randomized retail, wholesale, carton and credit sales');
}
async function devicesTest(){
 const handlers={},folder=path.join(dir,'usb');fs.mkdirSync(folder);
 const win={webContents:{getPrintersAsync:async()=>[{name:'POS'}],print:(opts,cb)=>{assert.equal(opts.silent,true);assert.equal(opts.deviceName,'POS');cb(true)}}};
 const ipcMain={handle:(k,v)=>handlers[k]=v,on:(k,v)=>handlers[k]=v};
 const json=JSON.stringify({v:1,sales:[{id:'a'}]});
 require('../desktop/windows').install({app:{getPath:()=>dir,on:ipcMain.on},dialog:{},ipcMain,getWin:()=>win,readData:()=>json,backupDir:()=>dir});
 const dev=(act,arg)=>handlers.device(null,act,arg);
 await dev('configure',{receipt:'POS',label:'POS',a4:'POS',folder});
 for(const kind of ['a4','label','receipt'])assert(await dev('print',kind));
 handlers['before-quit']();
 assert.equal(fs.readFileSync(path.join(folder,fs.readdirSync(folder)[0]),'utf8'),json);
 console.log('PASS simulated printer routing and second backup to test folder');
}
devicesTest().catch(e=>{console.error(e);process.exitCode=1});
