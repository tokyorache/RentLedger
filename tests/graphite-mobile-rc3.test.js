import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
const styles=read('styles.css'), graphite=read('graphite.css'), html=read('index.html');
const rule=(css,selector)=>css.match(new RegExp(selector.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*\\{([^}]*)\\}'))?.[1]??'';

test('RC3: skip link остаётся в порядке Tab, скрывается клипом и открывается только при видимом фокусе',()=>{
 const hidden=rule(styles,'.skip-link'), visible=rule(styles,'.skip-link:focus-visible');
 assert.match(hidden,/width:1px;height:1px/);assert.match(hidden,/clip-path:inset\(50%\)/);assert.match(hidden,/pointer-events:none/);
 assert.match(visible,/clip-path:none/);assert.match(visible,/pointer-events:auto/);
 assert.doesNotMatch(styles,/\.skip-link:focus\s*\{/);
 assert.match(html,/<a class="skip-link" href="#mainContent">/);assert.match(html,/<main id="mainContent" tabindex="-1">/);
 assert.match(styles,/\.skip-link\{left:calc\(12px \+ var\(--safe-left\)\);top:calc\(12px \+ var\(--safe-top\)\)\}/);
});
test('RC3: mobile active selection uses neutral background, not legacy inset shadow; keyboard focus remains',()=>{
 assert.match(rule(graphite,'[data-graphite] .g-bottom button.active'),/box-shadow:none/);
 assert.match(graphite,/\.g-bottom button\.active,.*\{background:var\(--picked\)/);
 assert.match(rule(graphite,'[data-graphite] :focus-visible'),/outline:2px solid var\(--color-focus\)/);
 assert.match(rule(graphite,'[data-graphite] .g-bottom button:focus-visible'),/outline-offset:-3px/);
});
test('RC3: mobile reserves fixed navigation and safe area once; desktop padding unchanged',()=>{
 const mobile=graphite.slice(graphite.indexOf('@media(max-width:650px)'),graphite.indexOf('@media(max-width:360px)'));
 assert.match(mobile,/html\[data-graphite\] body \{padding-bottom:0\}/);
 assert.match(mobile,/--g-bottom-reserve:calc\(76px \+ max\(10px,var\(--safe-bottom\)\)\)/);
 assert.match(mobile,/\.workspace \{[^{]*var\(--g-bottom-reserve\)/);
 assert.match(mobile,/\.g-bottom \{[^{]*bottom:max\(10px,var\(--safe-bottom\)\)/);
 assert.match(graphite,/\.workspace \{[^{]*padding:calc\(24px \+ var\(--safe-top\)\) max\(24px,var\(--safe-right\)\) 22px 24px/);
});
