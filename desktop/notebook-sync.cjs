const {randomUUID,createHash}=require('node:crypto');
const {isDeepStrictEqual:equal}=require('node:util');
const {initial,prepare,read,validateNote,check,Invalid,bookState}=require('./notebook-store.cjs');
const {validateBook}=require('./notebook-model.cjs');
const empty=()=>({schema:2,spaces:initial().spaces,notes:[],images:[],imports:[]});
const index=items=>new Map(items.map(n=>[n.id,n]));
const order=(a,b)=>a.id<b.id?-1:a.id>b.id?1:0;
const normalize=doc=>{
  doc.notes.sort(order);doc.images.sort(order);doc.imports.sort();
  return doc;
};
function stableId(value){
  const hex=createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,32);
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.+)$/,'$1-$2-$3-$4-$5');
}
function strip(tasks){return tasks.map(({notes,...task})=>task);}
function migrate(doc,tasks,explicit=false){
  const seen=new Set(doc.imports),present=index(doc.notes);
  const space=doc.spaces[0],folder='原任务笔记';
  for(const task of tasks)for(const n of task.notes||[]){
    // An older client may upload another revision. Never overwrite an independently edited import.
    const id=stableId(['task',task.id,n.id,n.updatedAt,n.deletedAt,n.body]);
    if(present.has(id)||(!explicit&&seen.has(id)))continue;
    if(!seen.has(id))doc.imports.push(id);
    present.set(id,true);seen.add(id);
    if(!space.folders.includes(folder))space.folders.push(folder);
    doc.notes.push({id,title:task.title,space:space.id,folder,pinned:false,favorite:false,tags:[],
      created:Math.max(1,Date.parse(n.createdAt)),edited:Math.max(1,Date.parse(n.updatedAt)),
      deleted:n.deletedAt||task.deletedAt?Math.max(1,Date.parse(n.deletedAt||task.deletedAt)):null,
      content:n.body.split('\n').map(line=>['div',line?[line]:[['br',[]]]])});
  }
  return normalize(doc);
}

// Resolve identity before translating anything back to SQLite array indices.
function mergeSpaces(base,local,remote,notes){
  const [before,left,right]=[base,local,remote].map(d=>index(d.spaces));
  const required=new Set([...notes.values()].map(n=>n.space));
  const spaces=[],taken=new Set();
  for(const id of new Set([...right.keys(),...left.keys()])){
    const old=before.get(id),a=left.get(id),c=right.get(id);
    // A deletion wins against an unchanged space, but not against an offline
    // rename, folder edit or new note that would otherwise be orphaned.
    if(old&&(!a||!c)&&equal(old,a||c)&&!required.has(id))continue;
    const pick=k=>!c?a[k]:!a||c[k]!==old?.[k]?c[k]:a[k];
    const title=pick('name');
    let name=title,suffix=2;
    while(taken.has(name.toLowerCase()))name=title+'（'+suffix+++'）';
    taken.add(name.toLowerCase());
    const [b,l,r]=[old,a||c,c||a].map(s=>new Set(s?.folders));
    const names=new Map();
    for(const name of [...r,...l]){
      if(b.has(name)&&(!l.has(name)||!r.has(name)))continue;
      if(!names.has(name.toLowerCase()))names.set(name.toLowerCase(),name);
    }
    spaces.push({id,name,icon:pick('icon'),folders:[...names.values()]});
  }
  // Two offline devices can each remove the other's last remaining space.
  if(!spaces.length)spaces.push(structuredClone(remote.spaces[0]));
  return spaces;
}
function mergeBooks(base,local,remote,auto={}){
  const out=empty();
  out.imports=[...new Set([...local.imports,...remote.imports])];
  const [before,left,right]=[base,local,remote].map(d=>index(d.notes));
  const notes=new Map(),copies=[],imported=new Set(remote.imports);
  for(const id of new Set([...left.keys(),...right.keys()])){
    const b=before.get(id),l=left.get(id),r=right.get(id);
    // A second computer still on the old task model can encounter an already imported note.
    if(!b&&l&&auto[id]===stableId(l)&&imported.has(id)){
      if(r)notes.set(id,r);
      continue;
    }
    let winner;
    if(!b&&r&&l&&auto[id]===stableId(r))winner=l;
    else if(equal(l,r)||equal(b,r))winner=l;
    else if(equal(b,l))winner=r;
    else{
      // Preserve both edits, including edit vs permanent removal. Stable copy IDs make a retry idempotent.
      winner=r;
      if(l)copies.push({...l,id:stableId(['conflict',l]),title:(l.title||'无标题笔记')+'（冲突副本）'});
    }
    if(winner)notes.set(id,winner);
  }
  for(const n of copies)if(!notes.has(n.id))notes.set(n.id,n);
  out.spaces=mergeSpaces(base,local,remote,notes);
  const positions=new Map(out.spaces.map((s,i)=>[s.id,i]));
  const assets=index(remote.images),used=new Set();
  for(const image of local.images){
    check(!assets.has(image.id)||assets.get(image.id).data===image.data,'两台电脑的图片编号冲突，已保留本机版本');
    assets.set(image.id,image);
  }
  for(const n of notes.values()){
    const space=positions.get(n.space);
    check(space!==undefined,'笔记所属工作空间已变化，请重新同步');
    const folders=out.spaces[space].folders;
    let folder=n.folder;
    if(folder&&!folders.includes(folder)){
      folder=folders.find(name=>name.toLowerCase()===folder.toLowerCase())||folder;
      if(!folders.includes(folder))folders.push(folder);
    }
    const note={...n,folder};
    out.notes.push(note);
    for(const ref of validateNote({...note,id:1,space},out.spaces))used.add(ref);
  }
  out.images=[...used].map(id=>assets.get(id));
  return validateBook(normalize(out));
}

