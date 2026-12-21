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
  const good=empty();good.spaces[0].folders=['随笔'];
  good.notes=[{...note(crypto.randomUUID()),space:good.spaces[0].id}];good.images=[pic];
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
  const spaces=a.read().spaces;spaces[0].folders.push('随笔');
  a.write([note(2)],{images:[pic],spaces});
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

function legacyBook(){
  const spaces=['个人空间','工作空间','项目空间'].map(name=>({name,folders:[]}));
  spaces[2].folders=['随笔'];
  return {schema:1,spaces,notes:[{...note(crypto.randomUUID()),space:2}],images:[pic],imports:[]};
}
test('固定三空间本机库和旧版完整备份升级，图文及文件夹归属保持一致',t=>{
  const {make}=setup(t),a=make('old',true),b=make('backup');
  const doc=legacyBook(),item={...doc.notes[0],id:1};
  a.read(); // 先建立旧版也有的图文表。
  a.store.setMeta('book-v1',{version:5,nextId:2,spaces:doc.spaces});
  a.store.db.prepare('INSERT INTO book_notes VALUES(?,?)').run(1,JSON.stringify(item));
  a.store.db.prepare('INSERT INTO book_images VALUES(?,?)').run(pic.id,pic.data);
  a.store.db.prepare('INSERT INTO book_links VALUES(?,?)').run(1,pic.id);
  attachBook(a.store);
  const full=JSON.stringify({...b.store.snapshot(),schema:3,notebook:doc});
  b.store.restore(readBackup(full,true));
  const updated=a.store.book.document(),restored=b.store.book.document();
  assert.equal(updated.schema,2);
  assert.deepEqual(updated.spaces,restored.spaces);
  assert.equal(updated.notes[0].space,updated.spaces[2].id);
  assert.deepEqual({...updated.notes[0],id:doc.notes[0].id},restored.notes[0]);
  assert.equal(restored.notes[0].id,doc.notes[0].id);
  assert.deepEqual(a.read().notes,[item]);
  assert.deepEqual(restored.images,[pic]);
  const changed=a.read().spaces;
  changed[2]={...changed[2],name:'写作',icon:'book'};
  a.write([],{spaces:changed});
  b.store.restore(readBackup(backupJSON(a.store.backupSnapshot()),true));
  assert.deepEqual(a.store.book.document(),b.store.book.document());
});

test('空间接口校验字段与归属，旧云文档可升级，升级后拒绝旧格式覆盖',async t=>{
  const {a,b}=await clients(t);
  const put=(version,document)=>a.api('/sync/notebook',{version,document},'PUT');
  const old=legacyBook(),prior=await a.api('/sync/notebook');
  await put(prior.version,old);
  await b.sync();
  // 只下载不要求改写旧端云文档。模拟升级电脑保留的旧基线并实际改名，再检查发布的文档。
  const {spaces,notes}=b.read();
  assert.equal(notes[0].space,2);
  b.store.setMeta('bookBase',old);
  spaces[2].name='我的项目';
  b.write([],{spaces});
  await b.sync();
  const current=await b.api('/sync/notebook');
  assert.equal(current.document.schema,2);
  const {version,document}=current;
  assert.equal(document.notes[0].space,document.spaces[2].id);
  assert.equal(document.notes[0].id,old.notes[0].id);
  await assert.rejects(put(version,old),{status:426});
  for(const change of [{name:' '},{id:'bad'},{name:'工作空间'},{icon:'unknown'},{id:document.spaces[1].id},{extra:0}]){
    const bad=structuredClone(document);
    Object.assign(bad.spaces[0],change);
    await assert.rejects(put(version,bad),{status:400});
  }
  await assert.rejects(put(version,{...document,notes:[],images:[],spaces:[]}),{status:400});
  for(const space of [crypto.randomUUID(),2,document.spaces[0].id])
    await assert.rejects(put(version,{...document,notes:[{...document.notes[0],space}]}),{status:400});
  assert.deepEqual(await a.api('/sync/notebook'),current);
});

