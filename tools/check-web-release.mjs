import {readFile, readdir, stat, unlink} from 'node:fs/promises';
import {resolve, join} from 'node:path';
import {createHash} from 'node:crypto';

const directory=resolve(process.argv[2]||'dist');
const modelRoot=join(directory,'models.local');
let manifest;
try{manifest=JSON.parse(await readFile(join(modelRoot,'manifest.json'),'utf8'));}
catch{throw new Error('Release blocked: ONNX manifest/weights are not supplied. Configure the model assets before publishing; no basic-rule fallback is enabled.');}
for(const key of ['backbone','temporal']){
 const asset=manifest[key];
 if(!asset||!/^[a-zA-Z0-9_-]+\.onnx$/.test(asset.url))throw new Error('Invalid ONNX asset manifest');
 const bytes=await readFile(join(modelRoot,asset.url));
 if(createHash('sha256').update(bytes).digest('hex')!==asset.sha256)throw new Error(`ONNX hash mismatch: ${key}`);
}
const assets=await readdir(join(directory,'assets'));
for(const test of [/^cut\.worker-.*\.js$/, /^ort-wasm.*\.wasm$/, /^ort-wasm.*\.mjs$/]){
 if(!assets.some(name=>test.test(name)))throw new Error('Missing browser runtime asset: '+test);
}
// This unrelated research model is never used by the shot-boundary runtime.
const unrelated=join(modelRoot,'cinescale-research.h5');
if(process.argv.includes('--prune-research')){
 try{await stat(unrelated);await unlink(unrelated);}catch(error){if(error.code!=='ENOENT')throw error;}
}
console.log(JSON.stringify({onnxModel:manifest.id,hashes:'verified',runtimeAssets:'present',publicDistributionPermission:'not established by this check'}));
