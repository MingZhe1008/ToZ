'use strict';
const $ = selector => document.querySelector(selector);
const app = $('#notebook'), library = $('#notes'), body = $('#body'), title = $('#title');
const search = $('#search'), menu = $('#menu'), dialog = $('dialog');
const book = window.bookEditor?.book || openNotebook(parent.notebookHost);
const popupId = window.bookEditor?.id || 0;
const { notes, spaces, now } = book;
// 新窗口只克隆静态外壳。表单、笔记内容和事件在窗口加载后绑定。
const shell = document.documentElement.cloneNode(true);
shell.querySelector('.forma-hint')?.remove();
const template = '<!doctype html>' + shell.outerHTML;
document.documentElement.classList.add(popupId?'detached':'embedded');
book.windows.set(popupId,window);
app.classList.toggle('pop',!!popupId);
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML=svg(el.dataset.icon);

const byId = id => notes.find(n => n.id===id);
let space = byId(popupId)?.space ?? 0;
let activeSpaceId=spaces[space].id;
let category = 'all', folder = '', tag = '', order = 'edited', imagesOnly = false, foldersOpen = false;
let selected = new Set(), current = 0, anchor = 0, dragIds = [];
let toastTimer, menuActions = [], menuAnchor;
const currentNote = () => byId(current);
const allMarked = key => selected.size===1 ? !!currentNote()?.[key] :
  selected.size>0 && notes.every(n=>!selected.has(n.id)||n[key]);
const inTrash = () => category==='bin';
const scope = () => notes.filter(n => n.space===space && Boolean(n.deleted)===inTrash());
const allTags = () => [...new Set(notes.filter(n=>n.space===space && !n.deleted).flatMap(n=>n.tags))];
const colors = ['#e98460','#9c75d5','#49a982','#6992c9','#c28b42'];
const dot = i => `<i class="dot" style="--color:${colors[i%colors.length]}"></i>`;
const tool = (act,icon,label,key='',cls='') =>
  `<button type="button" class="tool ${cls}" data-act="${act}" title="${label}" aria-label="${label}" ${key?'aria-keyshortcuts="'+key+'"':''}>${svg(icon)}</button>`;
const markIcon = icon =>
  `<span class="flag" data-mark="${icon}" role="img" aria-label="${icon==='pin'?'已置顶':'已收藏'}">${svg(icon)}</span>`;
function markTool(action,icon,pressed) {
  const label=action==='pin'?(pressed?'取消置顶':'置顶笔记'):(pressed?'取消收藏':'收藏笔记');
  return `<button type="button" class="tool" data-act="${action}" data-mark="${icon}" aria-pressed="${!!pressed}" title="${label}" aria-label="${label}">${svg(icon)}</button>`;
}
const sep = '<i class="sep"></i>';
const pad = n => String(n).padStart(2,'0');
const clock = d => pad(d.getHours())+':'+pad(d.getMinutes());
function dateInfo(time) {
  const d = new Date(time), today = new Date(now());
  const days = Math.round((today.setHours(0,0,0,0)-new Date(time).setHours(0,0,0,0))/86400000);
  return {
    group:days===0?'今天':days===1?'昨天':days<7?'过去七天':'更早',
    short:days<2?clock(d):`${d.getMonth()+1}月${d.getDate()}日`,
    full:`${d.getFullYear()}年${d.getMonth()+1}月${d.getDate()}日　${clock(d)}`
  };
}
function indexNote(n) {
  const el = document.createElement('template');
  el.innerHTML = n.content;
  n.image = el.content.querySelector('img')?.getAttribute('src');
  for(const item of el.content.querySelectorAll('p,div,br,li,h2,h3,blockquote')) item.after(' ');
  n.plain = el.content.textContent.replace(/\s+/g,' ').trim();
}
if (!popupId) notes.forEach(indexNote);
function notify(message) {
  const toast = $('.toast');
  clearTimeout(toastTimer);
  toast.textContent=message;
  toast.hidden=false;
  toastTimer=setTimeout(()=>toast.hidden=true,2600);
}

