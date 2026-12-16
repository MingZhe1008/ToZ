import {lunarDay} from '../prototype/lunar.mjs';

const $=selector=>document.querySelector(selector);
let previousView,day,expanded=false,returningToday=false;

function addThemeButton(add){
  const original=$('.task-column .forma-tool + .forma-tool');
  const theme=original.cloneNode(true);
  theme.onclick=()=>original.click();
  add.before(theme);
}

export function layoutTimeline(root,period,scale){
  if(!$('.desktop-main'))return;
  addThemeButton(root.querySelector('.gantt-heading .primary'));
  const label=root.querySelector('.gantt-period strong');
  label.title=label.textContent;
  if(scale==='week'){
    const date=value=>Number(value.slice(5,7))+' 月 '+Number(value.slice(8))+' 日';
    label.textContent=date(period.start)+' — '+date(period.end);
  }
  const heading=root.querySelector('.gantt-head .gantt-label');
  heading.firstChild.textContent=scale==='week'?'本周安排':'本月安排';
  heading.querySelector('span').textContent=period.start.slice(0,4)+' 年';
  // Sticky columns need an opaque backing only while dates scroll behind them.
  const scroller=root.querySelector('.gantt-scroll');
  scroller.onscroll=()=>scroller.classList.toggle('panned',scroller.scrollLeft>0);
}

// Show a matching task on entry only. Closing the detail card must stay effective
// across a later refresh, even if the same task is still in the current period.
export function enterSchedule(view,selected){
  const entering=view!==previousView;
  previousView=view;
  if(!entering || !$('.desktop-main'))return;
  const selector=view==='calendar'?(expanded?'.calendar-span .calendar-task-title':'.agenda-list .calendar-task-title')
    :view==='gantt'?'.gantt-bar,.gantt-point':null;
  if(!selector)return;
  const candidates=[...document.querySelectorAll(selector)];
  return (candidates.find(el=>el.dataset.task===selected)||candidates[0])?.dataset.task;
}

export function renderAgenda(weeks,month,today,taskMarkup,select){
  const root=$('.desktop-main #calendar-view');
  if(!root)return;
  const scroll=root.querySelector('.calendar-scroll');
  const changeMonth=day && !day.startsWith(month);
  const board=root.querySelector('.calendar-board');
  let agenda=root.querySelector('.agenda');
  if(!agenda){
    addThemeButton(root.querySelector('.calendar-new'));
    agenda=document.createElement('section');
    agenda.className='agenda';
    board.before(agenda);
    const title=root.querySelector('#calendar-title');
    title.insertAdjacentHTML('beforebegin','<h1 class="schedule-title">日历</h1>');
    const modes=document.createElement('div');
    modes.className='schedule-modes';
    modes.setAttribute('role','group');
    modes.ariaLabel='日历布局';
    modes.innerHTML='<button>按日</button><button>跨日排期</button>';
    root.querySelector('.calendar-subbar').prepend(modes);
    modes.onclick=event=>{
      if(!event.target.matches('button'))return;
      expanded=event.target===modes.lastElementChild;
      updateMode();
      select(expanded?null:agenda.querySelector('.calendar-task-title')?.dataset.task);
      scroll.scrollTop=0;
    };
    root.querySelector('[data-action=calendar-today]').onclick=()=>{returningToday=true;};
  }
  function updateMode(){
    agenda.hidden=expanded;
    board.hidden=!expanded;
    root.classList.toggle('expanded-month',expanded);
    root.querySelector('.calendar-new').dataset.newDate=expanded?'':day;
    root.querySelectorAll('.schedule-modes button').forEach((b,i)=>b.ariaPressed=String(Boolean(i)===expanded));
  }
  if(returningToday || !day?.startsWith(month))day=today.startsWith(month)?today:month+'-01';
  const entries=new Map();
  const cells=weeks.map(week=>week.days.map(({date,inMonth,day:number},index)=>{
    if(!inMonth)return '<span></span>';
    const tasks=week.segments.filter(seg=>seg.first<=index&&index<=seg.last).map(seg=>seg.task);
    entries.set(date,tasks);
    return `<button class="agenda-day" data-date="${date}" title="${date} · ${lunarDay(date)}" aria-label="${date}，${lunarDay(date)}，${tasks.length} 项" aria-pressed="${day===date}" ${date===today?'aria-current="date"':''}>
      <span>${number}</span><small>${lunarDay(date)}</small>
      <strong>${tasks.length?tasks.length+' 项':''}</strong></button>`;
  }).join('')).join('');
  const unique=new Map([...entries.values()].flat().map(task=>[task.id,task]));
  const done=[...unique.values()].filter(task=>task.done).length;
  agenda.innerHTML=`<h2 class="schedule-caption">月视图<small>${unique.size-done} 项待办　·　${done} 项已完成</small></h2>
    <div class="agenda-grid">${[...'一二三四五六日'].map(d=>'<span>'+d+'</span>').join('')}${cells}</div>
    <div class="agenda-caption"><span></span><button data-action="new" aria-label="所选日期添加待办">＋ 添加待办</button></div>
    <div class="agenda-list"></div>`;
  function showDay(){
    const tasks=entries.get(day)||[];
    agenda.querySelector('.agenda-caption span').textContent=Number(day.slice(5,7))+' 月 '+Number(day.slice(8))+' 日 · '+tasks.length+' 项';
    agenda.querySelector('.agenda-caption button').dataset.newDate=day;
    root.querySelector('.calendar-new').dataset.newDate=day;
    agenda.querySelector('.agenda-list').innerHTML=tasks.map(t=>taskMarkup(t,day)).join('')||'<p>当天没有匹配事项</p>';
  }
  agenda.onclick=event=>{
    const button=event.target.closest('.agenda-day');
    if(!button)return;
    day=button.dataset.date;
    agenda.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed','false');
    button.ariaPressed='true';
    showDay();
    select(agenda.querySelector('.calendar-task-title')?.dataset.task);
  };
  showDay();
  updateMode();
  if(previousView==='calendar' && (changeMonth || returningToday || document.activeElement.id==='calendar-search')){
    select(expanded?null:agenda.querySelector('.calendar-task-title')?.dataset.task);
  }
  returningToday=false;
}
