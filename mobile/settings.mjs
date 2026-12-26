import {selectSettingsTab} from '../prototype/desktop-ui.mjs';
const $=selector=>document.querySelector(selector);

export function mountSettings(svg){
  const dialog=$('#settings-dialog'),tabs=dialog.querySelector('.settings-tabs');
  const phone=matchMedia('(max-width: 699px)');
  $('#tab-startup').hidden=true;
  tabs.prepend($('#tab-account'));
  $('#tab-account').lastChild.textContent='通用';
  $('#tab-appearance').lastChild.textContent='外观';
  $('#tab-data').lastChild.textContent='高级选项';
  $('#cloud-login-form [name=email]').removeAttribute('placeholder');
  $('#settings-data h3').textContent='高级选项';
  dialog.querySelectorAll('.settings-panel>h3 + .settings-intro:not(#native-version),.native-only,.reset-button,.browser-only-note').forEach(el=>el.remove());
  $('#settings-appearance .opacity-setting').hidden=true;
  $('#opacity-value').closest('.setting-row').hidden=true;
  $('#settings-appearance [data-reading=reduceTransparency]').closest('.setting-row').querySelector('small').textContent='改用实色背景，让文字更清晰';
  $('.reading-preview p').textContent='整理今天的待办';
  $('#settings-about .brand-mark').replaceChildren();
  $('#settings-about .brand-mark').classList.add('desktop-badge');
  $('#native-about-actions').innerHTML='<button class="button secondary" data-action="guide">使用说明</button>';
  $('#native-data-actions').innerHTML='<div class="setting-row"><div><b>从备份恢复</b><small>确认后替换当前副本，恢复前会另存安全副本</small></div><button class="button secondary" id="mobile-import">恢复备份…</button></div>';
  $('#settings-data .setting-card').prepend($('#settings-data [data-action="trash"]').closest('.setting-row'));
  $('#settings-data > .settings-footnote').textContent='卸载应用会移除本机副本和内部备份，请提前导出 JSON。';
  $('#cloud-controls > .settings-footnote').textContent='登录后在前台自动同步。断网时可继续编辑，联网后重试。';
  $('[data-cloud-resolve=local]').textContent='冲突项保留本机版本';
  const header=dialog.querySelector('.dialog-header');
  header.querySelector('.dialog-eyebrow').remove();
  header.prepend($('#settings-title'));
  header.insertAdjacentHTML('afterbegin',`<button class="settings-back" aria-label="返回设置分类">${svg('arrow')}</button>`);
  const back=header.querySelector('.settings-back');
  tabs.insertAdjacentHTML('beforebegin',`<label class="settings-search">${svg('search')}<input type="search" placeholder="搜索设置" aria-label="搜索设置"></label>`);
  const search=$('.settings-search input');
  tabs.insertAdjacentHTML('afterend','<p class="settings-no-match" role="status" hidden>没有匹配的设置</p>');
  const items=[...tabs.querySelectorAll('[data-settings-tab]:not([hidden])')];
  const descriptions={
    account:'账号、登录与同步',appearance:'主题、密度与阅读',keyboard:'快捷键、点击与滚轮',
    data:'回收站、备份与恢复',about:'版本与使用说明'
  };
  for(const item of items){
    const text=document.createElement('span'),hint=document.createElement('small');
    text.append(item.lastChild,hint);
    item.append(text);
  }
  const matches=new Map();
  let filtering=false;
  const normalize=value=>value.trim().toLowerCase();
  function categories(){
    dialog.classList.remove('showing-settings-page');
    const active=tabs.querySelector('[aria-selected=true]:not([hidden])');
    (active||search).focus({preventScroll:true});
  }
  function filter(){
    const q=normalize(search.value);
    matches.clear();
    for(const item of items){
      const hint=item.querySelector('small');
      hint.textContent=descriptions[item.dataset.settingsTab];
      const panel=document.getElementById(item.getAttribute('aria-controls'));
      const labels=panel.querySelectorAll('h3,h4,.setting-row,.forma-themes button,.button,label,#native-version');
      const match=q&&[...labels].find(el=>!el.closest('[hidden]:not(.settings-panel)') && normalize(el.textContent).includes(q));
      item.hidden=!!q&&!match&&!normalize(item.textContent).includes(q);
      if(match){
        matches.set(item.dataset.settingsTab,match);
        const name=match.querySelector('b')||match;
        hint.textContent=name.firstChild?.textContent.trim()||name.textContent.trim();
      }
    }
    const first=items.find(item=>!item.hidden);
    $('.settings-no-match').hidden=!!first;
    if(first&&q){
      filtering=true;
      selectSettingsTab(first.dataset.settingsTab);
      filtering=false;
    }
  }
  filter();
  search.oninput=filter;
  search.onkeydown=e=>{
    if(e.isComposing)return;
    if(e.key==='Enter'){e.preventDefault();items.find(item=>!item.hidden)?.click();}
    if(e.key==='Escape'&&search.value){e.preventDefault();search.value='';filter();}
  };
  document.addEventListener('toz:settings-tab',event=>{
    const tab=event.detail;
    const show=dialog.open?!filtering:tab!=='appearance';
    dialog.classList.toggle('showing-settings-page',show);
    if(show&&phone.matches)back.focus({preventScroll:true});
    if(show||!phone.matches)matches.get(tab)?.scrollIntoView({block:'nearest'});
  });
  back.onclick=categories;
  dialog.addEventListener('cancel',event=>{
    if(phone.matches&&dialog.classList.contains('showing-settings-page')){
      event.preventDefault();
      categories();
    }else if(search.value){
      event.preventDefault();
      search.value='';
      filter();
    }
  });
  dialog.addEventListener('close',()=>{
    dialog.querySelector('#toast')?.classList.remove('visible');
    search.value='';
    filter();
    dialog.classList.remove('showing-settings-page');
  });
  dialog.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k'){
      event.preventDefault();
      categories();
      search.focus();
    }
  });
}