const host=book.host;
function theme() {
  const source=book.windows.get(0).parent.document.documentElement;
  const html=document.documentElement;
  html.style.setProperty('--book-inset',source.clientWidth<=1150?'15px':Math.min(44,source.clientWidth*.025)+'px');
  html.style.setProperty('--book-list',source.clientWidth*.24+'px');
  html.dataset.theme=source.dataset.theme;
  html.dataset.textSize=source.dataset.textSize||'normal';
  for(const value of ['custom-font','reduce-transparency','still','large-text'])html.classList.toggle(value,source.classList.contains(value));
  html.style.setProperty('--chosen-font',source.style.getPropertyValue('--chosen-font'));
  const dark=html.dataset.theme==='dark';
  $('#theme').innerHTML=svg(dark?'sun':'moon');
  $('#theme').title=dark?'切换到浅色':'切换到深色';
  $('#theme').setAttribute('aria-label',$('#theme').title);
}
window.applyBookAppearance=()=>{for(const win of book.windows.values())if(!win.closed)win.bookTheme?.()};
window.bookTheme=theme;
window.closeNotebook=book.close;
window.bookCopied=()=>notify('其他电脑已更新，刚才的输入已保存为冲突副本');
window.refreshBookStatus=()=>{
  for(const win of book.windows.values())if(!win.closed)win.updateBookStatus?.();
};
window.updateBookStatus=()=>{if(currentNote())meta(currentNote());};
window.reloadBook=state=>book.update(state);
window.applyBookChanges=changed=>{
  if(!popupId)notes.forEach(indexNote);
  const position=spaces.findIndex(s=>s.id===activeSpaceId);
  space=(popupId||position<0)?(currentNote()?.space??0):position;
  if(position<0){conditionsReset();foldersOpen=false;}
  activeSpaceId=spaces[space].id;
  if(folder&&!spaces[space].folders.includes(folder))folder='';
  if(tag&&!allTags().includes(tag))tag='';
  if(dialog.open){dialog.close();notify('记事本有更新，请重新确认操作');}
  hideMenu();
  if(!current||position<0||currentNote()?.space!==space||changed.has(current)){
    render();
  }else if(popupId){
    $('#window-title').textContent=spaces[space].name+' · 独立笔记';
  }else{
    const rows=results();
    drawControls(rows);drawList(rows);
  }
};
window.bookAction=act;
window.exitBookFocus=()=>{
  if(app.classList.contains('focus'))act('focus');
};
window.lockBook=locked=>{
  for(const win of book.windows.values())if(!win.closed)win.document.body.inert=locked;
};
window.bookFailure=error=>{
  const bar=$('#save-failure');
  bar.hidden=!error;
  app.inert=!!error;
  bar.querySelector('span').textContent=error?'未保存 · '+error:'';
  if(error){hideMenu();dialog.close();}
};
$('#retry').onclick=()=>{
  if(book.commit())for(const win of book.windows.values())if(!win.closed)win.refreshBook?.();
};
$('#reload').onclick=()=>promptDialog('放弃未保存的更改','将重新加载本机保存的内容，未保存的更改无法恢复。','放弃更改',host.discard);
function conditionsReset() {
  category='all'; folder=tag=search.value=''; imagesOnly=false;
}
function results() {
  const q=search.value.trim().toLowerCase();
  return scope().filter(n=>
    (category!=='pinned'||n.pinned) && (category!=='favorite'||n.favorite) &&
    (!folder || n.folder===folder) && (!tag || n.tags.includes(tag)) && (!imagesOnly || n.image) &&
    (!q || [n.title,n.plain,...n.tags,n.folder].some(s=>s.toLowerCase().includes(q)))
  ).sort((a,b)=>{
    if (inTrash()) return b.deleted-a.deleted;
    if (!!a.pinned!==!!b.pinned) return a.pinned?-1:1;
    return order==='title'?a.title.localeCompare(b.title,'zh-CN'):b[order]-a[order] || b.id-a.id;
  });
}
function highlight(text) {
  const q=search.value.trim(), pos=text.toLowerCase().indexOf(q.toLowerCase());
  if (!q || pos<0) return esc(text);
  return esc(text.slice(0,pos))+'<mark>'+esc(text.slice(pos,pos+q.length))+'</mark>'+esc(text.slice(pos+q.length));
}
function drawList(rows=results()) {
  const groups = new Map();
  const query = search.value.trim();
  for (const n of rows) {
    const group = !inTrash() && n.pinned && category!=='pinned'?'置顶':
      !inTrash() && order==='title'?'按标题':dateInfo(n.deleted||n[order]).group;
    if (!groups.has(group)) groups.set(group,[]);
    groups.get(group).push(n);
  }
  library.innerHTML=[...groups].map(([name,items])=>
    `<div class="group">${name}<small>${items.length}</small></div>`+
    items.map(n=>{
      const pos=n.plain.toLowerCase().indexOf(query.toLowerCase());
      const excerpt=pos>12?'…'+n.plain.slice(pos-8):n.plain;
      const label=n.tags[0]||n.folder;
      const flags=inTrash()?'':(n.pinned?markIcon('pin'):'')+(n.favorite?markIcon('star'):'');
      const thumb=n.image?`<img src="${esc(n.image)}" draggable="false" alt="">`:'';
      return `<div class="entry" data-id="${n.id}" role="option" tabindex="${current===n.id?0:-1}" draggable="${!inTrash()}" aria-selected="${selected.has(n.id)}">
        <div class="copy">
          <div class="row"><b class="ellipsis">${highlight(n.title.trim()||'无标题笔记')}</b>${flags}</div>
          <p class="ellipsis">${highlight(excerpt || (n.image?'图片':'暂无正文'))}</p>
          <small>${label?`<span class="row label">${dot(Math.max(0,spaces[space].folders.indexOf(n.folder)))}<span class="ellipsis">${highlight(label)}</span></span>`:''}
          <time>${dateInfo(n.deleted||n.edited).short}</time></small>
        </div>${thumb}</div>`;
    }).join('')).join('') || '<div class="no-hits">'+(query?'没有匹配的笔记':inTrash()?'最近删除为空':'暂无笔记')+'</div>';
}
function drawControls(rows) {
  const normal=!inTrash(), folders=spaces[space].folders, active=scope();
  activeSpaceId=spaces[space].id;
  $('h1').textContent=normal?'记事本':'最近删除';
  $('#back').hidden=normal;
  search.placeholder=normal?'搜索笔记':'搜索最近删除';
  $('#space').innerHTML='<span class="ellipsis">'+esc(spaces[space].name)+'</span>'+svg('expand');
  $('#space').title=spaces[space].name+' · 切换工作空间';
  $('[data-act=clear]').hidden=!search.value;
  $('[data-act=sort]').classList.toggle('on',!!tag||imagesOnly||order!=='edited');
  $('#categories').hidden=!normal;
  $('#categories').innerHTML=[['all','note','全部'],['pinned','pin','置顶'],['favorite','star','收藏']].map(([key,icon,label])=>
    `<button data-act="category" data-key="${key}" aria-pressed="${category===key && !folder}">${svg(icon)}${label}</button>`).join('');
  $('#folders').hidden=!normal;
  $('#folders').innerHTML=`<div class="folder-head">
    <button data-act="folders" aria-expanded="${foldersOpen}">${svg('folder')}<span class="ellipsis">${esc(folder||'文件夹')}</span>${svg(foldersOpen?'collapse':'expand').replace('<svg ','<svg class="chevron" ')}</button>
    ${folder?tool('unfile','close','清除文件夹筛选'):''}${tool('add-folder','plus','新建文件夹')}</div>`+
    (foldersOpen?`<div class="folder-items">${folders.map((f,i)=>`<div class="folder-row ${folder===f?'current':''}" data-folder="${i}">
      <button data-act="folder">${dot(i)}<span class="ellipsis" title="${esc(f)}">${esc(f)}</span><small>${active.filter(n=>n.folder===f).length}</small></button>${tool('folder-menu','more','管理文件夹')}</div>`).join('')||'<button data-act="add-folder" class="secondary">创建第一个文件夹</button>'}</div>`:'');
  const count=notes.filter(n=>n.space===space&&n.deleted).length;
  $('#bin').innerHTML=`<button data-act="bin" class="${normal?'':'current'}">${svg('trash')}最近删除<small>${count}</small></button>${!normal && count?'<button data-act="empty-bin" class="danger">清空</button>':''}`;
  drawSelection(rows);
}
function drawSelection(rows) {
  const filtered=tag||imagesOnly||search.value.trim();
  $('#selection').innerHTML=selected.size>1?
    `已选 ${selected.size} 条<span class="stretch"></span>${inTrash()?tool('restore','undo','恢复所选'):tool('move','folder','移动所选')}${tool('delete','trash',inTrash()?'彻底删除':'删除所选')}${tool('single','close','取消多选')}`:
    filtered?`<span class="ellipsis">${esc([tag,imagesOnly?'含图片':''].filter(Boolean).join(' · ')||'搜索结果')} · ${rows.length} 条</span><span class="stretch"></span><button data-act="reset-filter">清除筛选</button>`:'';
}
function select(id,ctrl=false,shift=false) {
  const ids=results().map(n=>n.id);
  if(shift && ids.includes(anchor)) {
    const a=ids.indexOf(anchor), b=ids.indexOf(id);
    selected=new Set(ids.slice(Math.min(a,b),Math.max(a,b)+1));
  } else {
    if(ctrl && !selected.has(id)) selected.add(id);
    else if(ctrl && selected.size>1) { selected.delete(id); id=[...selected].at(-1); }
    else selected=new Set([id]);
    anchor=id;
  }
  current=id;
  for(const el of library.querySelectorAll('.entry')) {
    el.setAttribute('aria-selected',selected.has(+el.dataset.id));
    el.tabIndex=+el.dataset.id===current?0:-1;
  }
  drawSelection(ids);
  renderEditor();
}
function render(preferred=current,top=false) {
  if (popupId) {
    if(!byId(popupId)) return window.close();
    current=popupId; space=byId(current).space; category=byId(current).deleted?'bin':'all';
    activeSpaceId=spaces[space].id;
    selected=new Set([current]);
  } else {
    const rows=results();
    current=rows.some(n=>n.id===preferred)?preferred:rows[0]?.id||0;
    anchor=current; selected=new Set(current?[current]:[]);
    drawList(rows); drawControls(rows);
    if(top) library.scrollTop=0;
    else library.querySelector('[tabindex="0"]')?.scrollIntoView({block:'nearest'});
  }
  renderEditor();
}

