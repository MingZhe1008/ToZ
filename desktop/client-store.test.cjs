const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Store}=require('./store.cjs');
const {openClientStore}=require('./client-store.cjs');
const {documentOf}=require('./sync-model.cjs');
const {createTask}=require('../prototype/domain.mjs');
const {legacyBackup,readBackup,restoreSummary}=require('../prototype/notes.mjs');
const {Cloud}=require('./cloud.cjs');

// The optional fixture comes from git archive of the pre-notebook release.
const Older=process.env.TOZ_COMPAT_FIXTURE?require(path.resolve(process.env.TOZ_COMPAT_FIXTURE,'desktop/store.cjs')).Store:Store;
function fixture(t){
  const root=path.resolve('.runtime');
  fs.mkdirSync(root,{recursive:true});
  const dir=fs.mkdtempSync(path.join(root,'compat-'));
  const stores=new Set();
  const keep=s=>{stores.add(s);return s;};
  t.after(()=>{
    for(const s of stores)if(s.db.isOpen)s.close();
    if(path.dirname(dir)===root&&path.basename(dir).startsWith('compat-'))fs.rmSync(dir,{recursive:true,force:true});
  });
  return {dir,keep};
}
function seed(store){
  const base=store.snapshot();
  const tasks=['潮汐','底片'].map(title=>createTask(title,null,'个人','任务说明'));
  store.commit({...base,tasks},base.version);
  store.setMeta('cloudBase',documentOf(store.snapshot()));
  store.updateSettings({largeText:true,widgetPinned:true});
}
const add=store=>store.note({taskId:store.snapshot().tasks[0].id,kind:'add',body:'原稿',id:crypto.randomUUID(),
  profileEpoch:store.profileEpoch,version:store.snapshot().version});

test('旧库 WAL、记录顺序、设置和云基线完整迁入，回退后双方独立',t=>{
  const {dir,keep}=fixture(t),old=keep(new Older(dir));
  seed(old);
  const before=old.snapshot();
  assert.ok(fs.statSync(old.filename+'-wal').size);
  const next=keep(openClientStore(dir));
  assert.equal(next.migrated,true);
  assert.deepEqual(next.snapshot(),before);
  assert.deepEqual(next.meta('cloudBase'),old.meta('cloudBase'));
  assert.deepEqual(readBackup(fs.readFileSync(path.join(next.directory,'before-upgrade.json'),'utf8')),before);
  const saved=add(next);
  assert.deepEqual(old.snapshot(),before);
  const changed=old.snapshot();changed.tasks[0].title='旧版修改';old.commit(changed,changed.version);
  next.close();
  const reopened=keep(openClientStore(dir));
  assert.deepEqual(reopened.snapshot(),saved);
  assert.equal(old.snapshot().tasks[0].title,'旧版修改');
  assert.equal(reopened.snapshot().tasks[0].notes[0].body,'原稿');
});
test('新版兼容导出可交给旧版 Store 恢复，原记事本和回收项保留',t=>{
  const {dir,keep}=fixture(t),store=keep(openClientStore(dir));
  seed(store);const saved=add(store);
  store.note({kind:'trash',taskId:saved.tasks[0].id,id:saved.tasks[0].notes[0].id,
    profileEpoch:store.profileEpoch,version:saved.version});
  const full=add(store),args={version:full.version,profileEpoch:store.profileEpoch};
  const copy=JSON.parse(legacyBackup(full,args,store.profileEpoch));
  assert.equal(copy.schema,1);assert.equal(copy.tasks[0].notes,undefined);
  assert.equal(copy.tasks[0].note,'任务说明');
  assert.match(restoreSummary(full.tasks,copy.tasks),/清空/);
  const backward=keep(new Older(path.join(dir,'downgrade')));
  backward.restore(copy);assert.deepEqual(backward.snapshot().tasks,copy.tasks);
  assert.equal(store.snapshot().tasks[0].notes.length,2);
  assert.throws(()=>legacyBackup(full,{...args,version:0},store.profileEpoch));
  assert.throws(()=>legacyBackup(full,args,'another-profile'));
});
test('上个开发版已有笔记和回收项，提交后未写外部标记可以继续切换',t=>{
  const {dir,keep}=fixture(t),old=keep(new Store(dir));seed(old);const first=add(old);
  old.note({kind:'trash',taskId:first.tasks[0].id,id:first.tasks[0].notes[0].id,version:first.version,profileEpoch:old.profileEpoch});
  const expected=add(old);old.setMeta('notesProtocol',true);
  const next=keep(openClientStore(dir));assert.deepEqual(next.snapshot(),expected);assert.equal(next.meta('notesProtocol'),true);
  next.close();fs.unlinkSync(path.join(dir,'v2.active'));
  add(old);
  assert.deepEqual(keep(openClientStore(dir)).snapshot(),expected);
});
test('无效历史或备份写入失败不激活，修复后可安全重试',t=>{
  const {dir,keep}=fixture(t),old=keep(new Store(dir));seed(old);
  old.setMeta('schema',99);assert.throws(()=>openClientStore(dir),/旧版数据库版本/);
  old.setMeta('schema',1);
  const block=path.join(dir,'v2','before-upgrade.json.tmp');
  fs.mkdirSync(block);assert.throws(()=>openClientStore(dir),/停止切换/);
  assert.equal(fs.existsSync(path.join(dir,'v2.active')),false);
  fs.rmdirSync(block);
  assert.deepEqual(keep(openClientStore(dir)).snapshot(),old.snapshot());
});
test('升级后缺库或账号标记不匹配时拒绝回退和静默切换',t=>{
  const {dir,keep}=fixture(t),old=keep(new Store(dir));seed(old);
  const next=keep(openClientStore(dir));next.close();
  fs.renameSync(next.filename,next.filename+'.saved');
  assert.throws(()=>openClientStore(dir),/缺失/);
  assert.equal(fs.existsSync(next.filename),false);
  fs.renameSync(next.filename+'.saved',next.filename);
  fs.writeFileSync(path.join(dir,'v2.active'),JSON.stringify({generation:2,id:'wrong',migrated:true}));
  fs.writeFileSync(path.join(dir,'cloud-session.json'),JSON.stringify({user:{id:'test'},token:'fixture'}));
  assert.throws(()=>new Cloud({directory:dir,unseal:s=>s,switchProfile:()=>openClientStore(dir)}),/不匹配/);
});
