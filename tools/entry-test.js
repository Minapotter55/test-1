const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(__dirname+'/../web/index.html','utf8').split('<script>')[1].split('</script>')[0];
async function run(){
 for(const mode of ['desktop','android','safari']){
  const stub={addEventListener(){},classList:{add(){}}};
  const window={addEventListener(){}};
  if(mode==='desktop')window.clientproDesktop={prefs:()=>({}),onError(){},load:()=>null};
  if(mode==='android')window.ClientProAndroid={load:()=>null};
  const ctx={window,document:{...stub,body:stub,querySelector:()=>stub},MutationObserver:class{observe(){}},crypto:require('node:crypto').webcrypto,TextEncoder,btoa,assert};
  await vm.runInNewContext(source.slice(0,source.lastIndexOf('\nrender();'))+'\n('+check.toString()+')()',ctx);
  console.log('PASS entry logic in simulated '+mode);
 }
}
async function check(){
 render=()=>{};
 assert(locked());assert(loginView().includes('data-win="guest"'));
 await winAction('guest');assert(!locked());
 const secret=crypto.randomUUID(),user={id:uid(),name:'بائع',role:'seller',password:await portableHash(secret)};
 db.users=[user];db.settings.name='متجر';assert(locked());
 await winAction('guest');assert(locked());
 assert(loginView().includes('متجر'));assert(!loginView().includes('data-win="guest"'));
 assert(await accepts(user,secret));assert(!await accepts(user,secret+'x'));
 assert(await accepts({id:user.id,pin:pinHash(user.id,secret)},secret));
}
run().catch(e=>{console.error(e);process.exitCode=1});
