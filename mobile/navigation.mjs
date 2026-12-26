import {closeDatePickers} from '../prototype/date-picker.mjs';

const $=selector=>document.querySelector(selector);

export function mountNavigation(svg) {
  const root=document.documentElement;
  const phone=matchMedia('(max-width: 699px)');
  const singlePane=matchMedia('(max-width: 979px)');
  const bar=$('.desktop-titlebar'),sidebar=$('.sidebar'),detail=$('#task-detail');
  bar.classList.add('mobile-header');
  bar.insertAdjacentHTML('afterbegin',`
    <button id="mobile-menu" aria-label="打开导航" aria-expanded="false" aria-controls="workspace-sidebar">${$('.sidebar-toggle').innerHTML}</button>
    <button class="mobile-detail-back">${svg('arrow')}返回</button>`);
  bar.insertAdjacentHTML('beforeend',`<button id="mobile-settings" aria-label="设置" data-action="settings">${svg('settings')}</button>`);
  document.body.insertAdjacentHTML('beforeend',`
    <button class="mobile-scrim" tabindex="-1" aria-label="关闭导航"></button>
    <nav class="mobile-tabs" aria-label="主要导航">
      <button data-mobile-view="today">${svg('sun')}今天</button>
      <button data-mobile-view="calendar">${svg('calendar')}日历</button>
      <button data-mobile-view="all">${svg('layers')}全部</button>
      <button data-mobile-view="new" aria-label="添加待办">${svg('plus')}待办</button>
    </nav>`);
  const tabs=$('.mobile-tabs'),menu=$('#mobile-menu'),back=$('.mobile-detail-back');
  const isOpen=()=>root.classList.contains('mobile-drawer');
  function setDrawer(open) {
    if(isOpen()&&!open&&sidebar.contains(document.activeElement))menu.focus({preventScroll:true});
    root.classList.toggle('mobile-drawer',open);
    menu.setAttribute('aria-expanded',String(open));
    menu.setAttribute('aria-label',open?'关闭导航':'打开导航');
    sidebar.inert=phone.matches?!open:sidebar.hidden;
    for(const node of [tabs,$('.task-column'),$('#calendar-view'),$('#gantt-view'),detail])node.inert=open;
    if(open)sidebar.querySelector('.active')?.focus({preventScroll:true});
  }
  setDrawer(false);
  menu.onclick=()=>setDrawer(!isOpen());
  $('.mobile-scrim').onclick=()=>setDrawer(false);
  phone.addEventListener('change',()=>setDrawer(false));
  document.addEventListener('toz:account-open',()=>setDrawer(false));

  // A task may be reached from the board, a list, an agenda, or a timeline.
  // Remember the actual scroll container, even if the renderer replaces it.
  let origin;
  singlePane.addEventListener('change',()=>{
    if(singlePane.matches && (detail.contains(document.activeElement)||detail.querySelector('.note-editor')) && !detail.hidden){
      root.classList.add('mobile-detail');
    }
  });
  function closeTask(restore=true) {
    root.classList.remove('mobile-detail');
    if(restore && origin && singlePane.matches){
      if(origin.board && !$('.app-window').classList.contains('is-board'))$('.forma-tabs button').click();
      const pane=$(origin.selector);
      if(pane){
        pane.scrollTo(origin.left,origin.top);
        if(origin.board)pane.querySelectorAll('.lane').forEach((lane,i)=>lane.scrollTop=origin.lanes[i]);
        const item=[...pane.querySelectorAll('[data-task]')].find(el=>el.dataset.task===origin.task&&el.matches('button.task-title,.calendar-task-title,.gantt-task-name'));
        item?.focus({preventScroll:true});
      }
    }
    origin=null;
  }
  back.onclick=()=>closeTask();
  function rememberTask(event){
    const action=event.target.closest('[data-action],[data-gantt]');
    if(!action?.matches('[data-action=select],[data-action=calendar-select],[data-gantt=select],[data-action=open-notes]'))return;
    const selector=action.closest('#calendar-view')?'.calendar-scroll':action.closest('#gantt-view')?'.gantt-scroll':'#task-list';
    const pane=$(selector);
    const lanes=[...pane.querySelectorAll('.lane')].map(lane=>lane.scrollTop);
    origin={selector,task:action.dataset.task,top:pane.scrollTop,left:pane.scrollLeft,board:!!action.closest('.ticket'),lanes};
    root.classList.add('mobile-detail');
    if(singlePane.matches)queueMicrotask(()=>{
      if(!detail.contains(document.activeElement))back.focus({preventScroll:true});
    });
  }
  // Run after the list's double-click guard, before the agenda consumes its click.
  for(const host of [$('#task-list'),$('#calendar-view'),$('#gantt-view')])host.addEventListener('click',rememberTask,true);
  const sync=()=>{
    const active=$('.sidebar [data-view].active')?.dataset.view;
    tabs.querySelectorAll('button').forEach(button=>{
      if(button.dataset.mobileView===active)button.setAttribute('aria-current','page');
      else button.removeAttribute('aria-current');
    });
    if(detail.hidden || $('.app-window').classList.contains('is-board'))closeTask(false);
  };
  const observer=new MutationObserver(sync);
  observer.observe(sidebar,{attributes:true,subtree:true,attributeFilter:['class']});
  observer.observe(detail,{attributes:true,attributeFilter:['hidden']});
  observer.observe($('.app-window'),{attributes:true,attributeFilter:['class']});
  sync();
  tabs.onclick=event=>{
    const view=event.target.closest('button')?.dataset.mobileView;
    if(!view)return;
    if(view==='new')($('#calendar-view:not([hidden]) .calendar-new')||$('.toolbar-add')).click();
    else $(`[data-view="${view}"]`).click();
  };
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-view]'))closeTask(false);
    if(event.target.closest('[data-view],[data-action=settings],[data-action=search],.application-menubar'))setDrawer(false);
  });
  $('#global-search').addEventListener('focus',()=>{setDrawer(false);closeTask(false);});
  window.toz.onProfile(()=>{setDrawer(false);closeTask(false);});

  window.tozMobileBack=()=>{
    if($('dialog[open] .picker-panel:not([hidden])')){closeDatePickers(true);return true;}
    const dialog=document.activeElement?.closest('dialog[open]')||[...document.querySelectorAll('dialog[open]')].at(-1);
    if(dialog){
      if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
      return true;
    }
    if($('.context-menu:not([hidden]),#account-menu:not([hidden])')){
      document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
      return true;
    }
    if(!document.dispatchEvent(new Event('toz:before-back',{cancelable:true})))return true;
    if(isOpen()){setDrawer(false);return true;}
    if(singlePane.matches&&root.classList.contains('mobile-detail')){closeTask();return true;}
    return false;
  };
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented||event.isComposing||$('dialog[open]')||$('#account-menu:not([hidden]),.context-menu:not([hidden])'))return;
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k' && singlePane.matches &&
       root.classList.contains('mobile-detail') && !detail.querySelector('.note-editor')){
      // Reveal the global field before the shared shortcut tries to focus it.
      closeTask(false);
      return;
    }
    if(event.key!=='Escape'||event.target.matches('input,textarea,select'))return;
    if(isOpen()||singlePane.matches&&root.classList.contains('mobile-detail')){
      event.preventDefault();event.stopPropagation();window.tozMobileBack();
    }
  },true);
  return {closeTask};
}
