// Developer-only generator. Requires sharp in the local development environment.
// The application, CI, and release build use the committed static assets.
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {artwork,normalScale,maskableScale,faviconScale} from './brand-geometry.mjs';
const require=createRequire(import.meta.url);
const sharp=require('sharp');
const root=fileURLToPath(new URL('../',import.meta.url));
const write=(p,s)=>writeFileSync(join(root,p),s);
async function pixels(size,scale,rounded=false){
 return sharp(Buffer.from(artwork(size*4,scale,rounded))).resize(size,size,{kernel:'lanczos3'}).png().toBuffer();
}
for(const [file,size,scale] of [['icon-192.png',192,normalScale],['icon-512.png',512,normalScale],['icon-maskable-512.png',512,maskableScale],['apple-touch-icon.png',180,normalScale]]){
 const png=await sharp(await pixels(size,scale)).removeAlpha().png().toBuffer();
 write(file,png);
}
write('icon.svg',artwork(64,faviconScale,true)+'\n');
// ICO stores individual PNG entries with a proper size directory.
const sizes=[16,32,48];
const images=await Promise.all(sizes.map(s=>pixels(s,faviconScale,true)));
const dir=Buffer.alloc(6+16*sizes.length);
dir.writeUInt16LE(1,2);dir.writeUInt16LE(sizes.length,4);
let offset=dir.length;
for(const [i,s] of sizes.entries()){
 const o=6+i*16;dir[o]=s;dir[o+1]=s;dir.writeUInt16LE(1,o+4);dir.writeUInt16LE(32,o+6);
 dir.writeUInt32LE(images[i].length,o+8);dir.writeUInt32LE(offset,o+12);
 offset+=images[i].length;
}
write('favicon.ico',Buffer.concat([dir,...images]));
