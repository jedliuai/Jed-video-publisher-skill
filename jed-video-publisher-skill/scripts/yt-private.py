"""Jed's local YouTube client. No public/scheduled publishing."""
import sys, json, hashlib, os, time, argparse, re, subprocess
from pathlib import Path
import keyring
from google_auth_oauthlib.flow import InstalledAppFlow
from google.oauth2.credentials import Credentials
from google.auth.transport.requests import AuthorizedSession, Request
from google.auth.exceptions import RefreshError
import requests

BASE = Path.home()/'.config/video-publisher'
CLIENT = BASE/'jed-youtube-desktop.json'
TARGET = BASE/'jed-channel.json'
VAULT = 'Jed.VideoPublisher.YouTube'
SCOPES = ['https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.readonly']
API = 'https://www.googleapis.com/youtube/v3/'
UPLOAD = 'https://www.googleapis.com/upload/youtube/v3/'
def stop(msg): raise SystemExit(msg)
def log(*items): print(*items,flush=True)
def read(p): return json.loads(p.read_text(encoding='utf-8-sig'))
def save(p,obj):
    tmp = p.with_suffix('.tmp-'+str(os.getpid()))
    tmp.write_text(json.dumps(obj,ensure_ascii=False,indent=2),encoding='utf-8')
    os.replace(tmp,p)
def check(r):
    if r.status_code not in (200,201):
        try: why=r.json()['error']['errors'][0]['reason']
        except Exception: why='request failed'
        stop(f'Google HTTP {r.status_code}: {why}')
    return r.json()
def normalize(s): return ''.join(s.split()).casefold()
def auth(login, expected):
    client=read(CLIENT)['installed']
    if client['token_uri']!='https://oauth2.googleapis.com/token' or client['auth_uri']!='https://accounts.google.com/o/oauth2/auth':stop('Invalid endpoints')
    if type(keyring.get_keyring()).__name__!='WinVaultKeyring':stop('Windows credential storage required')
    user=client['client_id']
    if login:
        flow=InstalledAppFlow.from_client_secrets_file(str(CLIENT),scopes=SCOPES,autogenerate_code_verifier=True)
        log('请在 Google 授权页选择本人的目标频道，授权后会自动检查频道名。')
        creds=flow.run_local_server(host='127.0.0.1',port=0,timeout_seconds=600,
            authorization_prompt_message=None,success_message='Authorization received. You may return to Codex.',
            prompt='select_account consent',access_type='offline')
        if not creds.refresh_token:stop('Missing offline authorization')
    else:
        token=keyring.get_password(VAULT,user)
        if not token:stop('Run login first')
        creds=Credentials(None,refresh_token=token,token_uri=client['token_uri'],client_id=user,client_secret=client['client_secret'],scopes=SCOPES)
        creds.refresh(Request())
    s=AuthorizedSession(creds)
    channels=check(s.get(API+'channels',params={'part':'snippet','mine':'true','fields':'items(id,snippet(title,customUrl))'},timeout=35)).get('items',[])
    if len(channels)!=1:stop('Channel selection required')
    ch=channels[0]
    identity={'title':ch['snippet']['title'],'handle':ch['snippet'].get('customUrl',''),'id':ch['id']}
    log('授权频道',identity['title'],identity['handle'],identity['id'])
    if normalize(identity['title'])!=normalize(expected):stop('频道不符，未上传。')
    if TARGET.exists() and read(TARGET)['id']!=ch['id']:stop('频道 ID 改变，已暂停。')
    if login:
        keyring.set_password(VAULT,user,creds.refresh_token)
        save(TARGET,identity)
        log('频道匹配，续期授权已存入 Windows 凭据管理器。')
    return s,ch['id']

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['login','channel','upload','verify'])
    parser.add_argument('--channel')
    parser.add_argument('--package',type=Path)
    a=parser.parse_args()
    if not TARGET.exists() and a.mode!='login':stop('请先用 login --channel 绑定目标频道。')
    expected=a.channel or (read(TARGET)['title'] if TARGET.exists() else '')
    if not expected.strip():stop('首次绑定必须用 --channel 指定已确认的频道名称。')
    s,cid=auth(a.mode=='login',expected)
    if a.mode in ('upload','verify'):
        from yt_transfer import transfer
        transfer(a,s,cid,(API,UPLOAD,BASE,VAULT,log,stop,save,read,check))
def guard():
    try:main()
    except RefreshError:stop('授权需要更新，请重新登录。')
    except requests.RequestException as e:stop('Google 网络异常：'+type(e).__name__)
    except Exception as e:stop('本地授权或上传失败：'+type(e).__name__+' line '+str(lastline(e)))
def lastline(e):
    t=e.__traceback__
    while t.tb_next: t=t.tb_next
    return t.tb_lineno
if __name__=='__main__':guard()
