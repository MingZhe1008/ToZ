const $ = selector => document.querySelector(selector);
const aliases = {
  'Microsoft YaHei':'微软雅黑', 'Microsoft YaHei UI':'微软雅黑 UI', 'SimSun':'宋体',
  'NSimSun':'新宋体', 'SimHei':'黑体', 'KaiTi':'楷体', 'FangSong':'仿宋',
  'DengXian':'等线', 'Microsoft JhengHei':'微软正黑体', 'Yu Gothic':'游ゴシック'
};

export function mountFontSettings(toast) {
  const panel = $('#settings-appearance');
  panel.querySelector('[data-reading="largeText"]').closest('.setting-row').remove();
  panel.querySelector('.forma-themes').insertAdjacentHTML('afterend',`
    <h4 class="settings-section-label">文本</h4>
    <div class="setting-card font-settings">
      <div class="setting-row"><b id="font-label">字体</b>
        <button type="button" id="font-choice" aria-labelledby="font-label font-choice" aria-haspopup="listbox"
          aria-controls="font-list" aria-expanded="false"><span>默认</span></button>
      </div>
      <label class="setting-row"><div><b>文字大小</b><small>调整工作台、浮窗和设置中的文字</small></div>
        <select id="text-size"><option value="small">小</option><option value="normal">正常</option><option value="large">大</option></select>
      </label>
    </div>
    <div id="font-picker" popover="auto">
      <label class="font-filter">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input type="search" role="combobox" aria-label="搜索字体" placeholder="搜索" autocomplete="off"
          aria-controls="font-list" aria-expanded="true" aria-autocomplete="list">
      </label>
      <div id="font-list" role="listbox" aria-label="界面字体"></div>
      <div class="font-status" role="status"></div>
    </div>`);
  panel.querySelector('.reading-preview').innerHTML='<strong>ToZ</strong><p>任务清单</p><small>10 月 22 日</small>';
  panel.querySelector('.reading-preview + .settings-footnote').textContent='字体仅在本机使用。缺少的字符由系统字体补全。';
  const trigger = $('#font-choice'), size = $('#text-size'), picker = $('#font-picker');
  const input = picker.querySelector('input'), list = $('#font-list'), status = picker.querySelector('.font-status');
  let selected = '', families, active = -1;

  function sync(settings) {
    selected = settings.fontFamily || '';
    trigger.firstElementChild.textContent = selected || '默认';
    size.value = settings.textSize;
  }
  sync(window.toz.read().snapshot.settings);
  window.toz.onState(snapshot=>sync(snapshot.settings));
  async function save(patch) {
    try { sync(await window.toz.configure(patch)); }
    catch (error) { sync(window.toz.read().snapshot.settings); toast(error.message); }
  }
  size.onchange = () => save({textSize:size.value});

  function highlight(index) {
    list.children[active]?.classList.remove('highlight');
    active = index;
    const row = list.children[index];
    if (!row) return input.removeAttribute('aria-activedescendant');
    row.classList.add('highlight');
    row.scrollIntoView({block:'nearest'});
    input.setAttribute('aria-activedescendant',row.id);
  }
  function render() {
    const q = input.value.trim().toLowerCase();
    const names = ['',...(families || [])].filter(name=>
      [(name || '默认'),aliases[name] || ''].some(value=>value.toLowerCase().includes(q)));
    const rows = names.map((name,index)=>{
      const option = document.createElement('div');
      option.id = 'font-option-'+index;
      option.role = 'option';
      option.ariaSelected = String(selected===name);
      option.dataset.family = name;
      option.textContent = name || '默认';
      return option;
    });
    list.replaceChildren(...rows);
    status.textContent = !families ? '正在读取本机字体…' : !names.length ? '未找到匹配的字体' : '';
    position();
    highlight(q ? 0 : Math.max(0,names.indexOf(selected)));
  }
  function choose(row) {
    if (!row) return;
    picker.hidePopover();
    trigger.focus({preventScroll:true});
    if (row.dataset.family!==selected) save({fontFamily:row.dataset.family});
  }
  function position() {
    const rect = trigger.getBoundingClientRect();
    const above = rect.top-16, below = innerHeight-rect.bottom-16;
    picker.style.maxHeight = Math.min(380,Math.max(above,below))+'px';
    picker.style.left = Math.max(8,rect.right-picker.offsetWidth)+'px';
    picker.style.top = (below>=above ? rect.bottom+6 : rect.top-picker.offsetHeight-6)+'px';
  }
  trigger.popoverTargetElement = picker;
  trigger.onclick = async event => {
    event.preventDefault();
    if (picker.matches(':popover-open')) return picker.hidePopover();
    picker.showPopover({source:trigger});
    trigger.ariaExpanded = 'true';
    input.value = '';
    render();
    input.focus({preventScroll:true});
    if (families) return;
    try {
      const fonts = await window.queryLocalFonts();
      families = [...new Set(fonts.map(font=>font.family).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'en'));
      if (picker.matches(':popover-open')) render();
    } catch {
      status.textContent='无法读取本机字体，请检查字体访问权限后重试。';
      if (picker.matches(':popover-open')) position();
    }
  };
  input.oninput = render;
  input.onkeydown = event => {
    if (event.isComposing) return;
    if (event.key==='Escape') {
      event.preventDefault();
      picker.hidePopover();
      trigger.focus({preventScroll:true});
    } else if (event.key==='Enter') {
      event.preventDefault();
      choose(list.children[active]);
    } else if (event.key==='ArrowDown' || event.key==='ArrowUp') {
      event.preventDefault();
      highlight(Math.max(0,Math.min(list.children.length-1,active+(event.key==='ArrowDown'?1:-1))));
    }
  };
  list.onclick = event => choose(event.target.closest('[role=option]'));
  picker.addEventListener('toggle',()=>{trigger.ariaExpanded=String(picker.matches(':popover-open'));});
  const close = () => { if (picker.matches(':popover-open')) picker.hidePopover(); };
  window.addEventListener('resize',close);
  panel.closest('.dialog-body').addEventListener('scroll',close);
  document.addEventListener('toz:settings-tab',close);
}