test('旧服务器不接收自定义空间，恢复新版能力后自动同步空空间和重命名',async t=>{
  const {a,b}=await clients(t);
  const spaces=a.read().spaces;
  spaces[0].name='个人收藏';
  spaces.push({id:crypto.randomUUID(),name:'资料库',icon:'folder',folders:[]});
  a.write([],{spaces});
  const api=a.cloud.api.bind(a.cloud);
  const requests=[];
  a.cloud.api=async(route,...args)=>{
    requests.push(route);
    const reply=await api(route,...args);
    if(reply.capabilities)reply.capabilities=['task-notes-v1','notebook-v1'];
    return reply;
  };
  const pending=await a.cloud.sync();
  assert.match(pending.error,/工作空间/);
  assert.ok(pending.pending);
  assert.ok(!requests.some(route=>route.startsWith('/sync/notebook')));
  assert.deepEqual(a.read().spaces,spaces);
  a.cloud.api=api;
  await a.sync();await b.sync();
  assert.deepEqual(b.read().spaces,spaces);
  assert.equal(a.cloud.status().pending,false);
});

test('两台电脑离线创建同名和不同名空间，按稳定编号合并并同步名称、图标和归属',async t=>{
  const {a,b}=await clients(t);
  const add=(client,name,withNote)=>{
    const spaces=client.read().spaces,id=crypto.randomUUID();
    spaces.push({id,name,icon:'book',folders:[]});
    client.write([],{spaces});
    if(withNote){
      spaces.at(-1).folders.push('随笔');
      client.write([{...note(1,withNote),space:spaces.length-1}],{spaces,images:[pic]});
    }
    return id;
  };
  const one=add(a,'阅读','第一台'),two=add(b,'阅读','第二台');
  const third=add(a,'项目甲'),fourth=add(b,'项目乙');
  await a.sync();await b.sync();await a.sync();
  const merged=a.store.book.document();
  assert.deepEqual(b.store.book.document(),merged);
  assert.equal(merged.spaces.length,7);
  assert.equal(new Set(merged.spaces.map(s=>s.name.toLowerCase())).size,7);
  for(const id of [one,two,third,fourth])assert.ok(merged.spaces.some(s=>s.id===id));
  for(const [title,id] of [['第一台',one],['第二台',two]]){
    assert.equal(merged.notes.find(n=>n.title===title).space,id);
    const {spaces,notes}=a.read();
    assert.equal(spaces[notes.find(n=>n.title===title).space].id,id);
  }
  const spaces=a.read().spaces;
  Object.assign(spaces.find(s=>s.id===two),{name:'读书笔记',icon:'star'});
  a.write([],{spaces});await a.sync();await b.sync();
  const changed=b.read().spaces.find(s=>s.id===two);
  assert.equal(changed.name,'读书笔记');assert.equal(changed.icon,'star');
  assert.deepEqual(a.store.book.document(),b.store.book.document());
});

test('删除空间与另一台电脑离线编辑、创建笔记竞争，不丢正文图片或留下悬空归属',async t=>{
  const {a,b}=await clients(t);
  a.write([note()],{images:[pic]});
  await a.sync();await b.sync();
  const next=a.read().spaces.slice(1);
  next[0].folders=['随笔'];
  a.write(a.read().notes,{spaces:next});
  b.write([{...b.read().notes[0],content:['离线改写',['img',pic.id]]},note(2,'离线新增')]);
  await a.sync();await b.sync();await a.sync();
  const merged=a.store.book.document();
  assert.deepEqual(merged,b.store.book.document());
  assert.ok(merged.notes.some(n=>n.content.includes('离线改写')));
  assert.ok(merged.notes.some(n=>n.title==='离线新增'));
  assert.deepEqual(merged.images,[pic]);
  for(const n of merged.notes){
    const space=merged.spaces.find(s=>s.id===n.space);
    assert.ok(space&&(!n.folder||space.folders.includes(n.folder)));
  }
});
