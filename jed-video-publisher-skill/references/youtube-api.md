# Jed 的 YouTube 私享上传

按用户当次平台选择分流。上传会在频道内生成一条私享视频，用户在 Studio 自行公开。未授权真实上传时仅检查本地内容包。用户只要待提交的网页草稿时使用原 Studio 流程。API 有无结果不清楚时，不能切网页重传。

- 仅 Windows。Python 3.11+，google-auth-oauthlib、requests、keyring 与 Windows 凭据管理器。配置放个人目录 .config/video-publisher，客户端文件 jed-youtube-desktop.json，频道绑定 jed-channel.json。禁止输出密钥、令牌、授权回调或上传会话链接。
- 需要续期或首次授权时用 `python -B scripts/yt-private.py login --channel "用户确认的频道名"`。让用户自己在浏览器选择已确认的 Google 账号和目标频道，严禁根据已打开的账号、项目名或别的频道推断身份。只申请上传和只读授权。首次名称匹配后保存频道 ID。查看频道用 `python -B scripts/yt-private.py channel`。
- 当前程序只处理本地 MP4。参考 content-package.md 建包，显式写入 youtubeVisibility 为 private、youtubeAudience、youtubePaidPromotion 和 youtubeAlteredContent。仅支持无第三方付费推广。分类使用数字，教程默认 27。需要时指定 youtubeLanguage 为语言代码。API 不处理合集、置顶评论或版权检查结果。
- 先执行 `node scripts/check-package.mjs youtube "<内容包>"`，再执行 `python -B scripts/yt-private.py upload --package "<内容包>"`。中断后用同一命令续传。相同文件按频道 ID 和视频 SHA-256 去重，已有视频仅补缺失缩略图并复查。非本次已经授权的操作不要执行。
- `python -B scripts/yt-private.py verify --package "<内容包>"` 复核元数据、频道和处理状态。私享回执、缩略图接受、平台转码是独立状态。终端回执不包含密钥。平台返回错误时记录简短原因。已有视频 ID 时不得从头重传。最终给出 Studio 编辑链接，提醒本人补充署名和确认可见范围。
