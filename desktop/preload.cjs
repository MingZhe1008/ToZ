const { contextBridge, ipcRenderer } = require('electron');
function applyText(settings){
  if(!settings)return;
  const root=document.documentElement;
  root.dataset.textSize=settings.textSize;
  root.classList.toggle('custom-font',!!settings.fontFamily);
  if(settings.fontFamily)root.style.setProperty('--chosen-font',JSON.stringify(settings.fontFamily));
  else root.style.removeProperty('--chosen-font');
}
ipcRenderer.on('toz:state',(_,snapshot)=>applyText(snapshot.settings));
window.addEventListener('DOMContentLoaded', () => {
  if (!document.documentElement.classList.contains('desktop')) return;
  if (!document.documentElement.matches('.desktop-main,.desktop-settings')) {
    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '../desktop/forma-base.css';
    document.head.append(style);
  }
  // Replace the shared prototype's legacy artwork only on desktop surfaces.
  for(const image of document.querySelectorAll('img[src="./icon.svg"]')) image.src='../build/icon.png';
  const favicon=document.querySelector('link[rel="icon"]');
  if(favicon)favicon.href='../build/icon.png';
  for(const badge of document.querySelectorAll('.entry-wordmark,.brand-mark,.dock-brand')){
    badge.replaceChildren();
    badge.classList.add('desktop-badge');
  }
  // These fields already have visible labels in both desktop form layouts.
  for(const field of document.querySelectorAll(
    '#new-form [name="title"], #new-form [name="note"], #project-form input[placeholder], #reschedule-form textarea[placeholder], #nickname-form input[placeholder]'
  )) field.removeAttribute('placeholder');
  const hints = document.createElement('script');
  hints.type = 'module';
  hints.src = '../desktop/forma-hints.mjs';
  document.head.append(hints);
});
contextBridge.exposeInMainWorld('toz', {
  platform: process.platform,
  surface: process.argv.includes('--toz-entry') ? 'entry' : process.argv.includes('--toz-settings') ? 'settings' : process.argv.includes('--toz-quick-add') ? 'quick-add' : process.argv.includes('--toz-widget') ? 'widget' : 'main',
  smoke: process.argv.includes('--toz-smoke'),
  read: () => {
    const result=ipcRenderer.sendSync('toz:read');
    applyText(result.snapshot?.settings);
    return result;
  },
  noteEditor: active => ipcRenderer.sendSync('toz:note-editor',active),
  note: command => ipcRenderer.sendSync('toz:note',command),
  notebook: command => ipcRenderer.sendSync('toz:notebook',command),
  onBookState: callback => { ipcRenderer.on('toz:book-state',(_,epoch)=>callback(epoch)); },
  onBookLock: callback => { ipcRenderer.on('toz:book-lock',(_,locked)=>callback(locked)); },
  commit: (snapshot, version) => ipcRenderer.sendSync('toz:commit', {snapshot,version}),
  purge: (request, version) => ipcRenderer.sendSync('toz:purge', {request,version}),
  settings: () => ipcRenderer.invoke('toz:settings'),
  cloud: (action,argument) => ipcRenderer.invoke('toz:cloud',action,argument),
  cloudStatus: () => ipcRenderer.sendSync('toz:cloud-status'),
  onCloud: callback => { ipcRenderer.on('toz:cloud-state',(_,state)=>callback(state)); },
  enter: action => ipcRenderer.invoke('toz:entry',action),
  onProfile: callback => { ipcRenderer.on('toz:profile',()=>callback()); },
  configure: patch => ipcRenderer.invoke('toz:configure', patch),
  command: (name, argument) => ipcRenderer.invoke('toz:command', name, argument),
  onState: callback => { ipcRenderer.on('toz:state',(_,data)=>callback(data)); },
  onCommand: callback => { ipcRenderer.on('toz:ui-command',(_,data)=>callback(data)); }
});
