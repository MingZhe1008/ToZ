import './forma.mjs';
import {svg} from '../prototype/app.mjs';
import {mountNavigation} from './navigation.mjs';
import {mountSettings} from './settings.mjs';

const $=selector=>document.querySelector(selector);
const {closeTask}=mountNavigation(svg);
mountSettings(svg);

// Keep the IME open until the click. Blurring on a touch-generated mousedown
// can move the button out from under the finger before WebView sends mouseup.
document.addEventListener('mousedown',event=>{
  if(!event.sourceCapabilities?.firesTouchEvents)return;
  const button=event.target.closest('form .dialog-actions button');
  if(button?.form?.contains(document.activeElement)&&document.activeElement.matches('input,textarea')){
    event.preventDefault();
  }
},true);

for(const field of document.querySelectorAll('#new-form [name=title],#new-form [name=note],#project-form input[placeholder],#reschedule-form textarea[placeholder],#nickname-form input[placeholder]')){
  field.removeAttribute('placeholder');
}
$('#native-version').textContent='ToZ 1.2.0-android.1 · Android';
$('#native-data-path').textContent='应用私有目录 · SQLite · 按账号隔离';
$('.data-storage-description').textContent='任务先保存在本机，登录后可与其他设备同步。';
$('.data-backup-description').textContent='每日最新快照保留十四份；卸载会移除本机数据，请先导出。';
$('#settings-about .settings-footnote').textContent='手机和平板离线可用。登录邮箱账号后，可与其他设备同步。';
const guideThird=$('#guide-dialog').querySelectorAll('.guide-item')[2];
guideThird.querySelector('b').textContent='本机优先，联网同步';
guideThird.querySelector('p').textContent='新建、完成和改期先写入本机；登录后在前台同步其他设备。';
$('#guide-dialog .prototype-note p').textContent='任务使用设备当前日期，保存在应用私有 SQLite。手机底部导航切换视图；侧栏提供分区和更多视图。卸载前请导出备份。';
$('#mobile-import').onclick=()=>window.toz.command('import');
const note=document.querySelector('[data-cloud-footnote]');if(note)note.textContent='本机优先保存，联网后同步。后台持续同步和系统提醒暂未接入。';
const restore=document.createElement('dialog');restore.className='mobile-restore-dialog';
restore.innerHTML='<form method="dialog"><h2>从备份恢复？</h2><p id="mobile-restore-description"></p><p>将替换当前副本；恢复前自动另存安全副本。已登录时，恢复结果会参与后续同步。</p><div class="dialog-actions"><button value="cancel" class="button secondary" autofocus>取消</button><button id="mobile-confirm-restore" type="button" class="button primary">确认恢复</button></div><p class="form-error" role="alert"></p></form>';
document.body.append(restore);
document.addEventListener('toz:import-confirm',event=>{restore.querySelector('#mobile-restore-description').textContent=event.detail;restore.querySelector('.form-error').textContent='';restore.showModal();restore.querySelector('[autofocus]').focus();});
restore.addEventListener('close',()=>{window.tozPendingImport=null;});
$('#mobile-confirm-restore').onclick=()=>{try{window.tozConfirmImport();restore.close();closeTask();}catch(error){restore.querySelector('.form-error').textContent=error.message;}};
