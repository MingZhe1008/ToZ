import path from 'node:path';
import {build} from 'esbuild';

// Android serves only bundled assets. Resolve the desktop imports, logo and
// nested rules here so both targets can use the same stylesheet offline.
export async function buildTouchStyles(root, output) {
  await build({
    entryPoints:[path.join(root,'mobile/mobile.css')],
    outfile:path.join(output,'mobile.css'),
    bundle:true, target:'chrome105',
    assetNames:'[name]', loader:{'.svg':'file','.png':'file'}
  });
}
