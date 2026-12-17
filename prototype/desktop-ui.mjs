const tabs=['appearance','startup','data','account','about'];
const formaSettings=window.tozForma && window.toz.surface==='settings';
const availableTabs=()=>formaSettings?['startup','appearance','keyboard','data','about']:tabs.filter(name=>!document.querySelector(`[data-settings-tab="${name}"]`)?.hidden);
export function selectSettingsTab(tab='appearance',{focus=false}={}){
  const available=availableTabs();
  const general=formaSettings && (tab==='account'||tab==='startup');
  const selected=general?'startup':available.includes(tab)?tab:'appearance';
  document.querySelectorAll('[data-settings-tab]').forEach(button=>{
    const active=button.dataset.settingsTab===selected;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
    if(active&&focus)button.focus();
  });
  document.querySelectorAll('.settings-panel').forEach(panel=>panel.hidden=panel.id!==`settings-${selected}`);
  const body=document.querySelector('#settings-dialog .dialog-body');if(body)body.scrollTop=0;
  if(general && tab==='account')document.querySelector('#settings-account').scrollIntoView();
  document.dispatchEvent(new CustomEvent('toz:settings-tab',{detail:general?'account':selected}));
}
export function mountDesktopSettings(toast,{setReading}={}){
  const dialog=document.querySelector('#settings-dialog');
  dialog.querySelector('.settings-tabs').addEventListener('click',event=>{const button=event.target.closest('[data-settings-tab]');if(button)selectSettingsTab(button.dataset.settingsTab);});
  dialog.querySelector('.settings-tabs').addEventListener('keydown',event=>{
    const button=event.target.closest('[data-settings-tab]');if(!button||!['ArrowDown','ArrowUp','ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();const available=availableTabs(),index=available.indexOf(button.dataset.settingsTab),delta=['ArrowUp','ArrowLeft'].includes(event.key)?-1:1;
    selectSettingsTab(available[event.key==='Home'?0:event.key==='End'?available.length-1:(index+delta+available.length)%available.length],{focus:true});
  });
  dialog.addEventListener('change',async event=>{
    const input=event.target.closest('[data-reading]');if(!input)return;input.disabled=true;
    try{await setReading(input.dataset.reading,input.checked);toast('阅读设置已保存');}catch(error){input.checked=!input.checked;toast(error.message);}finally{input.disabled=false;}
  });
  selectSettingsTab();
  if(!window.toz)return;
  if(['android','web'].includes(window.toz.platform))return;
  const mac=window.toz.platform==='darwin';
  if(mac){
    document.querySelector('.client-stage').setAttribute('aria-label','ToZ 工作台');
    document.querySelector('.search-launch kbd').textContent='⌘ K';
  }
  document.querySelector('#project-dialog .project-color-field > span').remove();
  const trash=document.querySelector('#trash-dialog');
  trash.querySelector('.dialog-eyebrow').replaceWith(trash.querySelector('h2'));
  trash.querySelector('.dialog-top [data-close]').ariaLabel='关闭回收站';
  trash.querySelector('.dialog-title-row').prepend(trash.querySelector('#trash-summary'));
  trash.querySelector('.trash-search').firstChild.remove();
  trash.querySelector('.dialog-footer [data-close]').remove();
  const guide=document.querySelector('#guide-dialog');
  guide.querySelector('h2').textContent='使用说明';
  guide.querySelector('.dialog-eyebrow').replaceWith(guide.querySelector('h2'));
  guide.querySelector('.guide-intro').remove();
  guide.querySelector('.dialog-actions').remove();
  guide.querySelectorAll('.guide-item > span').forEach(number=>number.remove());
  const items=guide.querySelectorAll('.guide-item');
  items[0].querySelector('b').textContent='开始任务';
  items[1].querySelector('b').textContent='调整计划';
  items[1].querySelector('p').textContent='在「足迹」查看每次延期的日期和原因。';
  items[2].querySelector('b').textContent='桌面浮窗';
  items[2].querySelector('p').textContent='拖动标题栏移动浮窗，双击标题栏折叠或展开。';
  guide.querySelector('.prototype-note p').textContent=mac?'按 ⌥ ⌘ T 唤回浮窗并恢复鼠标交互。':'按 Ctrl+Alt+T 唤回浮窗并恢复鼠标交互。';
  const section=dialog.querySelector('#native-settings');
  section.innerHTML=[
    ['autoLaunch','登录后自动启动',mac?'仅为当前 Mac 用户设置，可在系统设置的「登录项」中管理':'仅为当前 Windows 账户设置'],
    ['startMinimized',mac?'登录时仅显示菜单栏和浮窗':'自启动时收至托盘','保留浮窗，不弹出主界面'],
    ['closeToTray',mac?'关闭主窗口时保持运行':'关闭主窗口时收至托盘',mac?'从程序坞或菜单栏重新打开，按 ⌘ Q 退出':'从托盘选择“退出 ToZ”才会完全退出'],
    ['widgetVisible','显示桌面浮窗','在桌面查看今日与遗留待办'],
    ['widgetPinned','窗口始终置顶',mac?'关闭后可被其他窗口覆盖':'关闭后留在桌面底层，显示桌面时仍可见']
  ].map(([key,title,note])=>`<div class="setting-row"><div><b>${title}</b><small>${note}</small></div><label class="native-switch"><input type="checkbox" data-preference="${key}" aria-label="${title}"><span></span></label></div>`).join('');
  dialog.querySelector('.browser-only-note')?.remove();
  dialog.querySelector('.reset-button')?.remove();
  dialog.querySelector('#native-window-actions').innerHTML='<button class="button secondary" data-native-action="desktop-shortcut">创建桌面快捷方式</button><button class="button secondary" data-native-action="click-through">开启鼠标穿透</button><button class="button secondary" data-native-action="recover-interaction">恢复浮窗交互</button>';
  if(mac)dialog.querySelector('[data-native-action="desktop-shortcut"]').remove();
  dialog.querySelector('#native-window-actions + .settings-footnote').textContent=mac?'按 ⌥ ⌘ T 唤回浮窗并恢复鼠标交互。':'按 Ctrl+Alt+T 或从托盘菜单恢复浮窗交互。';
  dialog.querySelector('#native-data-actions').innerHTML='<div class="setting-row"><div><b>从备份恢复</b><small>确认后替换；先另存安全副本</small></div><button class="button secondary" data-native-action="import">恢复备份…</button></div>';
  dialog.querySelector('.data-storage-description').closest('.setting-row').remove();
  dialog.querySelector('#settings-data .settings-section-label').textContent='本地数据';
  dialog.querySelector('.data-backup-description').textContent='每天保留最新备份，最多 14 份。';
  dialog.querySelector('.settings-status-text').remove();
  dialog.querySelector('#settings-data .settings-footnote').textContent='卸载时默认保留本机数据。';
  dialog.querySelector('#native-about-actions').innerHTML='<button type="button" class="button secondary" data-action="guide">使用说明</button><button class="button secondary" data-native-action="quit">退出 ToZ</button>';
  section.addEventListener('change',async event=>{
    const input=event.target.closest('[data-preference]');if(!input)return;input.disabled=true;
    try{await window.toz.configure({[input.dataset.preference]:input.checked});toast('设置已保存');}catch(error){toast(error.message);}finally{input.disabled=false;await refreshDesktopSettings();}
  });
  dialog.addEventListener('click',async event=>{
    const button=event.target.closest('[data-native-action]');if(!button)return;
    try{const action=button.dataset.nativeAction,result=await window.toz.command(action==='recover-interaction'?'click-through':action,action==='click-through'?true:action==='recover-interaction'?false:undefined);if(result===true)toast(action==='click-through'?(mac?'已开启鼠标穿透，⌥ ⌘ T 或菜单栏可恢复':'已开启鼠标穿透，Ctrl+Alt+T 或托盘可恢复'):action==='recover-interaction'?'已恢复浮窗交互':'操作已完成');await refreshDesktopSettings();}catch(error){toast(error.message);}
  });
}
export async function refreshDesktopSettings(){
  if(!window.toz)return;
  const settings=await window.toz.settings();
  document.querySelectorAll('[data-preference]').forEach(input=>{input.checked=!!settings[input.dataset.preference];});
  document.querySelector('#native-data-path').textContent=settings.dataPath;
  document.querySelector('#native-version').textContent=`${formaSettings?'':'ToZ '}${settings.version} · ${window.toz.platform==='android'?'Android':window.toz.platform==='web'?'网页版':window.toz.platform==='darwin'?'macOS':'Windows 客户端'}`;
  document.querySelector('#startup-warning').textContent=settings.autoLaunch&&!settings.startupEnabled?(window.toz.platform==='darwin'?'请在系统设置的「登录项」中允许 ToZ。':'自启动已被 Windows 禁用，请在任务管理器的“启动应用”中启用 ToZ。'):'';
  return settings;
}
