export {enterSchedule,renderAgenda,layoutTimeline} from './schedule.mjs';
import {mountFontSettings} from './font-settings.mjs';
const $ = selector => document.querySelector(selector);
const embedded = ['web','android'].includes(window.toz.platform);
const stages = ['待办','进行中','已完成'];
const stage = task => task.done ? 2 : task.started ? 1 : 0;
let board = false, current = [], api;
let newStage=0;
let expandedDates=null;
function savePreference(key,value){
  try{
    if(value===null)localStorage.removeItem(key);
    else localStorage.setItem(key,String(value));
    return true;
  }catch{
    api.toast('设置未能保存，请检查本机存储空间后重试。');
    return false;
  }
}
export function showList(){board=false;}
export function initializeTask(task){
  if(newStage===1)api.startTask(task);
  if(newStage===2)api.toggleDone(task);
}

function mountSidebarToggle() {
  const bar = $('.desktop-titlebar');
  const workspace = $('.app-window');
  const sidebar = $('.sidebar');
  const search = sidebar.querySelector('.search-launch');
  const mac = window.toz.platform === 'darwin';
  const phone = embedded ? matchMedia('(max-width: 699px)') : null;
  const narrowMac = mac ? matchMedia('(max-width: 879px)') : null;
  sidebar.id = 'workspace-sidebar';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sidebar-toggle';
  button.title = '显示/隐藏侧边栏';
  button.setAttribute('aria-controls',sidebar.id);
  button.setAttribute('aria-keyshortcuts',mac ? 'Meta+Shift+S' : 'Control+Shift+S');
  button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
    <rect x="2.5" y="3.5" width="19" height="17" rx="4"/><path d="M9 4v16"/>
  </svg>`;
  bar.querySelector('.application-menubar').after(button);
  function setHidden(hidden) {
    if (hidden && sidebar.contains(document.activeElement)) button.focus();
    workspace.classList.toggle('sidebar-hidden',hidden);
    sidebar.inert = hidden;
    sidebar.hidden = hidden;
    button.ariaExpanded = String(!hidden);
    button.ariaLabel = hidden ? '显示侧边栏' : '隐藏侧边栏';
    // Keep the same search input and its query accessible with Ctrl+K.
    if (hidden || phone?.matches) bar.append(search);
    else sidebar.querySelector('.app-brand').after(search);
  }
  const restore = () => setHidden(!phone?.matches && (narrowMac?.matches || localStorage.formaSidebar === 'hidden'));
  restore();
  phone?.addEventListener('change',restore);
  narrowMac?.addEventListener('change',restore);
  button.onclick = () => {
    if (phone?.matches) return $('#mobile-menu').click();
    const next=!sidebar.hidden;
    if(narrowMac?.matches||savePreference('formaSidebar',next?'hidden':'visible'))setHidden(next);
  };
  document.addEventListener('keydown',event => {
    if (event.defaultPrevented || event.isComposing || event.altKey || !event.shiftKey ||
        !(mac ? event.metaKey : event.ctrlKey) || event.key.toLowerCase() !== 's' || $('dialog[open]')) return;
    event.preventDefault();
    if (!event.repeat) button.click();
  });
}

function integrateTitlebar() {
  const bar = $('.desktop-titlebar');
  // Remove redundant groups from keyboard navigation as well as the title bar.
  bar.querySelectorAll('[data-menu]:not([data-menu="toz"])').forEach(button => button.remove());
  // The shared renderer still updates this control's visibility state.
  bar.querySelector('[data-action="toggle-widget"]').hidden = true;
  if (window.toz.platform === 'linux') return;
  const logo = bar.querySelector('[data-menu="toz"]');
  const mark = $('.app-brand > .forma-mark');
  mark.setAttribute('aria-hidden','true');
  // The shared menu uses the trigger's textContent for its heading.
  const name = document.createElement('span');
  name.hidden = true;
  name.textContent = logo.textContent;
  logo.replaceChildren(mark,name);
  logo.title = logo.ariaLabel = 'ToZ 菜单';
  logo.setAttribute('aria-keyshortcuts','F10');
  if (embedded) {
    // Use the touch-compatible menu with backup, trash and account settings.
    $('.toolbar-actions [data-action="app-menu"]').remove();
    logo.dataset.action='app-menu';
  }
  if (window.toz.platform === 'darwin') {
    // The macOS menu bar remains native. Keep the mark clear of the traffic lights.
    bar.prepend(mark);
  }
  bar.append($('.forma-global'));
  $('.app-window').prepend(bar);
  document.documentElement.classList.add('integrated-titlebar');
}

function mountSplitter(root,{kind,label,key,controls,observed,measure,unit=''}) {
  const property = '--'+kind+(unit ? '-width' : '-ratio');
  const handle = document.createElement('div');
  handle.className = 'pane-splitter '+kind+'-splitter';
  handle.tabIndex = 0;
  handle.role = 'separator';
  handle.ariaOrientation = 'vertical';
  handle.ariaLabel = label;
  handle.setAttribute('aria-controls',controls);
  root.append(handle);

  function restore() {
    const value = Number(localStorage[key]);
    if (Number.isFinite(value) && value>0 && (unit || value<1))
      root.style.setProperty(property,value+unit);
    else root.style.removeProperty(property);
  }
  restore();
  const observer = new ResizeObserver(()=>{
    if (!handle.offsetWidth) return;
    const bounds = measure();
    if (!bounds) return;
    const {left,min,max} = bounds;
    handle.ariaValueMin = String(Math.round(min));
    handle.ariaValueMax = String(Math.round(max));
    handle.ariaValueNow = String(Math.round(left));
    handle.ariaValueText = Math.round(left)+' 像素';
  });
  for(const node of [root,handle,observed]) observer.observe(node);

  function resize(left,{min,max,total}) {
    const width = Math.min(max,Math.max(min,left));
    const value = total ? width/total : width;
    root.style.setProperty(property,value+unit);
    return value;
  }
  let drag;
  handle.onpointerdown = event=>{
    if (event.button !== 0 || drag) return;
    const bounds = measure();
    if (!bounds) return;
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
    drag = {...bounds,x:event.clientX,id:event.pointerId};
  };
  handle.onpointermove = event=>{
    if (event.pointerId !== drag?.id) return;
    drag.value = resize(drag.left + event.clientX - drag.x,drag);
  };
  function finish(event) {
    if (event.pointerId !== drag?.id) return;
    if (event.type==='pointerup' && drag.value) savePreference(key,drag.value);
    drag = null;
    handle.classList.remove('dragging');
    restore();
  }
  handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = finish;
  handle.ondblclick = ()=>{
    savePreference(key,null);
    restore();
  };
  handle.onkeydown = event=>{
    if (!['ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = measure();
    if (!bounds) return;
    if(!savePreference(key,resize(bounds.left + (event.key==='ArrowLeft' ? -16 : 16),bounds)))restore();
  };
}

function mountNavigationSplitter(settings) {
  const root = $(settings?'.settings-layout':'.app-window');
  const menu = root.querySelector(settings?'.settings-tabs':'.sidebar');
  const kind = settings?'settings':'sidebar';
  if (!menu.id) menu.id = kind+'-menu';
  mountSplitter(root,{
    kind, label:settings?'调整设置菜单宽度':'调整侧边栏宽度',
    key:settings?'formaSettingsWidth':'formaSidebarWidth',
    controls:menu.id, observed:menu, unit:'px',
    measure(){
      const left = menu.getBoundingClientRect().width;
      const min = settings?170:178;
      const limit = settings?Math.min(320,innerWidth-490):Math.min(360,innerWidth-700);
      return {left,min,max:Math.max(min,limit)};
    }
  });
}

function mountWorkspaceSplitters() {
  mountNavigationSplitter(false);
  const root = $('.app-window'), detail = $('#task-detail');
  for (const [kind,label,selector,key] of [
    ['list','清单','.forma-list','formaListRatio'],
    ['calendar','日历','.calendar-scroll','formaCalendarRatio'],
    ['gantt','甘特图','.gantt-scroll','formaGanttRatio']
  ]) {
    mountSplitter(root,{
      kind, key, label:'调整'+label+'与任务详情宽度', observed:detail,
      controls:(kind==='list'?'task-list':kind+'-view')+' task-detail',
      measure(){
        const pane = root.querySelector(selector);
        if (!pane?.offsetWidth || !detail.offsetWidth) return null;
        const left = pane.getBoundingClientRect().width;
        const total = left + detail.getBoundingClientRect().width;
        const max = total-305;
        return {left,total,min:Math.min(320,max),max};
      }
    });
  }
}

export function mount(actions) {
  api = actions;
  // The web and Android bundles include these sheets before their touch layouts.
  if (!embedded) {
    for (const file of window.toz.surface==='main' ? ['forma.css','schedule.css'] : ['forma.css']) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = new URL(file,import.meta.url);
      document.head.append(link);
    }
  }
  appearance();
  if (window.toz.platform==='web') keyboardSettings();
  if (window.toz.surface === 'settings') return settings();
  $('#new-dialog').addEventListener('close',()=>{newStage=0;});
  $('#gantt-view').addEventListener('wheel',event=>{
    if(localStorage.formaWheel!=='zoom'||!event.deltaY||event.ctrlKey)return;
    event.preventDefault();
    const zoomIn=(event.deltaY<0)!==(localStorage.formaReverse==='yes');
    const button=$('#gantt-view [data-scale="'+(zoomIn?'week':'month')+'"]');
    if(button && button.ariaPressed!=='true')button.click();
  },{passive:false});
  $('.app-brand .brand-mark').outerHTML = '<span class="forma-mark" aria-hidden="true"></span>';
  $('.sidebar-bottom').insertAdjacentHTML('afterbegin',`
    ${embedded?'':'<button class="nav-item" data-action="toggle-widget">'+api.svg('layers')+'桌面浮窗</button>'}
    <button class="nav-item" data-action="settings">${api.svg('settings')}设置</button>`);
  $('.app-brand').insertAdjacentHTML('beforeend',`<button class="forma-global" data-action="search" title="${window.toz.platform==='win32'?'搜索任务':'搜索任务与笔记'}" aria-label="${window.toz.platform==='win32'?'搜索任务':'搜索任务与笔记'}">${api.svg('search')}</button>`);
  integrateTitlebar();
  mountSidebarToggle();
  $('.toolbar-add').before(...['search','moon'].map((icon,i)=>{
    const button=document.createElement('button');
    button.className='forma-tool';
    button.title=i?'切换主题':'搜索当前视图';
    button.ariaLabel=button.title;
    button.innerHTML=api.svg(embedded&&!i?'sliders':icon)+(i?api.svg('sun'):'');
    button.onclick=()=>{
      if(i) $('.appearance-switch [data-action="theme-'+(document.documentElement.dataset.theme==='dark'?'light':'dark')+'"]').click();
      else {
        const input=$('#task-search');
        input.parentElement.classList.toggle('show');
        if(input.parentElement.classList.contains('show')) input.focus();
        else {input.value='';input.dispatchEvent(new Event('input'));}
      }
    };
    return button;
  }));
  $('.day-heading').after($('.column-toolbar'));
  $('#list-label').insertAdjacentHTML('afterend','<small class="forma-count"></small>');
  $('.column-toolbar').insertAdjacentHTML('afterend','<div class="forma-tabs" role="group" aria-label="任务视图"><button>看板</button><button>列表</button></div>');
  $('.forma-tabs').onclick=e=>{
    if(!e.target.matches('button'))return;
    board=e.target===e.currentTarget.firstElementChild;
    api.render();
  };
  const list=$('#task-list');
  const panel=document.createElement('section');
  panel.className='forma-list';
  list.before(panel);
  mountWorkspaceSplitters();
  panel.append($('.list-controls'),list,$('.list-footer'));
  list.addEventListener('click',e=>{
    if(e.target.closest('.lane [data-action=new]')){
      newStage=Number(e.target.closest('.lane').dataset.stage);
      queueMicrotask(()=>{
        if($('#new-dialog').open)$('#new-dialog h2').textContent='添加到「'+stages[newStage]+'」';
        else newStage=0;
      });
    }
    if(e.target.closest('[data-action]')?.dataset.action!=='select')return;
    if(e.detail===1 && e.pointerType!=='touch' && localStorage.formaOpen==='double'){
      e.stopImmediatePropagation();
      return;
    }
    if(e.target.closest('.ticket'))showList();
  },true);
  list.addEventListener('change',e=>{
    if(e.target.matches('.ticket select'))move(e.target.closest('.ticket').dataset.id,+e.target.value);
  });
  let dragging;
  function dropTarget(e,lane){
    const source=list.querySelector('.ticket.dragging');
    const cards=[...lane.querySelectorAll('.ticket')].filter(card=>card!==source && card.dataset.top===source?.dataset.top);
    const before=cards.find(card=>{
      const rect=card.getBoundingClientRect();
      return e.clientY<rect.top+rect.height/2;
    });
    return {card:before||cards.at(-1),after:!before};
  }
  function clearDrop(){
    list.querySelectorAll('.drop-before,.drop-after').forEach(card=>card.classList.remove('drop-before','drop-after'));
  }
  function endDrag(){
    list.querySelector('.ticket.dragging')?.classList.remove('dragging');
    dragging=null;
    clearDrop();
  }
  list.ondragend=endDrag;
  list.ondragleave=e=>{if(!list.contains(e.relatedTarget))clearDrop();};
  list.ondragstart=e=>{
    const ticket=e.target.closest('.ticket');
    if(ticket){
      ticket.classList.add('dragging');
      dragging=ticket.dataset.id;
      e.dataTransfer.setData('application/x-toz-task',dragging);
    }
  };
  list.ondragover=e=>{
    const lane=e.target.closest('.lane');
    clearDrop();
    if(!lane||!dragging)return;
    e.preventDefault();
    if(lane.querySelector('.ticket.dragging')){
      const {card,after}=dropTarget(e,lane);
      card?.classList.add(after?'drop-after':'drop-before');
    }
  };
  list.ondrop=e=>{
    const lane=e.target.closest('.lane');
    if(!lane)return;
    e.preventDefault();
    clearDrop();
    const id=e.dataTransfer.getData('application/x-toz-task');
    const task=current.find(t=>t.id===id);
    if(!task||id!==dragging)return;
    const {card,after}=dropTarget(e,lane);
    endDrag();
    if(stage(task)!==+lane.dataset.stage)return move(id,+lane.dataset.stage);
    const target=current.find(t=>t.id===card?.dataset.id);
    if(!target)return;
    if(task.repeatId && task.repeatId===target.repeatId)return api.toast('同一周期的期次按日期排列');
    api.reorderCard(id,target.id,after);
  };
}

function move(id,target) {
  const task=current.find(t=>t.id===id);
  if(!task || stage(task)===target)return;
  if(target===0 && task.started) {
    api.toast('已记录首次开始，不能移回待办');
    api.render();
    return;
  }
  api.mutate(()=>{
    if(task.done || target===2)api.toggleDone(task);
    if(target===1 && !task.started)api.startTask(task);
  },'已移至'+stages[target]);
  if(stage(task)!==target)api.render();
}

// Reuse the original controls so keyboard navigation, drafts and task history
// still go through the same handlers as in the standard desktop detail panel.
export function renderDetail(task,short){
  if(!$('.forma-tabs') || task.cancelled)return;
  const root=$('#task-detail');
  const toolbar=root.querySelector('.detail-toolbar');
  const project=toolbar.firstElementChild;
  const tabs=root.querySelector('.detail-tabs');
  const content=root.querySelector('#detail-content');
  const facts=root.querySelector('.task-facts');
  const edit=document.createElement('button');
  edit.dataset.action='edit';
  edit.dataset.task=task.id;
  edit.className='forma-edit';
  edit.textContent='编辑';
  toolbar.lastElementChild.prepend(edit);
  project.replaceWith(tabs);
  tabs.firstElementChild.textContent='任务详情';
  if(content.getAttribute('aria-labelledby')!=='page-summary')return;

  const meta=document.createElement('div');
  meta.className='forma-meta';
  function field(label,value,action){
    const name=document.createElement('small');
    name.textContent=label;
    const entry=document.createElement('div');
    entry.append(value);
    const button=action && content.querySelector('[data-action="'+action+'"]');
    if(button)entry.append(button);
    meta.append(name,entry);
  }
  project.title=project.textContent;
  project.replaceChildren(project.querySelector('i'),task.project);
  field('所属清单',project);
  const plan=facts.lastElementChild.querySelector('b');
  if(task.planStart && task.planStart!==task.plan)plan.prepend(short(task.planStart)+' – ');
  field('计划时间',plan,'reschedule');
  const dates=content.querySelector('.date-fields');
  const toggle=document.createElement('button');
  toggle.className='forma-dates';
  toggle.ariaLabel='查看计划开始、最初计划和当前计划';
  toggle.title=toggle.ariaLabel;
  toggle.innerHTML='计划时间<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.25 8 9.75 11.5 6.25" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const updateDates=()=>{
    dates.hidden=expandedDates!==task.id;
    toggle.ariaExpanded=String(!dates.hidden);
  };
  toggle.onclick=()=>{
    expandedDates=dates.hidden?task.id:null;
    updateDates();
  };
  updateDates();
  meta.lastElementChild.previousElementSibling.replaceWith(toggle);
  meta.append(dates);
  const rule=content.querySelector('.repeat-detail');
  const repeat=document.createElement('span');
  repeat.className='forma-repeat';
  repeat.textContent=rule?.querySelector('b').textContent || (task.repeatId?'重复任务':'不重复');
  if(rule){
    const status=rule.querySelector('small');
    if(status.textContent)repeat.append(' ',status);
    const stop=rule.querySelector('[data-action="stop-repeat"]');
    if(stop)stop.className='button secondary';
  }
  field('重复安排',repeat,'stop-repeat');
  rule?.remove();
  const started=facts.firstElementChild.querySelector('b');
  if(task.done && !task.started){
    const row=document.createElement('div');
    row.className='field-row';
    row.append('首次开始',started);
    dates.prepend(row);
  }else field('首次开始',started,'start');
  facts.replaceWith(meta);

  const section=content.querySelector('.detail-section');
  const heading=section.querySelector('.section-heading');
  const subs=section.querySelectorAll('.subtask');
  if(subs.length){
    const progress=document.createElement('progress');
    progress.max=subs.length;
    progress.value=section.querySelectorAll('.subtask.is-done').length;
    progress.ariaLabel='子任务进度';
    heading.append(progress);
  }else if(task.done)section.remove();
  else heading.querySelector('small').remove();
  const input=section.querySelector('#subtask-form input');
  if(input){
    section.querySelector('.subtask-add-hint').remove();
    const add=document.createElement('button');
    add.className='forma-plus';
    add.ariaLabel='添加子任务';
    add.innerHTML=api.svg('plus');
    add.onclick=()=>input.focus();
    heading.append(add);
  }
  const note=edit.cloneNode();
  note.className='forma-note';
  note.ariaLabel=task.note?'编辑任务说明':'添加任务说明';
  note.textContent=task.note||'添加任务说明';
  note.onclick=()=>queueMicrotask(()=>$('#new-form textarea').focus());
  const caption=content.querySelector('.detail-note');
  if(caption){
    caption.className='forma-caption';
    caption.textContent='任务说明';
  }else note.classList.add('empty');
  const actions=content.querySelector('.detail-actions');
  if(!task.done){
    actions.replaceChildren();
    const finish=edit.cloneNode();
    finish.className='button secondary';
    finish.dataset.action='complete';
    finish.innerHTML=api.svg('check')+'标记完成';
    actions.append(finish);
  }
  if(caption)content.append(caption);
  content.append(note,actions);
}

export function renderBoard(view,tasks,raw,query) {
  if(!$('.forma-tabs'))return;
  current=tasks;
  if(view==='today' && tasks.some(t=>!t.done) && !tasks.some(t=>t.top&&!t.done)){
    $('#task-list .group-label')?.classList.add('plain-todo');
  }
  const projects=$('#project-nav .eyebrow');
  if(projects)projects.textContent='我的清单';
  const count=$('.forma-count');
  count.removeAttribute('title');
  if(raw.length && view==='done'){
    count.textContent='共 '+raw.length+' 项';
  }else if(raw.length){
    const done=raw.filter(task=>task.done).length;
    const percent=Math.round(done/raw.length*100);
    count.innerHTML=`<span>${done} / ${raw.length} 已完成</span><progress max="100" value="${percent}" aria-label="任务完成进度"></progress><b>${percent}%</b>`;
    if(raw.length>tasks.length)count.title='含已收起的 '+(raw.length-tasks.length)+' 期';
  }else{
    count.innerHTML=query?'没有匹配的任务<button class="text-button" data-action="clear-search">清除搜索</button>':'暂无任务';
  }
  const available=!['calendar','gantt','done'].includes(view);
  const active=available && board;
  $('.forma-tabs').hidden=!available;
  $('.forma-tabs').firstElementChild.ariaPressed=String(active);
  $('.forma-tabs').lastElementChild.ariaPressed=String(!active);
  $('.app-window').classList.toggle('is-board',active);
  const list=$('#task-list');
  const rows=new Map([...list.querySelectorAll('.task-row')].map(row=>[row.dataset.task,row]));
  for(const task of tasks){
    const row=rows.get(task.id);
    if(!row || !task.plan)continue;
    let time=row.querySelector('.task-meta time');
    if(!time){
      time=document.createElement('time');
      time.dateTime=task.plan;
      time.title='计划完成：'+task.plan;
      time.textContent=Number(task.plan.slice(5,7))+'/'+Number(task.plan.slice(8));
    }
    row.querySelector('.row-more').before(time);
  }
  if(!active)return;
  list.innerHTML=stages.map((label,i)=>`<section class="lane" data-stage="${i}"><h3>${label} <small>${tasks.filter(t=>stage(t)===i).length}</small><button data-action="new" aria-label="添加到${label}" title="添加到${label}">${api.svg('plus')}</button></h3></section>`).join('');
  for(const task of tasks){
    const row=rows.get(task.id);
    if(!row)continue;
    const index=stage(task);
    const card=document.createElement('article');
    card.className='ticket';
    card.dataset.id=task.id;
    card.dataset.top=String(!!task.top);
    card.draggable=true;
    row.removeAttribute('data-reorder-kind');
    row.removeAttribute('title');
    const select=document.createElement('select');
    select.ariaLabel=task.title+'状态';
    stages.forEach((label,i)=>{
      const option=new Option(label,String(i),false,i===index);
      option.disabled=i===0 && !!task.started;
      select.add(option);
    });
    const footer=document.createElement('div');
    footer.className='ticket-footer';
    footer.append(select);
    const date=row.querySelector(':scope > time');
    if(date)footer.append(date);
    card.append(row);
    const subs=task.subtasks.filter(s=>!s.deletedAt);
    if(subs.length){
      const progress=document.createElement('progress');
      progress.max=subs.length;
      progress.value=subs.filter(s=>s.done).length;
      progress.ariaLabel='子任务完成进度';
      card.append(progress);
    }
    card.append(footer);
    list.children[index].append(card);
  }
}

function appearance(){
  const root=document.documentElement;
  const colors=['#232225','#715370','#3c6559','#904a35'];
  const system=matchMedia('(prefers-color-scheme: dark)');
  const main=window.toz.surface==='main';
  let followingSystem=false;
  function apply(){
    root.classList.toggle('compact',localStorage.formaDensity==='compact');
    root.classList.toggle('still',localStorage.formaMotion==='off');
    const color=colors[Number(localStorage.formaAccent)]||colors[0];
    root.style.setProperty('--accent-ink',color);
    document.querySelectorAll('.forma-colors button').forEach((b,i)=>b.ariaPressed=String(colors[i]===color));
    const follow=localStorage.formaSystem==='yes';
    const button=$('#forma-system');
    if(button)button.ariaPressed=String(follow);
    if(main && follow){
      const mode=system.matches?'dark':'light';
      if(root.dataset.theme!==mode) {
        followingSystem=true;
        try{$('.appearance-switch [data-action="theme-'+mode+'"]').click();}
        finally{followingSystem=false;}
      }
      if(embedded)document.querySelectorAll('.appearance-switch button').forEach(b=>b.ariaPressed='false');
    }
  }
  if(!main || embedded){
    const choice=$('.appearance-switch');
    const row=choice.closest('.setting-row');
    const card=row.parentElement;
    const heading=$('#settings-appearance h3');
    heading.textContent='外观';
    row.className='setting-card forma-themes';
    card.before(row);
    row.firstElementChild.innerHTML='<b>主题模式</b>';
    $('.opacity-setting p').remove();
    choice.insertAdjacentHTML('afterend','<button id="forma-system">跟随系统</button>');
    card.insertAdjacentHTML('afterbegin',`
      <div class="setting-row"><div><b>强调色</b><small>用于主要操作和选中状态</small></div><div class="forma-colors"></div></div>
      <label class="setting-row"><div><b>界面密度</b><small>调整列表和设置行的间距</small></div><select id="forma-density"><option value="normal">舒适</option><option value="compact">紧凑</option></select></label>
      <div class="setting-row"><div><b>减少动态效果</b><small>简化界面切换和控件动画</small></div><label class="native-switch"><input type="checkbox" id="forma-motion" aria-label="减少动态效果"><span></span></label></div>`);
    colors.forEach((color,i)=>{
      const button=document.createElement('button');
      button.style.background=color;
      button.ariaLabel=['墨黑','紫色','绿色','陶土'][i];
      button.onclick=()=>{if(savePreference('formaAccent',i))apply();};
      $('.forma-colors').append(button);
    });
    const density=$('#forma-density'),motion=$('#forma-motion');
    density.value=localStorage.formaDensity||'normal';
    motion.checked=localStorage.formaMotion==='off';
    density.onchange=()=>{
      if(savePreference('formaDensity',density.value))apply();
      else density.value=localStorage.formaDensity||'normal';
    };
    motion.onchange=()=>{
      if(savePreference('formaMotion',motion.checked?'off':'on'))apply();
      else motion.checked=localStorage.formaMotion==='off';
    };
    $('#forma-system').onclick=()=>{if(savePreference('formaSystem','yes'))apply();};
  }
  $('.appearance-switch').addEventListener('click',e=>{
    if(followingSystem || main&&!embedded&&!e.isTrusted)return;
    if(localStorage.formaSystem==='yes'&&!savePreference('formaSystem','no')){
      e.stopPropagation();
      return;
    }
    apply();
  });
  $('.toolbar-add').parentElement.addEventListener('click',e=>{
    if(!embedded&&e.target.closest('.forma-tool + .forma-tool')&&!savePreference('formaSystem','no'))e.stopPropagation();
  },true);
  window.addEventListener('storage',apply);
  system.addEventListener('change',apply);
  queueMicrotask(apply);
}

function settings(){
  mountNavigationSplitter(true);
  for(const intro of document.querySelectorAll('.settings-panel > h3 + .settings-intro:not(#native-version)'))intro.remove();
  mountFontSettings(api.toast);
  const trash = $('#settings-data [data-action="trash"]').closest('.setting-row');
  $('#settings-data .setting-card').prepend(trash);
  if(window.toz.platform==='win32'){
    const backup=$('#settings-data [data-action="export"]').previousElementSibling;
    backup.querySelector('b').textContent='导出完整备份';
    backup.querySelector('small').textContent='包含任务、足迹、回收站及独立记事本的笔记、图片、文件夹和标签。';
  }
  $('#settings-about h3').remove();
  $('#settings-about .settings-footnote').remove();
  $('#cloud-login-form [name=email]').removeAttribute('placeholder');
  $('#cloud-signed-in .settings-footnote:not(#cloud-identities)').textContent='已绑定的邮箱均可登录此账号。';
  const tabs=$('.settings-tabs');
  tabs.prepend($('#tab-startup'));
  $('#tab-startup').lastChild.textContent='通用';
  $('#tab-appearance').lastChild.textContent='外观';
  $('#tab-data').lastChild.textContent='高级选项';
  $('#tab-account').remove();
  const account=$('#settings-account');
  account.classList.remove('settings-panel');
  account.removeAttribute('role');
  account.removeAttribute('aria-labelledby');
  account.hidden=false;
  $('#settings-startup').append(account);
  keyboardSettings();
  const mod=window.toz.platform==='darwin'?'⌘':'Ctrl';
  tabs.insertAdjacentHTML('afterbegin','<h2>设置</h2><input type="search" placeholder="搜索设置　'+mod+' K" aria-label="搜索设置">');
  const search=tabs.querySelector('input');
  search.oninput=()=>{
    search.focus();
    const q=search.value.trim();
    const match=[...tabs.querySelectorAll('button:not([hidden])')].find(b=>b.textContent.includes(q)||$('#'+b.getAttribute('aria-controls')).textContent.includes(q));
    if(match && q){
      match.click();
      const panel=$('#'+match.getAttribute('aria-controls'));
      const hit=[...panel.querySelectorAll('h3,.setting-row,button')].find(el=>el.textContent.includes(q));
      hit?.scrollIntoView({block:'nearest'});
    }
    search.setCustomValidity(match?'':'没有找到匹配设置');
    if(!match)search.reportValidity();
  };
  document.addEventListener('keydown',e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();search.focus();}
  });
}

function keyboardSettings(){
  $('#tab-data').insertAdjacentHTML('beforebegin','<button id="tab-keyboard" role="tab" data-settings-tab="keyboard" aria-controls="settings-keyboard" tabindex="-1"><span data-icon="layers"></span>键盘与鼠标</button>');
  const mod=window.toz.platform==='darwin'?'⌘':'Ctrl';
  $('#settings-data').insertAdjacentHTML('beforebegin',`<section id="settings-keyboard" class="settings-panel" role="tabpanel" aria-labelledby="tab-keyboard" hidden>
    <h3>键盘与鼠标</h3><div class="setting-card">
    <label class="setting-row"><b>打开任务</b><select id="forma-open"><option value="single">单击</option><option value="double">双击</option></select></label>
    <div class="setting-row">${window.toz.platform==='win32'?'搜索任务':'搜索任务与笔记'}<kbd>${mod} + K</kbd></div>
    <div class="setting-row">显示/隐藏侧边栏<kbd>${mod} + Shift + S</kbd></div>
    <div class="setting-row">添加待办<kbd>N</kbd></div>
    <div class="setting-row">设置<kbd>${mod} + ,</kbd></div>
    ${window.toz.platform==='darwin'?'':'<div class="setting-row">ToZ 菜单<kbd>F10</kbd></div>'}
    ${embedded?'':'<div class="setting-row">唤回浮窗并恢复交互<kbd>'+(window.toz.platform==='darwin'?'⌥ + ⌘':'Ctrl + Alt')+' + T</kbd></div>'}
    <div class="setting-row">调整列表顺序<kbd>Alt + ↑ / ↓</kbd></div></div></section>`);
  const open=$('#forma-open');
  if(window.toz.platform==='win32'){
    $('#settings-keyboard').insertAdjacentHTML('beforeend',`<h4 class="settings-section-label">记事本</h4><div class="setting-card">
      <div class="setting-row">新建笔记<kbd>Ctrl + N</kbd></div>
      <div class="setting-row">查找正文<kbd>Ctrl + F</kbd></div>
      <div class="setting-row">搜索当前空间<kbd>Ctrl + Shift + F</kbd></div>
      <div class="setting-row">专注编辑<kbd>F11</kbd></div></div>`);
  }
  open.value=localStorage.formaOpen||'single';
  open.onchange=()=>{if(!savePreference('formaOpen',open.value))open.value=localStorage.formaOpen||'single';};
  open.closest('.setting-card').insertAdjacentHTML('afterbegin',`
    <label class="setting-row"><b>甘特图滚轮</b><select id="forma-wheel"><option value="scroll">上下滚动</option><option value="zoom">切换周 / 月</option></select></label>
    <div class="setting-row"><div><b>反向缩放</b><small>向上滚动切换到月视图</small></div><label class="native-switch"><input id="forma-reverse" type="checkbox" aria-label="反向缩放"><span></span></label></div>`);
  const wheel=$('#forma-wheel'),reverse=$('#forma-reverse');
  wheel.value=localStorage.formaWheel||'scroll';
  reverse.checked=localStorage.formaReverse==='yes';
  wheel.onchange=()=>{if(!savePreference('formaWheel',wheel.value))wheel.value=localStorage.formaWheel||'scroll';};
  reverse.onchange=()=>{if(!savePreference('formaReverse',reverse.checked?'yes':'no'))reverse.checked=localStorage.formaReverse==='yes';};
}
