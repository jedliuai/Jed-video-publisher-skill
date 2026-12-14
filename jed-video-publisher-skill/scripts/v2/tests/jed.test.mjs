import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {parsePublisherArgs} from '../lib/cli-args.mjs';
import {isUserControl} from '../lib/ego-output.mjs';
import {PLATFORMS,requiredGates,evaluateObservation,classifyVerdict} from '../lib/model.mjs';
import {CONFIG_PLATFORMS} from '../../lib/config.mjs';
import {validateCommonPackage,validateWechatChannelsPackage} from '../../lib/content-package.mjs';
const source = path => fs.readFileSync(new URL(path,import.meta.url),'utf8');
const core=source('../ego/core.mjs');
const four=['douyin','bilibili','wechat_channels','youtube'];

test('missing author credit blocks the package',()=>{
  assert.ok(validateCommonPackage({title:'测试',bilibiliDescription:'片头作者 @XXX、@XXX'}).length);
  assert.deepEqual(validateCommonPackage({title:'测试',bilibiliDescription:'片头作者 @Jed'}),[]);
});

test('only explicitly selected supported platforms can run',()=>{
  const args=(...items)=>parsePublisherArgs(['--package','local.json',...items],{
    PLATFORMS,UsageError:Error,loadConfig:()=>({availablePlatforms:four,defaultPlatforms:four})});
  assert.deepEqual([...PLATFORMS].sort(),[...four].sort());
  assert.deepEqual([...CONFIG_PLATFORMS].sort(),[...four].sort());
  assert.deepEqual(args('--platforms','douyin,bilibili').platforms,['douyin','bilibili']);
  for (const bad of [[],['extra'],['--platforms','douyin,extra'],['--platforms',','],['extra','--platform','douyin']])
    assert.throws(()=>args(...bad));
});

function handoff(platform, label, earlyHandoff=false) {
  const listeners=[];
  let button;
  class Element {
    matches(){return true;}
    getAttribute(){return null;}
    style={};
    addEventListener(type,handler){this.handler=handler;}
    remove(){this.isConnected=false;button=null;}
  }
  const document={
    addEventListener(type,fn){if(type==='click')listeners.push(fn);},
    createElement:()=>new Element(),
    getElementById:()=>button,
    body:{appendChild(el){button=el;el.isConnected=true;}}
  };
  const page=vm.createContext({window:{},Element,document,setTimeout:fn=>fn()});
  const ctx=vm.createContext({platform,earlyHandoff,phase:'verify',taskName:'test',cliLog:()=>{},
    js:code=>Promise.resolve(vm.runInContext(code,page)),handoffGates:requiredGates(platform)});
  vm.runInContext(core,ctx);
  function event(target,isTrusted){
    const e={target,isTrusted,preventDefault(){this.stopped=true;},stopImmediatePropagation(){}};
    listeners.forEach(fn=>fn(e));
    if(!e.stopped)target.handler?.(e);
    return !!e.stopped;
  }
  return {arm:()=>ctx.armFinalPublishGuard(), verify:(ok=true)=>ctx.emitObservation({gates:Object.fromEntries(
    requiredGates(platform).map(name=>[name,{ok:ok||name!=='video'}]))}),
    upload:(missing='',flags={})=>ctx.emitObservation({gates:Object.fromEntries(
      requiredGates(platform).map(name=>[name,name==='video'?{ok:false,evidence:{uploading:true,...flags}}:
        {ok:name!==missing&&name!=='finalButton'}]))}),
    offered:()=>!!button, take:trusted=>event(button,trusted),
    blocked:()=>event(Object.assign(new Element(),{innerText:label}),true)};
}
for (const [i,platform] of four.entries()) test(platform+' handoff stays separate from submission',async()=>{
  const h=handoff(platform,['发布','立即投稿','发表','Publish'][i]);
  await h.arm();
  await h.verify(false);
  assert.equal(h.offered(),false);
  assert.equal(h.blocked(),true);
  assert.equal((await h.verify()).gates.safety.ok,false);
  assert.equal(h.offered(),false);
  const good=handoff(platform,['发布','立即投稿','发表','Publish'][i]);
  await good.arm();
  assert.equal((await good.verify()).gates.safety.ok,true);
  assert.equal(good.blocked(),true);
  assert.equal(good.blocked(),true);
  assert.equal(good.take(false),true);
  assert.equal(good.offered(),true);
  assert.equal(good.take(true),true);
  assert.equal(good.offered(),false);
  assert.equal(good.blocked(),false);
  await good.arm();
  assert.equal(good.blocked(),true);
});

