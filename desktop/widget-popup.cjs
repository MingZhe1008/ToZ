const {BrowserWindow,Menu,screen}=require('electron');
const path=require('node:path');
let current;

// A separate surface keeps every command accessible even in the 68px mini window.
async function showWidgetMenu(owner,items,dark,{reduceTransparency:solid,fontFamily,textSize}){
  if(current){current.destroy();return;}
  const bounds=owner.getBounds();
  const area=screen.getDisplayMatching(bounds).workArea;
  // A newly created popup does not inherit the widget's current page zoom.
  const zoomFactor=owner.webContents.getZoomFactor();
  const scaled=value=>Math.ceil(value*zoomFactor);
  const width=Math.min(scaled(232),area.width);
  const height=Math.min(scaled(16+items.reduce((h,item)=>h+(item.type==='separator'?11:36),0)),area.height);
  const x=Math.max(area.x,Math.min(bounds.x+bounds.width-width-scaled(12),area.x+area.width-width));
  const y=Math.max(area.y,Math.min(bounds.y+scaled(50),area.y+area.height-height));
  const popup=new BrowserWindow({
    x,y,width,height,show:false,frame:false,transparent:true,resizable:false,skipTaskbar:true,
    alwaysOnTop:owner.isAlwaysOnTop(),autoHideMenuBar:true,backgroundColor:'#00000000',
    webPreferences:{preload:path.join(__dirname,'widget-popup-preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}
  });
  current=popup;
  const close=()=>{if(!popup.isDestroyed())popup.destroy();};
  owner.once('hide',close);
  owner.once('closed',close);
  popup.once('blur',close);
  popup.once('closed',()=>{
    owner.removeListener('hide',close);
    owner.removeListener('closed',close);
    if(current===popup)current=null;
  });
  const wc=popup.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));
  wc.on('will-navigate',event=>event.preventDefault());
  wc.ipc.once('choose',(_,index)=>{
    const item=items[index];
    close();
    if(Number.isInteger(index)&&item?.enabled!==false&&item?.click&&!owner.isDestroyed()){
      item.click({checked:!item.checked});
    }
  });
  try{
    await popup.loadFile(path.join(__dirname,'widget-popup.html'));
    if(popup.isDestroyed())return;
    wc.setZoomFactor(zoomFactor);
    wc.send('menu',{dark,solid,fontFamily,textSize,items:items.map(({label,type,checked,enabled})=>({label,type,checked,enabled}))});
    popup.show();
  }catch(error){
    if(popup.isDestroyed())return;
    close();
    if(!owner.isDestroyed())Menu.buildFromTemplate(items).popup({window:owner});
  }
}
module.exports={showWidgetMenu};
