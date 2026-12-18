const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {Store}=require('./store.cjs');
const {notebookCommand}=require('./notebook-store.cjs');

function fixture(t){
  const root=path.resolve('.runtime');
  fs.mkdirSync(root,{recursive:true});
  const folder=fs.mkdtempSync(path.join(root,'local-book-'));
  let store=new Store(folder);
  const call=command=>notebookCommand(store,{epoch:store.profileEpoch,...command});
  const read=()=>call({action:'read'});
  const spaces=read().spaces;
  spaces[0].folders=['旅行'];
  const write=(changes,extra={})=>call({action:'write',version:read().version,spaces,changes,purge:[],images:[],...extra});
  t.after(()=>store.close());
  return {read,write,spaces,store,reopen(){store.close();store=new Store(folder)}};
}
const note={id:1,title:'日记',created:1,edited:2,space:0,folder:'旅行',tags:['照片'],deleted:null,
  pinned:false,favorite:true,content:[['h2',['日落']],['checklist',[['done',['带相机']]]]]};

test('独立保存，重开保留，任务还原不覆写，拒绝过期账号与旧版本',t=>{
  const {read,write,store,reopen}=fixture(t);
  const taskState=store.snapshot();
  assert.ok(write([note]).ok);
  assert.deepEqual(taskState,store.snapshot());
  store.restore(taskState);
  const epoch=store.profileEpoch;
  reopen();
  assert.deepEqual(read().notes,[note]);
  assert.match(write([],{epoch}).error,/账号/);
  assert.match(write([],{version:0}).error,/变化/);
  assert.equal(read().version,1);
});

test('字段、引用和正文校验，批量失败回滚，最近删除不可直接编辑',t=>{
  const {read,write,spaces}=fixture(t);
  const before=read();
  for(const props of [{title:null},{space:1},{id:0},{tags:['']},{deleted:1},{content:[['script',['文本']]]},{pinned:1},{rawHtml:''}]){
    assert.equal(write([{...note,...props}]).ok,false);
    assert.deepEqual(read(),before);
  }
  assert.equal(write([note,note]).ok,false);
  assert.deepEqual(read(),before);
  assert.equal(write([note]).ok,true);
  assert.equal(write([],{spaces:before.spaces}).ok,false);
  assert.equal(write([],{purge:[1]}).ok,false);
  const deleted={...note,deleted:123};
  assert.equal(write([deleted]).ok,true);
  assert.equal(write([{...deleted,title:'改写'}]).ok,false);
  assert.equal(write([],{purge:[1,2]}).ok,false);
  assert.deepEqual(read().notes,[deleted]);
  assert.ok(write([note]).ok);
  spaces[0].folders=[];
  assert.ok(write([{...note,space:2,folder:''}]).ok);
  assert.equal(read().notes[0].space,2);
});

test('图片引用、共享和清理，错误信息不透传 SQLite 异常',t=>{
  const {read,write,store}=fixture(t);
  const id=crypto.randomUUID();
  const data='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const first={...note,content:[['img',id]]},second={...first,id:2};
  assert.equal(write([first]).ok,false);
  assert.equal(write([first],{images:[{id,data:'data:image/png;base64,ZmFrZQ=='}]}).ok,false);
  assert.equal(read().notes.length,0);
  assert.ok(write([first,second],{images:[{id,data}]}).ok);
  assert.ok(write([note]).ok);
  assert.equal(read().images.length,1);
  assert.ok(write([{...second,deleted:3}]).ok);
  assert.ok(write([],{purge:[2]}).ok);
  assert.equal(read().images.length,0);
  store.db.exec("CREATE TRIGGER test_rollback BEFORE UPDATE ON book_notes BEGIN SELECT RAISE(ABORT,'private-path'); END");
  const failed=write([{...note,title:'失败'}]);
  assert.equal(failed.ok,false);
  assert.doesNotMatch(failed.error,/private-path|SQL|stack/);
  assert.deepEqual(read().notes,[note]);
});

test('拒绝循环正文和稀疏数组，不留下无法重开的笔记',t=>{
  const {read,write,spaces}=fixture(t);
  const before=read();
  const loop=[];
  loop.push(['ul',loop]);
  assert.equal(write([{...note,content:loop}]).ok,false);
  assert.equal(write([{...note,tags:new Array(1)}]).ok,false);
  assert.equal(write([],{spaces:new Array(3)}).ok,false);
  spaces[0].folders=new Array(1);
  assert.equal(write([]).ok,false);
  assert.deepEqual(read(),before);
});

test('等待退出账号期间笔记保存失败，保留原账号及其数据库',async t=>{
  const {store}=fixture(t);
  const {Cloud}=require('./cloud.cjs');
  let switched=false,finish;
  const user={id:'demo'};
  const cloud=new Cloud({directory:store.directory,getStore:()=>store,switchProfile:()=>{switched=true},
    seal:x=>x,request:()=>new Promise(resolve=>{finish=resolve})});
  cloud.user=user;cloud.token='mock';cloud.saveSession();
  let dirty=false;
  const pending=cloud.logout(()=>{if(dirty)throw Error('未保存')});
  dirty=true;
  finish({ok:true,json:async()=>({})});
  await assert.rejects(pending,/未保存/);
  assert.equal(switched,false);
  assert.equal(cloud.user,user);
  assert.equal(fs.existsSync(cloud.filename),true);
});