test('short title is filled once and preserves manual input',async()=>{
  const title='我用AI整理订单';
  class Input {
    get value(){return this._value||'';}
    set value(value){this._value=value;}
    placeholder='填写短标题';
    dispatchEvent(){}
    blur(){}
  }
  const input=new Input();
  const ctx=vm.createContext({pkg:{wechatShortTitle:title},videoPath:'x',js:code=>vm.runInNewContext(code,{
    HTMLInputElement:Input,InputEvent:class {},Event:class {},
    document:{querySelectorAll:s=>s==='input'?[input]:[]}})});
  const src=source('../platforms/wechat-channels.mjs');
  vm.runInContext(src.split('\n')[0]+'\n'+src.slice(src.indexOf('async function setWechatShortTitle'),src.indexOf('\n}',src.indexOf('async function setWechatShortTitle'))+2),ctx);
  assert.equal((await ctx.setWechatShortTitle()).ok,true);
  assert.equal(input.value,title);
  input.value='用户保留';
  assert.equal((await ctx.setWechatShortTitle()).ok,false);
  assert.equal(input.value,'用户保留');
  assert.ok(validateWechatChannelsPackage({title,wechatShortTitle:'很长'.repeat(12),wechatTags:['测试'],wechatDescription:'测试'}).length);
});

test('both Douyin upload paths leave an unfinished draft untouched',async()=>{
  for(const name of ['startDouyinUpload','uploadDouyin']){
    const src=source('../platforms/douyin.mjs');
    const i=src.indexOf('async function '+name+'()');
    const ctx=vm.createContext({inspectDouyin:async()=>({gates:{video:{evidence:{resumeDialog:true}}}}),
      typedBlocker:(code,message,opts)=>({code,...opts})});
    vm.runInContext(src.slice(i,src.indexOf('\n}',i)+2),ctx);
    assert.equal((await ctx[name]()).blocker.requiresUser,true);
  }
});

test('Bilibili never saves a foreign draft automatically',async()=>{
  const src=source('../platforms/bilibili.mjs');
  const ctx=vm.createContext({separateBiliDraftCount:0,inspectBilibili:async()=>({gates:{draftIdentity:{ok:false}}}),
    typedBlocker:(code,message,opts)=>({code,...opts})});
  vm.runInContext(src.slice(src.indexOf('async function quarantineBilibili'),src.indexOf('async function runPlatformPhase')),ctx);
  assert.equal((await ctx.quarantineBilibili()).blocker.requiresUser,true);
});

test('Douyin counts only real upload progress and bounds the wait',()=>{
  const src=source('../platforms/douyin.mjs');
  const ctx=vm.createContext({});
  vm.runInContext(src.slice(src.indexOf('function douyinUploadedBytes'),src.indexOf('async function inspectDouyin')),ctx);
  assert.equal(ctx.douyinUploadedBytes('已上传： 3.9MB/207.5MB 当前速度：125KB/s'),Math.round(3.9*1024**2));
  assert.equal(ctx.douyinUploadedBytes('已上传: 1 GB / 2 GB'),1024**3);
  assert.equal(ctx.douyinUploadedBytes('当前速度：125KB/s 50%'),null);
  let minutes=0;
  const w=ctx.douyinUploadWindow(()=>minutes*60000);
  for(minutes=1;minutes<=35;minutes++) {
    w.observe({uploading:true,uploadedBytes:minutes});
    assert.ok(w.active());
  }
  minutes=49;
  for(const uploadedBytes of [35,17,null]) w.observe({uploading:true,uploadedBytes});
  w.observe({uploading:false,uploadedBytes:60});
  assert.ok(w.active());
  minutes=50;
  assert.equal(w.active(),false);
  minutes=0;
  const bounded=ctx.douyinUploadWindow(()=>minutes*60000);
  for(;minutes<=360;minutes++) bounded.observe({uploading:true,uploadedBytes:minutes});
  assert.equal(bounded.active(),false);
});

test('user ownership and ended tasks are not a transient connection error',()=>{
  const stack='x'.repeat(2500);
  for(const message of ['Control of this task space is with the user','This task space is no longer assigned to the agent','browser permission prompt'])
    assert.equal(isUserControl(message+stack),true);
  assert.equal(isUserControl('browser disconnected'),false);
});

for(const platform of four) test(platform+' can hand off transfer without claiming READY',async()=>{
  for(const [enabled,missing,flags,expected] of [
    [true,'',{},true],[false,'',{},false],[true,'cover',{},false],[true,'draftIdentity',{},false],
    [true,'',{failed:true},false],[true,'',{resumeDialog:true},false],[true,'noBlockingDialog',{},false]
  ]){
    const h=handoff(platform,'发布',enabled);
    await h.arm();
    const observation=await h.upload(missing,flags);
    const verdict=evaluateObservation(observation);
    assert.equal(verdict.ready,false);
    assert.equal(h.offered(),expected);
    assert.equal(classifyVerdict(verdict)==='uploading_manual',expected);
    if(expected){
      assert.equal(verdict.blocker,null);
      assert.equal(h.blocked(),true);
      assert.equal(h.take(true),true);
      assert.equal(h.blocked(),false);
    }
  }
});
