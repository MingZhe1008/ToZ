const {openClientStore}=require('./client-store.cjs');
function openProfileStore(previous,directory,{importLocal=false,restoreSession=false,attachBook}={}){
  const current=previous.snapshot(),next=openClientStore(directory);
  try{
    attachBook?.(next);
    const hasSavedSettings=next.meta('settings',null)!==null;
    const existing=next.snapshot();
    if(importLocal&&existing.version===0&&!existing.tasks.length&&!next.book?.revision()){
      next.restore(previous.book&&next.book?previous.backupSnapshot():current);
    }
    // At startup the offline store is only a bootstrap source. Its older values
    // must not replace settings saved in the resumed account on the last run.
    if(!restoreSession||!hasSavedSettings){
      next.setMeta('settings',current.settings);next.setMeta('dark',current.dark);next.setMeta('opacity',current.opacity);
    }
    next.setMeta('version',Math.max(next.snapshot().version,current.version)+1);
    return next;
  }catch(error){next.close();throw error;}
}
module.exports={openProfileStore};
