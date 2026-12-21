// Local numeric IDs stay private. The sync adapter maps them onto stable UUIDs.
const {isDeepStrictEqual}=require('node:util');
const names=['个人空间','工作空间','项目空间'];
// These IDs must be identical on all clients upgrading a fixed three-space library.
const defaults=names.map((name,i)=>({
  name,id:'d5e527a0-9b55-4316-aea3-66e9b59d100'+i,icon:['person','work','layers'][i]
}));
const icons=new Set(['person','work','layers','folder','book','code','travel','star']);
const initial=()=>({version:0,nextId:1,spaces:defaults.map(s=>({...s,folders:[]}))});
const tags=new Set(['p','div','br','b','strong','i','em','u','s','strike','h2','h3','blockquote','ul','ol','li','checklist','done','img']);
class Invalid extends Error {}
function check(ok,message){if(!ok)throw new Invalid(message);}
const record=o=>o && typeof o==='object' && !Array.isArray(o);
const integer=n=>Number.isSafeInteger(n)&&n>0;
const key=id=>typeof id==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);
function labels(list,field){
  check(Array.isArray(list) && [...list].every(s=>typeof s==='string' && s && s===s.trim()),field+'名称不能为空');
  check(new Set(field==='文件夹'?list.map(s=>s.toLowerCase()):list).size===list.length,field+'名称重复');
}
function validImage(data){
  if(typeof data!=='string')return false;
  const match=/^data:image\/(png|jpeg|gif|webp|bmp|avif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(data);
  if(!match)return false;
  const bytes=Buffer.from(match[2],'base64');
  if(bytes.length<12||bytes.toString('base64')!==match[2])return false;
  const header=bytes.toString('latin1',0,12);
  switch(match[1]){
    case 'png':return header.startsWith('\x89PNG\r\n\x1a\n');
    case 'jpeg':return header.startsWith('\xff\xd8\xff');
    case 'gif':return /^GIF8[79]a/.test(header);
    case 'webp':return header.startsWith('RIFF')&&header.endsWith('WEBP');
    case 'bmp':return header.startsWith('BM');
    case 'avif':return /^ftyp(avi[fs]|mif1)/.test(header.slice(4));
  }
}
function upgradeSpaces(spaces){
  check(Array.isArray(spaces)&&spaces.length===defaults.length,'旧版工作空间无效');
  return defaults.map((s,i)=>{
    const before=spaces[i];
    check(record(before)&&s.name===before.name&&Object.keys(before).length===2,'旧版工作空间名称无效');
    labels(before.folders,'文件夹');
    return {...s,folders:before.folders};
  });
}
function spacesValid(spaces){
  check(Array.isArray(spaces)&&spaces.length>0,'请至少保留一个工作空间');
  const ids=new Set(),titles=new Set();
  for(const [i,s] of spaces.entries()){
    const field='第 '+(i+1)+' 个工作空间';
    check(record(s)&&key(s.id)&&!ids.has(s.id),field+'编号无效或重复');
    check(typeof s.name==='string'&&s.name&&s.name===s.name.trim()&&!/[\x00-\x1f\x7f]/.test(s.name),field+'名称无效');
    check(!titles.has(s.name.toLowerCase()),'工作空间名称重复');
    check(icons.has(s.icon),field+'图标无效');
    check(Object.keys(s).length===4,field+'字段无效');
    ids.add(s.id);titles.add(s.name.toLowerCase());
    labels(s.folders,'文件夹');
  }
}
function bookState(store){
  const state=store.meta('book-v1',initial());
  if(!state.spaces?.[0]?.id)state.spaces=upgradeSpaces(state.spaces);
  spacesValid(state.spaces);
  return state;
}
function validateNote(note,spaces){
  check(record(note)&&integer(note.id),'笔记编号无效');
  const {space,folder,title,created,edited,pinned,favorite,deleted,content}=note;
  check(Object.keys(note).every(k=>['id','space','folder','title','created','edited','tags','pinned','favorite','deleted','content'].includes(k)),'笔记字段无效');
  check(Number.isInteger(space)&&spaces[space],'请选择工作空间');
  check(folder===''||spaces[space].folders.includes(folder),'文件夹不属于当前空间');
  check(typeof title==='string','笔记标题无效');
  check([created,edited,...(deleted===null?[]:[deleted])].every(t=>integer(t)&&Number.isFinite(new Date(t).getTime())),'笔记时间无效');
  check(typeof pinned==='boolean' && typeof favorite==='boolean','置顶或收藏状态无效');
  labels(note.tags,'标签');
  // The renderer receives inert text and a closed set of formatting nodes, never arbitrary HTML.
  const images=new Set(), pending=[[content,0]], visited=new WeakSet();
  while(pending.length){
    const [block,depth]=pending.pop();
    check(depth<=256,"正文嵌套过深");
    check(Array.isArray(block)&&!visited.has(block),'正文格式无效');
    visited.add(block);
    for(const node of block){
      if(typeof node==='string')continue;
      check(Array.isArray(node)&&node.length===2&&tags.has(node[0]),'正文格式无效');
      if(node[0]==='img'){
        check(key(node[1]),'图片编号无效');
        images.add(node[1]);
      }else pending.push([node[1],depth+1]);
    }
  }
  return images;
}
function prepare(db){
  db.exec(`CREATE TABLE IF NOT EXISTS book_notes(id INTEGER PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS book_images(id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS book_links(
      note INTEGER REFERENCES book_notes(id) ON DELETE CASCADE,
      image TEXT REFERENCES book_images(id), PRIMARY KEY(note,image));
    CREATE INDEX IF NOT EXISTS book_by_image ON book_links(image);`);
}
function read(store){
  const {db}=store;
  const state=bookState(store);
  const notes=db.prepare('SELECT data FROM book_notes').all().map(row=>JSON.parse(row.data));
  for(const n of notes)validateNote(n,state.spaces);
  return {...state,notes,images:db.prepare('SELECT id,data FROM book_images').all()};
}
// Index shifts are local implementation details. Never let an omitted row silently
// switch to a different space, even when the destination occupies the same index.
function validateRemoval(db,before,{spaces,changes,purge,images}){
  const indices=new Map(spaces.map((s,i)=>[s.id,i]));
  const missing=before.filter(s=>!indices.has(s.id));
  if(!missing.length){
    check(before.every((s,i)=>indices.get(s.id)===i),'工作空间顺序已变化，请重新加载');
    return false;
  }
  check(missing.length===1&&spaces.length===before.length-1&&!purge.length&&!images.length,'删除工作空间时不能同时清除笔记或新增空间');
  const changed=new Map(changes.map(n=>[n?.id,n]));
  let target,trash;
  for(const row of db.prepare('SELECT data FROM book_notes').iterate()){
    const old=JSON.parse(row.data),n=changed.get(old.id);
    const i=indices.get(before[old.space].id);
    if(i!==undefined){
      if(i===old.space&&!n)continue;
      check(isDeepStrictEqual(n,{...old,space:i}),'其他空间的笔记归属不一致');
    }else{
      check(n&&Number.isInteger(n.space)&&spaces[n.space],'请先处理该空间的全部笔记');
      target??=n.space;
      if(!old.deleted)trash??=!!n.deleted;
      check(n.space===target&&(old.deleted?old.deleted===n.deleted:trash===!!n.deleted),'请将笔记移入同一目标空间');
      check(typeof n.folder==='string'&&(n.folder===''||n.folder.toLowerCase()===old.folder.toLowerCase()),'迁移笔记的文件夹不一致');
      if(!old.deleted)check(trash?n.folder==='':!!n.folder===!!old.folder,'请保留原文件夹，或将笔记移入最近删除');
      check(isDeepStrictEqual(n,{...old,space:target,folder:n.folder,deleted:n.deleted}),'迁移时不能修改笔记内容');
    }
    changed.delete(old.id);
  }
  check(changed.size===0,'删除空间时不能新增笔记');
  return true;
}
function write(store,command){
  const {db}=store;
  const state=bookState(store);
  check(command.version===state.version,'笔记已变化，请重新加载后再编辑');
  const {changes,purge,spaces,images}=command;
  spacesValid(spaces);
  check([changes,purge,images].every(Array.isArray),'笔记变更无效');
  const removing=validateRemoval(db,state.spaces,command);
  const seen=new Set(),uploaded=new Set();
  for(const image of images){
    check(record(image)&&key(image.id)&&validImage(image.data),'图片格式无效');
    check(!db.prepare('SELECT 1 FROM book_images WHERE id=?').get(image.id),'图片编号重复');
    db.prepare('INSERT INTO book_images VALUES (?,?)').run(image.id,image.data);
    uploaded.add(image.id);
  }
  const get=id=>JSON.parse(db.prepare('SELECT data FROM book_notes WHERE id=?').get(id)?.data||'null');
  for(const note of changes){
    const refs=validateNote(note,spaces);
    check(!seen.has(note.id),'笔记编号重复');
    seen.add(note.id);
    const old=get(note.id);
    if(old){
      check(note.created===old.created,'不能更改创建时间');
      if(!removing&&(old.deleted || note.deleted)){
        // A removed folder may also have been renamed or cleared for trashed notes.
        const canRefile=old.folder && !spaces[old.space].folders.includes(old.folder);
        const expected={...old,deleted:note.deleted,folder:canRefile?note.folder:old.folder};
        check(isDeepStrictEqual(expected,note)&&(!old.deleted||!note.deleted||old.deleted===note.deleted),'请先恢复笔记再编辑');
      }
    }else{
      check(note.id===state.nextId&&!note.deleted,'新笔记编号或状态无效');
      state.nextId++;
    }
    db.prepare('INSERT INTO book_notes VALUES (?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(note.id,JSON.stringify(note));
    db.prepare('DELETE FROM book_links WHERE note=?').run(note.id);
    for(const image of refs){
      check(db.prepare('SELECT 1 FROM book_images WHERE id=?').get(image),'找不到笔记图片');
      db.prepare('INSERT INTO book_links VALUES (?,?)').run(note.id,image);
      uploaded.delete(image);
    }
  }
  check(!uploaded.size,'图片未关联笔记');
  for(const id of purge){
    check(integer(id)&&!seen.has(id)&&get(id)?.deleted,'仅可彻底删除最近删除中的笔记');
    db.prepare('DELETE FROM book_notes WHERE id=?').run(id);
  }
  if(!isDeepStrictEqual(spaces,state.spaces)){
    for(const row of db.prepare('SELECT data FROM book_notes').iterate())validateNote(JSON.parse(row.data),spaces);
  }
  const released=db.prepare('DELETE FROM book_images WHERE NOT EXISTS(SELECT 1 FROM book_links WHERE image=book_images.id) RETURNING id').all();
  state.spaces=spaces;
  state.version++;
  store.setMeta('book-v1',state);
  return {version:state.version,released:released.map(row=>row.id)};
}

function notebookCommand(store,command){
  const {db}=store;
  try{
    check(record(command)&&command.epoch===store.profileEpoch,'账号已切换，请重新打开记事本');
    check(['read','write'].includes(command.action),'不支持的笔记操作');
    prepare(db);
    db.exec(command.action==='write'?'BEGIN IMMEDIATE':'BEGIN');
    try{
      const result=command.action==='read'?read(store):write(store,command);
      db.exec('COMMIT');
      if(command.action==='write')store.book?.saved();
      return {ok:true,...result};
    }catch(error){db.exec('ROLLBACK');throw error;}
  }catch(error){
    if(error instanceof Invalid)return {ok:false,error:error.message};
    console.error('记事本本机存储失败',error.code==='ERR_SQLITE_ERROR'?'SQLite':'存储异常');
    return {ok:false,error:'无法读写本机记事本，请检查磁盘空间和目录权限后重试'};
  }
}
module.exports={notebookCommand,initial,prepare,read,validateNote,spacesValid,upgradeSpaces,bookState,validImage,check,key,record,Invalid};
