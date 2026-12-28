// Fixed-version, deterministic browser build. Retain the source ES modules for tests.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../',import.meta.url));
const buildPath = process.env.RENTLEDGER_ESBUILD_MODULE || 'esbuild-wasm';
const esbuild = require(buildPath);
assert.equal(esbuild.version,'0.21.5');
const result = await esbuild.build({
  absWorkingDir:root, entryPoints:['app.js'], bundle:true, platform:'browser',
  format:'esm', target:'es2022', charset:'utf8', legalComments:'inline',
  outfile:'app.bundle.js', write:false, metafile:true, logLevel:'silent'
});
// rg-core is intentionally UMD. The existing browser bridge reads globalThis.RGCore;
// its CommonJS fallback is for Node tests. These two expected warnings are specific
// to this bridge. Any new warning must be reviewed.
const allowed = new Set(['commonjs-variable-in-esm:rg-core.js?v=12',
                         'import-is-undefined:core.js?v=12']);
for(const w of result.warnings){
  assert.ok(allowed.has(w.id+':'+w.location?.file),JSON.stringify(w));
}
assert.equal(result.outputFiles.length,1);
const [output] = Object.values(result.metafile.outputs);
assert.deepEqual(output.imports,[],'browser bundle must have no external imports');
assert.ok(Object.keys(result.metafile.inputs).some(path=>path.startsWith('rg-core.js?')));
const bytes = Buffer.from(result.outputFiles[0].contents);
const target = new URL('../app.bundle.js',import.meta.url);
if(process.argv.includes('--check')){
  assert.ok(bytes.equals(readFileSync(target)),'stale or modified app.bundle.js; rebuild and refresh integrity');
  console.log('Reproduced exact app.bundle.js ('+bytes.length+' bytes)');
}else{
  writeFileSync(target,bytes);
  console.log('Built app.bundle.js ('+bytes.length+' bytes)');
}
