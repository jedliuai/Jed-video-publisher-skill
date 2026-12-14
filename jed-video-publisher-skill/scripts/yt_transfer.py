"""Private resumable upload. No publish or visibility update operations."""
import sys, re, hashlib, time, subprocess, json, keyring, msvcrt
from pathlib import Path
from urllib.parse import urlsplit
from requests.exceptions import ConnectionError, Timeout

def prepare(pkg):
    if pkg.get('youtubeVisibility')!='private':raise SystemExit('必须显式指定 private')
    if pkg.get('youtubeAudience') not in ['made_for_kids','not_made_for_kids']:raise SystemExit('请先核对受众')
    if pkg.get('youtubePaidPromotion') is not False:raise SystemExit('商业推广设置需先人工核对')
    if type(pkg.get('youtubeAlteredContent')) is not bool:raise SystemExit('请核对合成内容声明')
    if pkg.get('youtubePlaylist') or pkg.get('youtubeLicense','standard_youtube')!='standard_youtube':raise SystemExit('播放列表或许可设置需在 Studio 核对')
    snippet={'title':pkg.get('youtubeTitle') or pkg['title'],'description':pkg['youtubeDescription'],'tags':pkg.get('youtubeTags',[]),'categoryId':str(pkg.get('youtubeCategory') or 27)}
    if not snippet['categoryId'].isdigit():raise SystemExit('YouTube API 使用分类数字编号')
    if pkg.get('youtubeLanguage'):snippet['defaultLanguage']=pkg['youtubeLanguage']
    return {'snippet':snippet,'status':{'privacyStatus':'private','selfDeclaredMadeForKids':pkg['youtubeAudience']=='made_for_kids','containsSyntheticMedia':pkg['youtubeAlteredContent']}}

