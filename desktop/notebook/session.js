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
  for(const {id,data} of state.images){
    stored.add(id);
    uploads.set(id,data);
    const [kind,bytes]=data.split(',');
    attach(id,new Blob([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],{type:kind.slice(5,-7)}));
  }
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
  const spaces=state.spaces.map((s,i)=>({...s,icon:['person','work','layers'][i]}));
  const notes=state.notes.map(n=>{
    const el=document.createElement('div');
    unpack(el,n.content);
    return {...n,content:el.innerHTML};
  });
  delete host.state;
  let version=state.version;
  const windows=new Map();
  const signature=n=>JSON.stringify([n.title,n.space,n.folder,n.edited,n.pinned,n.favorite,n.deleted,n.tags]);
  const saved=new Map(notes.map(n=>[n.id,{signature:signature(n),content:n.content}]));
  function write() {
    const changes=[],refs=new Set(),removed=new Set(saved.keys());
    for(const n of notes){
      const last=saved.get(n.id);
      removed.delete(n.id);
      if(last && last.signature===signature(n) && last.content===n.content)continue;
      const el=document.createElement('template');
      el.innerHTML=n.content;
      const {id,title,space,folder,tags,created,edited}=n;
      changes.push({id,title,space,folder,tags,created,edited,pinned:!!n.pinned,favorite:!!n.favorite,
        deleted:n.deleted||null,content:pack(el.content,refs)});
    }
    const images=[...refs].filter(id=>!stored.has(id)).map(id=>({id,data:uploads.get(id)}));
    const reply=host.send({action:'write',version,changes,images,purge:[...removed],
      spaces:spaces.map(({name,folders})=>({name,folders}))});
    if(reply.ok){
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
    for(const win of windows.values())if(!win.closed)win.bookFailure?.(result.ok?'':result.error);
    return result.ok;
  }
  function close(){
    for(const [id,win] of windows)if(id&&!win.closed)win.close();
    for(const url of pictures.keys())URL.revokeObjectURL(url);
    windows.clear();
  }
  return {notes,spaces,windows,host,nextId:state.nextId,now:Date.now,commit,close,addImage};
}
