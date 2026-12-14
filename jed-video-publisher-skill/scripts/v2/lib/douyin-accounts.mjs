import fs from 'node:fs';
import path from 'node:path';
import {resolveConfigPath} from '../../lib/config.mjs';

export function accountFile() {
  return path.join(path.dirname(resolveConfigPath()), 'douyin-accounts.json');
}

export function readAccounts() {
  const file=accountFile();
  try {
    return JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/, ''));
  } catch(error) {
    if(error.code==='ENOENT') return null;
    throw new Error('无法读取本机抖音账号绑定，请先检查配置。');
  }
}

export function selectAccount(accounts, platforms, key, profile='') {
  if(accounts===null) {
    if(key) throw new Error('未配置抖音账号，不能使用默认资料替代。');
    return null;
  }
  if(!accounts?.main?.profileId) throw new Error('主账号资料未配置。');
  const hasDouyin=platforms.includes('douyin');
  if(!hasDouyin && key) throw new Error('本次平台不包含抖音。');
  const alias=hasDouyin ? key : 'main';
  if(!['main','second'].includes(alias)) throw new Error('请指定抖音账号 --douyin-account main 或 second。');
  if(alias==='second' && (platforms.length!==1 || !hasDouyin)) throw new Error('副号只允许抖音单平台任务。');
  const entry=accounts[alias];
  if(!entry?.profileId?.trim() || !/^[a-f0-9]{64}$/.test(entry.idHash||'') || !entry.nickname?.trim())
    throw new Error('所选抖音账号还没有完成独立登录和身份核对。');
  if(profile && profile!==entry.profileId) throw new Error('浏览器资料与指定账号不一致。');
  const {main,second}=accounts;
  if(second && (main.profileId===second.profileId || main.idHash===second.idHash))
    throw new Error('两个账号必须使用不同的浏览器资料和抖音号。');
  return {alias,profileId:entry.profileId,idHash:entry.idHash,nickname:entry.nickname};
}

export function bindRoute(args, accounts=readAccounts()) {
  const route=selectAccount(accounts,args.platforms,args.douyinAccount,args.profileId);
  if(!route) return;
  if(args.cleanupStaleSpaces || args.cleanupOnly || !args.keepSpace)
    throw new Error('多账号模式保留各自的页面，不自动清理。');
  args.profileId=route.profileId;
  if(!args.platforms.includes('douyin')){
    args.mainForResume=route;
    return;
  }
  args.accountBinding=route;
  args.stateRoot=path.join(args.stateRoot,'douyin-'+route.alias);
  args.taskSuffix=route.alias+'-'+args.taskSuffix;
  args.spacePrefix='['+route.alias+'] '+args.spacePrefix;
  if(args.spaceName)args.spaceName='['+route.alias+'] '+args.spaceName;
}

// Resuming just a sibling of a mixed main-account job must keep the same
// job directory, even though the resumed command omits Douyin entirely.
export function routeMainSubset(args, jobId) {
  if(!args.mainForResume || args.operation==='repost')return;
  const mixedRoot=path.join(args.stateRoot,'douyin-main');
  if(!fs.existsSync(path.join(mixedRoot,jobId,'state.json')))return;
  if(fs.existsSync(path.join(args.stateRoot,jobId,'state.json')))
    throw new Error('有两份同号历史任务，请核对原始任务目录。');
  args.stateRoot=mixedRoot;
  args.accountBinding=args.mainForResume;
}

export function verifyBinding(state, args) {
  const a=state.accountBinding, b=args.accountBinding;
  if((a || b) && (!a || !b || a.alias!==b.alias || a.idHash!==b.idHash ||
     a.profileId!==b.profileId || state.profileId!==b.profileId))
    throw new Error('历史任务账号与本次不同，已保留原任务。');
  if(state.profileId && args.profileId && state.profileId!==args.profileId)
    throw new Error('禁止更改已有任务的浏览器资料。');
}
