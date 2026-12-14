# Jed-video-publisher-skill

用 Codex 按平台准备视频、文案和封面。网页端填好后就可以交给你，剩余上传进度由你看管，最后亲自提交。YouTube 的私享 API 模式会等上传完成，再核对目标频道、可见性和封面。

## 安装与第一次试用

在 Codex 里说：

> 请用 $skill-installer 从 https://github.com/jedliuai/Jed-video-publisher-skill 安装子目录 jed-video-publisher-skill。保留我已有的个人配置。

安装后重启 Codex。准备 Node.js 22 或 24，网页操作还需要 Ego Lite 和 ego-browser 命令行。先用本地文件试一次：

> 用 $jed-video-publisher-skill 帮我做首次配置。素材在「我的教程」文件夹，只预演这个文件夹的分发清单，不上传。

把视频、发布文案 Markdown 和终版封面放在同一期目录。可以在文案开头写一行“抖音：`教程_B版.mp4`”，其他平台按需列出。单平台文案也能在一级标题里写平台，另起一行写“成片：`教程_B版.mp4`”。多版本不明确时先确认。

> 把「教程_B版.mp4」只传抖音，沿用这期文案和终版封面，填好等我发布。

## 账号和草稿

- [抖音双账号](jed-video-publisher-skill/references/douyin-accounts.md)使用两份独立的 Ego 个人资料。明确指定账号就照办，没指定时先推荐再确认。副号只发抖音。两个账号分别保存任务进度和封面回执。
- [微信视频号](jed-video-publisher-skill/references/platform-wechat-channels.md)可以配置助手里实际显示的昵称、隐藏位置，并按当期要求勾选「含AI生成内容」。封面编辑按钮还没出现时，先等按钮就绪再处理。
- 网页端显示 `uploading_manual` 表示已填好，文件仍在传输。保留原页面，等上传完成后再发表。账号不符、草稿归属不清或已有其他声明时，先检查原页。

## 支持范围

| 平台 | 自定义封面 | 交接前要看什么 |
| --- | --- | --- |
| 抖音 | 3:4 和 4:3 | 标题、正文、1 至 5 个话题、不同步发布 |
| 微信视频号 | 3:4 和 4:3，合并卡片用 3:4 | 昵称、短标题、正文、原创、视频标注和位置 |
| B站 | 4:3 和 16:9 | 标题、简介、标签、原创声明 |
| YouTube | 16:9 | 目标频道、受众和可见范围 |

请自行登录、处理验证码、核对署名、AI 标注和商业推广。网页显示就绪后，先点「由我接手」解锁，再自行决定是否提交。不要提前关闭页面。遇到旧稿或中断，告诉 Codex 继续原任务，避免重复上传。

YouTube API 仅支持 Windows。需额外安装 Python 3.11+ 和 `google-auth-oauthlib requests keyring`，启用 YouTube Data API v3 并配置自己的桌面 OAuth 客户端。[设置说明](jed-video-publisher-skill/references/youtube-api.md)列出了授权和续传步骤。该模式会在确认的频道里创建真实的私享视频，需单独授权。要停在网页草稿页，请明确指定网页模式。

## 配置与维护

[首次配置](jed-video-publisher-skill/references/configuration.md) · [内容包示例](jed-video-publisher-skill/references/content-package.md) · [命令说明](jed-video-publisher-skill/references/scripts.md)

个人配置沿用 `~/.config/video-publisher/`，任务和素材放在技能外。升级时保留配置，避免同时加载旧技能。不要提交授权文件、个人文案、上传记录或浏览器数据。

在 `jed-video-publisher-skill` 目录运行离线测试：

```sh
node --test scripts/v2/tests/*.test.mjs
python -B scripts/test_yt_private.py
```

网页改版可能导致操作暂停，模拟测试无法覆盖所有真实账号。基于 [oil-oil/video-publisher-skill](https://github.com/oil-oil/video-publisher-skill/tree/746ae32007d750d4998edff7ae28405b309b3993/video-publisher) 修改，保留原作者 [MIT 许可](LICENSE)。