const rich=bindRichText(body,{change:onEdit,notify,addImage:book.addImage});
const formats = {
  bold:'加粗',italic:'斜体',underline:'下划线',strikeThrough:'删除线',
  insertUnorderedList:'项目符号',insertOrderedList:'编号列表',checklist:'清单',blockquote:'引用',
  undo:'撤销',redo:'重做',removeFormat:'清除格式'
};
const styles = {p:'正文',h2:'标题',h3:'小标题',blockquote:'引用'};
const formatTool = (cmd, cls='') => tool('fmt-'+cmd,cmd,formats[cmd],{bold:'Control+B',undo:'Control+Z'}[cmd],cls);
$('#formats').innerHTML=`<button class="style-select" data-act="style"><span>正文</span>${svg('expand')}</button>`+sep+
  formatTool('bold')+formatTool('italic')+formatTool('underline','compact')+sep+
  formatTool('insertUnorderedList')+formatTool('insertOrderedList','compact')+formatTool('checklist')+
  formatTool('blockquote','wide')+sep+tool('image','image','插入图片')+
  '<span class="stretch"></span>'+formatTool('undo','wide')+formatTool('redo','wide')+tool('formats','more','更多格式');
function reflectStyle(){
  if (!body.isContentEditable || !body.contains(document.getSelection()?.anchorNode)) return;
  for(const btn of $('#formats').querySelectorAll('[data-act^="fmt-"]')) {
    const cmd=btn.dataset.act.slice(4);
    if(!['undo','redo'].includes(cmd)) btn.setAttribute('aria-pressed',rich.active(cmd));
  }
  $('.style-select span').textContent=styles[['h2','h3','blockquote'].find(cmd=>rich.active(cmd))||'p'];
}
document.addEventListener('selectionchange',reflectStyle);
$('#formats').onmousedown=e=>e.preventDefault();
for (const scroller of [library, $('#page')]) {
  const update=()=>{
    scroller.classList.toggle('more-below',scroller.scrollHeight-scroller.clientHeight-scroller.scrollTop>3);
    scroller.classList.toggle('scrolled',scroller.scrollTop>title.offsetHeight+36);
  };
  scroller.addEventListener('scroll',update);
  new ResizeObserver(update).observe(scroller);
  new MutationObserver(update).observe(scroller,{subtree:true,childList:true,characterData:true});
  scroller.addEventListener('load',update,true);
}
$('#page').onclick=e=>{if(e.target===$('#page') && body.isContentEditable)body.focus()};
$('#image').onchange=e=>{ rich.image(e.target.files[0]); e.target.value=''; };
function renderActions(n) {
  const focus=app.classList.contains('focus');
  const listHidden=app.classList.contains('list-hidden');
  const toggle=tool('list','listPanel',listHidden?'展开笔记列表':'收起笔记列表');
  const exit=popupId?'':tool('focus',focus?'exit':'focus',focus?'退出专注模式':'专注编辑','F11');
  const path=n && !n.deleted?`<button class="location" data-act="move" title="移动笔记">${svg('folder')}<span class="ellipsis">${esc(n.folder||'未分类')}</span>${svg('expand')}</button>`:'';
  const flags=n && !n.deleted?
    markTool('pin','pin',allMarked('pinned'))+markTool('favorite','star',allMarked('favorite'))+sep:'';
  const trash=n?.deleted?'<button class="secondary" data-act="restore">恢复</button><button class="secondary danger" data-act="delete">彻底删除</button>':'';
  $('#actions').innerHTML=toggle+path+'<span class="stretch"></span>'+trash+flags+exit+
    (n&&!n.deleted?tool('more','more','更多操作'):'');
  $('#window-title').textContent=popupId?spaces[space].name+' · 独立笔记':focus?'专注编辑':'';
}
function meta(n,saving=false) {
  const cloud=host.cloud;
  const synced=cloud?.user&&!cloud.error&&!cloud.pending&&!cloud.busy&&cloud.lastSync;
  const state=n.deleted?'已删除':saving?'正在保存…':!cloud?.user?'已保存到本机':
    cloud.error?'已保存 · 同步待处理':cloud.busy?'已保存 · 同步中':synced?'云端已同步':'已保存 · 待同步';
  $('#meta').innerHTML=`<time>${dateInfo(n.deleted||n.edited).full}${n.deleted?'':' 编辑'}</time>·
    <span class="saved row" title="${esc(cloud?.user?cloud.error||"在账号与同步中查看同步状态":"登录后可同步笔记、图片、文件夹和标签")}">${svg(n.deleted?'trash':saving?'clock':'checkCircle')}${state}</span>`;
  $('#word-count').textContent=Array.from(n.plain.replace(/\s/g,'')).length+' 字';
}
function renderEditor() {
  closeFind();
  const n=currentNote();
  renderActions(n);
  $('#empty').hidden=!!n;
  $('#page').hidden=$('#foot').hidden=!n;
  rich.reset();
  body.contentEditable=String(!!n && !n.deleted);
  body.innerHTML=n?.content||'';
  title.value=n?.title||'';
  title.readOnly=!!n?.deleted;
  $('#formats').hidden=!!n?.deleted;
  $('#page').scrollTop=0;
  if (!n) {
    const filtered=tag || imagesOnly || search.value.trim() || ['favorite','pinned'].includes(category);
    const msg=filtered?'没有匹配的笔记':inTrash()?'最近删除为空':folder?'文件夹里还没有笔记':'这个空间还没有笔记';
    const action=filtered?'<button class="secondary" data-act="reset-filter">清除筛选</button>':
      inTrash()?'<button class="secondary" data-act="home">返回笔记</button>':
      '<button class="primary" data-act="new">'+svg('plus')+'新建笔记</button>';
    $('#empty').innerHTML=svg(filtered?'search':inTrash()?'trash':'book')+'<h2>'+msg+'</h2>'+action;
    return;
  }
  for(const btn of $('#formats').querySelectorAll('[aria-pressed]'))btn.removeAttribute('aria-pressed');
  $('.style-select span').textContent='正文';
  if (popupId) document.title=(n.title||'无标题笔记')+' · ToZ';
  $('#foot').innerHTML=`<div class="tags">${n.tags.map((t,i)=>`<button class="tag" data-act="tags" ${n.deleted?'disabled':''}>${svg('tag')}<span class="ellipsis" title="${esc(t)}">${esc(t)}</span></button>`).join('')}</div>
    ${n.deleted?'':tool('tags','plus','编辑标签')}<span class="stretch"></span><span id="word-count"></span>`;
  meta(n);
}
// 窗口共用内存对象。另一个窗口编辑同一条时保留阅读位置。
function broadcast(changed) {
  for(const [id,win] of book.windows) {
    if(win.closed) { book.windows.delete(id); continue; }
    if(win!==window) win.refreshBook?.(changed);
  }
}
window.refreshBook = function(changed) {
  if(popupId && changed && changed!==popupId) return;
  const scroll=$('#page').scrollTop;
  if(changed && changed!==current) {
    if(!popupId) { const rows=results(); drawList(rows); drawControls(rows); }
  } else {
    hideMenu(); render();
    $('#page').scrollTop=scroll;
  }
};
function onEdit() {
  const n=currentNote();
  if(!n || n.deleted)return;
  n.title=title.value;
  n.content=body.innerHTML;
  n.edited=now();
  indexNote(n);
  if(!popupId) {
    const rows=results();
    // 编辑中即使原搜索词被删去，也不要切走正在输入的笔记。
    if(!rows.includes(n)) rows.unshift(n);
    drawList(rows);
    library.querySelector('[tabindex="0"]')?.scrollIntoView({block:'nearest'});
  } else document.title=(n.title||'无标题笔记')+' · ToZ';
  meta(n,true);
  if(!book.commit())return;
  meta(n);
  if(!$('#find').hidden) runFind();
  broadcast(n.id);
  reflectStyle();
}
title.oninput=onEdit;
title.onkeydown=e=>{
  if(e.key==='Enter' && !e.isComposing){
    e.preventDefault();
    body.focus();
    const r=document.createRange(); r.selectNodeContents(body); r.collapse(true);
    document.getSelection().removeAllRanges(); document.getSelection().addRange(r);
  }
};
function runFind(step=0) {
  const {index,total}=rich.find($('#match').value,step);
  $('#matches').textContent=index+' / '+total;
}
function closeFind() {
  $('#find').hidden=true;
  rich.clearFind();
}
$('#match').oninput=()=>runFind();
$('#match').onkeydown=e=>{ if(e.key==='Enter'&&!e.isComposing) { e.preventDefault(); runFind(e.shiftKey?-1:1); } };
function showPopup(id) {
  const existing=book.windows.get(id);
  if(existing && !existing.closed) return existing.focus();
  const child=window.open('about:blank','toz-book-'+id,'popup,width=790,height=760');
  if(!child)return notify('未能打开独立窗口，请重试');
  child.document.open();
  child.bookEditor={id,book};
  child.document.write(template);
  child.document.close();
}
function newNote(copy) {
  if(popupId)return;
  const n={
    id:book.nextId++, space, folder:copy?.folder||folder, title:copy?(copy.title||'无标题笔记')+'（副本）':'',
    content:copy?.content||'', created:now(), edited:now(), tags:copy?[...copy.tags]:tag?[tag]:[]
  };
  indexNote(n);
  notes.push(n);
  if(!book.commit())return;
  const target=n.folder;
  conditionsReset();
  if (target && !copy) folder=target;
  render(n.id);
  if(!copy)body.focus();
}
function persistView(preferred=current,message='') {
  if(!book.commit())return;
  render(preferred);
  broadcast();
  if(message)notify(message);
}
function changeSpace(i) {
  space=i;
  conditionsReset();
  foldersOpen=false;
  render(0,true);
}
function move(ids,targetSpace,targetFolder) {
  for(const id of ids) {
    const n=byId(id);
    if(n && !n.deleted){ n.space=targetSpace; n.folder=targetFolder; }
  }
  persistView(current,'已移至'+(targetFolder||spaces[targetSpace].name));
}
function toggleFlag(key) {
  const value=!allMarked(key);
  const scroll=$('#page').scrollTop, id=current;
  const target=key==='pinned'?'pin':'favorite';
  const keepFocus=document.activeElement?.dataset.act===target;
  for(const n of notes)if(selected.has(n.id))n[key]=value;
  persistView();
  if(current===id) {
    $('#page').scrollTop=scroll;
    const button=$(`#actions [data-act="${target}"]`);
    if(keepFocus)button?.focus({preventScroll:true});
    if(!app.inert)button?.classList.add(value?'mark-on':'mark-off');
  }
}
function restore() {
  for(const id of selected)delete byId(id).deleted;
  persistView(current,'已恢复笔记');
}
function remove(ids) {
  if(inTrash()) {
    promptDialog('彻底删除笔记',`这 ${ids.length} 条笔记删除后无法恢复。`,'彻底删除',()=>{
      for(const id of ids) {
        const i=notes.findIndex(n=>n.id===id && n.deleted && n.space===space);
        if(i>=0)notes.splice(i,1);
      }
      if(!book.commit())return;
      broadcast();
      render();
    });
  } else {
    ids.forEach(id=>byId(id).deleted=now());
    persistView(current,'已移至最近删除');
  }
}

