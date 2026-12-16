// Keep the original title available to the application outside the hover.
const hint = document.createElement('div');
hint.className = 'forma-hint';
hint.popover = 'manual';
hint.setAttribute('aria-hidden','true');
document.body.append(hint);
let timer, source, text, described;

function hide() {
  clearTimeout(timer);
  if (hint.matches(':popover-open')) hint.hidePopover();
}

function leave() {
  hide();
  if (!source) return;
  if (source.getAttribute('title') === '') source.title = text;
  if (described && source.getAttribute('aria-description') === text) source.removeAttribute('aria-description');
  source = null;
}

function show(x,y) {
  if (!source?.isConnected || !source.matches(':hover')) return;
  hint.textContent = text;
  const shortcut = source.getAttribute('aria-keyshortcuts');
  if (shortcut) {
    const keys = document.createElement('kbd');
    keys.textContent = shortcut.replace('Control','Ctrl').replace('Meta','⌘');
    hint.append(keys);
  }
  hint.showPopover();
  const {offsetWidth:w,offsetHeight:h} = hint;
  hint.style.left = Math.max(6,Math.min(x,innerWidth-w-6))+'px';
  hint.style.top = Math.max(4,y+h+24 < innerHeight ? y+18 : y-h-10)+'px';
}

document.addEventListener('pointerover', event => {
  leave();
  if (event.pointerType !== 'mouse') return;
  const el = event.target.closest('[title]');
  if (!el?.title) return;
  source = el;
  text = el.title;
  described = !el.hasAttribute('aria-description');
  if (described) el.setAttribute('aria-description',text);
  el.title = '';
},true);

document.addEventListener('pointermove', event => {
  if (!source) return;
  hide();
  if (event.buttons || (source.matches('.task-row,.widget-row,.widget-header') &&
      event.target.closest('button:not(.task-title),input,select'))) return;
  timer = setTimeout(show,650,event.clientX,event.clientY);
});
window.addEventListener('pointerout',leave,true);
for (const type of ['pointerdown','keydown','scroll','blur','resize']) window.addEventListener(type,hide,true);
