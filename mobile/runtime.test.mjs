import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createBridge}=require('./test-native.cjs');
const root=path.resolve(import.meta.dirname,'..');
const adapter=path.join(root,'mobile/node-adapters.mjs');
async function context(options={}){
  fs.mkdirSync(path.join(root,'.runtime'),{recursive:true});
  const dir=options.dir||fs.mkdtempSync(path.join(root,'.runtime/android-unit-'));
  const bridge=createBridge(dir),callbacks={};
  const result=await build({entryPoints:[path.join(root,'mobile/runtime.mjs')],write:false,bundle:true,format:'iife',platform:'browser',inject:[adapter],plugins:[{name:'native',setup(b){b.onResolve({filter:/^node:(fs|path|sqlite|util)$/},()=>({path:adapter}));}}]});
  const sandbox={ToZAndroid:bridge,crypto:globalThis.crypto,TextEncoder,structuredClone,Intl,console,URL,AbortSignal,setTimeout:()=>0,clearTimeout(){},setInterval(){},location:{reload(){}},CustomEvent:class{},document:{hidden:true,documentElement:{classList:{add(){}},dataset:{}},dispatchEvent(){},addEventListener(type,fn){callbacks[type]=fn;}}};
  sandbox.window=sandbox;
  if(options.request)bridge.request=(id,url,method,headers,body)=>queueMicrotask(async()=>{
    try{const response=await options.request(url,method,JSON.parse(headers),body?JSON.parse(body):null);sandbox.tozNativeEvent('http',{id,status:200,body:JSON.stringify(response)});}
    catch(error){sandbox.tozNativeEvent('http',{id,error:error.message});}
  });
  vm.runInNewContext(result.outputFiles[0].text,sandbox);
  return {api:sandbox.toz,bridge,dir,sandbox,close(){bridge.close();fs.rmSync(dir,{recursive:true,force:true});}};
}
const task=()=>({id:'mobile-task',title:'手机任务',note:'',project:'个人',planStart:null,plan:null,initialPlan:null,started:null,completedDate:null,done:false,subtasks:[],events:[{id:'create-event',type:'create',date:'2026-10-25',at:'2026-10-25T10:00:00Z'}]});
test('Android 只读迁移旧数据与云基线，升级后旧版仍能独立保存',async()=>{
  const {Store}=require('../desktop/store.cjs');
  const {documentOf}=require('../desktop/sync-model.cjs');
  fs.mkdirSync(path.join(root,'.runtime'),{recursive:true});
  const dir=fs.mkdtempSync(path.join(root,'.runtime/android-upgrade-'));
  const old=new Store(path.join(dir,'offline'));
  const seed=old.snapshot();seed.tasks=[task()];const before=old.commit(seed,0);
  old.setMeta('cloudBase',documentOf(before));
  const c=await context({dir});
  try{
    const loaded=c.api.read();assert.ok(loaded.ok,loaded.error);assert.ok(loaded.migrated);
    assert.deepEqual(structuredClone(loaded.snapshot),before);
    const result=c.api.note({kind:'add',body:'安卓笔记',id:crypto.randomUUID(),taskId:'mobile-task',profileEpoch:loaded.profileEpoch,version:before.version});
    assert.equal(result.ok,true,result.error);
    const next=old.snapshot();next.tasks[0].title='旧版副本';old.commit(next,next.version);
    assert.equal(old.snapshot().tasks[0].notes,undefined);
    c.bridge.close();
    const check=new Store(path.join(dir,'offline','v2'));
    try{
      assert.deepEqual(check.meta('cloudBase'),documentOf(before));
      assert.equal(check.snapshot().tasks[0].notes[0].body,'安卓笔记');
      assert.equal(check.snapshot().tasks[0].title,'手机任务');
    }finally{check.close();}
  }finally{old.close();c.close();}
});
test('Android bridge persists real SQLite snapshots, rejects stale writes and protects first start / history',async()=>{
  const c=await context();try{
    const initial=c.api.read();assert.equal(initial.ok,true,initial.error);assert.equal(initial.snapshot.tasks.length,0);
    initial.snapshot.tasks=[task()];let saved=c.api.commit(initial.snapshot,0);assert.equal(saved.ok,true,saved.error);
    assert.equal(c.api.commit(initial.snapshot,0).ok,false);
    const next=structuredClone(saved.snapshot);next.tasks[0].started='2026-10-25';next.tasks[0].events.push({id:'start-event',type:'start',date:'2026-10-25',at:'2026-10-25T11:00:00Z'});
    saved=c.api.commit(next,saved.snapshot.version);assert.equal(saved.ok,true,saved.error);
    const corrupt=structuredClone(saved.snapshot);corrupt.tasks[0].started='2026-10-24';assert.equal(c.api.commit(corrupt,saved.snapshot.version).ok,false);
    const erase=structuredClone(saved.snapshot);erase.tasks[0].events=[];assert.equal(c.api.commit(erase,saved.snapshot.version).ok,false);
    assert.equal(c.api.read().snapshot.tasks[0].events.length,2);
    assert.ok(fs.existsSync(path.join(c.dir,'offline/v2/toz.sqlite')));
    assert.ok(fs.readdirSync(path.join(c.dir,'offline/v2/backups')).length);
  }finally{c.close();}
});
test('Android purge uses separate checked transaction; restore makes safety backup',async()=>{
  const c=await context();try{
    const state=c.api.read().snapshot;state.tasks=[task()];let saved=c.api.commit(state,state.version);assert.equal(saved.ok,true,saved.error);
    assert.equal(c.api.purge({kind:'task',id:'mobile-task'},saved.snapshot.version).ok,false);
    const next=structuredClone(saved.snapshot);next.tasks[0].deletedAt='2026-10-25T12:00:00Z';next.tasks[0].events.push({id:'delete-event',type:'task_delete',date:'2026-10-25',at:'2026-10-25T12:00:00Z'});
    saved=c.api.commit(next,saved.snapshot.version);assert.equal(saved.ok,true,saved.error);
    assert.equal(c.api.purge({kind:'task',id:'mobile-task'},0).ok,false);
    const purged=c.api.purge({kind:'task',id:'mobile-task'},saved.snapshot.version);assert.equal(purged.ok,true,purged.error);assert.equal(purged.snapshot.tasks.length,0);
    c.sandbox.tozPendingImport={...state,tasks:[task()]};c.sandbox.tozConfirmImport();
    assert.equal(c.api.read().snapshot.tasks.length,1);
    assert.ok(fs.readdirSync(path.join(c.dir,'offline/v2')).some(name=>name.startsWith('before-restore-')));
  }finally{c.close();}
});
test('Android login prompts before consuming code, independent of network',async()=>{
  const c=await context();try{
    const state=c.api.read().snapshot;state.tasks=[task()];assert.equal(c.api.commit(state,state.version).ok,true);
    const prompt=await c.api.cloud('login',{email:'test@example.com',code:'123456'});
    assert.equal(prompt.needsLocalChoice,true);assert.equal(prompt.taskCount,1);
    const changed=await c.api.cloud('login',{localDataChoice:'copy',localVersion:0});assert.equal(changed.choiceChanged,true);
  }finally{c.close();}
});
test('Android account session resumes without profile reload loop and syncs through native HTTP adapter',async()=>{
  let document=null,version=0;
  const user={id:'android-user',identities:[{address:'android@example.com'}]};
  const request=async(url,method,headers,body)=>{
    if(url.endsWith('/auth/login'))return {user,token:'test-only-token'};
    assert.equal(headers.Authorization,'Bearer test-only-token');
    if(url.endsWith('/sync')&&method==='PUT'){assert.equal(body.version,version);document=body.document;version++;return {version};}
    if(url.endsWith('/sync'))return {document,version,user};
    return {};
  };
  const first=await context({request});let second;
  try{
    const original=first.api.read().snapshot;original.tasks=[task()];assert.equal(first.api.commit(original,0).ok,true);
    await first.api.cloud('login',{email:'android@example.com',code:'123456',localDataChoice:'copy',localVersion:1});
    const session=fs.readFileSync(path.join(first.dir,'session/cloud-session.json'),'utf8');assert.match(session,/sealed:/);
    first.bridge.close();
    second=await context({dir:first.dir,request});
    const resumed=second.api.read();assert.equal(resumed.ok,true,resumed.error);assert.equal(resumed.snapshot.tasks.length,1);
    assert.equal(second.api.cloudStatus().user.id,user.id);
    const status=await second.api.cloud('sync');assert.equal(status.error,'');assert.equal(status.pending,false);assert.equal(document.tasks[0].title,'手机任务');
    const edited=second.api.read().snapshot;edited.tasks[0].title='安卓离线编辑';assert.equal(second.api.commit(edited,edited.version).ok,true);
    await second.api.cloud('sync');assert.equal(document.tasks[0].title,'安卓离线编辑');
    assert.equal(JSON.parse(fs.readFileSync(path.join(first.dir,'offline/v2/backups',fs.readdirSync(path.join(first.dir,'offline/v2/backups'))[0]),'utf8')).tasks[0].title,'手机任务');
  }finally{if(second)second.bridge.close();first.close();}
});
test('Android login completes without page reload, auto-syncs, and logout unlocks the offline profile',async()=>{
  const remoteTask={...task(),id:'remote-task',title:'电脑端已有任务',events:[{...task().events[0],id:'remote-create'}]};
  let remote={schema:1,tasks:[remoteTask],projects:['个人'],recurrences:[],projectColors:{},projectTrash:[]},version=1,gets=0;
  const user={id:'switch-user',identities:[{address:'switch@example.com'}]};
  const c=await context({request:async(url,method,headers,body)=>{
    if(url.endsWith('/auth/login'))return {user,token:'test-only-switch-token'};
    if(url.endsWith('/auth/logout'))return {};
    if(method==='PUT'){assert.equal(body.version,version);remote=body.document;version++;return {version};}
    gets++;return {document:remote,version,user};
  }});
  try{
    let state=c.api.read().snapshot;state.tasks=[task()];
    for(let i=0;i<4;i++){const result=c.api.commit(state,state.version);assert.equal(result.ok,true,result.error);state=result.snapshot;}
    const profiles=[];c.api.onProfile(snapshot=>profiles.push(snapshot));
    const login=await c.api.cloud('login',{email:'switch@example.com',code:'123456',localDataChoice:'keep',localVersion:state.version});
    const read=c.api.read();assert.equal(read.ok,true,read.error);
    assert.equal(login.error,'');assert.equal(login.pending,false);assert.ok(gets>0,'login must automatically sync');
    assert.equal(read.snapshot.tasks[0].id,'remote-task');assert.ok(read.snapshot.version<state.version,'account version can be lower than offline version');
    assert.equal(profiles.length,1);assert.ok(profiles[0]?.tasks,'profile event must carry replacement snapshot');
    assert.equal((await c.api.cloud('sync')).error,'','manual sync must be available immediately');
    await c.api.cloud('logout');assert.equal(c.api.read().ok,true);assert.equal(c.api.read().snapshot.tasks[0].id,'mobile-task');assert.equal(c.api.cloudStatus().user,null);
    assert.equal(profiles.length,2);assert.equal((await c.api.cloud('sync')).user,null);
    const again=await c.api.cloud('login',{email:'switch@example.com',code:'234567',localDataChoice:'keep',localVersion:c.api.read().snapshot.version});
    assert.equal(again.error,'');assert.equal(c.api.read().ok,true,'second login must not remain switching');
  }finally{c.close();}
});
test('Android failed automatic sync does not strand account switching and manual retry recovers',async()=>{
  let fail=true,remote=null,version=0;
  const user={id:'retry-user',identities:[{address:'retry@example.com'}]};
  const c=await context({request:async(url,method,_headers,body)=>{
    if(url.endsWith('/auth/login'))return {user,token:'test-only-retry-token'};
    if(fail)throw new Error('模拟断网');
    if(method==='PUT'){assert.equal(body.version,version);remote=body.document;version++;return {version};}
    return {document:remote,version,user};
  }});
  try{
    const login=await c.api.cloud('login',{email:'retry@example.com',code:'123456'});
    assert.match(login.error,/模拟断网/);assert.equal(c.api.read().ok,true,'network failure must not keep switching lock');
    const state=c.api.read().snapshot;state.tasks=[task()];assert.equal(c.api.commit(state,state.version).ok,true,'offline editing remains available');
    fail=false;const synced=await c.api.cloud('sync');assert.equal(synced.error,'');assert.equal(synced.pending,false);assert.equal(remote.tasks[0].title,'手机任务');
  }finally{c.close();}
});
