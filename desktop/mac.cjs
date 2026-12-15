const {todayTasks}=require('../prototype/domain.mjs');

function createMacStartup(app){
  const state=()=>{
    const {openAtLogin,status}=app.getLoginItemSettings();
    const pending=status==='requires-approval';
    return {autoLaunch:pending||openAtLogin,startupEnabled:!pending&&openAtLogin};
  };
  return {state,set(enabled){
    if(typeof enabled!=='boolean')throw new Error('无效自启动设置');
    app.setLoginItemSettings({openAtLogin:enabled});
    const result=state();
    if(result.autoLaunch!==enabled)throw new Error('请将 ToZ 放到「应用程序」，然后在系统设置的「登录项」中检查权限。');
    return result;
  }};
}

function applicationMenu({command,settings,add,widget,main}){
  const action=(label,key,accelerator)=>({label,accelerator,click:()=>command(key)});
  return [
    {label:'ToZ',submenu:[
      {role:'about',label:'关于 ToZ'},{type:'separator'},
      {label:'设置…',accelerator:'Cmd+,',click:()=>settings('appearance')},
      {label:'数据与备份…',click:()=>settings('data')},{type:'separator'},
      {role:'services'},{type:'separator'},{role:'hide'},{role:'hideOthers'},{role:'unhide'},
      {type:'separator'},{role:'quit',label:'退出 ToZ'}
    ]},
    {label:'任务',submenu:[
      {label:'新建待办',accelerator:'Cmd+N',click:add},
      action('搜索任务与笔记','search','Cmd+K'),{type:'separator'},action('回收站','trash')
    ]},
    {role:'editMenu',label:'编辑'},
    {label:'视图',submenu:[
      action('今天','today','Cmd+1'),action('日历','calendar','Cmd+2'),action('甘特图','gantt','Cmd+3'),
      {type:'separator'},action('浅色外观','light'),action('深色外观','dark'),
      {type:'separator'},{role:'togglefullscreen'}
    ]},
    {role:'windowMenu',label:'窗口',submenu:[
      {role:'minimize'},{role:'zoom'},{role:'close'},{type:'separator'},
      {label:'打开 ToZ',click:main},{label:'显示或隐藏浮窗',click:widget},{role:'front'}
    ]},
    {role:'help',label:'帮助',submenu:[action('使用说明与快捷键','guide')]}
  ];
}

function todayMenu(tasks,{add,command,select},date=new Date().toLocaleDateString('sv-SE')){
  const pending=todayTasks(tasks,date).filter(task=>!task.done);
  return [
    {label:'快速添加待办…',click:add},
    {label:`今天 · ${pending.length} 项待办`,click:()=>command('today')},
    ...pending.slice(0,5).map(({title,id})=>({
      label:Array.from(title.replace(/\s+/g,' ')).slice(0,32).join('')+(Array.from(title).length>32?'…':''),
      click:()=>select(id)
    })),
    {type:'separator'}
  ];
}

// A monochrome check in a broken ring. macOS supplies the contrast in either theme.
function trayIcon(nativeImage){
  const size=36,pixels=Buffer.alloc(size*size*4);
  const distance=(x,y,ax,ay,bx,by)=>{
    const dx=bx-ax,dy=by-ay;
    const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
    return Math.hypot(x-ax-t*dx,y-ay-t*dy);
  };
  for(let i=0;i<size*size;i++){
    const x=i%size+.5,y=Math.floor(i/size)+.5;
    const ring=x>21&&y<14?Infinity:Math.abs(Math.hypot(x-17,y-19)-13);
    const check=Math.min(distance(x,y,11,18,17,24),distance(x,y,17,24,31,7));
    pixels[4*i+3]=255*Math.max(0,Math.min(1,2.15-Math.min(ring,check)));
  }
  const icon=nativeImage.createFromBitmap(pixels,{width:size,height:size,scaleFactor:2});
  icon.setTemplateImage(true);
  return icon;
}
module.exports={createMacStartup,applicationMenu,todayMenu,trayIcon};
