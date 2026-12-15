const fs=require('node:fs');
const path=require('node:path');
const {DatabaseSync}=require('node:sqlite');
const {isDeepStrictEqual:equal}=require('node:util');
const {Store,validateSnapshot}=require('./store.cjs');
const {validateDocument}=require('./sync-model.cjs');
const {backupJSON}=require('../prototype/notes.mjs');

const identity='clientGeneration';
const exists=name=>!!fs.statSync(name,{throwIfNoEntry:false});

// One read statement sees a consistent SQLite snapshot, including committed WAL
// pages. Do not open the legacy database with Store: its constructor writes DDL.
function rows(db){
  if(Object.values(db.prepare('PRAGMA quick_check').get())[0]!=='ok'||
      db.prepare('PRAGMA foreign_key_check').all().length)throw Error('数据库完整性检查失败');
  return db.prepare(`SELECT 0 AS kind,rowid AS seq,key AS id,NULL AS a,NULL AS b,value AS payload FROM meta
    UNION ALL SELECT 1,rowid,id,started,initial_plan,data FROM tasks
    UNION ALL SELECT 2,rowid,id,task_id,NULL,data FROM events
    ORDER BY kind,seq`).all();
}
function legacyRows(file){
  if(!exists(file))return null;
  const source=new DatabaseSync(file,{readOnly:true});
  try{
    const data=rows(source);
    const meta=new Map(data.filter(r=>r.kind===0).map(r=>[r.id,JSON.parse(r.payload)]));
    if(meta.get('schema')!==1||meta.has(identity)||!Number.isSafeInteger(meta.get('version'))||meta.get('version')<0)
      throw Error('无法识别旧版数据库版本');
    if(meta.has('cloudBase')&&meta.get('cloudBase')!==null)validateDocument(meta.get('cloudBase'));
    return data;
  }finally{source.close();}
}
function initialize(store,source){
  const {db}=store;
  db.exec('BEGIN IMMEDIATE');
  try{
    const initial=rows(db);
    if(initial.length!==2||store.meta('version')!==0||store.meta('schema')!==1)
      throw Error('发现未确认的新版数据，已停止自动迁移');
    if(source){
      db.exec('DELETE FROM meta');
      const insert=[
        db.prepare('INSERT INTO meta(rowid,key,value) VALUES(?,?,?)'),
        db.prepare('INSERT INTO tasks(rowid,id,started,initial_plan,data) VALUES(?,?,?,?,?)'),
        db.prepare('INSERT INTO events(rowid,id,task_id,data) VALUES(?,?,?,?)')
      ];
      for(const r of source){
        const args=[r.seq,r.id];
        if(r.kind)args.push(r.a);
        if(r.kind===1)args.push(r.b);
        insert[r.kind].run(...args,r.payload);
      }
      if(!equal(rows(db),source))throw Error('迁移前后数据不一致');
      const snapshot=store.snapshot();
      validateSnapshot(snapshot);
      // On the web the unchanged old SQLite value is the safety copy. Avoid
      // requiring room for a third database-sized value in the origin quota.
      if(!db.browserStorage){
        const safety=path.join(store.directory,'before-upgrade.json');
        const json=backupJSON(snapshot);
        fs.writeFileSync(safety+'.tmp',json);
        fs.renameSync(safety+'.tmp',safety);
      }
    }
    const mark={generation:2,id:crypto.randomUUID(),migrated:!!source};
    store.setMeta(identity,mark);
    db.exec('COMMIT');
    return mark;
  }catch(error){
    if(db.isTransaction)db.exec('ROLLBACK');
    throw error;
  }
}
function valid(mark){
  return mark?.generation===2&&typeof mark.id==='string'&&!!mark.id&&typeof mark.migrated==='boolean';
}
function openClientStore(directory){
  const next=path.join(directory,'v2'),file=path.join(next,'toz.sqlite');
  // Keep a separate witness so losing a migrated file cannot resurrect old data.
  const witness=path.join(directory,'v2.active');
  let store;
  try{
    const switched=exists(witness),expected=switched?JSON.parse(fs.readFileSync(witness,'utf8')):null;
    if(switched&&(!valid(expected)||!exists(file)))throw Error('新版副本或切换标记缺失');
    store=new Store(next,{expectedGeneration:expected});
    let mark=store.meta(identity,null);
    if(!switched){
      // A process killed after COMMIT but before writing the witness must never
      // import again. Only a pristine, uncommitted destination may be retried.
      if(!mark)mark=initialize(store,legacyRows(path.join(directory,'toz.sqlite')));
      if(!valid(mark))throw Error('新版数据标记无效');
      store.close();store=null;
      store=new Store(next,{expectedGeneration:mark});
      validateSnapshot(store.snapshot());
      fs.writeFileSync(witness+'.tmp',JSON.stringify(mark));
      fs.renameSync(witness+'.tmp',witness);
    }
    store.migrated=mark.migrated;
    return store;
  }catch(error){
    store?.close();
    const failure=Error('无法打开新版数据，已停止切换。请保留新旧副本，检查存储空间和备份后重试。'+error.message,{cause:error});
    failure.code='TOZ_PROFILE';
    throw failure;
  }
}
module.exports={openClientStore};
