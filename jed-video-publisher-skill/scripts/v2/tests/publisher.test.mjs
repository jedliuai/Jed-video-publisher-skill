import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const V2_DIR = path.dirname(DIR);
process.env.VIDEO_PUBLISHER_V2_LOCK_ROOT = path.join(os.tmpdir(), `video-publisher-publisher-test-locks-${process.pid}`);

for (const [loginRequired,manual] of [[false,false],[true,false],[false,true]]) test(`all four platforms run through Windows-compatible orchestration (${loginRequired ? 'login boundary' : manual ? 'manual transfer' : 'mock READY'})`, async () => {
  const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'video-publisher-four-platforms-'));
  try {
    const platforms = ['douyin', 'bilibili', 'wechat_channels', 'youtube'];
    const videoPath = path.join(root, '中文 test.mp4');
    const packagePath = path.join(root, 'package.json');
    const configPath = path.join(root, 'config.json');
    const log = path.join(root, 'events.ndjson');
    await fs.promises.writeFile(videoPath, mp4WithDuration(12));
    await fs.promises.writeFile(packagePath, JSON.stringify({
      videoPath, title: 'Windows 测试', douyinTopics: ['测试'],
      bilibiliDescription: 'Windows 测试', bilibiliTags: ['测试'],
      wechatDescription: 'Windows 测试 #测试', wechatTags: ['测试'],
      youtubeDescription: 'Windows 测试', youtubeTags: [],
      youtubeAudience: 'not_made_for_kids', youtubeVisibility: 'private', cover: { uploadCustomCover: false },
    }));
    await fs.promises.writeFile(configPath, JSON.stringify({
      schemaVersion: 2, onboarding: { completed: true }, sourceDirectory: root,
      availablePlatforms: platforms, defaultPlatforms: platforms,
      declarations: { originalityPolicy: 'all_videos_original' }, execution: { checkConcurrency: 4, uploadConcurrency: 4 },
    }));
    const blockers = loginRequired ? Object.fromEntries(platforms.map(platform => [`${platform}:inspect`, {
      code: 'AUTH_REQUIRED', message: 'mock login required', requiresUser: true,
    }])) : {};
    const result = await run(process.execPath, [path.join(V2_DIR, 'publisher.mjs'), '--package', packagePath,
      '--platforms', platforms.join(','), '--job-id', 'all-four', '--state-root', root, '--no-cleanup-stale-spaces'], {
      env: { VIDEO_PUBLISHER_CONFIG: configPath, VIDEO_PUBLISHER_V2_RUNNER: path.join(DIR, 'mock-runner.mjs'),
        VIDEO_PUBLISHER_V2_MOCK_HANDOFF: manual ? "1" : "0", VIDEO_PUBLISHER_V2_MOCK_LOG: log, VIDEO_PUBLISHER_V2_MOCK_BLOCKERS: JSON.stringify(blockers) },
    });
    assert.equal(result.code, loginRequired ? 10 : 0, result.stderr);
    const summary = JSON.parse(result.stdout);
    assert.equal(summary.ready, !loginRequired && !manual);
    const events = (await fs.promises.readFile(log, 'utf8')).trim().split('\n').map(JSON.parse);
    for (const platform of platforms) {
      assert.equal(summary.platforms[platform].ready, !loginRequired && !manual);
      assert.equal(summary.platforms[platform].blocker?.code || null, loginRequired ? 'AUTH_REQUIRED' : null);
      const phases = events.filter(event => event.platform === platform && event.event === 'start').map(event => event.phase);
      if (loginRequired) assert.deepEqual(phases, ['inspect']);
      else if (manual) {
        assert.equal(summary.status, 'uploading_manual');
        assert.equal(summary.platforms[platform].status, 'uploading_manual');
        assert.deepEqual(phases,['inspect','upload_start','prefill']);
      }
      else for (const phase of ['inspect', 'upload_start', 'upload', 'mutate', 'verify']) assert.ok(phases.includes(phase), `${platform}:${phase}`);
    }
  } finally { await fs.promises.rm(root, { recursive: true, force: true }); }
});

function closeNamesFromLog(script) {
  const match = [...String(script).matchAll(/const closeNames = new Set\((\[.*?\])\)/gs)].at(-1);
  return match ? JSON.parse(match[1]) : [];
}

function run(command, args, options) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, ...(options?.env || {}) };
    if (!options?.env?.VIDEO_PUBLISHER_V2_EGO_COMMAND) {
      env.VIDEO_PUBLISHER_V2_EGO_COMMAND = path.join(DIR, "mock-ego-cleanup.mjs");
    }
    const child = spawn(command, args, { ...options, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout="",stderr="";
    child.stdout.on("data",chunk=>{stdout+=chunk}); child.stderr.on("data",chunk=>{stderr+=chunk});
    child.on("error",reject); child.on("close",code=>resolve({code,stdout,stderr}));
  });
}

function box(type, payload) {
  const buffer = Buffer.alloc(8 + payload.length);
  buffer.writeUInt32BE(buffer.length, 0);
  buffer.write(type, 4, "ascii");
  payload.copy(buffer, 8);
  return buffer;
}

function mp4WithDuration(durationSeconds, timescale = 1000) {
  const payload = Buffer.alloc(20);
  payload.writeUInt32BE(timescale, 12);
  payload.writeUInt32BE(Math.round(durationSeconds * timescale), 16);
  return Buffer.concat([box("ftyp", Buffer.alloc(4)), box("moov", box("mvhd", payload))]);
}

function pngHeader(width, height, marker = 0) {
  const buffer = Buffer.alloc(25);
  buffer[0] = 0x89;
  buffer.write("PNG", 1, "ascii");
  buffer.writeUInt32BE(width, 16);
  buffer.writeUInt32BE(height, 20);
  buffer[24] = marker;
  return buffer;
}
