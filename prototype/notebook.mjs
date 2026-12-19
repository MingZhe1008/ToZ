import {activeNotes,NOTE_LIMIT} from './notes.mjs';
import {exportNotes} from './note-export.mjs';

export function mountNotebook({enabled=true,snapshot,commit,escape:esc,icon,toast,refresh,selectTask,matches}){
  const root=document.querySelector('#task-detail');
  const dialog=document.createElement('dialog');
  dialog.className='notebook-dialog';
  dialog.setAttribute('aria-labelledby','notebook-heading');
  document.body.append(dialog);
  let currentHit=null,draft=null,undo=null,undoTimer,owner=null,tab='summary',limit=40;
  const scroll=new Map();
  const taskById=id=>snapshot().tasks.find(t=>t.id===id&&!t.deletedAt);
  function show(title,markup){
    if(dialog.open)dialog.close();
    dialog.innerHTML=`<div class="between"><h2 id="notebook-heading">${esc(title)}</h2><button class="icon-button" aria-label="关闭" data-dismiss>${icon('close')}</button></div>${markup}`;
    dialog.querySelector('[data-dismiss]').onclick=()=>dialog.close();
    dialog.showModal();
    dialog.querySelector('[autofocus]')?.focus();
  }
  function confirm(title,description,action,callback){
    show(title,`<p>${esc(description)}</p><div class="dialog-actions"><button class="button secondary" autofocus>取消</button><button class="button primary">${action}</button></div>`);
    dialog.querySelector('.secondary').onclick=()=>dialog.close();
    dialog.querySelector('.primary').onclick=()=>{dialog.close();callback();};
  }
  function stamp(iso){
    const d=new Date(iso),today=new Date();
    const date=d.toDateString()===today.toDateString()?'今天':d.toLocaleDateString('zh-CN',{year:d.getFullYear()===today.getFullYear()?undefined:'numeric',month:'long',day:'numeric'});
    return date+'　'+d.toTimeString().slice(0,5);
  }
  function panel(task,notes){
    const add=task.cancelled?'<p class="note-hint">已取消期次 · 只读</p>':
      `<button class="note-add" data-book="add">${icon('pen')}记一条…</button>`;
    const hits=matches(task);
    const index=Math.max(0,hits.findIndex(n=>n.id===currentHit));
    return `${hits.length>1?'<div class="between"><small>命中 '+(index+1)+' / '+hits.length+'</small><button class="text-button" data-book="match">下一条匹配</button></div>':''}${add}
      ${!notes.length&&!task.cancelled&&window.toz?.cloudStatus?.()?.user&&!snapshot().tasks.some(t=>t.notes?.length)?'<small class="note-hint">首次同步笔记后，其他设备需更新 ToZ 才能继续同步。服务未升级时，修改会保存在本机。</small>':''}
      ${undo?.taskId===task.id?'<button class="text-button" data-book="undo">已移入回收站 · 撤销</button>':''}
      ${!window.tozForma&&!notes.length&&!task.cancelled?'<p class="note-hint">写下这件事的想法、决定或下一次要记得的细节。</p>':''}
      ${notes.slice(0,limit).map((n,i)=>`<article data-entry="${n.id}" tabindex="-1">
        <div class="between"><time datetime="${n.createdAt}" title="${esc(new Date(n.createdAt).toLocaleString())}">${stamp(n.createdAt)}${n.createdAt!==n.updatedAt?` <span title="${esc(new Date(n.updatedAt).toLocaleString())}">· 已编辑</span>`:''}</time>
        <button class="icon-button" data-book="more" aria-haspopup="menu" aria-label="第 ${i+1} 条笔记更多操作">${icon('more')}</button></div>
        <p class="note-body">${esc(n.body)}</p><button class="text-button" data-book="expand" aria-expanded="false" hidden>展开全文</button>
      </article>`).join('')}
      ${notes.length>limit?'<button class="text-button" data-book="next">显示更多笔记</button>':''}
      ${window.tozForma&&!notes.length?'':`<button class="book-export" data-book="export" ${notes.length?'':'disabled title="保存第一条笔记后可导出"'}>${icon('external')}导出整本…</button>`}`;
  }
  function layout(task,summary,history){
    if(task.id!==owner){owner=task.id;tab='summary';limit=40;scroll.clear();}
    const notes=activeNotes(task);
    const choices=!enabled?[['summary','概览'],['history','足迹']]:[['summary','概览'],['notes','记事本'+(notes.length?' '+notes.length:'')],['history','足迹']];
    return `<nav class="detail-tabs" role="tablist" aria-label="任务详情">
      ${choices.map(([id,label])=>`<button role="tab" aria-selected="${tab===id}" tabindex="${tab===id?0:-1}" data-page="${id}" id="page-${id}" aria-controls="detail-content">${label}</button>`).join('')}
      </nav></header><div id="detail-content" role="tabpanel" aria-labelledby="page-${tab}">${tab==='notes'?panel(task,notes):tab==='history'?history:summary}</div>`;
  }
  function measure(){
    for(const p of root.querySelectorAll('.note-body:not(.expanded)')){
      p.nextElementSibling.hidden=p.scrollHeight<=p.clientHeight+1;
    }
  }
  new ResizeObserver(measure).observe(root);
  function rendered(){
    root.scrollTop=scroll.get(tab)||0;
    measure();
  }
  root.addEventListener('scroll',()=>scroll.set(tab,root.scrollTop));
  function open(task,id){
    if(!enabled||!task||task.deletedAt)return;
    if(owner!==task.id)scroll.clear();
    owner=task.id;tab='notes';currentHit=id;limit=Math.max(40,activeNotes(task).findIndex(n=>n.id===id)+1);
    selectTask(task);
    const hit=id&&root.querySelector('[data-entry="'+id+'"]');
    if(hit){
      const toggle=hit.querySelector('[data-book=expand]');
      if(!toggle.hidden)toggle.click();
      hit.focus();hit.scrollIntoView({block:'center'});
    }
    else root.querySelector('.note-add')?.focus({preventScroll:true});
  }
  function page(name){
    tab=!enabled&&name==='notes'?'summary':name;refresh();
    root.querySelector('[aria-selected="true"]')?.focus({preventScroll:true});
  }
  root.addEventListener('keydown',event=>{
    if(!event.target.dataset.page||!['ArrowLeft','ArrowRight'].includes(event.key))return;
    event.preventDefault();
    const tabs=[...root.querySelectorAll('[data-page]')];
    page(tabs[(tabs.indexOf(event.target)+(event.key==='ArrowLeft'?tabs.length-1:1))%tabs.length].dataset.page);
  });
  function preview(taskId,noteId){
    const {version,profileEpoch}=snapshot();
    const request={taskId,version,profileEpoch,scope:noteId?{kind:'one',noteId}:{kind:'book'},at:Date.now(),format:'txt'};
    show(noteId?'导出这条':'导出整本',`<div class="between"><span id="note-range"></span><select aria-label="导出格式"><option value="txt">纯文本 TXT</option><option value="md">Markdown</option></select></div>
      <pre></pre><small></small><div class="form-error" role="alert"></div>
      <div class="dialog-actions"><button class="button secondary" autofocus>取消</button><button class="button primary">导出</button></div>`);
    const $=s=>dialog.querySelector(s),button=$('.primary');
    function project(){
      if(snapshot().profileEpoch!==profileEpoch)throw Error('账号已切换，请重新打开');
      return exportNotes(snapshot(),request);
    }
    function update(){
      request.format=$('select').value;
      try{
        const file=project();
        $('#note-range').textContent=noteId?'仅这 1 条':'共 '+file.count+' 条，最新在前';
        $('pre').textContent=file.text;$('small').textContent=file.filename;
      }catch(e){$('.form-error').textContent=e.message;button.disabled=true;}
    }
    $('select').onchange=update;update();
    $('.secondary').onclick=()=>dialog.close();
    button.onclick=async()=>{
      button.disabled=true;
      try{
        const file=project();
        if(window.toz){
          if(!await window.toz.command('export-notes',request))return;
        }else{
          const a=document.createElement('a');
          a.href=URL.createObjectURL(new Blob([file.text],{type:file.mime+';charset=utf-8'}));
          a.download=file.filename;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
        }
        if(!button.isConnected)return;
        dialog.close();
        if(window.toz?.platform!=='android')toast(!window.toz||window.toz.platform==='web'?'已发起下载':'笔记已导出');
      }catch(e){if(button.isConnected)$('.form-error').textContent=e.message;}
      finally{button.disabled=false;}
    };
  }
  async function copy(body){
    try{await navigator.clipboard.writeText(body);toast('已复制正文');}
    catch{show('选择并复制正文','<textarea readonly aria-label="笔记正文"></textarea>');const box=dialog.querySelector('textarea');box.value=body;box.select();}
  }
  function edit(task,note){
    const anchor=note?root.querySelector('[data-entry="'+note.id+'"]'):root.querySelector('.note-add');
    if(!anchor)return;
    if(window.toz?.noteEditor?.(true)===false){toast('正在切换账号，请稍后再试');return;}
    const form=document.createElement('form');form.className='note-editor';
    form.innerHTML=`<textarea aria-label="笔记正文" placeholder="记一条…" rows="4"></textarea>
      <div role="alert" class="form-error"></div><div class="between"><small></small>
      <button type="button" class="text-button" data-copy>复制</button><button type="button" class="button secondary">取消</button>
      <button class="button primary" title="Ctrl / ⌘ + Enter">保存</button></div>`;
    anchor.replaceWith(form);
    const box=form.querySelector('textarea'),save=form.querySelector('.primary'),error=form.querySelector('.form-error');
    const original=note?.body||'',id=note?.id||crypto.randomUUID();
    function finish(){window.toz?.noteEditor?.(false);draft=null;refresh();root.querySelector('.note-add')?.focus({preventScroll:true});}
    function submit(asNew=false){
      if(save.disabled||!draft)return false;
      try{
        const current=taskById(task.id);
        if(!current||current.cancelled)throw Error('任务已回收或取消，请复制草稿');
        const latest=current.notes?.find(n=>n.id===id);
        if(note&&!asNew&&(!latest||latest.deletedAt||latest.body!==original||latest.updatedAt!==note.updatedAt)){
          error.textContent='这条笔记已变化。最新版　'+(latest&&!latest.deletedAt?latest.body:'已删除');
          const extra=document.createElement('button');extra.type='button';extra.className='text-button';extra.textContent='将草稿另存一条';
          extra.onclick=()=>submit(true);error.append(extra);return false;
        }
        if(asNew||original!==box.value)commit({kind:note&&!asNew?'edit':'add',taskId:task.id,id:asNew?crypto.randomUUID():id,body:box.value});
        finish();return true;
      }catch(e){error.textContent=e.message;return false;}
    }
    draft={box,original,finish,submit};
    box.oninput=()=>{
      const count=[...box.value].length;
      form.querySelector('small').textContent=count>NOTE_LIMIT?'超出 '+(count-NOTE_LIMIT)+' 字':count+' / 4000';
      save.disabled=!box.value.trim()||count>NOTE_LIMIT;
    };
    box.value=original;box.oninput();box.focus();box.setSelectionRange(original.length,original.length);
    form.scrollIntoView({block:'nearest'});
    form.onsubmit=e=>{e.preventDefault();submit();};
    form.querySelector('.secondary').onclick=()=>leave();
    form.querySelector('[data-copy]').onclick=()=>copy(box.value);
  }
  function leave(){
    if(!draft)return false;
    if(draft.box.value===draft.original){draft.finish();return true;}
    show('笔记还没保存',`<div class="dialog-actions"><button autofocus class="button secondary">继续编辑</button><button class="text-button danger">放弃</button><button class="button primary">保存并退出</button></div>`);
    dialog.querySelector('.secondary').onclick=()=>{dialog.close();draft.box.focus();};
    dialog.querySelector('.danger').onclick=()=>{dialog.close();draft.finish();};
    dialog.querySelector('.primary').onclick=()=>{dialog.close();draft.submit();};
    return true;
  }
  // Keep one editor alive across broadcasts, including IME composition.
  document.addEventListener('click',e=>{
    if(!draft||e.target.closest('.note-editor,dialog')||!e.target.closest('button,[data-action],[data-view],input'))return;
    e.stopImmediatePropagation();e.preventDefault();leave();
  },true);
  document.addEventListener('keydown',e=>{
    if(!draft||document.querySelector('dialog[open]'))return;
    if(e.isComposing||e.keyCode===229){e.stopImmediatePropagation();return;}
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();leave();}
    if(e.target===draft?.box){
      e.stopImmediatePropagation();
      if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();draft.submit();}
    }
  },true);
  window.addEventListener('beforeunload',e=>{if(draft&&draft.original!==draft.box.value){e.preventDefault();e.returnValue='';}});
  document.addEventListener('toz:before-back',e=>{if(leave())e.preventDefault();});
  function run(key,entity){
    const task=taskById(entity.id),n=activeNotes(task).find(v=>v.id===entity.noteId);
    if(!n){toast('笔记已变化，请刷新');return;}
    if(key==='note-export')preview(task.id,n.id);
    if(key==='note-copy')copy(n.body);
    if(key==='note-edit')edit(task,n);
    if(key==='note-delete'){
      try{
        commit({kind:'trash',taskId:task.id,id:n.id});
        clearTimeout(undoTimer);undo={taskId:task.id,id:n.id};
        undoTimer=setTimeout(()=>{undo=null;root.querySelector('[data-book="undo"]')?.remove();},8000);
        refresh();
      }catch(e){toast(e.message);}
    }
  }
  function click(button,menu){
    const task=taskById(owner),id=button.closest('[data-entry]')?.dataset.entry;
    if(button.dataset.page)return page(button.dataset.page);
    if(!task)return;
    switch(button.dataset.book){
      case 'match':{
        const hits=matches(task);
        if(hits.length)open(task,hits[(Math.max(0,hits.findIndex(n=>n.id===currentHit))+1)%hits.length].id);
        break;
      }
      case 'add':edit(task);break;
      case 'more':menu.openAt(button,{kind:'note',id:task.id,noteId:id,label:'笔记操作'});break;
      case 'export':preview(task.id);break;
      case 'next':limit+=40;refresh();break;
      case 'undo':if(undo){try{commit({kind:'restore',...undo});undo=null;refresh();}catch(e){toast(e.message);}}break;
      case 'expand':{
        const expanded=button.previousElementSibling.classList.toggle('expanded');
        button.setAttribute('aria-expanded',String(expanded));button.textContent=expanded?'收起':'展开全文';break;
      }
    }
  }
  function cancelled(){
    const list=snapshot().tasks.filter(t=>t.cancelled&&!t.deletedAt).sort((a,b)=>b.repeatDate.localeCompare(a.repeatDate));
    show('已取消期次',list.map((t,i)=>`<button class="cancelled-entry" data-index="${i}">${esc(t.title)}<small>${esc(t.repeatDate)}${enabled?' · '+activeNotes(t).length+' 条笔记':''}</small></button>`).join('')||'<p>暂无已取消期次</p>');
    for(const b of dialog.querySelectorAll('[data-index]'))b.onclick=()=>{dialog.close();const task=taskById(list[b.dataset.index].id);if(enabled)open(task);else if(task){tab='summary';selectTask(task);}};
  }
  function restore(taskId,id){
    commit({kind:'restore',taskId,id});
    if(undo?.taskId===taskId&&undo.id===id)undo=null;
    refresh();
  }
  return {restore,layout,rendered,click,run,open,page,cancelled,confirm,leave,editing:()=>!!draft,
    reset(){draft=null;owner=null;undo=null;scroll.clear();dialog.close();dialog.replaceChildren();}};
}
