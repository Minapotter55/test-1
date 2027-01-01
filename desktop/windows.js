const fs=require('node:fs'),path=require('node:path');
/** Write beside the file, then swap. An antivirus can hold the file for a moment, so try again. */
function atomic(file,text){
 const tmp=file+'.writing';
 fs.writeFileSync(tmp,text,{flush:true});
 for(let n=0;;n++){
  try{fs.renameSync(tmp,file);return}
  catch(e){if(n>=8||!['EPERM','EACCES','EBUSY'].includes(e.code))throw e;Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,50)}
 }
}
const trusted=new Set(); // files this run wrote itself, so there's no need to parse them again
function commit(file,json){
 if(JSON.parse(json).v!==1)throw Error('version');
 if(fs.existsSync(file)){
  let valid=trusted.has(file);if(!valid)try{valid=JSON.parse(fs.readFileSync(file,'utf8')).v===1}catch{}
  if(valid)fs.copyFileSync(file,file+'.bak');
 }
 atomic(file,json);trusted.add(file);
}
function install({app,dialog,ipcMain,getWin,readData,backupDir}){
 const cfgPath=path.join(app.getPath('userData'),'devices.json');
 let cfg={};
 if(fs.existsSync(cfgPath)){try{cfg=JSON.parse(fs.readFileSync(cfgPath,'utf8'))}catch{console.warn('Device settings unavailable')}}
 let timer;
 function mirror(){
  clearTimeout(timer);
  timer=setTimeout(flushMirror,3000);
 }
 function flushMirror(){
   try{
    if(!cfg.folder)return;const json=readData();if(!json)return;
    const data=JSON.parse(json);
    if(!['sales','customers','products','expenses','users'].some(k=>data[k]?.length))return;
    const photos=path.join(backupDir(),'ClientPro-photos.json');
    if(fs.existsSync(photos))atomic(path.join(cfg.folder,'ClientPro-photos.json'),fs.readFileSync(photos));
    atomic(path.join(cfg.folder,'ClientPro-'+new Date().toLocaleDateString('en-CA')+'.json'),json);
   }catch{if(getWin()&&!getWin().isDestroyed())getWin().webContents.send('mirror-error')}
 }
 app.on('before-quit',()=>{clearTimeout(timer);flushMirror()});
 ipcMain.on('prefs',e=>{e.returnValue=cfg});
 ipcMain.handle('device',async(_,act,arg)=>{
  const win=getWin(),wc=win.webContents;
  if(act==='printers')return (await wc.getPrintersAsync()).map(p=>p.name);
  if(act==='folder'){
   const r=await dialog.showOpenDialog(win,{properties:['openDirectory']});
   return r.filePaths[0]||'';
  }
  if(act==='configure'){
   if(arg.folder&&(!fs.statSync(arg.folder).isDirectory()||path.resolve(arg.folder)===path.resolve(backupDir())))throw Error('folder');
   atomic(cfgPath,JSON.stringify(arg));cfg=arg;mirror();return true;
  }
  if(act==='print'){
   const name=cfg[arg];if(!name||!(await wc.getPrintersAsync()).some(p=>p.name===name))return false;
   return new Promise(resolve=>wc.print({silent:true,deviceName:name,printBackground:true,margins:{marginType:'none'},...(arg==='a4'?{pageSize:'A4'}:{usePrinterDefaultPageSize:true})},ok=>resolve(ok)));
  }
  if(act==='drawer'&&cfg.receipt){
   const ps=fs.readFileSync(path.join(__dirname,'drawer.ps1'),'utf8');
   return new Promise(resolve=>require('node:child_process').execFile('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(ps,'utf16le').toString('base64')],{windowsHide:true,timeout:8000,env:{...process.env,POS_PRINTER:cfg.receipt}},e=>resolve(!e)));
  }
  if(act==='read'){
   const res=await dialog.showOpenDialog(win,{filters:[{name:'Excel',extensions:['xlsx']}]});
   if(res.canceled)return;
   const f=res.filePaths[0];if(fs.statSync(f).size>5000000)throw Error('size');
   const book=new (require('exceljs').Workbook)();await book.xlsx.readFile(f);
   const ws=book.worksheets[0];if(!ws||ws.rowCount>10001||ws.columnCount>30)throw Error('size');
   const rows=[];ws.eachRow((r,n)=>{const a=[];for(let i=1;i<=ws.columnCount;i++){const c=r.getCell(i);if(c.formula||c.type===6)throw Error('formula');a.push(c.text.trim())}rows.push(a)});
   return rows;
  }
  if(act==='excel'){
   const r=await dialog.showSaveDialog(win,{defaultPath:'ClientPro.xlsx',filters:[{name:'Excel',extensions:['xlsx']}]});
   if(r.canceled)return false;
   const book=new (require('exceljs').Workbook)(),ws=book.addWorksheet('التقرير',{views:[{rightToLeft:true}]});
   ws.addRows(arg);ws.columns.forEach(c=>c.width=26);ws.getRow(1).font={bold:true};
   await book.xlsx.writeFile(r.filePath);return true;
  }
 });
 return mirror;
}
module.exports={atomic,commit,install};