function promptDialog(heading,description,ok,submit,field) {
  const form=$('dialog form');
  form.innerHTML=`<div class="row"><h2 id="dialog-title">${esc(heading)}</h2>${tool('dismiss','close','关闭')}</div>
    ${description?'<p>'+esc(description)+'</p>':''}
    ${field?`<input autocomplete="off" aria-label="${field.name}" placeholder="${field.name}" aria-describedby="error" value="${esc(field.value)}">
      <div role="alert" id="error" class="error"></div>`:''}
    <footer>${submit?'<button type="button" data-act="dismiss" class="secondary">取消</button>':''}
    <button type="submit" class="primary ${ok.includes('删除')?'destructive':''}">${ok}</button></footer>`;
  const input=form.querySelector('input');
  function validate() {
    if(!field?.validate)return true;
    const msg=field.validate(input.value.trim());
    $('#error').textContent=msg;
    input.setAttribute('aria-invalid',Boolean(msg));
    return !msg;
  }
  if (input) {
    input.onblur=validate;
    input.oninput=()=>{ if($('#error').textContent) validate(); };
    if (field.tags?.length) {
      const choices=document.createElement('div');
      choices.className='choices';
      field.tags.forEach(t=>{
        const button=document.createElement('button');
        button.type='button'; button.textContent=t;
        button.onclick=()=>{
          const tags=splitTags(input.value);
          input.value=(tags.includes(t)?tags.filter(x=>x!==t):[...tags,t]).join('，');
          input.focus();
        };
        choices.append(button);
      });
      $('#error').after(choices);
    }
  }
  form.onsubmit=e=>{
    e.preventDefault();
    if(!validate())return input.focus();
    dialog.close();
    submit?.(input?.value.trim());
  };
  dialog.showModal();
  input?.select();
}
const splitTags = value => [...new Set(value.split(/[,，、\n]/).map(s=>s.trim()).filter(Boolean))];
function editFolder(old='') {
  const folders=spaces[space].folders;
  promptDialog(old?'重命名文件夹':'新建文件夹','',old?'保存':'创建',name=>{
    if(old) {
      for(const n of notes)if(n.space===space && n.folder===old)n.folder=name;
      folders[folders.indexOf(old)]=name;
      if(folder===old)folder=name;
    } else folders.push(name);
    foldersOpen=true;
    persistView();
    if(!old) $('.folder-items').lastElementChild?.scrollIntoView({block:'nearest'});
  },{name:'文件夹名称',value:old,validate:name=>!name?'请输入文件夹名称':folders.some(f=>f!==old && f.toLowerCase()===name.toLowerCase())?'此空间已有同名文件夹，请换一个名称':''});
}
function deleteFolder(name) {
  promptDialog('删除文件夹',`删除「${name}」后，里面的笔记会保留在「全部」中。`,'删除',()=>{
    spaces[space].folders=spaces[space].folders.filter(f=>f!==name);
    for(const n of notes)if(n.space===space && n.folder===name)n.folder='';
    if(folder===name)folder='';
    persistView();
  });
}

