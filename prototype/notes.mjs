// Task notes are independent of the description and the append-only task history.
export const NOTE_LIMIT = 4000;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const instant = v => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
export const noteOrder = (a,b) => a.createdAt===b.createdAt ? (a.id<b.id?-1:a.id>b.id?1:0) : a.createdAt>b.createdAt?-1:1;
export const activeNotes = task => (task?.notes || []).filter(n=>!n.deletedAt).sort(noteOrder);
export function validateNotes(notes = []) {
  if (!Array.isArray(notes)) throw Error('笔记列表无效');
  const seen = new Set();
  for(const n of notes){
    if(!n || typeof n.id!=='string'||!uuid.test(n.id)||seen.has(n.id)||
      !instant(n.createdAt)||!instant(n.updatedAt)||(n.deletedAt!==null&&!instant(n.deletedAt))||
      Object.keys(n).some(k=>!['id','createdAt','updatedAt','deletedAt','body'].includes(k)))throw Error('笔记标识或时间无效');
    if(typeof n.body!=='string'||!n.body.trim()||/[\r\0\uD800-\uDFFF]/u.test(n.body))throw Error('请填写有效的笔记内容');
    if([...n.body].length>NOTE_LIMIT)throw Error('每条笔记最多 4,000 字');
    seen.add(n.id);
  }
}
export function changeNotes(task,{kind,id,body},now=new Date().toISOString()){
  if(!task||task.deletedAt||task.cancelled&&kind!=='restore')throw Error('请先恢复任务，已取消期次仅可查看');
  const notes=[...(task.notes||[])], index=notes.findIndex(n=>n.id===id),old=notes[index];
  if(kind==='add'||kind==='edit')body=body.replace(/\r\n?/g,'\n');
  if(kind==='add'&&!old)notes.push({id,body,createdAt:now,updatedAt:now,deletedAt:null});
  else if(kind==='edit'&&old&&!old.deletedAt)notes[index]={...old,body,updatedAt:body===old.body?old.updatedAt:now};
  else if(kind==='trash'&&old&&!old.deletedAt)notes[index]={...old,deletedAt:now};
  else if(kind==='restore'&&old?.deletedAt)notes[index]={...old,deletedAt:null};
  else throw Error('笔记已变化，请刷新重试');
  validateNotes(notes);
  return notes.sort(noteOrder);
}
export function backupJSON(snapshot){
  // Legacy readers reject schema 3 instead of silently dropping images and folders.
  if(snapshot.notebook){
    const json=JSON.stringify({...snapshot,schema:3});
    if(new TextEncoder().encode(json).length>100*1024*1024)throw Error('完整备份超过 100 MB');
    return json;
  }
  const data={...snapshot,schema:snapshot.tasks.some(t=>t.notes?.length)?2:1};
  let json=JSON.stringify(data,null,2);
  const size=s=>new TextEncoder().encode(s).length;
  if(size(json)>50*1024*1024)json=JSON.stringify(data);
  if(size(json)>50*1024*1024)throw Error('备份超过 50 MB');
  return json;
}
// Explicit downgrade only. Do not use for snapshots, safety copies or sync.
export function legacyBackup(snapshot,{version,profileEpoch},epoch){
  if(!epoch||profileEpoch!==epoch||snapshot.version!==version)throw Error('数据已变化，请重新确认旧版导出');
  const tasks=snapshot.tasks.map(({notes,...task})=>task);
  return backupJSON({...snapshot,tasks});
}
export function restoreSummary(current,incoming){
  const warning=current.some(t=>t.notes?.length)&&!incoming.some(t=>t.notes?.length)
    ?'这份备份没有笔记，恢复后当前记事本将被清空。':'';
  return warning+'备份含 '+incoming.length+' 项任务，'+noteCounts(incoming)+'。当前有 '+current.length+' 项任务，'+noteCounts(current)+'。';
}
export function readBackup(text,allowBook=false){
  const data=JSON.parse(text);
  if(allowBook&&data?.schema===3&&data.notebook)return {...data,schema:1};
  if(![1,2].includes(data?.schema)||Object.hasOwn(data,'notebook'))throw Error('不支持此备份版本');
  return {...data,schema:1};
}
export function noteCounts(tasks){
  let active=0,deleted=0;
  for(const t of tasks)for(const n of t.notes||[])if(n.deletedAt||t.deletedAt)deleted++;else active++;
  return active+' 条笔记，回收站内 '+deleted+' 条';
}
