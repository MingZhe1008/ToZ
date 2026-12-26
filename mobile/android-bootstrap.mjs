// Keep the prototype hidden until the native bridge and renderer are both ready.
const loading=document.querySelector('#web-loading');
try {
  await import('./app.mjs');
  loading.remove();
} catch {
  loading.querySelector('p').textContent='工作台未能打开。请保留应用数据，检查设备存储空间后重试。';
  const retry=document.createElement('button');
  retry.textContent='重新加载';
  retry.onclick=()=>location.reload();
  loading.append(retry);
  document.body.replaceChildren(loading);
} finally {
  document.documentElement.classList.remove('web-starting');
}
