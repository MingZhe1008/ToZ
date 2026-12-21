'use strict';

Object.assign(icons,{
  code:'<path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/>',
  travel:'<path d="m3 12 7-3V5a2 2 0 1 1 4 0v4l7 3v3l-7-2v4l2 2v2l-4-1-4 1v-2l2-2v-4l-7 2z"/>'
});
const spaceIcons={person:'个人',work:'工作',layers:'项目',folder:'文件夹',book:'阅读',code:'代码',travel:'旅行',star:'星标'};

function spacePicker(target,focusId) {
  openMenu(target,['切换工作空间',...spaces.map((s,i)=>
    item(s.icon,s.name,()=>changeSpace(i),i===space)),'-',item('plus','新建工作空间',()=>editSpace())]);
  const buttons=[...menu.querySelectorAll('[data-choice]')];
  buttons.pop().dataset.newSpace='';
  const list=document.createElement('div');
  list.className='space-options';
  buttons[0].before(list);
  buttons.forEach((button,i)=>{
    const s=spaces[i],row=document.createElement('div');
    row.className='space-option';
    row.dataset.spaceIndex=i;
    button.setAttribute('role','menuitemradio');
    button.setAttribute('aria-checked',String(i===space));
    button.title=s.name;
    const more=document.createElement('button');
    more.dataset.manageSpace=s.id;
    more.title='管理工作空间';
    more.setAttribute('aria-label','管理「'+s.name+'」');
    more.setAttribute('aria-haspopup','menu');
    more.tabIndex=-1;
    more.innerHTML=svg('more');
    more.onclick=()=>spaceMenu(i,more,true);
    row.oncontextmenu=e=>{
      e.preventDefault();
      spaceMenu(i,point(e),true);
    };
    row.append(button,more);
    list.append(row);
  });
  positionMenu(target);
  const selectedIndex=focusId?spaces.findIndex(s=>s.id===focusId):space;
  const selectedButton=buttons[selectedIndex]||buttons[0];
  selectedButton.scrollIntoView({block:'nearest'});
  if(focusId)selectedButton.focus();
}

function spaceMenu(index,target,fromPicker=false) {
  const s=spaces[index];
  openMenu(target,[s.name,item('plus','新建工作空间',()=>editSpace()),
    item('pen','重命名',()=>editSpace(s)),'-',item('trash','删除工作空间',()=>confirmDeleteSpace(s))]);
  const remove=menu.lastElementChild;
  if(spaces.length===1){
    remove.disabled=true;
    remove.title='至少保留一个工作空间';
  }
  menuAnchor=$('#space');
  menuAnchor.setAttribute('aria-expanded','true');
  if(fromPicker)menu.dataset.parentSpace=s.id;
  menu.querySelector('button').focus({preventScroll:true});
}

function spaceMenuKey(event) {
  const index=event.target.closest('[data-space-index]')?.dataset.spaceIndex;
  const contextKey=event.key==='ContextMenu'||(event.key==='F10'&&event.shiftKey);
  if(index!==undefined&&(event.key==='ArrowRight'||contextKey)){
    event.preventDefault();
    spaceMenu(+index,event.target,true);
    return true;
  }
  if(menu.dataset.parentSpace&&['Escape','ArrowLeft'].includes(event.key)){
    event.preventDefault();
    spacePicker($('#space'),menu.dataset.parentSpace);
    return true;
  }
  return false;
}

