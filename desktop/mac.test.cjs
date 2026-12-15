const test=require('node:test');
const assert=require('node:assert/strict');
const {createMacStartup,applicationMenu,todayMenu}=require('./mac.cjs');

test('macOS 登录项处理待用户批准、禁用和系统拒绝保存',()=>{
  let status='not-registered';
  const app={
    getLoginItemSettings(){return {status,openAtLogin:status==='enabled'};},
    setLoginItemSettings(options){
      assert.deepEqual(Object.keys(options),['openAtLogin']);
      status=options.openAtLogin?'requires-approval':'not-registered';
    }
  };
  const startup=createMacStartup(app);
  assert.deepEqual(startup.set(true),{autoLaunch:true,startupEnabled:false});
  status='enabled';
  assert.deepEqual(startup.state(),{autoLaunch:true,startupEnabled:true});
  assert.equal(startup.set(false).autoLaunch,false);
  app.setLoginItemSettings=()=>{};
  assert.throws(()=>startup.set(true),/登录项/);
  assert.throws(()=>startup.set(1),/无效/);
});

test('菜单栏按本机日期显示未完成任务，限制五条并用 ID 跳转',()=>{
  const date='2027-05-01',tasks=Array.from({length:6},(_,id)=>({id,title:'完成 '+id,plan:'2027-04-28'}));
  tasks.unshift(...[{deletedAt:'yesterday'},{done:true,completedDate:date},{cancelled:true},{plan:'2027-05-02'}].map(patch=>({...tasks[0],title:'隐藏',...patch})));
  let selected;
  const menu=todayMenu(tasks,{select:id=>selected=id},date);
  assert.match(menu[1].label,/6 项/);
  assert.equal(menu.length,8);
  assert.equal(menu[2].label,'完成 0');
  menu[6].click();assert.equal(selected,4);
});

test('Mac 应用菜单提供标准编辑菜单及 Command 快捷键',()=>{
  const calls=[];
  const menu=applicationMenu({command:key=>calls.push(key),settings:key=>calls.push(key),add:()=>calls.push('add')});
  assert.ok(menu.some(item=>item.role==='editMenu'));
  for(const accelerator of ['Cmd+N','Cmd+K','Cmd+,','Cmd+1']){
    menu.flatMap(item=>item.submenu||[]).find(item=>item.accelerator===accelerator).click();
  }
  assert.deepEqual(calls,['add','search','appearance','today']);
});
