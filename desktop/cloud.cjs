const fs=require('node:fs');
const path=require('node:path');
const {isDeepStrictEqual:equal}=require('node:util');
const {documentOf,mergeDocuments,validateDocument}=require('./sync-model.cjs');
const DEFAULT_URL='https://82.157.65.130';
class Cloud {
  constructor({directory,getStore,switchProfile,seal,unseal,notify=()=>{},url=DEFAULT_URL,request=fetch}){
    Object.assign(this,{directory,getStore,switchProfile,seal,unseal,notify,url,request});
    this.filename=path.join(directory,'cloud-session.json');this.lastError='';this.busyWrite=false;this.lastSync=null;
    try{const saved=JSON.parse(fs.readFileSync(this.filename,'utf8'));this.user=saved.user;this.token=unseal(saved.token);this.switchProfile(this.user.id,false);}
    catch(error){
      if(error.code==='TOZ_PROFILE')throw error;
      this.user=null;this.token=null;
    }
  }
  saveSession(){
    const token=this.seal(this.token),temporary=this.filename+'.tmp';
    fs.writeFileSync(temporary,JSON.stringify({user:this.user,token}),{mode:0o600});fs.renameSync(temporary,this.filename);
  }
  status(){return {bookEnabled:!!this.getStore().book,user:this.user,server:this.url,busy:!!this.running,pending:!!this.user&&(!!this.getStore().book?.pending()||!equal(documentOf(this.getStore().snapshot()),this.getStore().meta('cloudBase',null))),error:this.lastError,lastSync:this.lastSync,conflicts:this.conflict?.names||[],noteConflicts:this.conflict?.notes||[],conflictId:this.conflict?.id,phoneAvailable:false};}
  async api(route,body,method){
    const res=await this.request(this.url+route,{method:method||(body?'POST':'GET'),headers:{'Content-Type':'application/json',...(this.token?{Authorization:'Bearer '+this.token}:{})},...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(25000)});
    const result=await res.json();if(!res.ok)throw Object.assign(new Error(result.error||'云服务暂时不可用'),{status:res.status});return result;
  }
  async code(email,purpose='login'){return this.api('/auth/code',{email,purpose});}
  async login(email,code,importLocal){
    if(this.user)throw new Error('请先退出当前账号');
    if(this.running)throw new Error('正在同步，请稍后重试');
    const result=await this.api('/auth/login',{email,code});
    // Encrypt before changing stores, so an unavailable Windows vault cannot strand the profile.
    this.seal(result.token);
    this.switchProfile(result.user.id,importLocal);
    this.user=result.user;this.token=result.token;this.saveSession();this.conflict=null;this.lastError='';
    await this.sync();return this.status();
  }
  async bind(email,code){
    if(!this.user)throw new Error('请先登录');
    const result=await this.api('/auth/bind',{email,code});this.user=result.user;this.saveSession();return this.status();
  }
  async avatar(avatar){
    if(!this.user)throw new Error('请先登录账号');
    if(this.running)await this.running;
    const result=await this.api('/account/avatar',{avatar},'PUT');this.user=result.user;this.saveSession();return this.status();
  }
  async nickname(nickname){
    if(!this.user)throw new Error('请先登录账号');
    if(this.running)await this.running;
    const result=await this.api('/account/nickname',{nickname},'PUT');this.user=result.user;this.saveSession();return this.status();
  }
  async logout(beforeClear){
    if(this.running)throw new Error('正在同步，请稍后退出');
    try{await this.api('/auth/logout',{});}catch{/* Local logout remains available offline. */}
    // A notebook write can fail while waiting for the remote sign-out.
    beforeClear?.();
    fs.rmSync(this.filename,{force:true});this.user=null;this.token=null;this.conflict=null;this.lastError='';this.lastSync=null;this.switchProfile(null,false);return this.status();
  }
  sync(choice,resolution){
    if(this.authBusy)return Promise.resolve(this.status());
    if(this.running)return this.running;
    if(!this.user)return Promise.resolve(this.status());
    this.running=this.performSync(choice,resolution).catch(e=>{this.lastError=e.name==='TimeoutError'?'连接云服务超时，离线修改已保留':e instanceof TypeError?'无法连接云服务，离线修改已保留':e.message;return this.status();}).finally(()=>{this.busyWrite=false;this.running=null;this.notify();}).then(()=>this.status());
    this.notify();return this.running;
  }
  async performSync(choice,resolution){
    const store=this.getStore(),base=store.meta('cloudBase',null);
    const hasNotes=d=>d?.tasks.some(t=>t.notes?.length);
    let route=store.meta('notesProtocol',false)||hasNotes(base)||hasNotes(store.snapshot())?'/sync/v2':'/sync';
    let remote;
    try{remote=await this.api(route);}
    catch(e){
      if(route==='/sync/v2'&&e.status===404)throw Error('服务器尚未升级记事本，同步已暂停，本机修改已保留');
      if(e.status!==426||route!=='/sync')throw e;
      route='/sync/v2';remote=await this.api(route);
    }
    let bookError='';
    const actualRemote=remote.document;
    if(remote.document!==null)validateDocument(remote.document);
    const legacy=remote.document?.tasks.filter(t=>t.notes?.length)||[];
    if(store.book){
      if(remote.capabilities?.includes('notebook-spaces-v1')){
        try{await store.book.sync(this.api.bind(this),legacy);}
        catch(e){
          if(legacy.length)throw e;
          bookError=e.name==='TimeoutError'||e instanceof TypeError?'记事本连接中断，已保留本机修改':e.message;
        }
      }else if(legacy.length||store.book.pending()){
        bookError='服务器尚未升级工作空间，笔记已保留在本机';
        if(legacy.length)throw Error(bookError);
      }
      // Do not remove legacy fields until the separate notebook revision is durable.
      if(legacy.length)remote.document={...actualRemote,tasks:store.book.strip(actualRemote.tasks)};
      if(base)base.tasks=store.book.strip(base.tasks);
    }
    const snapshot=store.snapshot(),local=documentOf(snapshot);
    if((route==='/sync/v2'||hasNotes(local)||hasNotes(remote.document))&&!remote.capabilities?.includes('task-notes-v1'))
      throw Error('服务器尚未升级记事本，同步已暂停，本机修改已保留');
    if(hasNotes(local)||hasNotes(remote.document))route='/sync/v2';
    if(remote.user?.id===this.user.id&&!equal(remote.user,this.user)){this.user=remote.user;this.saveSession();}
    if(!Number.isSafeInteger(remote.version)||remote.version<0)throw new Error('云端版本格式无效');
    if(choice&&(!this.conflict||remote.version!==this.conflict.remoteVersion||!equal(local,this.conflict.local)))throw new Error('数据已变化，请重新同步并确认冲突');
    if(choice&&resolution&&resolution.id!==this.conflict.id)throw Error('冲突已更新，请重新选择');
    const merged=mergeDocuments(base,local,remote.document,choice,resolution?.decisions);
    if(merged.conflicts.length&&!choice){
      const unchanged=this.conflict?.remoteVersion===remote.version&&equal(this.conflict.local,local);
      this.conflict={id:unchanged?this.conflict.id:crypto.randomUUID(),names:merged.conflicts,notes:merged.noteConflicts,local,remoteVersion:remote.version};
      this.lastError='存在冲突，请在账号与同步中选择保留版本';return this.status();
    }
    if(!equal(local,merged.document)){
      // Confirm local data is valid before publishing to the server.
      validateDocument(merged.document);
    }
    this.busyWrite=true;
    try{
      if(!equal(actualRemote,merged.document))await this.api(route,{version:remote.version,document:merged.document},'PUT');
      if(route==='/sync/v2'&&!store.meta('notesProtocol',false))store.setMeta('notesProtocol',true);
      if(!equal(local,merged.document))store.applyCloud(merged.document,snapshot.version);
      if(!equal(store.meta('cloudBase',null),merged.document))store.setMeta('cloudBase',merged.document);
      this.conflict=null;this.lastError=bookError;if(!bookError)this.lastSync=new Date().toISOString();
    }finally{this.busyWrite=false;}
    return this.status();
  }
}
module.exports={Cloud,DEFAULT_URL};
