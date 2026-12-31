import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {mark,halfPath,artwork,leftVertex,apex,tangent,horizontal,circle,leftCut,rightCut,slope,cutSlope,cutY,radius,maskableScale,normalScale,faviconScale} from '../scripts/brand-geometry.mjs';



const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const txt=p=>read(p).toString('utf8');
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);

test('Brand: straight slopes and circular fillets meet tangentially with no corner kink',()=>{
 near(tangent.y-leftVertex.y,slope*(tangent.x-leftVertex.x));
 near(leftCut.y-leftVertex.y,slope*(leftCut.x-leftVertex.x));
 near(rightCut.y-leftVertex.y,slope*(64-leftVertex.x-rightCut.x));
 near(Math.hypot(tangent.x-circle.x,tangent.y-circle.y),radius);
 near((tangent.x-circle.x)*(apex.x-leftVertex.x)+(tangent.y-circle.y)*(apex.y-leftVertex.y),0);
 near(horizontal.x,circle.x);
 near(circle.y-horizontal.y,radius);
 assert.ok(leftCut.x>tangent.x&&rightCut.x<64-tangent.x);
 near((leftCut.y-rightCut.y)/(leftCut.x-rightCut.x),cutSlope);
 near(leftCut.y+cutSlope*(32-leftCut.x),cutY);
 assert.ok(64-2*cutY>0);
 assert.ok(halfPath.includes('A3.2 3.2'));
 assert.ok(mark.endsWith('transform="rotate(180 32 32)"/>'));
});
test('Brand: maskable mark fits within the 40% safe circle even at bounding-box corners',()=>{
 const halfWidth=32-circle.x+radius,halfHeight=32-horizontal.y;
 assert.ok(Math.hypot(halfWidth,halfHeight)*maskableScale<64*.4);
 assert.ok(normalScale>maskableScale);
});
test('Brand: all displayed symbols use the same path; RAISKY outlines remain unchanged',()=>{
 const html=txt('index.html');
 assert.equal(html.split(mark).length,3);
 assert.ok(txt('404.html').includes(mark));
 assert.equal(txt('icon.svg'),artwork(64,faviconScale,true)+'\n');
 const wordmarks=[...html.matchAll(/<svg class="g-wordmark"[^]*?<\/svg>/g)].map(m=>m[0]);
 assert.equal(wordmarks.length,2);
 for(const wordmark of wordmarks)assert.equal(createHash('sha256').update(wordmark).digest('hex'), 'fc280241403fcdec0a6efb6d013a4e005f1434cb13ec38c05b31da0f47e42485');
});
function pngSize(data){
 assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
 assert.equal(data.subarray(12,16).toString(),'IHDR');
 return [data.readUInt32BE(16),data.readUInt32BE(20)];
}
test('Brand: PNGs have exact required dimensions, ICO has 16/32/48 and valid PNG entries',()=>{
 for(const [p,size] of [['icon-192.png',192],['icon-512.png',512],['icon-maskable-512.png',512],['apple-touch-icon.png',180]]){
  const b=read(p);assert.deepEqual(pngSize(b),[size,size]);assert.equal(b[25],2,p+' must be opaque RGB');
 }
 const ico=read('favicon.ico');
 assert.deepEqual([ico.readUInt16LE(0),ico.readUInt16LE(2),ico.readUInt16LE(4)],[0,1,3]);
 for(const [i,size] of [16,32,48].entries()){
  const entry=6+i*16,offset=ico.readUInt32LE(entry+12),length=ico.readUInt32LE(entry+8);
  assert.deepEqual([ico[entry],ico[entry+1]],[size,size]);
  assert.deepEqual(pngSize(ico.subarray(offset,offset+length)),[size,size]);
 }
});
test('Brand: manifest is relative with separate maskable icon; all icon URLs are available offline',()=>{
 const m=JSON.parse(txt('manifest.webmanifest'));
 assert.deepEqual([m.id,m.scope,m.start_url],['./','./','./']);
 assert.deepEqual(m.icons.map(i=>[i.sizes,i.purpose]),[['192x192','any'],['512x512','any'],['512x512','maskable']]);
 const sw=txt('sw.js');
 for(const path of [...m.icons.map(i=>i.src.split('?')[0]),'./manifest.webmanifest','./apple-touch-icon.png','./icon.svg','./favicon.ico'])assert.ok(sw.includes("'"+path+"'"),path);
 assert.match(txt('index.html'),/rel="apple-touch-icon" sizes="180x180" href="\.\/apple-touch-icon\.png\?v=136"/);
 assert.ok(m.icons.every(i=>i.src.endsWith('?v=136')));
 assert.match(sw,/rg-analytics-shell-v142-mvp/);
});

test('Brand: installed icon assets match the approved flat fallback pack exactly',()=>{
 assert.equal(createHash('sha256').update(read('icon.svg')).digest('hex'),'8a318d3abcf8e2642ecab9a100bcdc95999042cbbdd61db520e6ffffa4c8e939','icon.svg');
 assert.equal(createHash('sha256').update(read('favicon.ico')).digest('hex'),'4646d2b53c474e7c87b44323bec4c724a5f1f662fa6f0dd8bf8574c62b030fab','favicon.ico');
 assert.equal(createHash('sha256').update(read('icon-192.png')).digest('hex'),'1916ec2348f541baa42cb34baac472adcd9662c59e44f58b0400c3d38f637a78','icon-192.png');
 assert.equal(createHash('sha256').update(read('icon-512.png')).digest('hex'),'f0a665b5e2811304f100cf214746277543ada71625db94d2e5c99c58dd3ad037','icon-512.png');
 assert.equal(createHash('sha256').update(read('icon-maskable-512.png')).digest('hex'),'4dc23fad7c819772f3357a0711649b4e15a4dad95805fac4caff7a7b446591c3','icon-maskable-512.png');
 assert.equal(createHash('sha256').update(read('apple-touch-icon.png')).digest('hex'),'da790145b0149c2c2d28126f6360b1391b6d7ce4179b82aba6e85106f99174f5','apple-touch-icon.png');
});