function attachBook(store,{notify=()=>{},blocked=()=>false,backupWarning=()=>{}}={}){
  const {db}=store;
  prepare(db);
  db.exec('CREATE TABLE IF NOT EXISTS book_keys(note INTEGER PRIMARY KEY REFERENCES book_notes(id) ON DELETE CASCADE,uid TEXT UNIQUE NOT NULL)');
  const state=()=>bookState(store);
  const revision=()=>state().version;
  function transaction(fn){
    db.exec('BEGIN IMMEDIATE');
    try{fn();db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
  }
  function document(){
    const {spaces,notes,images}=read(store);
    const ids=new Map(db.prepare('SELECT * FROM book_keys').all().map(r=>[r.note,r.uid]));
    for(const n of notes){
      if(!ids.has(n.id)){
        const uid=randomUUID();
        db.prepare('INSERT INTO book_keys VALUES(?,?)').run(n.id,uid);
        ids.set(n.id,uid);
      }
      n.id=ids.get(n.id);
      n.space=spaces[n.space].id;
    }
    return normalize({schema:2,spaces,notes,images:images.map(i=>({...i})),imports:store.meta('bookImports',[])});
  }
  // Called only inside the transaction that also advances the baseline or restores the tasks.
  function replace(doc){
    doc=validateBook(doc);
    const positions=new Map(doc.spaces.map((s,i)=>[s.id,i]));
    const ids=new Map(db.prepare('SELECT * FROM book_keys').all().map(r=>[r.uid,r.note]));
    const meta=state();
    db.exec('DELETE FROM book_links; DELETE FROM book_keys; DELETE FROM book_notes; DELETE FROM book_images;');
    const image=db.prepare('INSERT INTO book_images VALUES(?,?)'),note=db.prepare('INSERT INTO book_notes VALUES(?,?)');
    const key=db.prepare('INSERT INTO book_keys VALUES(?,?)'),link=db.prepare('INSERT INTO book_links VALUES(?,?)');
    for(const i of doc.images)image.run(i.id,i.data);
    for(const n of doc.notes){
      const id=ids.get(n.id)??meta.nextId++;
      const local={...n,id,space:positions.get(n.space)};
      note.run(id,JSON.stringify(local));
      key.run(id,n.id);
      for(const ref of validateNote(local,doc.spaces))link.run(id,ref);
    }
    store.setMeta('book-v1',{...meta,spaces:doc.spaces,version:meta.version+1});
    store.setMeta('bookImports',doc.imports);
  }
  let upgrading=false;
  function restore(tasks,doc){
    if(doc||tasks.some(t=>t.notes?.length)){
      const incoming=doc?validateBook(doc):document(),start=new Set(incoming.notes.map(n=>n.id));
      migrate(incoming,tasks,!upgrading);
      const auto=upgrading?Object.fromEntries(incoming.notes.filter(n=>!start.has(n.id)).map(n=>[n.id,stableId(n)])):{};
      store.setMeta('bookAuto',auto);
      replace(incoming);
    }
    return strip(tasks);
  }
  let timer;
  function flush(){
    if(timer){clearTimeout(timer);timer=null;store.dailyBackup();if(store.backupError)backupWarning();}
  }
  function saved(){
    // Coalesce typing, but bound the delay even under sustained input.
    if(!timer)timer=setTimeout(flush,800);
  }
  function pending(){return revision()!==store.meta('bookSynced',0);}
  function summary(){
    return {version:revision(),count:db.prepare('SELECT count(*) AS n FROM book_notes').get().n,
      customized:!equal(state().spaces,initial().spaces)};
  }
  async function sync(api,legacy){
    const version=store.meta('bookRemote',0);
    const remote=await api('/sync/notebook?version='+version);
    check(Number.isSafeInteger(remote.version)&&remote.version>=version,'云端记事本版本无效，已暂停同步');
    const same=remote.unchanged===true&&remote.version===version;
    if(same&&!pending()&&!legacy.length)return;
    check(!blocked(),'请先处理未保存的笔记');
    const base=validateBook(store.meta('bookBase',empty()));
    const cloud=same?base:remote.version===0&&remote.document===null?empty():validateBook(remote.document);
    const local=document();
    const incoming=legacy.length?migrate(structuredClone(cloud),legacy):cloud;
    const merged=mergeBooks(base,local,incoming,store.meta('bookAuto',{}));
    let next=remote.version;
    const stamp=revision();
    if(!equal(cloud,merged)){
      const request={version:next,document:merged};
      check(Buffer.byteLength(JSON.stringify(request))<=50*1024*1024,'记事本超过 50 MB，已保留本机内容，请精简图片后同步');
      const reply=await api('/sync/notebook',request,'PUT');
      check(reply.version===next+1,'云端记事本写入结果待确认，请重新同步');
      next=reply.version;
    }
    check(!blocked(),'请先处理未保存的笔记');
    // Writes remain available during network I/O. Rebase them instead of replacing newer local data.
    const latest=stamp===revision()?local:document();
    const final=latest===local?merged:mergeBooks(local,latest,merged);
    const changed=!equal(latest,final);
    transaction(()=>{
      if(changed)replace(final);
      store.setMeta('bookAuto',{});
      store.setMeta('bookBase',merged);
      store.setMeta('bookRemote',next);
      store.setMeta('bookSynced',equal(final,merged)?revision():-1);
    });
    if(changed){store.dailyBackup();notify();}
  }
  store.book={saved,flush,document,restore,revision,summary,validate:validateBook,pending,notify,strip,
    async sync(api,legacy){
      try{await sync(api,legacy);}
      catch(e){
        if(e instanceof Invalid||e.name==='TimeoutError'||e instanceof TypeError)throw e;
        if(e.status===409)throw Error('其他电脑已更新记事本，将重新同步');
        if(e.status===413)throw Error('记事本超过同步大小限制，请精简图片后重试');
        if(e.status===401)throw Error('登录已过期，请重新登录');
        throw Error('记事本同步未完成，本机内容已保留，请稍后重试');
      }
    }};
  const tasks=store.snapshot().tasks;
  if(tasks.some(t=>t.notes?.length)){
    // Restore writes a safety file first, then migrates tasks and notes in one transaction.
    upgrading=true;
    try{store.restore(store.snapshot());}finally{upgrading=false;}
  }
  return store;
}
module.exports={attachBook,mergeBooks,empty};
