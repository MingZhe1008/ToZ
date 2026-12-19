// Main window owns navigation and the only authorized IPC endpoint.
export function mountNotebook({svg, toast, getEpoch, toggleTheme}) {
  const root=document.querySelector('.app-window');
  const button=document.createElement('button');
  button.className='nav-item';
  button.id='notebook-nav';
  button.innerHTML=svg('book')+'记事本';
  let frame;
  const visible=()=>root.classList.contains('notebook-open');
  const editor=()=>frame?.contentWindow;
  function refresh(){
    const all=document.querySelector('[data-view="all"]');
    if(all.nextElementSibling!==button)all.after(button);
    if(visible())for(const item of root.querySelectorAll('[data-view].active')){
      item.classList.remove('active');
      item.removeAttribute('aria-current');
    }
  }
  function leave(){
    if(!visible())return;
    editor()?.exitBookFocus?.();
    root.classList.remove('notebook-open','book-focus');
    button.classList.remove('active');
    button.removeAttribute('aria-current');
    frame.hidden=true;
    refresh();
  }
  function enter(discard=false){
    if(!frame || discard){
      const epoch=getEpoch();
      const send=request=>window.toz.notebook({...request,epoch});
      const state=send({action:'read',discard});
      if(!state.ok){toast(state.error);return;}
      dispose();
      frame=document.createElement('iframe');
      frame.id='notebook-frame';
      frame.title='记事本';
      window.notebookHost={
        state,send,toggleTheme,cloud:window.toz.cloudStatus(),discard:()=>enter(true),
        search:()=>document.querySelector('#global-search').focus(),
        sidebar:()=>document.querySelector('.sidebar-toggle').click(),
        focus:on=>root.classList.toggle('book-focus',on),
        settings:()=>document.querySelector('.sidebar [data-action="settings"]').click(),
        menu:()=>document.querySelector('[data-menu="toz"]').click()
      };
      frame.src=new URL('./index.html',import.meta.url);
      root.append(frame);
    }
    root.classList.add('notebook-open');
    button.classList.add('active');
    button.setAttribute('aria-current','page');
    frame.hidden=false;
    refresh();
    frame.focus();
  }
  function dispose(){
    leave();
    editor()?.closeNotebook?.();
    frame?.remove();
    frame=null;
    delete window.notebookHost;
  }
  button.onclick=()=>enter();
  window.toz.onCloud(state=>{
    if(!window.notebookHost)return;
    window.notebookHost.cloud=state;
    editor()?.refreshBookStatus?.();
  });
  window.toz.onBookState(epoch=>{
    if(epoch!==getEpoch()||!frame)return;
    const state=window.notebookHost.send({action:'read'});
    if(!state.ok){toast(state.error);return;}
    if(editor()?.reloadBook)editor().reloadBook(state);
    else window.notebookHost.state=state;
  });
  window.toz.onBookLock(locked=>{
    button.disabled=locked;
    editor()?.lockBook?.(locked);
  });
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-view]'))leave();
  },true);
  document.querySelector('#global-search').addEventListener('input',leave,true);
  document.addEventListener('keydown',e=>{
    if(!visible()||e.isComposing||document.querySelector('dialog[open]'))return;
    if(e.key==='F11'||(e.ctrlKey&&['n','f'].includes(e.key.toLowerCase()))){
      e.preventDefault();e.stopImmediatePropagation();
      editor()?.bookAction?.(e.key==='F11'?'focus':e.key.toLowerCase()==='n'?'new':e.shiftKey?'global':'find');
    }
  },true);
  const html=document.documentElement;
  new MutationObserver(()=>editor()?.applyBookAppearance?.()).observe(html,{attributes:true,attributeFilter:['class','style','data-theme','data-text-size']});
  refresh();
  return {refresh,leave,dispose,enter};
}
