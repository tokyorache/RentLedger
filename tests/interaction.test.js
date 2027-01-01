import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installInteractionPolicy} from '../interaction.js';
function setup({matches=false,ios=false}={}){
 const root={dataset:{},installed:false,toggleAttribute(name,value){assert.equal(name,'data-installed');this.installed=value;}};
 const doc=new EventTarget();doc.documentElement=root;
 const mode=new EventTarget();mode.matches=matches;
 const win={navigator:{standalone:ios},matchMedia:q=>{assert.equal(q,'(display-mode: standalone)');return mode;}};
 installInteractionPolicy(doc,win);
 return {root,mode,doc,win,fire:(type,attrs={})=>{const event=new Event(type,{cancelable:true});Object.assign(event,attrs);doc.dispatchEvent(event);return event.defaultPrevented;}};
}
test('RC10: ordinary tabs keep page gesture defaults; installed mode is detected dynamically',()=>{
 const {root,mode,fire}=setup();
 assert.equal(root.installed,false);assert.equal(fire('gesturestart'),false);assert.equal(fire('gesturechange'),false);
 mode.matches=true;mode.dispatchEvent(new Event('change'));
 assert.equal(root.installed,true);assert.equal(fire('gesturestart'),true);assert.equal(fire('gesturechange'),true);
 mode.matches=false;mode.dispatchEvent(new Event('change'));
 assert.equal(root.installed,false);assert.equal(fire('gesturechange'),false);
});
test('RC10: iOS standalone fallback cancels page gestures without intercepting scroll, input or shortcuts',()=>{
 const {root,fire}=setup({ios:true});
 assert.equal(root.installed,true);assert.equal(fire('gesturestart'),true);
 for(const type of ['touchstart','touchmove','touchend','wheel','dblclick','paste','copy','input','keydown'])assert.equal(fire(type),false,type);
});
test('RC10: pointer and keyboard modality are independent of focus and never cancel actions',()=>{
 const {root,fire}=setup();
 assert.equal(fire('pointerdown'),false);assert.equal(root.dataset.input,'pointer');
 assert.equal(fire('keydown',{key:'Tab'}),false);assert.equal(root.dataset.input,'keyboard');
 fire('pointerdown');fire('keydown',{key:'v',metaKey:true});assert.equal(root.dataset.input,'pointer');
});
test('RC10: shell styles preserve keyboard focus, neutral active tabs and editable selection',()=>{
 const css=readFileSync(new URL('../graphite.css',import.meta.url),'utf8');
 for(const nav of ['g-side','g-bottom'])assert.match(css,new RegExp('\\[data-graphite\\] \\.'+nav+' button\\.active \\{box-shadow:none\\}'));
 assert.match(css,/:focus-visible \{outline:2px solid var\(--color-focus\)!important/);
 assert.match(css,/\[data-input=pointer\] :focus \{outline:none!important\}/);
 assert.match(css,/body \{-webkit-user-select:none;user-select:none/);
 assert.match(css,/input,textarea,select,\[contenteditable\][^\n]*user-select:text/);
 assert.match(css,/@media \(display-mode:standalone\)\s*\{\s*html\[data-graphite\] \{touch-action:pan-x pan-y\}/);
 assert.match(css,/html\[data-graphite\]\[data-installed\] \{touch-action:pan-x pan-y\}/);
 const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
 assert.doesNotMatch(html,/user-scalable|maximum-scale|minimum-scale/);
});

test('Graphite: neutral focus and drop states without a second field shadow',()=>{
 const base=readFileSync(new URL('../styles.css',import.meta.url),'utf8');
 const skin=readFileSync(new URL('../graphite.css',import.meta.url),'utf8');
 for(const css of [base,skin]){
  assert.match(css,/--color-focus:var\(--muted\)/);
  assert.match(css,/--color-focus-ring:var\(--color-focus\)/);
  assert.doesNotMatch(css,/:focus(?:-visible|-within)?[^{}]*\{[^}]*(?:accent|green|#82dcc4|box-shadow:0 0)/);
 }
 assert.match(skin,/\.im-drop\.im-over\{border-color:var\(--muted\)/);
 assert.match(skin,/\.gac-search,\.ss-search[^{}]+:has\(:is\(input,select\):focus-visible\)/);
});
test('Graphite: replacement checkbox stays square within a full tap target',()=>{
 const css=readFileSync(new URL('../graphite.css',import.meta.url),'utf8');
 assert.match(css,/\.bk-agree\{[^}]*min-height:var\(--tap\)/);
 assert.match(css,/\.bk-agree input\{[^}]*width:18px;height:18px;min-height:0;/);
});
