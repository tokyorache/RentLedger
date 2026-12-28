// Approved Liquid Glass background for installation icons only.
import {mark,foreground} from './brand-geometry.mjs';
const defs=`<defs>
 <linearGradient id="glass" x1="0%" y1="0%" x2="95%" y2="100%"><stop stop-color="#34383c"/><stop offset=".29" stop-color="#1b1e20"/><stop offset=".67" stop-color="#17191b"/><stop offset="1" stop-color="#25282a"/></linearGradient>
 <radialGradient id="light" cx="9%" cy="5%" r="67%"><stop stop-color="#f2f4f6" stop-opacity=".47"/><stop offset=".22" stop-color="#c1c6ca" stop-opacity=".17"/><stop offset=".54" stop-color="#777e84" stop-opacity=".055"/><stop offset="1" stop-color="#777e84" stop-opacity="0"/></radialGradient>
 <radialGradient id="floor" cx="18%" cy="75%" r="74%"><stop stop-color="#a8acb0" stop-opacity=".13"/><stop offset="1" stop-color="#a8acb0" stop-opacity="0"/></radialGradient>
 <linearGradient id="wave" x1="0%" y1="0%" x2="100%" y2="100%"><stop stop-color="#899096" stop-opacity=".015"/><stop offset=".55" stop-color="#8f9499" stop-opacity=".13"/><stop offset="1" stop-color="#8f9499" stop-opacity=".015"/></linearGradient>
 <linearGradient id="edge" x1="0%" y1="0%" x2="95%" y2="100%"><stop stop-color="#f3f5f7" stop-opacity=".64"/><stop offset=".24" stop-color="#c6cacf" stop-opacity=".22"/><stop offset=".57" stop-color="#8a8f94" stop-opacity=".065"/><stop offset="1" stop-color="#b3b7bc" stop-opacity=".22"/></linearGradient>
 <filter id="soft" x="-25%" y="-25%" width="150%" height="150%"><feGaussianBlur stdDeviation=".52"/></filter>
 <clipPath id="tile"><rect x=".3" y=".3" width="63.4" height="63.4" rx="14.1"/></clipPath>
 </defs>`;
export function artwork(size,scale,rounded=false,maskable=false){
 const rim=maskable?'':`<rect x=".5" y=".5" width="63" height="63" rx="14.1" fill="none" stroke="url(#edge)" stroke-width=".28"/>`;
 const glass=`<rect width="64" height="64" fill="url(#glass)"/><rect width="64" height="64" fill="url(#light)"/><rect width="64" height="64" fill="url(#floor)"/><g filter="url(#soft)"><path d="M-5 34 C8 23 23 27 36 14 S52 4 70 9 V25 C55 27 48 36 33 37 S9 41 -5 49Z" fill="#121416" opacity=".34"/><path d="M-5 44 C8 35 17 33 34 29 S56 25 68 13 V29 C47 37 40 43 23 48 S6 51 -5 56Z" fill="url(#wave)"/><path d="M-6 54 C10 43 22 51 35 43 S54 35 70 39 V52 C56 47 45 53 33 61 S9 63 -6 65Z" fill="#a0a5aa" opacity=".045"/></g>`;
 const body=`<g ${maskable?'':'clip-path="url(#tile)"'}>${glass}</g>${rim}`;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">${defs}<rect width="64" height="64" ${rounded?'rx="14.1"':''} fill="#101112"/>${body}<g fill="${foreground}" transform="translate(32 32) scale(${scale}) translate(-32 -32)">${mark}</g></svg>`;
}
