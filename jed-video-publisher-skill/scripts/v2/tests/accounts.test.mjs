import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {bindRoute, routeMainSubset, selectAccount, verifyBinding} from '../lib/douyin-accounts.mjs';
import {parsePublisherArgs} from '../lib/cli-args.mjs';
import {PLATFORMS} from '../lib/model.mjs';

const hash=s=>createHash("sha256").update(s).digest("hex");
const main={nickname:'测试甲',profileId:'A',idHash:hash('userA')};
const second={nickname:'测试乙',profileId:'B',idHash:hash('userB')};
const accounts={main,second};
test('resuming one non-Douyin platform of a mixed job reuses its receipts',async()=>{
  const {tmpdir}=await import('node:os');
  const root=fs.mkdtempSync(path.join(tmpdir(),'vp-split-run-'));
  try{
    const dir=path.join(root,'douyin-main','job-one');
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'state.json'),'{}');
    const a={stateRoot:root,platforms:['wechat_channels'],keepSpace:true,operation:'resume'};
    bindRoute(a,accounts);
    routeMainSubset(a,'job-one');
    assert.equal(a.stateRoot,path.dirname(dir));
    assert.equal(a.accountBinding.alias,'main');
    assert.deepEqual(a.platforms,['wechat_channels']);
    fs.mkdirSync(path.join(root,'job-one'));
    fs.writeFileSync(path.join(root,'job-one','state.json'),'{}');
    assert.throws(()=>routeMainSubset({...a,stateRoot:root},'job-one'),/两份/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
function args(...values) {
  return parsePublisherArgs(['--package','mock.json','--platforms','douyin',...values],{
    PLATFORMS,UsageError:Error,defaultStateRoot:'jobs',loadConfig:()=>({availablePlatforms:PLATFORMS})});
}
test('routing must be explicit and unambiguous for Douyin',()=>{
  assert.throws(()=>bindRoute(args(),accounts),/指定抖音账号/);
  assert.throws(()=>args('--douyin-account','second','--douyin-account','main'));
  assert.throws(()=>bindRoute(args('--douyin-account','second'),{main}),/核对/);
  assert.throws(()=>bindRoute(args('--douyin-account','main','--profile','B'),accounts),/不一致/);
  assert.throws(()=>bindRoute(args('--douyin-account','second'),null));
  assert.doesNotThrow(()=>bindRoute(args(),null));
});
test('secondary profile is unavailable to every other platform',()=>{
  for(const p of PLATFORMS.filter(p=>p!=='douyin')) {
    assert.throws(()=>selectAccount(accounts,[p],'second'));
    assert.throws(()=>selectAccount(accounts,[p,'douyin'],'second'));
    assert.throws(()=>selectAccount(accounts,[p],'','B'));
    assert.equal(selectAccount(accounts,[p],'').profileId,'A');
  }
  assert.equal(selectAccount(accounts,PLATFORMS,'main').profileId,'A');
});
test('same video and job id get distinct task, receipt and job paths',()=>{
  const routes=['main','second'].map(key=>{
    const a=args('--douyin-account',key,'--job-id','same','--space-name','test');
    bindRoute(a,accounts);
    assert.equal(a.stateRoot,path.join('jobs','douyin-'+key));
    return a;
  });
  const [a,b]=routes;
  for(const field of ['stateRoot','taskSuffix','profileId','spaceName'])assert.notEqual(a[field],b[field]);
  assert.throws(()=>verifyBinding(a,b));
  assert.throws(()=>verifyBinding(a,{...a,accountBinding:{...a.accountBinding,idHash:hash('other')}}));
  assert.doesNotThrow(()=>verifyBinding(a,a));
});
test('cannot bind two aliases to the same account or profile',()=>{
  for(const key of ['idHash','profileId'])
    assert.throws(()=>selectAccount({main,second:{...second,[key]:main[key]}},['douyin'],'second'));
});
test('verify the site account even in the correct browser profile',async()=>{
  const fn=fs.readFileSync(new URL('../ego/douyin-identity.mjs',import.meta.url),'utf8');
  for(const [profileId,uid,expected] of [['B','userB',true],['B','userA',false],['A','userB',false],['B',null,false]]) {
    let opened=0,closed=0;
    const page={goto:async()=>{},evaluate:async()=>uid,close:async()=>closed++};
    const task={id:1,name:'test',profileId};
    const context=vm.createContext({taskSpace:async()=>({spaceId:1,newPage:async()=>{opened++;return page;}}),
      listTaskSpaces:async()=>[task],createHash,setTimeout:fn=>fn()});
    vm.runInContext(fn.replace("const {createHash}=await import('node:crypto');",""),context);
    const result=await context.checkDouyinIdentity(task,second);
    assert.equal(result.ok,expected);
    assert.equal(opened,profileId==='B'?1:0);
    assert.equal(closed,opened);
  }
});

test('offline plan can suggest a named account without selecting it',async()=>{
  const {spawnSync}=await import('node:child_process');
  const {tmpdir}=await import('node:os');
  const {fileURLToPath}=await import('node:url');
  const root=fs.mkdtempSync(path.join(tmpdir(),'video-account-plan-'));
  try{
    const config=path.join(root,'config.json');
    fs.writeFileSync(config,JSON.stringify({schemaVersion:2,onboarding:{completed:true},sourceDirectory:root,
      availablePlatforms:['douyin'],defaultPlatforms:['douyin']}));
    fs.writeFileSync(path.join(root,'douyin-accounts.json'),JSON.stringify(accounts));
    fs.writeFileSync(path.join(root,'发布文案.md'),'# 测试乙 抖音');
    const cmd=fileURLToPath(new URL('../../jed-plan.mjs',import.meta.url));
    const result=spawnSync(process.execPath,[cmd,root,'douyin'],{encoding:'utf8',env:{...process.env,VIDEO_PUBLISHER_CONFIG:config}});
    assert.equal(result.status,0,result.stderr);
    const plan=JSON.parse(result.stdout);
    assert.ok(plan.offlineOnly);
    assert.match(plan.warnings.join(' '),/提及 测试乙/);
    assert.ok(!result.stdout.includes(second.idHash));
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});