function hideMenu(restoreFocus=false) {
  menu.hidden=true;
  delete menu.dataset.parentSpace;
  menuAnchor?.removeAttribute?.('aria-expanded');
  if(restoreFocus)menuAnchor?.focus?.();
}
const item=(icon,label,run,checked=false,shortcut='')=>({icon,label,run,checked,shortcut});
function openMenu(target,items) {
  const rect=target.getBoundingClientRect?.()||target;
  hideMenu();
  menuAnchor=target;
  target.setAttribute?.('aria-expanded','true');
  menuActions=items.filter(Boolean);
  menu.innerHTML=menuActions.map((entry,i)=>{
    if(entry==='-')return '<hr class="context-menu-separator">';
    if(typeof entry==='string')return '<div class="context-menu-title">'+esc(entry)+'</div>';
    const {icon,label,checked,shortcut}=entry;
    return `<button role="menuitem" data-choice="${i}" class="${icon==='trash'?'danger':''}" ${checked?'aria-checked="true"':''}>
      ${entry.flag?markIcon(icon):svg(icon)}<span class="ellipsis">${esc(label)}</span>${checked?'<span class="check">'+svg('check')+'</span>':shortcut?'<kbd>'+esc(shortcut)+'</kbd>':''}</button>`;
  }).join('');
  menu.hidden=false;
  menu.scrollTop=0;
  positionMenu(rect);
}
function positionMenu(target) {
  const rect=target.getBoundingClientRect?.()||target;
  const x=Math.min(innerWidth-menu.offsetWidth-8,rect.left);
  const y=rect.bottom+menu.offsetHeight+12>innerHeight?Math.max(8,rect.top-menu.offsetHeight-5):rect.bottom+5;
  menu.style.left=Math.max(8,x)+'px';
  menu.style.top=Math.min(innerHeight-menu.offsetHeight-8,y)+'px';
}
menu.onclick=e=>{
  const btn=e.target.closest('[data-choice]');
  if(!btn)return;
  const action=menuActions[btn.dataset.choice].run;
  hideMenu();
  action();
};
function point(e) {return {left:e.clientX,top:e.clientY,bottom:e.clientY};}
function folderMenu(target,name) {
  openMenu(target,[name,item('pen','重命名',()=>editFolder(name)),item('trash','删除文件夹',()=>deleteFolder(name))]);
}
function moveMenu(target,ids=[...selected],destination=space) {
  openMenu(target,['移到「'+spaces[destination].name+'」',
    ...['',...spaces[destination].folders].map(f=>item('folder',f||'未分类',()=>move(ids,destination,f),
      ids.every(id=>byId(id)?.space===destination && byId(id)?.folder===f))),
    spaces.length>1&&'-',spaces.length>1&&'其他工作空间',...spaces.map((s,i)=>i!==destination&&item(s.icon,s.name,()=>moveMenu(target,ids,i),false,'›'))]);
}
function notesMenu(target) {
  const n=currentNote(), single=selected.size===1;
  function markItem(key,icon,label){
    const flag=allMarked(key);
    return {...item(icon,flag?'取消'+label:label,()=>toggleFlag(key)),flag};
  }
  openMenu(target,[
    !single && '已选 '+selected.size+' 条笔记',
    single && !popupId && item('external','在独立窗口中打开',()=>showPopup(n.id)),
    inTrash()&&item('undo','恢复笔记',restore),
    !inTrash()&&markItem('pinned','pin','置顶'),
    !inTrash()&&markItem('favorite','star','收藏'),
    !inTrash()&&item('folder','移动到…',()=>moveMenu(target),false,'›'),
    !inTrash()&&single&&item('tag','编辑标签',()=>act('tags')),
    !inTrash()&&single&&!popupId&&item('copy','创建副本',()=>newNote(n)),
    single&&item('search','在笔记中查找',()=>act('find'),false,'Ctrl+F'),
    '-',item('trash',inTrash()?'彻底删除':'移至最近删除',()=>remove([...selected]))
  ]);
}
function sortMenu(target) {
  const setOrder=key=>{ order=key; render(0,true); };
  openMenu(target,[
    !inTrash()&&'排序方式',
    ...(!inTrash()?[['edited','最后编辑时间'],['created','创建时间'],['title','标题']].map(([key,name],i)=>
      item(['clock','calendar','note'][i],name,()=>setOrder(key),order===key)):[]),
    !inTrash()&&'-','筛选',
    item('image','只看含图片的笔记',()=>{imagesOnly=!imagesOnly;render(0,true)},imagesOnly),
    !inTrash()&&allTags().length>0&&item('tag',tag||'按标签筛选',()=>openMenu(target,['标签',...allTags().map(t=>
      item('tag',t,()=>{tag=tag===t?'':t;render(0,true)},tag===t))]),false,'›'),
    (imagesOnly||tag)&&item('close','清除筛选',()=>act('reset-filter'))]);
}
function formatMenu(target) {
  const cmds=['strikeThrough','removeFormat',...Object.keys(formats).filter(key=>$('#formats [data-act=fmt-'+key+']')?.offsetWidth===0)];
  openMenu(target,cmds.map(cmd=>item(cmd,formats[cmd],()=>rich.format(cmd))));
}
function viewMenu(target) {
  openMenu(target,[
    !popupId&&item('plus','新建笔记',()=>newNote(),false,'Ctrl+N'),
    !popupId&&item('search','搜索全部笔记',()=>act('global'),false,'Ctrl+Shift+F'),
    current&&item('search','在笔记中查找',()=>act('find'),false,'Ctrl+F'),
    !popupId&&item('focus',app.classList.contains('focus')?'退出专注模式':'专注编辑',()=>act('focus'),false,'F11'),
    '-',item(document.documentElement.dataset.theme==='dark'?'sun':'moon',$('#theme').getAttribute('aria-label'),()=>act('theme')),
    item('settings','设置',()=>act('settings'))]);
}
function act(action,target) {
  if(app.inert && action!=='dismiss')return;
  const n=currentNote();
  if(action.startsWith('fmt-'))return rich.format(action.slice(4));
  switch(action) {
    case 'app':viewMenu(target);break;
    case 'settings':host.settings();break;
    case 'theme':host.toggleTheme();break;
    case 'sidebar':if(!popupId)host.sidebar();break;
    case 'list':app.classList.toggle('list-hidden');renderActions(n);break;
    case 'focus':if(!popupId){host.focus(app.classList.toggle('focus'));renderActions(n)}break;
    case 'spaces':spacePicker(target||$('#space'));break;
    case 'global':
      if(!popupId){host.focus(false);app.classList.remove('focus','list-hidden');conditionsReset();render();search.focus();search.select()}
      break;
    case 'home':conditionsReset();render(0,true);break;
    case 'reset-filter':{
      const trash=inTrash();
      conditionsReset();
      if(trash)category='bin';
      render(0,true);
      break;
    }
    case 'category':folder='';category=target.dataset.key;render(0,true);break;
    case 'clear':search.value='';search.focus();render(0,true);break;
    case 'sort':sortMenu(target);break;
    case 'folders':foldersOpen=!foldersOpen;drawControls(results());break;
    case 'folder':folder=spaces[space].folders[target.closest('[data-folder]').dataset.folder];category='all';render(0,true);break;
    case 'unfile':folder='';render(0,true);break;
    case 'add-folder':editFolder();break;
    case 'folder-menu':folderMenu(target,spaces[space].folders[target.closest('[data-folder]').dataset.folder]);break;
    case 'bin':{
      const open=!inTrash();
      conditionsReset(); foldersOpen=false; category=open?'bin':'all';render(0,true);break;
    }
    case 'single':select(current);break;
    case 'new':newNote();break;
    case 'move':moveMenu(target);break;
    case 'restore':restore();break;
    case 'delete':remove([...selected]);break;
    case 'empty-bin':remove(scope().map(n=>n.id));break;
    case 'pin':toggleFlag('pinned');break;
    case 'favorite':toggleFlag('favorite');break;
    case 'more':notesMenu(target);break;
    case 'tags':{
      const original=n && JSON.stringify([n.tags,n.space,n.folder]);
      if(n && !n.deleted) promptDialog('编辑标签','多个标签用逗号分隔。','保存',v=>{
        if(n.deleted||byId(n.id)!==n||original!==JSON.stringify([n.tags,n.space,n.folder])){
          notify('笔记已在其他窗口更改，请重新打开标签');
          return;
        }
        n.tags=splitTags(v);persistView();
      },{name:'标签',value:n.tags.join('，'),tags:allTags()});
      break;
    }
    case 'style':openMenu(target,Object.entries(styles).map(([cmd,label])=>
      item(cmd==='blockquote'?cmd:'note',label,()=>rich.format(cmd),rich.active(cmd))));break;
    case 'formats':formatMenu(target);break;
    case 'image':$('#image').click();break;
    case 'find':
      if(n){ $('#find').hidden=false;$('#match').focus();$('#match').select();runFind(); }
      break;
    case 'next':runFind(1);break;
    case 'previous':runFind(-1);break;
    case 'end-find':closeFind();body.focus();break;
    case 'dismiss':dialog.close();break;

  }
}

