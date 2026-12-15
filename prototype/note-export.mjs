import {activeNotes} from './notes.mjs';
const pad=n=>String(n).padStart(2,'0');
function stamp(value){
  const d=new Date(value),offset=d.getTimezoneOffset(),m=Math.abs(offset);
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())+' '+pad(d.getHours())+':'+pad(d.getMinutes())+' '+(offset>0?'-':'+')+pad(Math.floor(m/60))+':'+pad(m%60);
}
function literal(text){
  const fence='~'.repeat(Math.max(3,...(text.match(/~+/g)||[]).map(x=>x.length+1)));
  return fence+'\n'+text+'\n'+fence;
}
export function exportNotes(snapshot,{taskId,scope,format,version,at}){
  if(snapshot.version!==version)throw Error('数据已更新，请重新预览');
  const task=snapshot.tasks.find(t=>t.id===taskId&&!t.deletedAt);
  if(!task||!['txt','md'].includes(format)||!['one','book'].includes(scope?.kind)||!Number.isFinite(at))throw Error('导出范围无效');
  const one=scope.kind==='one',notes=activeNotes(task).filter(n=>!one||n.id===scope.noteId);
  if(!notes.length||one&&notes.length!==1||!one&&scope.noteId!==undefined)throw Error('未找到可导出的笔记');
  const title=task.title.replace(/[\r\n]+/g,' ')+(task.repeatDate?' · '+task.repeatDate:'');
  const md=format==='md',plain=s=>md?literal(s):s;
  const blocks=notes.map(n=>{
    const date=stamp(n.createdAt)+(n.createdAt===n.updatedAt?'':'　·　编辑于 '+stamp(n.updatedAt));
    return (md?'## ':'')+date+'\n\n'+plain(n.body);
  });
  const text=plain(title)+'\n'+(md?'\n':'')+blocks.join('\n\n')+'\n';
  const clean=[...title.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_')].slice(0,60).join('').replace(/[. ]+$/,'')||'任务';
  const date=stamp(one?notes[0].createdAt:at);
  const filename='ToZ-'+clean+'-'+date.slice(0,10).replaceAll('-','')+'-'+(one?date.slice(11,16).replace(':',''):'整本')+'.'+format;
  return {text,filename,mime:md?'text/markdown':'text/plain',count:notes.length};
}
