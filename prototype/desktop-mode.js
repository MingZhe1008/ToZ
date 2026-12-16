if(window.toz?.platform==='darwin')document.documentElement.classList.add('mac');
if(['win32','darwin','linux'].includes(window.toz?.platform)&&['main','settings'].includes(window.toz.surface)){
  window.tozForma=import('../desktop/forma.mjs');
}
if(window.toz){document.documentElement.classList.add('desktop',`desktop-${window.toz.surface}`);const initial=window.toz.read();document.documentElement.dataset.theme=initial.ok&&initial.snapshot.dark===false?'light':'dark';}
