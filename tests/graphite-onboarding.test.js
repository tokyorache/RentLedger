import test from 'node:test';
import assert from 'node:assert/strict';
import {createOnboarding,ONBOARDING_KEY,onboardingMarkup} from '../views/onboarding.js';
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),map};};
test('new installation shows progress; existing installations are not interrupted',()=>{
 let s=storage(),ob=createOnboarding(s);assert.deepEqual(ob.progress([],[]),{visible:true,session:false,financial:false});
 assert.equal(s.map.size,1);assert.equal(s.getItem(ONBOARDING_KEY),'active');
 s=storage();ob=createOnboarding(s,true);assert.equal(ob.progress([],[]).visible,false);assert.equal(s.getItem(ONBOARDING_KEY),'done');
});
test('progress uses actual records, persists after reload, accepts either order, completes automatically',()=>{
 const s=storage();let ob=createOnboarding(s);assert.equal(ob.progress([], [{}]).financial,true);ob=createOnboarding(s,true);
 assert.deepEqual(ob.progress([], [{}]),{visible:true,session:false,financial:true});
 assert.equal(ob.progress([{}],[{}]).visible,false);assert.equal(createOnboarding(s).progress([],[]).visible,false);
});
test('skipping is persistent and respected across existing tabs; unreadable storage does not force welcome',()=>{
 const s=storage(),a=createOnboarding(s),b=createOnboarding(s);a.finish();assert.equal(b.progress([],[]).visible,false);
 assert.equal(createOnboarding({getItem(){throw Error('blocked');}}).progress([],[]).visible,false);
});
test('welcome uses only existing import and backup navigation, progress is accessible',()=>{
 const html=onboardingMarkup({session:false,financial:false});assert.match(html,/Добро пожаловать/);assert.match(html,/data-go-dismiss/);assert.match(html,/data-open-page="sessions" data-focus-import="true"/);assert.match(html,/data-open-page="finance" data-focus-import="true"/);assert.match(html,/data-open-page="backups"/);assert.match(html,/role="progressbar"[^>]+aria-valuenow="0"/);
 const partial=onboardingMarkup({session:true,financial:false});assert.match(partial,/1 из 2/);assert.doesNotMatch(partial,/data-open-page="sessions"/);assert.match(partial,/data-open-page="finance"/);
});
