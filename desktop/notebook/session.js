// One session per profile. All detached editors write through the same main-frame bridge.
function openNotebook(host) {
  const {state}=host;
  const pictures=new Map(), urls=new Map(), uploads=new Map(), stored=new Set();
  function attach(id,blob) {
    const url=URL.createObjectURL(blob);
    pictures.set(url,id);
    urls.set(id,url);
    return url;
  }
  function loadImages(images){
    stored.clear();
    for(const {id,data} of images){
      stored.add(id);
      if(uploads.get(id)===data)continue;
      uploads.set(id,data);
      const [kind,bytes]=data.split(',');
      attach(id,new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:kind.slice(5,-7)}));
    }
  }
  loadImages(state.images);
  function addImage(file,data){
    const id=crypto.randomUUID();
    uploads.set(id,data);
    return attach(id,file);
  }

  const blocks=new Set(['p','div','br','b','strong','i','em','u','s','strike','h2','h3','blockquote','ul','ol','li']);
  function pack(root,refs) {
    const result=[];
    for(const node of root.childNodes){
      if(node.nodeType===Node.TEXT_NODE){result.push(node.data);continue;}
      if(node.nodeType!==Node.ELEMENT_NODE)continue;
      let kind=node.localName;
      if(kind==='img'){
        const id=pictures.get(node.src);
        refs.add(id);
        result.push(['img',id]);
        continue;
      }
      const children=pack(node,refs);
      if(!blocks.has(kind)){result.push(...children);continue;}
      if(kind==='ul'&&node.classList.contains('checklist'))kind='checklist';
      if(kind==='li'&&node.classList.contains('done'))kind='done';
      result.push([kind,children]);
    }
    return result;
  }
  function unpack(parent,content) {
    for(const node of content) {
      if(typeof node==='string'){parent.append(node);continue;}
      const [kind,value]=node;
      const el=document.createElement(kind==='checklist'?'ul':kind==='done'?'li':kind);
      if(kind==='checklist'||kind==='done')el.className=kind;
      if(kind==='img'){el.src=urls.get(value);el.draggable=false;}
      else unpack(el,value);
      parent.append(el);
    }
  }
  const spaces=state.spaces;
  let spaceIds=spaces.map(s=>s.id);
  const layoutKey=()=>JSON.stringify(spaces.map(s=>[s.id,s.name,s.icon]));
  let savedLayout=layoutKey();
  const decode=n=>{
    const el=document.createElement('div');
    unpack(el,n.content);
    return {...n,content:el.innerHTML};
  };
  const notes=state.notes.map(decode);
  delete host.state;
  let version=state.version,unsaved=false;
  const windows=new Map();
  const signature=n=>JSON.stringify([n.title,n.space,n.folder,n.edited,n.pinned,n.favorite,n.deleted,n.tags]);
  const saved=new Map(notes.map(n=>[n.id,{signature:signature(n),content:n.content}]));
  function update(state){
    if(unsaved||state.version===version)return;
    loadImages(state.images);
    const next=state.notes.map(decode);
    const changed=new Set(saved.keys());
    for(const n of next){
      const old=saved.get(n.id);
      if(old?.signature===signature(n)&&old.content===n.content)changed.delete(n.id);
      else changed.add(n.id);
    }
    version=state.version;
    session.nextId=state.nextId;
    spaces.splice(0,spaces.length,...state.spaces);
    spaceIds=spaces.map(s=>s.id);
    savedLayout=layoutKey();
    notes.splice(0,notes.length,...next);
    saved.clear();
    for(const n of notes)saved.set(n.id,{signature:signature(n),content:n.content});
    for(const win of windows.values())if(!win.closed)win.applyBookChanges?.(changed);
  }
  function write() {
    const changes=[],refs=new Set(),removed=new Set(saved.keys());
    for(const n of notes){
      const last=saved.get(n.id);
      removed.delete(n.id);
      if(last && spaceIds[n.space]===spaces[n.space]?.id && last.signature===signature(n) && last.content===n.content)continue;
      const el=document.createElement('template');
      el.innerHTML=n.content;
      const {id,title,space,folder,tags,created,edited}=n;
      changes.push({id,title,space,folder,tags,created,edited,pinned:!!n.pinned,favorite:!!n.favorite,
        deleted:n.deleted||null,content:pack(el.content,refs)});
    }
    const images=[...refs].filter(id=>!stored.has(id)).map(id=>({id,data:uploads.get(id)}));
    const reply=host.send({action:'write',version,changes,images,purge:[...removed],spaces});
    if(reply.stale&&savedLayout!==layoutKey()){
      // Re-indexed notes are not text edits. Cancel this management command,
      // restore the current snapshot and let the user review the new counts.
      const fresh=host.send({action:'read',discard:true});
      if(!fresh.ok)return fresh;
      unsaved=false;
      update(fresh);
      windows.get(0)?.spaceConflict?.();
      return {ok:true,canceled:true};
    }
    // A keypress can reach the main process before the incoming revision's UI event.
    // Keep those edits as new notes. Never replay a stale purge against another version.
    if(reply.stale&&changes.length&&!removed.size&&changes.every(n=>!n.deleted)){
      const fresh=host.send({action:'read'});
      if(!fresh.ok)return fresh;
      const copies=changes.map((n,i)=>{
        const space=Math.max(0,fresh.spaces.findIndex(s=>s.id===spaces[n.space]?.id));
        return {...n,id:fresh.nextId+i,space,
          folder:fresh.spaces[space].folders.includes(n.folder)?n.folder:'',
          title:(n.title||'无标题笔记')+'（冲突副本）'};
      });
      const known=new Set(fresh.images.map(i=>i.id));
      const extra=[...refs].filter(id=>!known.has(id)).map(id=>({id,data:uploads.get(id)}));
      const retry=host.send({action:'write',version:fresh.version,spaces:fresh.spaces,changes:copies,purge:[],images:extra});
      if(!retry.ok)return retry;
      unsaved=false;
      update({...fresh,version:retry.version,nextId:fresh.nextId+copies.length,
        notes:[...fresh.notes,...copies],images:[...fresh.images,...extra]});
      for(const win of windows.values())if(!win.closed)win.bookCopied?.();
      return retry;
    }
    if(reply.ok){
      spaceIds=spaces.map(s=>s.id);
      savedLayout=layoutKey();
      if(host.cloud?.user)host.cloud={...host.cloud,pending:true};
      version=reply.version;
      for(const id of removed)saved.delete(id);
      for(const n of notes)saved.set(n.id,{signature:signature(n),content:n.content});
      for(const {id} of images)stored.add(id);
      // Undo/redo can put a removed image back in the document.
      for(const id of reply.released)stored.delete(id);
    }
    return reply;
  }
  function commit(){
    let result;
    try { result=write(); }
    catch {
      result={ok:false,error:'本机保存中断，请保留当前窗口并检查记事本'};
      host.send({action:'unsaved'});
    }
    unsaved=!result.ok;
    for(const win of windows.values())if(!win.closed)win.bookFailure?.(result.ok?'':result.error);
    return result.ok&&!result.canceled;
  }
  function close(){
    for(const [id,win] of windows)if(id&&!win.closed)win.close();
    for(const url of pictures.keys())URL.revokeObjectURL(url);
    windows.clear();
  }
  const session={notes,spaces,windows,host,nextId:state.nextId,now:Date.now,commit,close,addImage,update};
  return session;
}