search.oninput=()=>render(0,true);
search.onkeydown=e=>{ if(e.key==='Enter' && !e.isComposing) library.querySelector('[tabindex="0"]')?.focus(); };
library.onclick=e=>{
  const el=e.target.closest('.entry');
  if(el && e.detail<2)select(+el.dataset.id,e.ctrlKey,e.shiftKey);
};
library.ondblclick=e=>{
  const el=e.target.closest('.entry');
  if(el)showPopup(+el.dataset.id);
};
library.onkeydown=e=>{
  const row=e.target.closest('.entry');
  if(!row)return;
  const rows=[...library.querySelectorAll('.entry')];
  const index=rows.indexOf(row);
  if(e.key==='Enter' || e.key===' ') { e.preventDefault();select(+row.dataset.id,e.ctrlKey,e.shiftKey);if(e.key==='Enter')body.focus(); }
  if(e.key==='Delete')remove([...selected]);
  if(e.ctrlKey && e.key.toLowerCase()==='a') {
    e.preventDefault();
    anchor=+rows[0].dataset.id;
    select(+rows.at(-1).dataset.id,false,true);
  }
  if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)) {
    e.preventDefault();
    const next=rows[{ArrowUp:index-1,ArrowDown:index+1,Home:0,End:rows.length-1}[e.key]];
    if(next) { select(+next.dataset.id,false,e.shiftKey);next.focus(); }
  }
};
document.addEventListener('contextmenu',e=>{
  if(e.target.closest('#space')) {
    e.preventDefault();
    spaceMenu(space,point(e));
    return;
  }
  const row=e.target.closest('.entry'), group=e.target.closest('[data-folder]');
  if(row || group || e.target.closest('#notes')) {
    e.preventDefault();
    if(group)return folderMenu(point(e),spaces[space].folders[group.dataset.folder]);
    if(row) {
      if(!selected.has(+row.dataset.id)) select(+row.dataset.id);
      notesMenu(point(e));
    } else if(!inTrash())openMenu(point(e),[item('plus','新建笔记',()=>newNote()),item('folder','新建文件夹',()=>editFolder())]);
  }
});

