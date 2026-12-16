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
  const file=require('node:path').join(__dirname,'brandTemplate.png');
  const icon=nativeImage.createFromBuffer(require('node:fs').readFileSync(file),{scaleFactor:2});
  icon.setTemplateImage(true);
  return icon;
}
module.exports={createMacStartup,applicationMenu,todayMenu,trayIcon};
