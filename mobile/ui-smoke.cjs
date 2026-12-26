const {app,BrowserWindow,protocol,net}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),assets=path.join(root,'android/app/src/main/assets/app');
const run=Date.now().toString();
process.env.TOZ_ANDROID_TEST_DIR=path.join(root,'.runtime','android-ui-'+run);
fs.mkdirSync(process.env.TOZ_ANDROID_TEST_DIR,{recursive:true});
const output=path.join(root,'artifacts/android-ui');fs.mkdirSync(output,{recursive:true});
app.setPath('userData',path.join(process.env.TOZ_ANDROID_TEST_DIR,'electron'));
protocol.registerSchemesAsPrivileged([{scheme:'toz',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
app.whenReady().then(async()=>{
  let win;const errors=[],checks=[];
  try{
    protocol.handle('toz',request=>net.fetch(pathToFileURL(path.join(assets,new URL(request.url).pathname)).href));
    win=new BrowserWindow({width:390,height:844,show:false,useContentSize:true,webPreferences:{preload:path.join(__dirname,'test-preload.cjs'),contextIsolation:false,nodeIntegration:false,sandbox:false,offscreen:true,backgroundThrottling:false}});
    win.webContents.on('console-message',(_event,level,message)=>{if(level===3)errors.push(message);});
    const js=code=>win.webContents.executeJavaScript(code,true);
    const reachable=selector=>js(`(()=>{
      const el=document.querySelector(${JSON.stringify(selector)});
      if(!el || el.disabled || !el.offsetWidth)return false;
      const box=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
    })()`);
    const capture=async name=>{await js('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');await new Promise(resolve=>setTimeout(resolve,200));fs.writeFileSync(path.join(output,name),(await win.webContents.capturePage()).toPNG());};
    const wait=async code=>{for(let i=0;i<60;i++){if(await js(code))return;await new Promise(resolve=>setTimeout(resolve,100));}throw new Error('Timed out: '+code);};
    const check=(name,result)=>{assert.ok(result,name);checks.push(name);};
    await win.loadURL('toz://app/index.html');await wait('!!document.querySelector(".mobile-tabs")');
    check('workspace replaces the startup screen',await js('!document.querySelector(".web-starting,#web-loading") && !!document.querySelector(".mobile-header")'));
    check('empty native SQLite startup',await js('window.toz.read().ok && window.toz.read().snapshot.tasks.length===0'));
    check('real current local date',await js('document.querySelector("#date-label").textContent.includes(new Date().getDate())'));
    check('phone dock can add a task',await reachable('[data-mobile-view=new]'));
    await js('document.querySelector("[data-mobile-view=new]").click()');
    check('phone new-task dialog',await js('document.querySelector("#new-dialog").open'));
    // In landscape the Android IME can leave only 150 CSS px for the WebView.
    win.setContentSize(750,150);
    await wait('innerWidth===750 && innerHeight===150');
    check('landscape keyboard leaves the title field fully visible',await js(`(()=>{
      const input=document.querySelector('#new-form').elements.title;
      const box=input.getBoundingClientRect(),dialog=input.closest('dialog').getBoundingClientRect();
      return document.activeElement===input && box.top>=dialog.top && box.bottom<=dialog.bottom && box.height>=44;
    })()`));
    win.setContentSize(390,844);
    await wait('innerWidth===390 && innerHeight===844');
    await js('document.querySelector("#new-dialog .date-trigger").click()');
    check('back dismisses only the date picker',await js('window.tozMobileBack() && !document.querySelector(".picker-panel:not([hidden])") && document.querySelector("#new-dialog").open'));
    check('touch keeps the form steady until click without capturing a mouse press',await js(`(()=>{
      const form=document.querySelector('#new-form'),submit=form.querySelector('button[type=submit]');
      form.elements.title.value='安卓待办验收';
      form.elements.note.focus();
      const press=firesTouchEvents=>submit.dispatchEvent(new MouseEvent('mousedown',{
        bubbles:true,cancelable:true,sourceCapabilities:new InputDeviceCapabilities({firesTouchEvents})
      }));
      return press(false)&&!press(true)&&document.activeElement===form.elements.note;
    })()`));
    await js('document.querySelector("#new-form button[type=submit]").click()');
    await wait('window.toz.read().snapshot.tasks.length===1');
    await js(`document.querySelector('[data-mobile-view="all"]').click()`);
    await wait('document.querySelector("#task-list").textContent.includes("安卓待办验收")');
    check('phone viewport has no horizontal overflow',await js('document.documentElement.scrollWidth<=innerWidth'));
    check('Z toggles the application menu',await js(`(()=>{
      const trigger=document.querySelector('[data-menu=toz]');
      trigger.click();
      if(trigger.getAttribute('aria-expanded')!=='true')return false;
      trigger.click();
      return !document.querySelector('.context-menu:not([hidden])');
    })()`));
    await js(`document.querySelector('#task-list [data-action="select"]').click()`);
    check('phone detail opens',await js('document.documentElement.classList.contains("mobile-detail") && getComputedStyle(document.querySelector("#task-detail")).display!=="none"'));
    check('visible return from details',await reachable('.mobile-detail-back'));
    check('back closes detail',await js('window.tozMobileBack() && !document.documentElement.classList.contains("mobile-detail")'));
    await js('document.querySelector(".forma-tabs button").click()');
    check('board exposes task and status control',await reachable('.ticket .task-title') && await reachable('.ticket select'));
    await js('document.querySelector(".ticket .task-title").click();document.querySelector(".mobile-detail-back").click()');
    check('return restores board',await reachable('.ticket .task-title'));
    await capture('phone-board.png');
    await js('document.querySelector(".forma-tabs button:last-child").click()');
    await js('document.querySelector("#mobile-menu").click()');
    check('phone navigation drawer',await js('document.documentElement.classList.contains("mobile-drawer")'));
    await wait('document.querySelector(".sidebar").getBoundingClientRect().left>=0');
    check('projects reachable in drawer',await reachable('.sidebar .project-item .nav-item'));
    await js('window.tozMobileBack();document.querySelector("#mobile-settings").click()');
    check('mobile settings opens',await js('document.querySelector("#settings-dialog").open'));
    check('Windows startup settings hidden',await js('getComputedStyle(document.querySelector("[data-settings-tab=startup]")).display==="none"'));
    check('Android hides desktop-only controls',await js('!document.querySelector(".sidebar [data-action=toggle-widget],#tab-keyboard")'));
    await js(`(()=>{const s=document.querySelector('.settings-search input');s.focus();s.value='回收站';s.dispatchEvent(new Event('input'));})()`);
    check('settings search stays in categories',await reachable('#tab-data') && await js('document.activeElement.matches(".settings-search input") && document.querySelector("#tab-appearance").hidden'));
    win.setContentSize(670,120);
    await wait('innerWidth===670 && innerHeight===120');
    check('landscape keyboard leaves settings search and its result visible',
      await reachable('.settings-search input') && await reachable('#tab-data') &&
      await js('document.querySelector("#tab-data").getBoundingClientRect().bottom<=innerHeight'));
    win.setContentSize(390,844);
    await wait('innerWidth===390 && innerHeight===844');
    await js('document.querySelector("#tab-data").click()');
    check('advanced settings open the recycle bin',await reachable('#settings-data [data-action=trash]'));
    await js('document.querySelector("#settings-data [data-action=trash]").click();window.tozMobileBack()');
    check('back from trash restores settings',await reachable('.settings-back'));
    await js('window.tozMobileBack();window.tozMobileBack()');
    check('back clears settings search',await reachable('#tab-appearance'));
    await js('window.tozMobileBack()');
    await capture('phone-dark.png');
    await js('document.querySelector("#mobile-settings").click();document.querySelector("[data-action=theme-light]").click();window.tozMobileBack()');
    await wait('document.documentElement.dataset.theme==="light" && !document.querySelector("#settings-dialog").open');
    await capture('phone-light.png');
    for(const [name,width,height] of [['tablet-portrait',800,1100],['tablet-landscape',1280,800]]){
      win.setContentSize(width,height);await new Promise(resolve=>setTimeout(resolve,200));
      check(name+' no horizontal overflow',await js('document.documentElement.scrollWidth<=innerWidth'));
      check(name+' sidebar and list visible',await reachable('.sidebar [data-view=today]') && await reachable('#task-list .task-title'));
      await js('document.querySelector("#task-list .task-title").click()');
      check(name+' detail adapts to width',await reachable('#task-detail .forma-edit') &&
        (width<980 ? await reachable('.mobile-detail-back') && !await reachable('#task-list .task-title') : await reachable('#task-list .task-title')));
      await js('window.tozMobileBack()');
      await js('document.querySelector("[data-mobile-view=calendar]").click()');
      check(name+' calendar',await js('!document.querySelector("#calendar-view").hidden'));
      await capture(name+'.png');
      await js('document.querySelector("[data-mobile-view=all]").click()');
    }
    win.setContentSize(390,844);
    await new Promise(resolve=>setTimeout(resolve,250));
    await js('document.querySelector("#mobile-menu").click();document.querySelector(".project-edit").click()');
    check('touch project menu exposes edit and delete',await js('!!document.querySelector(".context-menu:not([hidden]) [data-context-command=delete-project]")'));
    await js('document.querySelector("[data-context-command=edit-project]").click()');
    check('touch project edit dialog',await js('document.querySelector("#project-dialog").open'));
    await js('window.tozMobileBack();window.tozMobileBack();document.querySelector("#task-list [data-action=select]").click();document.querySelector("#task-detail [data-action=start]").click()');
    check('start records actual start on phone',await js('!!window.toz.read().snapshot.tasks[0].started'));
    await js('document.querySelector("#task-detail [data-action=complete]").click()');
    check('complete on phone',await js('window.toz.read().snapshot.tasks[0].done'));
    await js('document.querySelector("#task-detail [data-action=complete]").click();window.tozMobileBack();document.querySelector("#task-list [data-action=more]").click();document.querySelector("[data-context-command=delete-task]").click()');
    check('touch task delete preserves trash',await js('!!window.toz.read().snapshot.tasks[0].deletedAt'));
    await js('document.querySelector("[data-action=app-menu]").click();document.querySelector("[data-context-command=app-trash]").click()');
    check('phone trash accessible from app menu',await js('document.querySelector("#trash-dialog").open'));
    await js('document.querySelector("[data-restore=task]").click()');
    check('phone restore keeps start and history',await js('!window.toz.read().snapshot.tasks[0].deletedAt && !!window.toz.read().snapshot.tasks[0].started && window.toz.read().snapshot.tasks[0].events.some(e=>e.type==="task_restore")'));
    await js('window.tozMobileBack();document.querySelector("[data-mobile-view=calendar]").click()');
    check('phone calendar fits seven days',await js(`(()=>{
      const grid=document.querySelector('.agenda-grid');
      return grid.offsetWidth>0 && grid.scrollWidth<=grid.clientWidth && getComputedStyle(grid).gridTemplateColumns.split(' ').length===7;
    })()`));
    await capture('phone-calendar.png');
    await js('document.querySelector("[data-action=calendar-select]").click()');
    check('phone calendar opens task detail',await js('document.documentElement.classList.contains("mobile-detail") && !document.querySelector("#task-detail").hidden && getComputedStyle(document.querySelector("#task-detail")).display!=="none"'));
    await js('window.tozMobileBack();document.querySelector("[data-view=gantt]").click();document.querySelector("[data-gantt=select]").click()');
    check('phone gantt opens task detail',await js('document.documentElement.classList.contains("mobile-detail") && !document.querySelector("#task-detail").hidden'));
    check('timeline detail uses the whole pane',await js('document.querySelector("#task-detail").offsetWidth>=innerWidth-40'));
    await js('window.tozMobileBack()');
    win.setContentSize(640,360);await new Promise(resolve=>setTimeout(resolve,250));
    await js('document.querySelector(".timeline-search").click();document.activeElement.blur()');
    check('landscape phone timeline clears bottom dock',await reachable('.gantt-task-name') && await js('document.querySelector(".gantt-scroll").getBoundingClientRect().bottom<=document.querySelector(".mobile-tabs").getBoundingClientRect().top'));
    await capture('phone-landscape-gantt.png');
    await win.reload();await wait('!!document.querySelector(".mobile-tabs")');
    check('task persists after restart',await js('window.toz.read().snapshot.tasks[0].title==="安卓待办验收"'));
    check('no renderer console errors',errors.length===0);
    fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({ok:true,checks,errors},null,2));console.log(JSON.stringify({ok:true,checks,output},null,2));
    win.destroy();app.exit(0);
  }catch(error){console.error(error);fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({ok:false,checks,errors,error:error.stack},null,2));try{if(win)fs.writeFileSync(path.join(output,'failure.png'),(await win.webContents.capturePage()).toPNG());}catch{}finally{if(win)win.destroy();app.exit(1);}}
});
