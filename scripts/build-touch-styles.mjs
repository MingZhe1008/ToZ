import fs from 'node:fs';
import path from 'node:path';
import {build} from 'esbuild';

// Android serves only bundled assets. Resolve the desktop imports, logo and
// nested rules here so both targets can use the same stylesheet offline.
export async function buildTouchStyles(root, output) {
  fs.copyFileSync(path.join(root,'web/web.css'),path.join(output,'web.css'));
  await build({
    entryPoints:[path.join(root,'mobile/mobile.css')],
    outfile:path.join(output,'mobile.css'),
    bundle:true, target:'chrome105',
    assetNames:'[name]', loader:{'.svg':'file','.png':'file'}
  });
}

// Keep the prototype menu and sample date out of the first WebView/browser paint.
export function withTouchShell(html) {
  return html.replace('<html lang="zh-CN">','<html lang="zh-CN" class="desktop web-starting">')
    .replaceAll('="./icon.svg"','="./icon.png"')
    .replace('</head>','<link rel="stylesheet" href="./mobile.css"><link rel="stylesheet" href="./web.css"></head>')
    .replace('<body>','<body><main id="web-loading" class="web-loading" role="status"><h1>ToZ</h1><p>正在打开你的工作台…</p></main>');
}