library.ondragstart=e=>{
  const row=e.target.closest('.entry');
  if(!row || inTrash())return e.preventDefault();
  const id=+row.dataset.id;
  dragIds=selected.has(id)?[...selected]:[id];
  e.dataTransfer.effectAllowed='move';
  e.dataTransfer.setData('application/x-toz-notes',dragIds.join(','));
  if(!foldersOpen){foldersOpen=true;drawControls(results())}
};
function dropEnd() {
  dragIds=[];
  document.querySelectorAll('.drop-zone').forEach(el=>el.classList.remove('drop-zone'));
}
document.addEventListener('dragend',dropEnd);
document.addEventListener('dragover',e=>{
  e.preventDefault();
  if(!dragIds.length)return;
  const row=e.target.closest('[data-folder]');
  document.querySelectorAll('.drop-zone').forEach(el=>el.classList.remove('drop-zone'));
  if(row) { e.dataTransfer.dropEffect='move';row.classList.add('drop-zone'); }
});
document.addEventListener('drop',e=>{
  e.preventDefault();
  const row=e.target.closest('[data-folder]');
  if(row && dragIds.length)move(dragIds,space,spaces[space].folders[row.dataset.folder]);
  dropEnd();
});
function enableResize(el,pane,variable,host) {
  const width=()=>pane.getBoundingClientRect().width;
  const resize=value=>{
    host.style.setProperty(variable,value+'px');
    host.style.setProperty(variable,width()+'px');
  };
  el.ondblclick=()=>host.style.removeProperty(variable);
  el.onkeydown=e=>{
    if(e.key==='ArrowLeft'||e.key==='ArrowRight') {
      e.preventDefault();
      resize(width()+(e.key==='ArrowLeft'?-16:16));
    }
  };
  el.onpointerdown=e=>{
    if(e.button!==0)return;
    const start=width(),x=e.clientX;
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    el.onpointermove=event=>resize(start+event.clientX-x);
  };
  el.onlostpointercapture=()=>{el.onpointermove=null;el.classList.remove('dragging')};
}