def transfer(a,s,cid,helpers):
    API,UPLOAD,BASE,VAULT,log,stop,save,read,check=helpers
    package=a.package.resolve()
    validation=subprocess.run(['node',str(Path(__file__).parent/'check-package.mjs'),'youtube',str(package)],capture_output=True)
    if validation.returncode:stop('本地内容包检查未通过，未上传')
    pkg=read(package)
    body=prepare(pkg)
    video=Path(pkg['videoPath'])
    if video.suffix.lower()!='.mp4' or not video.is_absolute():stop('当前 API 通道需本地 MP4 绝对路径')
    with video.open('rb') as f:sha=hashlib.file_digest(f,'sha256').hexdigest()
    receiptDir=BASE/'youtube-receipts'
    receiptDir.mkdir(exist_ok=True)
    key=cid+'-'+sha
    record=receiptDir/(key+'.json')
    with (receiptDir/(key+'.lock')).open('a+b') as lock:
        lock.seek(0)
        try:msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
        except OSError: stop('同一视频正在处理，未重复上传')
        data=read(record) if record.exists() else {'sha256':sha,'channel':cid,'phase':'new'}
        def update(**kwargs):
            data.update(kwargs)
            save(record,data)
        size=video.stat().st_size
        if data.get('id'): log('沿用视频，不重复上传',data['id'])
        elif a.mode=='verify':stop('未找到该成片的上传回执')
        else:
            fingerprint=hashlib.sha256(json.dumps(body,sort_keys=True).encode()).hexdigest()
            if data.get('metadata',fingerprint)!=fingerprint:stop('传输中元数据变化，停止以避免重复')
            if data['phase']=='new':
                start=s.post(UPLOAD+'videos',params={'uploadType':'resumable','part':'snippet,status','notifySubscribers':'false'},json=body,headers={'X-Upload-Content-Length':str(size),'X-Upload-Content-Type':'video/mp4'},timeout=45,allow_redirects=False)
                if start.status_code not in (200,201):check(start)
                url=start.headers['Location']
                if not valid_url(url):stop('Google 上传地址异常')
                keyring.set_password(VAULT,key,url)
                update(phase='uploading',metadata=fingerprint)
                offset=0
            else:
                url=keyring.get_password(VAULT,key)
                if not url or not valid_url(url):stop('需核实已有上传，不能另建')
                offset=None
            failures=0
            progress=-1
            with video.open('rb') as f:
                while not data.get('id'):
                    if failures>4:stop('暂停传输，可使用同一内容包续传')
                    if failures:time.sleep(min(2**failures,16))
                    if offset is None or offset>=size:
                        content=b''
                        cr=f'bytes */{size}'
                    else:
                        f.seek(offset)
                        content=f.read(8*1024*1024)
                        if not content:stop('视频读取异常')
                        cr=f'bytes {offset}-{offset+len(content)-1}/{size}'
                    try:r=s.put(url,data=content,headers={'Content-Type':'video/mp4','Content-Range':cr,'Content-Length':str(len(content))},timeout=(20,150),allow_redirects=False)
                    except (ConnectionError,Timeout):offset=None;failures+=1;continue
                    if r.status_code in (500,502,503,504,429):offset=None;failures+=1;continue
                    if r.status_code==308:
                        new=int(r.headers['Range'].split('-')[-1])+1 if r.headers.get('Range') else 0
                        if new>size:stop('上传位置超出文件')
                        if content and new>offset:failures=0
                        elif content or new>=size:failures+=1
                        offset=new
                        if offset*10//size>progress:
                            progress=offset*10//size
                            log('进度',str(round(offset*100/size))+'%')
                        continue
                    info=check(r)
                    # videos.list omits this write-only response field.
                    update(id=info['id'],phase='received',syntheticWriteEcho=info.get('status',{}).get('containsSyntheticMedia'))
                    try:keyring.delete_password(VAULT,key)
                    except Exception:pass
                    log('已收到视频回执',data['id'])
        vid=data['id']
        if not re.fullmatch('[A-Za-z0-9_-]{11}',vid): stop('视频 ID 异常')
        def details():
            result=check(s.get(API+'videos',params={'part':'status,snippet,processingDetails','id':vid},timeout=40))
            if not result.get('items'):stop('视频已有回执，等平台同步后复核，勿重传')
            item=result['items'][0]
            if item['snippet']['channelId']!=cid or item['status']['privacyStatus']!='private':stop('频道或可见性变化，请人工核对。未修改视频')
            return item
        item=details()
        if pkg.get('cover',{}).get('uploadCustomCover') and not data.get('thumbnail') and a.mode=='upload':
            cover=pkg['cover']
            thumb=Path(cover.get('platforms',{}).get('youtube',{}).get('horizontal16x9Path') or cover['horizontal16x9Path'])
            mime='image/png' if thumb.suffix.lower()=='.png' else 'image/jpeg'
            result=check(s.post(UPLOAD+'thumbnails/set',params={'videoId':vid,'uploadType':'media'},headers={'Content-Type':mime},data=thumb.read_bytes(),timeout=100))
            if result.get('items'):update(thumbnail=thumb.name)
        sn,st=item['snippet'],item['status']
        fields={k:sn.get(k)==v for k,v in body['snippet'].items() if k!='tags'}
        fields['tags']=sorted(sn.get('tags',[]))==sorted(body['snippet']['tags'])
        fields.update({k:st.get(k)==v for k,v in body['status'].items()})
        echoed=data.get('syntheticWriteEcho',st.get('containsSyntheticMedia'))
        fields['containsSyntheticMedia']=None if echoed is None else echoed==body['status']['containsSyntheticMedia']
        if echoed is None:log('合成内容未保留写入回执，需在 Studio 确认，不能从列表推断。')
        update(phase=st.get('uploadStatus'),privacy=st['privacyStatus'],processing=item.get('processingDetails',{}).get('processingStatus'),verified=fields)
        log(json.dumps(data,ensure_ascii=False))
        log('https://studio.youtube.com/video/'+vid+'/edit')
        if data['phase'] in ['failed','rejected','deleted'] or not all(fields.values()):stop('有待人工复核的字段，请勿重传')

def valid_url(url):
    parts=urlsplit(url)
    return parts.scheme=='https' and parts.hostname in ('www.googleapis.com','youtube.googleapis.com','upload.youtube.com','upload.googleapis.com') and not parts.username and not parts.password
