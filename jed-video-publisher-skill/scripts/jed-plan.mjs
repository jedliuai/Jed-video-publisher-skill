import fs from 'node:fs';
import path from 'node:path';
import { getImageDimensions, requiredCoverAspectsForPlatform } from './lib/content-package.mjs';
import { inspectMediaFile } from './lib/media.mjs';
import { readAccounts } from './v2/lib/douyin-accounts.mjs';
import { loadConfig } from './lib/config.mjs';

// Offline evidence only. Never creates a package, starts Ego, or chooses between versions.
const cfg = loadConfig({requireOnboarded:true});
const [input, selection, ...extra] = process.argv.slice(2);
const targets = selection ? [...new Set(selection.split(','))] : cfg.defaultPlatforms;
if (!input || extra.length || targets.some(p => !cfg.availablePlatforms.includes(p))) {
  console.error('用法：node scripts/jed-plan.mjs <本期目录或发布文案路径> [平台英文名，以逗号分隔]');
  process.exit(2);
}
const abs = path.resolve(cfg.sourceDirectory, input);
const isDir = fs.statSync(abs).isDirectory();
const dir = isDir ? abs : path.dirname(abs);
const names = folder => fs.existsSync(folder) ? fs.readdirSync(folder,{withFileTypes:true}).filter(e=>!e.isSymbolicLink()) : [];
const entries = names(dir);
const docs = isDir ? entries.filter(e=>e.isFile() && /^发布文案.*\.md$/i.test(e.name)).map(e=>e.name) : [path.basename(abs)];
const warnings = [];
if (docs.length!==1) warnings.push(docs.length?'有多份文案，请按用户指定版本定位后再检查':'缺发布文案，核对成片和字幕后拟稿');
const text = docs.length===1 && /\.md$/i.test(docs[0]) ? fs.readFileSync(path.join(dir,docs[0]),'utf8') : '';
const accounts=targets.includes('douyin')?readAccounts():null;
if(accounts) {
  const options=['main','second'].filter(k=>accounts[k]?.nickname).map(k=>accounts[k].nickname);
  const mention=options.filter(name=>text.includes(name)||dir.includes(name));
  warnings.push('抖音可选账号 '+options.join('、')+'。'+(mention.length===1?'素材提及 '+mention[0]+'。':'')+
    '仅作建议，未点名时先推荐再问。副号只发抖音。');
}
const patterns = {douyin:/抖音/,bilibili:/B\s*站|bilibili/i,wechat_channels:/视频号/,youtube:/YouTube/i};
const header = text.split(/^##\s/m)[0];
const mentions = header.split(/\r?\n/).filter(line=>/[^\x60]+\.(?:mp4|mov|m4v)\x60/i.test(line));
// A one-platform brief may specify the video on a dedicated line.
const heading = header.split(/\r?\n/)[0];
const named = Object.keys(patterns).filter(p=>patterns[p].test(heading));
const primary = mentions.filter(line=>/^\s*[-*]?\s*成片[：:]/.test(line));
const groups = new Map();
const unmatched = [];
for (const platform of targets) {
  const lines = mentions.filter(line=>patterns[platform].test(line.split('\x60')[0]));
  if (!lines.length && named.length===1 && named[0]===platform && primary.length===1) lines.push(primary[0]);
  const matches = lines.flatMap(line=>Array.from(line.matchAll(/\x60([^\x60]+\.(?:mp4|mov|m4v))\x60/gi),m=>m[1]));
  const file = matches.length===1 ? path.resolve(dir,matches[0]) : null;
  if (!file || !file.startsWith(dir+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    unmatched.push(platform);
    continue;
  }
  if (!groups.has(file)) groups.set(file, []);
  groups.get(file).push(platform);
}
if(unmatched.length)warnings.push('有平台没有唯一成片映射。先查当期不发范围，不能自动补发。');
if (/@[xX]{3,}(?!\w)|待补署名|署名待补/.test(text)) warnings.push('文案中有未填署名，先核对作者、授权及本期原创声明');
const coverNotes = header.split(/\r?\n/).filter(line=>line.includes('封面')).join('，');
const slots = [...coverNotes.matchAll(/(16|9|4|3|1)[:：×x](16|9|4|3|1)([^，,。；;（）()]*)/gi)];
for (const platform of targets) {
  const expected = requiredCoverAspectsForPlatform(platform);
  const cited = slots.filter(m=>patterns[platform].test(m[3])).map(m=>m[1]+'x'+m[2]);
  if (cited.some(r=>!expected.includes(r))) {
    warnings.push(platform+' 的文案指定 '+cited.join('、')+'，程序使用 '+expected.join('、')+'，先确认封面分配');
  }
}
if (/他人|网友|未授权|版权|需授权|作者昵称|转载|待署名/.test(text)) warnings.push('出现权属或署名线索，请人工核对原文并询问疑点');
if (/克隆|AI\s*声明|含\s*AI\s*生成|合成配音/i.test(text)) warnings.push('核对本期 AI 声明，交接时逐项标明待手动设置');
const covers = path.join(dir,'封面');
const folders = names(covers).filter(e=>e.isDirectory() && /终版|定稿|final/i.test(e.name));
const cited = folders.filter(e=>header.includes(e.name));
const candidates = cited.length ? cited : folders;
const found = {};
if (candidates.length!==1) warnings.push('终版封面目录缺失或有多个候选');
else {
  const folder = path.join(covers,candidates[0].name);
  for(const e of names(folder)) {
    if(!e.isFile() || !/\.(png|jpe?g)$/i.test(e.name) || /预览|检查|拼图/.test(e.name))continue;
    const file = path.join(folder,e.name);
    try {
      const {width,height} = getImageDimensions(file);
      for(const aspect of ['3x4','4x3','16x9']) {
        const [w,h] = aspect.split('x').map(Number);
        if (Math.abs(width/height-w/h)<0.01) (found[aspect]??=[]).push({file,width,height});
      }
    } catch {warnings.push('无法核对封面尺寸 '+e.name);}
  }
}
for(const aspect of new Set(targets.flatMap(requiredCoverAspectsForPlatform))) {
  if(found[aspect]?.length!==1)warnings.push('封面缺失或不唯一 '+aspect);
}
console.log(JSON.stringify({offlineOnly:true,dir,docs,targets,groups:[...groups].map(([file,platforms])=>({platforms,media:inspectMediaFile(file)})),
  unmatched,videoCandidates:entries.filter(e=>e.isFile() && /\.(mov|mp4|m4v)$/i.test(e.name)).map(e=>e.name),
  coverFolders:folders.map(e=>e.name),found,warnings},null,2));
