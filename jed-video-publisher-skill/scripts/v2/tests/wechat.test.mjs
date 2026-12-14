import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {validateWechatChannelsPackage} from '../../lib/content-package.mjs';
import {requiredGates} from '../lib/model.mjs';

const source=fs.readFileSync(new URL('../platforms/wechat-channels.mjs',import.meta.url),'utf8');
const policy={nickname:'测试频道',hideLocation:true};
function editor({nickname=policy.nickname,ai='选择视频标注',duplicate=false,site='https://channels.weixin.qq.com'}={}) {
  const clicks=[];
  const el=(innerText,act=()=>{})=>({innerText,isConnected:true,scrollIntoView(){},
    click(){clicks.push(innerText);act();},getBoundingClientRect:()=>({width:70,height:30})});
  const aiField=el(ai), loc=el('默认城市');
  const select=el('含AI生成内容',()=>{aiField.innerText='含AI生成内容';});
  const controls={
    '.mark-tag-select .select-display':[aiField],
    '.mark-tag-options .mark-tag-option':duplicate?[select,select]:[el('无需标注'),select],
    '.post-position-wrap .position-display-wrap':[loc],
    '.location-filter-wrap .location-item':[el('不显示位置',()=>{loc.innerText='不显示位置';})]
  };
  const shadowRoot={querySelectorAll:s=>controls[s]||[]};
  const document={querySelectorAll:s=>s==='*'?[{shadowRoot}]:s==='.account-info'?[el(nickname),el(nickname)]:[]};
  const page=vm.createContext({document,location:{origin:site,pathname:'/platform/post/create'},
    getComputedStyle:()=>({display:'block',visibility:'visible'}),setTimeout:fn=>fn()});
  const ctx=vm.createContext({pkg:{wechatDeclareAI:true},wechatSettings:policy,typedBlocker:(code,reason,opts)=>({code,reason,...opts}),
    cdp:async (name,args)=>({result:{value:await vm.runInContext(args.expression,page)}})});
  vm.runInContext(source,ctx);
  return {ctx,clicks};
}

test('WeChat verifies page account and preserves an incompatible declaration',async()=>{
  for(const args of [{nickname:'别的频道'},{ai:'内容为转载'},{site:'https://example.org'}]){
    const {ctx,clicks}=editor(args);
    assert.equal((await ctx.wechatFormStatus('apply')).ok,false);
    assert.deepEqual(clicks,[]);
  }
  const {ctx,clicks}=editor({duplicate:true});
  assert.equal((await ctx.wechatFormStatus('apply')).ok,false);
  assert.deepEqual(clicks,['选择视频标注']);
});

test('read-only inspection cannot set flags, apply and re-read verify exact controls',async()=>{
  const {ctx,clicks}=editor();
  assert.equal((await ctx.wechatFormStatus()).ok,false);
  assert.deepEqual(clicks,[]);
  assert.equal((await ctx.wechatFormStatus('apply')).ok,true);
  assert.equal((await ctx.wechatFormStatus()).ok,true);
  assert.equal((await ctx.wechatFormStatus('apply')).ok,true);
  assert.deepEqual(clicks,['选择视频标注','含AI生成内容','默认城市','不显示位置']);
  assert.ok(requiredGates('wechat_channels').includes('settings'));
});

test('no AI selection by default and text booleans are invalid',async()=>{
  const {ctx,clicks}=editor();
  ctx.pkg={};
  ctx.wechatSettings={};
  assert.equal((await ctx.wechatFormStatus('apply')).ok,true);
  assert.deepEqual(clicks,[]);
  const errors=validateWechatChannelsPackage({title:'测试',wechatDescription:'测试',wechatTags:['测试'],wechatDeclareAI:'false'});
  assert.ok(errors.some(x=>x.includes('wechatDeclareAI')));
});

test('foreign text or unverified in-flight upload cannot establish draft ownership',()=>{
  const {ctx}=editor();
  for(const uploading of [false,true]){
    assert.equal(ctx.wechatDraftIdentity(!uploading,uploading,'other','ours',true),false);
    assert.equal(ctx.wechatDraftIdentity(!uploading,uploading,'','ours',false),false);
    assert.equal(ctx.wechatDraftIdentity(!uploading,uploading,'','ours',true),true);
    assert.equal(ctx.wechatDraftIdentity(!uploading,uploading,'ours','ours',false),true);
  }
  assert.equal(ctx.wechatDraftIdentity(false,false,'','ours',false),true);
});

test('late cover editor can be used before upload completes and stops on account change',async()=>{
  const {ctx}=editor();
  const state=(editable,match=true)=>({gates:{authenticated:{ok:match},draftIdentity:{ok:true},noBlockingDialog:{ok:true},
    video:{ok:false,evidence:{uploading:true}},cover:{ok:false,evidence:{editable}}}});
  let polls=0;
  ctx.wait=async()=>{};
  ctx.activateWechatLifecycle=async()=>{};
  ctx.inspectWechatChannels=async()=>state(++polls===3);
  const result=await ctx.waitForWechatCovers(state(false));
  assert.equal(polls,3);
  assert.ok(result.gates.cover.evidence.editable);
  assert.equal(result.gates.video.ok,false);
  ctx.inspectWechatChannels=async()=>state(true,false);
  assert.ok((await ctx.waitForWechatCovers(state(false))).blocker.requiresUser);
  ctx.inspectWechatChannels=async()=>state(false);
  assert.ok((await ctx.waitForWechatCovers(state(false))).blocker.retryable);
});