function editSpace(existing) {
  $('#space').focus({preventScroll:true});
  const validate=value=>!value?'请输入工作空间名称':
    /[\x00-\x1f\x7f]/.test(value)?'请移除工作空间名称中的制表符或其他控制字符':
    spaces.some(s=>s!==existing&&s.name.toLowerCase()===value.toLowerCase())?'已有同名工作空间，请换一个名称':'';
  promptDialog(existing?'重命名工作空间':'新建工作空间','',existing?'保存':'创建',name=>{
    const icon=$('#space-icons :checked').value;
    if(existing){
      existing.name=name;
      existing.icon=icon;
      if(!book.commit())return;
      drawControls(results());
    }else{
      spaces.push({id:crypto.randomUUID(),name,icon,folders:[]});
      if(!book.commit())return;
      changeSpace(spaces.length-1);
    }
    broadcastSpaces();
  },{name:'工作空间名称',value:existing?.name||'',validate});
  $('dialog input').id='space-name';
  $('#error').insertAdjacentHTML('afterend',`<fieldset id="space-icons"><legend>空间图标</legend>
    <div>${Object.entries(spaceIcons).map(([key,label])=>
      `<label title="${label}"><input type="radio" name="space-icon" data-space-icon="${key}" aria-label="${label}" value="${key}" ${key===(existing?.icon||'layers')?'checked':''}>${svg(key)}</label>`
    ).join('')}</div></fieldset>`);
}

window.spaceConflict=()=>notify('工作空间已更新，本次操作未执行，请重新确认');

function confirmDeleteSpace(source) {
  const index=spaces.indexOf(source);
  if(index<0||spaces.length===1)return;
  const targets=spaces.filter(s=>s!==source);
  const contents=()=>notes.filter(n=>n.space===index).map(n=>[n.id,n.folder,n.deleted]);
  const snapshot=contents(),count=snapshot.length,trashed=snapshot.filter(n=>n[2]).length;
  const message='「'+source.name+'」中有 '+count+' 条笔记'+(trashed?'（含最近删除 '+trashed+' 条）':'')+'、'+source.folders.length+' 个文件夹。';
  $('#space').focus({preventScroll:true});
  promptDialog('删除工作空间',message,'删除工作空间',()=>{
    if(JSON.stringify(snapshot)!==JSON.stringify(contents())){
      notify('空间内容已变化，请重新确认');
      return;
    }
    const target=targets.find(s=>s.id===$('#space-target')?.value)||targets[0];
    deleteSpace(source,target,$('input[name=space-mode]:checked')?.value==='trash');
  });
  if(count||source.folders.length){
    $('dialog footer').insertAdjacentHTML('beforebegin',`<section id="space-transfer">
      <label class="destination">目标空间
        <select id="space-target">${targets.map(s=>`<option value="${esc(s.id)}" ${s===spaces[space]?'selected':''}>${esc(s.name)}</option>`).join('')}</select>
        ${svg('expand')}
      </label>
      <label><input type="radio" name="space-mode" value="move" checked><span>移动到目标空间，保留文件夹<small>同名文件夹自动合并，已删除的笔记保留原状态。</small></span></label>
      ${count?'<label><input type="radio" name="space-mode" value="trash"><span>全部移入目标空间的最近删除<small>不保留原文件夹，之后仍可恢复笔记。</small></span></label>':''}
    </section>`);
  }
  $('dialog footer .secondary').focus();
}

function deleteSpace(source,target,trash) {
  const index=spaces.indexOf(source),active=spaces[space];
  const names=new Map(target.folders.map(name=>[name.toLowerCase(),name]));
  if(!trash)for(const name of source.folders){
    if(names.has(name.toLowerCase()))continue;
    names.set(name.toLowerCase(),name);
    target.folders.push(name);
  }
  spaces.splice(index,1);
  const destination=spaces.indexOf(target),stamp=now(),changed=new Set();
  for(const n of notes){
    if(n.space===index){
      n.space=destination;
      n.folder=trash||!n.folder?'':names.get(n.folder.toLowerCase());
      if(trash&&!n.deleted)n.deleted=stamp;
      changed.add(n.id);
    }else if(n.space>index)n.space--;
  }
  space=active===source?destination:spaces.indexOf(active);
  if(active===source){conditionsReset();foldersOpen=false;}
  if(!book.commit())return;
  if(active===source)changeSpace(destination);
  else {const rows=results();drawControls(rows);drawList(rows);}
  broadcastSpaces(changed);
  notify(trash?'笔记已移入「'+target.name+'」的最近删除':'工作空间已删除');
}

function broadcastSpaces(changed=new Set()) {
  for(const [id,win] of book.windows)if(id&&!win.closed)win.applyBookChanges?.(changed);
}
