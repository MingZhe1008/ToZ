import {lunarDay} from '../prototype/lunar.mjs';

const $=selector=>document.querySelector(selector);
let previousView,day,expanded=false,returningToday=false,previousSearch='';

function addThemeButton(add){
  const original=$('.task-column .forma-tool + .forma-tool');
  const theme=original.cloneNode(true);
  theme.onclick=()=>original.click();
  add.before(theme);
}

let filtersOpen=false,grouped=false;
export function layoutTimeline(root,period,scale,groups,resetGroups){
  if(!$('.desktop-main'))return;
  const scroll=root.querySelector('.gantt-scroll');
  const toolbar=root.querySelector('.gantt-toolbar');
  const periodBar=root.querySelector('.gantt-period');
  if(!root.querySelector('.timeline-caption')){
    const add=root.querySelector('.gantt-heading .primary');
    addThemeButton(add);
    add.lastChild.textContent='添加待办';
    root.querySelector('.gantt-footer-note')?.remove();
    const date=$('#date-label').cloneNode(true);
    date.removeAttribute('id');
    root.querySelector('.gantt-heading h1').after(date);
    const search=$('.task-column .forma-tool').cloneNode(true);
    search.className='timeline-search';
    search.title=search.ariaLabel='搜索与筛选';
    add.previousElementSibling.before(search);
    const group=document.createElement('button');
    group.textContent='按分区分组';
    group.className='timeline-group';
    toolbar.append(group);
    function update(){
      toolbar.hidden=!filtersOpen;
      search.ariaExpanded=String(filtersOpen);
      root.classList.toggle('grouped',grouped);
      group.ariaPressed=String(grouped);
    }
    search.onclick=()=>{
      filtersOpen=!filtersOpen;
      update();
      if(filtersOpen)$('#gantt-search').focus();
    };
    group.onclick=()=>{
      grouped=!grouped;
      update();
      if(!grouped)resetGroups();
    };
    update();
    periodBar.append(toolbar.querySelector('.gantt-scale'));
    const label=periodBar.querySelector('strong');
    label.title=label.textContent;
    label.textContent=period.start.slice(0,4)+' 年 '+Number(period.start.slice(5,7))+' 月';
    for(const button of root.querySelectorAll('.gantt-dates [data-day]')){
      const date=button.dataset.day;
      button.title=date+' · 星期'+button.querySelector('small').textContent+' · '+lunarDay(date)+' · 点击添加待办';
    }
    const heading=root.querySelector('.gantt-head .gantt-label');
    heading.textContent=Number(period.start.slice(5,7))+' 月';
    scroll.insertAdjacentHTML('afterbegin','<h2 class="timeline-caption">'+(scale==='week'?'本周安排':'本月安排')+'<small></small></h2>');
    scroll.onscroll=()=>{
      scroll.style.setProperty('--pan',scroll.scrollLeft+'px');
      scroll.classList.toggle('scrolled',scroll.scrollTop>50);
    };
  }
  const tasks=groups.flatMap(group=>group.tasks);
  const byId=new Map(tasks.map(task=>[task.id,task]));
  for(const button of root.querySelectorAll('.gantt-task-name')){
    const task=byId.get(button.dataset.task);
    if(!task)continue;
    const dates=button.querySelector('small')?.textContent;
    button.title=[task.title,task.project,dates,task.done?'已完成':task.started?'进行中':'待办'].filter(Boolean).join(' · ');
  }
  const done=tasks.filter(task=>task.done).length;
  const filtered=!!root.querySelector('#gantt-search').value.trim() ||
    root.querySelector('#gantt-status').value!=='all'||root.querySelector('#gantt-project').value!=='';
  root.querySelector('.timeline-search').classList.toggle('filtered',filtered);
  root.querySelector('.timeline-caption small').textContent=tasks.length
    ? (tasks.length-done)+' 项待办　·　'+done+' 项已完成'
    : filtered?'没有匹配的任务':'暂无任务';
  root.querySelector('.gantt-empty')?.remove();
  root.querySelector('.gantt-footer').hidden=!tasks.length;
  for(const bar of root.querySelectorAll('.gantt-bar')){
    // The shared renderer has already clipped each range to the displayed period.
    const days=Math.round(parseFloat(bar.style.width)*period.count/100);
    for(let i=0;i<days;i++)bar.append(document.createElement('i'));
  }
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
  const add=root.querySelector('.calendar-new');
  const footer=root.querySelector('.calendar-bottom');
  const count=root.querySelector('#calendar-result-count');
  const search=root.querySelector('#calendar-search').value.trim();
  const empty=search?'没有匹配的任务':'暂无任务';
  let agenda=root.querySelector('.agenda');
  if(!agenda){
    addThemeButton(add);
    add.lastChild.textContent='添加待办';
    footer.replaceChildren(count);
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
    root.querySelector('.calendar-legend')?.remove();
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
    footer.hidden=!expanded;
    root.classList.toggle('expanded-month',expanded);
    add.dataset.newDate=expanded?'':day;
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
  const summary=unique.size?`${unique.size-done} 项待办　·　${done} 项已完成`:empty;
  count.textContent=unique.size?`本月 ${unique.size} 项`:'本月'+empty;
  agenda.innerHTML=`<h2 class="schedule-caption">月视图<small>${summary}</small></h2>
    <div class="agenda-grid">${[...'一二三四五六日'].map(d=>'<span>'+d+'</span>').join('')}${cells}</div>
    <div class="agenda-caption" ${unique.size?'':'hidden'}></div>
    <div class="agenda-list"></div>`;
  function showDay(){
    const tasks=entries.get(day)||[];
    const label=tasks.length?tasks.length+' 项':empty;
    agenda.querySelector('.agenda-caption').textContent=Number(day.slice(5,7))+' 月 '+Number(day.slice(8))+' 日 · '+label;
    add.dataset.newDate=day;
    agenda.querySelector('.agenda-list').innerHTML=tasks.map(t=>taskMarkup(t,day)).join('');
  }
  agenda.onclick=event=>{
    const task=event.target.closest('.calendar-task-title');
    if(task){
      // The shared calendar handler rebuilds the scroll container. Only update the detail pane.
      event.stopPropagation();
      const top=task.getBoundingClientRect().top;
      select(task.dataset.task);
      scroll.scrollTop+=task.getBoundingClientRect().top-top;
      $('#task-detail [data-action="calendar-close-detail"]')?.focus({preventScroll:true});
      return;
    }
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
  if(previousView==='calendar' && (changeMonth || returningToday || search!==previousSearch)){
    select(expanded?null:agenda.querySelector('.calendar-task-title')?.dataset.task);
  }
  previousSearch=search;
  returningToday=false;
}