enableResize($('.list-divider'),$('#library'),'--list',$('#panes'));
document.addEventListener('pointerdown',e=>{
  if(!menu.hidden&&!menu.contains(e.target))hideMenu();
});
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-act]');
  if(button && !button.disabled) {
    act(button.dataset.act,button);
    if(!menu.hidden && e.detail===0) (menu.querySelector('[aria-checked=true]')||menu.querySelector('button'))?.focus();
  }
});
document.addEventListener('keydown',e=>{
  if(app.inert)return;
  if(e.isComposing || dialog.open || e.altKey || app.hidden || e.defaultPrevented)return;
  if(!menu.hidden) {
    if(spaceMenuKey(e))return;
    const items=[...menu.querySelectorAll('button:not(:disabled):not([data-manage-space])')];
    if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();hideMenu(true);return}
    if(['ArrowDown','ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const index=items.indexOf(document.activeElement);
      const offset=e.key==='ArrowDown'?1:-1;
      items[((index<0&&offset<0?0:index)+offset+items.length)%items.length]?.focus();return;
    }
    if(e.key==='Enter' && !menu.contains(e.target)){e.preventDefault();items[0]?.click();return}
    if(!e.ctrlKey)return;
    hideMenu();
  }
  if(e.target.id==='space'&&(e.key==='ContextMenu'||(e.key==='F10'&&e.shiftKey))){
    e.preventDefault();spaceMenu(space,e.target);return;
  }
  if(e.key==='Escape') {
    if(!$('#find').hidden)act('end-find');
    else if(e.target===search)act('clear');
    else if(selected.size>1)select(current);
    else if(app.classList.contains('focus'))act('focus');
    return;
  }
  if(!popupId && e.key==='F10'){e.preventDefault();host.menu();return;}
  if(!popupId && e.ctrlKey && e.key.toLowerCase()==='k'){e.preventDefault();window.exitBookFocus();host.search();return;}
  if(e.ctrlKey && e.key===','){e.preventDefault();host.settings();return;}
  const shortcut=e.ctrlKey?(e.shiftKey?'shift+':'')+e.key.toLowerCase():e.key;
  const commands=e.ctrlKey?{n:'new',f:'find','shift+f':'global','shift+s':'sidebar',b:'fmt-bold'}:{F11:'focus',F10:'app'};
  const cmd=commands[shortcut];
  if(!cmd || popupId && ['focus','sidebar','global','new'].includes(cmd))return;
  if(cmd==='fmt-bold' && !body.contains(e.target))return;
  e.preventDefault();
  if (!e.repeat)act(cmd,$('[data-act=app]'));
});
window.addEventListener('resize',()=>{hideMenu();theme()});
window.addEventListener('blur',()=>hideMenu());
window.addEventListener('pagehide',()=>{
  book.windows.delete(popupId);
  if(!popupId)book.close();
});
theme();
render();
