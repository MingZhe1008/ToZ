const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {Store}=require('./store.cjs');
const {Cloud}=require('./cloud.cjs');
const {attachBook,empty}=require('./notebook-sync.cjs');
const {notebookCommand}=require('./notebook-store.cjs');
const {createService}=require('../sync-server/server.cjs');
const {backupJSON,readBackup}=require('../prototype/notes.mjs');
const {createTask}=require('../prototype/domain.mjs');
const {documentOf}=require('./sync-model.cjs');
const {openProfileStore}=require('./profile-store.cjs');
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+Xua1WQAAAABJRU5ErkJggg==';
const pic={id:crypto.randomUUID(),data:png};
function note(id=1,title='旅行'){
  return {id,title,space:0,folder:'随笔',tags:['照片'],pinned:true,favorite:true,deleted:null,created:1,edited:2,content:[['b',['看海']],['img',pic.id]]};
}
function setup(t){
  const folder=path.resolve('.runtime');fs.mkdirSync(folder,{recursive:true});
  const root=fs.mkdtempSync(path.join(folder,'book-sync-'));
  const make=(name,legacy=false)=>{
    const store=new Store(path.join(root,name));t.after(()=>store.close());
    if(!legacy)attachBook(store);
    const run=arg=>notebookCommand(store,{epoch:store.profileEpoch,...arg});
    const read=()=>run({action:'read'});
    const write=(changes,extra={})=>{
      const {spaces,version}=read();
      if(!spaces[0].folders.length)spaces[0].folders.push('随笔');
      const reply=run({action:'write',changes,purge:[],images:[],spaces,version,...extra});
      assert.ok(reply.ok,reply.error);
    };
    return {store,read,write};
  };
  return {root,make};
}
async function clients(t){
  const {root,make}=setup(t),mail=new Map();
  const svc=createService({directory:path.join(root,'server'),pepper:'book-sync-test-'.repeat(4),sendMail:async(e,c)=>mail.set(e,c)});
  await new Promise(resolve=>svc.server.listen(0,'127.0.0.1',resolve));t.after(async()=>{svc.server.closeAllConnections();await new Promise(resolve=>svc.server.close(resolve));svc.close();});
  const url='http://127.0.0.1:'+svc.server.address().port;
  async function client(name,account){
    const local=make(name),{store}=local;
    const cloud=new Cloud({directory:store.directory,getStore:()=>store,switchProfile:()=>{},seal:v=>v,unseal:v=>v,url});
    if(account){cloud.user=account.user;cloud.token=account.token;}
    else{
      const email=name+'@example.com';
      await cloud.code(email);await cloud.login(email,mail.get(email),false);
    }
    const sync=async()=>assert.equal((await cloud.sync()).error,'');
    return {...local,cloud,sync,api:cloud.api.bind(cloud)};
  }
  const a=await client('first'),b=await client('other',a.cloud);
  return {a,b,client,svc,url};
}
test('双机同号新建、图文标签、移动、并发编辑、删除与恢复、彻底删除',async t=>{
  const {a,b}=await clients(t);
  a.write([note()],{images:[pic]});b.write([note(1,'第二台')],{images:[pic]});
  await a.sync();await b.sync();await a.sync();
  assert.deepEqual(a.store.book.document(),b.store.book.document());
  assert.equal(b.read().notes.length,2);
  const original=c=>c.read().notes.find(n=>n.title==='旅行');
  const spaces=a.read().spaces;spaces[1].folders=['项目资料'];
  a.write([{...original(a),space:1,folder:'项目资料',tags:['新标签']}],{spaces});
  b.write([{...b.read().notes.find(n=>n.title==='第二台'),title:'离线笔记'}]);
  await a.sync();await b.sync();await a.sync();
  assert.deepEqual(original(b).tags,['新标签']);assert.equal(original(b).space,1);
  assert.equal(a.read().images[0].data,png);
  a.write([{...original(a),title:'甲'}]);b.write([{...original(b),title:'乙'}]);
  await a.sync();await b.sync();await a.sync();
  assert.deepEqual(a.read().notes.map(n=>n.title).sort(),['甲','乙（冲突副本）','离线笔记'].sort());
  const target=c=>c.read().notes.find(n=>n.title==='甲');
  a.write([{...target(a),deleted:33}]);await a.sync();await b.sync();assert.equal(target(b).deleted,33);
  b.write([{...target(b),deleted:null}]);await b.sync();await a.sync();assert.equal(target(a).deleted,null);
  a.write(a.read().notes.map(n=>({...n,deleted:34})));await a.sync();
  a.write([],{purge:a.read().notes.map(n=>n.id)});await a.sync();await b.sync();
  assert.deepEqual(b.read().notes,[]);assert.deepEqual(b.read().images,[]);
});
test('直接调用鉴权、账号隔离、图片与文件夹校验、并发版本及回滚',async t=>{
  const {a,client,svc,url}=await clients(t);
  const put=(document,version=0,extra={})=>a.api('/sync/notebook',{document,version,...extra},'PUT');
  assert.equal((await fetch(url+'/sync/notebook')).status,401);
  const good=empty();good.spaces[0].folders=['随笔'];good.notes=[note(crypto.randomUUID())];good.images=[pic];
  for(const bad of [{...good,images:[]},{...good,spaces:empty().spaces},{...good,imports:[0]},
    {...good,notes:[...good.notes,...good.notes]},{...good,images:[{...pic,data:'data:image/svg+xml,xx'}]},
    {...good,notes:[{...good.notes[0],content:[['script',[]]]}]},{...good,notes:[{...good.notes[0],tags:[' ','x']}]}])
    await assert.rejects(put(bad),{status:400});
  await assert.rejects(put(good,0,{user_id:'other'}),{status:400});
  const replies=await Promise.allSettled([put(good),put(good)]);
  assert.equal(replies.filter(r=>r.reason?.status===409).length,1);
  const alternate=png.slice(0,-4)+'AAAA';
  await assert.rejects(put({...good,images:[{...pic,data:alternate}]},1),{status:400});
  assert.deepEqual((await a.api('/sync/notebook')).document,good);
  const other=await client('isolated');assert.equal((await other.api('/sync/notebook')).document,null);
  svc.db.exec("CREATE TRIGGER fail_book BEFORE INSERT ON books BEGIN SELECT RAISE(ABORT,'private-path');END;");
  await assert.rejects(put(empty(),1),{status:500,message:'服务暂时不可用'});
  assert.deepEqual((await a.api('/sync/notebook')).document,good);
  assert.equal(svc.db.prepare('SELECT count(*) AS n FROM book_revisions').get().n,0);
});
function oldSnapshot(store){
  const task=createTask('旧任务','2026-10-25','ToZ','任务说明','2026-10-25');
  const now=new Date().toISOString();
  task.notes=[{id:crypto.randomUUID(),body:'原文\n第二行',createdAt:now,updatedAt:now,deletedAt:null}];
  return {...store.snapshot(),tasks:[task],projects:['ToZ']};
}
test('旧任务本机迁移、每日备份、离线首次复制、恢复原子性和重开',t=>{
  const {root,make}=setup(t),a=make('legacy',true),b=make('fresh');
  const old=oldSnapshot(a.store);
  a.store.restore(old);attachBook(a.store);
  assert.equal(a.read().notes[0].folder,'原任务笔记');
  assert.equal(a.store.snapshot().tasks[0].notes,undefined);
  a.write([note(2)],{images:[pic],spaces:[{name:'个人空间',folders:['原任务笔记','随笔']},...a.read().spaces.slice(1)]});
  a.store.book.flush();
  const folder=path.join(a.store.directory,'backups');
  const file=fs.readFileSync(path.join(folder,fs.readdirSync(folder)[0]),'utf8');
  assert.equal(JSON.parse(file).schema,3);
  assert.throws(()=>readBackup(file));assert.equal(readBackup(file,true).notebook.images[0].data,png);
  b.store.restore(readBackup(file,true));b.store.restore(readBackup(backupJSON(old),true));
  assert.deepEqual(a.store.book.document(),b.store.book.document());
  const broken=readBackup(file,true);broken.notebook.images=[];
  assert.throws(()=>b.store.restore(broken),/图片/);
  assert.deepEqual(a.store.book.document(),b.store.book.document());
  const account=openProfileStore(a.store,path.join(root,'account'),{importLocal:true,attachBook});
  assert.deepEqual(account.book.document(),a.store.book.document());account.close();
  const again=openProfileStore(a.store,path.join(root,'account'),{restoreSession:true,attachBook});
  assert.deepEqual(again.book.document(),a.store.book.document());again.close();
});
test('旧云端任务迁移先持久化再移除关联，重复同步不重复导入',async t=>{
  const {a,b}=await clients(t);
  const document=documentOf(oldSnapshot(a.store));
  const {version}=await a.api('/sync/v2');
  await a.api('/sync/v2',{version,document},'PUT');
  const request=a.cloud.request;
  a.cloud.request=(url,opts)=>url.endsWith('/sync/notebook')&&opts.method==='PUT'?Promise.reject(new TypeError()):request(url,opts);
  assert.ok((await a.cloud.sync()).error);
  assert.equal((await b.api('/sync/v2')).document.tasks[0].notes.length,1);
  a.cloud.request=request;
  await a.sync();await b.sync();
  assert.equal(b.read().notes.length,1);
  assert.equal((await b.api('/sync/v2')).document.tasks[0].notes,undefined);
  await a.sync();assert.equal(a.read().notes.length,1);
});
test('上传中继续输入以及断网重试均不丢失编辑',async t=>{
  const {a,b}=await clients(t);
  a.write([note()],{images:[pic]});
  const request=a.cloud.request;
  a.cloud.request=async(url,options)=>{
    if(url.endsWith('/sync/notebook')&&options.method==='PUT')a.write([{...note(),title:'上传中输入'}]);
    return request(url,options);
  };
  await a.sync();assert.equal(a.read().notes[0].title,'上传中输入');assert.ok(a.cloud.status().pending);
  a.cloud.request=async()=>{throw new TypeError('offline')};
  assert.ok((await a.cloud.sync()).error);
  a.cloud.request=request;await a.sync();await b.sync();assert.equal(b.read().notes[0].title,'上传中输入');
});
test('已回收任务迁入最近删除，彻底删除后可主动恢复新旧备份并重新同步',async t=>{
  const {a,b}=await clients(t);
  const old=oldSnapshot(a.store);old.tasks[0].deletedAt=new Date().toISOString();
  a.store.restore(old);
  assert.ok(a.read().notes[0].deleted);
  const full=backupJSON(a.store.backupSnapshot());
  await a.sync();await b.sync();
  for(const backup of [full,backupJSON(old)]){
    a.write([],{purge:[a.read().notes[0].id]});await a.sync();await b.sync();
    assert.equal(b.read().notes.length,0);
    a.store.restore(readBackup(backup,true));await a.sync();await b.sync();
    assert.equal(b.read().notes.length,1);
    assert.ok(b.read().notes[0].deleted);
  }
});
