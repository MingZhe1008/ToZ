const {ipcRenderer}=require('electron');
ipcRenderer.once('menu',(_, {items,dark,solid,fontFamily,textSize})=>{
  const root=document.documentElement;
  root.dataset.textSize=textSize;
  if(fontFamily){
    root.classList.add('custom-font');
    root.style.setProperty('--chosen-font',JSON.stringify(fontFamily));
  }
  root.dataset.theme=dark?'dark':'light';
  root.classList.toggle('reduce-transparency',!!solid);
  const menu=document.querySelector('.context-menu');
  items.forEach(({type,label,checked,enabled},index)=>{
    if(type==='separator'){
      const line=document.createElement('div');
      line.className='context-menu-separator';
      line.role='separator';
      menu.append(line);
      return;
    }
    const button=document.createElement('button');
    button.textContent=label;
    button.disabled=enabled===false;
    button.role=type==='checkbox'?'menuitemcheckbox':'menuitem';
    if(type==='checkbox')button.setAttribute('aria-checked',String(checked));
    button.onclick=()=>ipcRenderer.send('choose',index);
    menu.append(button);
  });
  const buttons=[...menu.querySelectorAll('button:enabled')];
  buttons[0].focus();
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape')return ipcRenderer.send('choose',-1);
    if(event.key==='Enter'){
      event.preventDefault();
      document.activeElement.click();
      return;
    }
    const count=buttons.length;
    const i=buttons.indexOf(document.activeElement);
    const next={Home:0,End:count-1,ArrowUp:(i+count-1)%count,ArrowDown:(i+1)%count};
    if(Object.hasOwn(next,event.key)){
      event.preventDefault();
      buttons[next[event.key]].focus();
    }
  });
});
