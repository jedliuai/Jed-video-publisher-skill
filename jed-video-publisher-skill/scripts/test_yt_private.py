import unittest, tempfile, json
from pathlib import Path
from unittest.mock import patch
import yt_transfer as yt

class Response:
    def __init__(self,status,headers=None,payload=None):
        self.status_code=status
        self.headers=headers or {}
        self.data=payload or {}
    def json(self):return self.data

class Simulation:
    count=0
    def post(self,url,**kwargs):
        if url.endswith('videos'):
            self.body=kwargs['json']
            assert self.body['status']['privacyStatus']=='private'
            self.count+=1
            return Response(200,{'Location':'https://www.googleapis.com/upload/youtube/v3/videos?simulated'})
        assert url.endswith('thumbnails/set')
        return Response(200,payload={'items':[{}]})
    def put(self,url,**kwargs):
        cr=kwargs['headers']['Content-Range']
        if cr.startswith('bytes 0-'):return Response(308,{'Range':'bytes=0-8388607'})
        assert cr.startswith('bytes 8388608-')
        return Response(200,payload={'id':'12345abcdef','status':self.body['status']})
    def get(self,url,**kwargs):
        status={**self.body['status'],'uploadStatus':'processed'}
        status.pop('containsSyntheticMedia')
        return Response(200,payload={'items':[{'snippet':{**self.body['snippet'],'channelId':'demo'},'status':status}]})

class TestUpload(unittest.TestCase):
    def test_upload(self):
        with tempfile.TemporaryDirectory() as folder:
            d=Path(folder)
            v=d/'demo.mp4'
            v.write_bytes(bytes(8500000))
            f=d/'thumb.png'
            f.write_bytes(b'local mock')
            pkg={'title':'sample','videoPath':str(v),'youtubeDescription':'test','youtubeAudience':'not_made_for_kids','youtubeVisibility':'private','youtubePaidPromotion':False,'youtubeAlteredContent':True,'cover':{'uploadCustomCover':True,'horizontal16x9Path':str(f)}}
            for value in ['public','unlisted',None]:
                with self.assertRaises(SystemExit):yt.prepare(dict(pkg,youtubeVisibility=value))
            a=type('Args',(),{'mode':'upload','package':d/'package.json'})
            a.package.write_text(json.dumps(pkg),'utf8')
            client=Simulation()
            def stop(msg):raise AssertionError(msg)
            def read(p):return json.loads(p.read_text('utf8'))
            def save(p,data):p.write_text(json.dumps(data),'utf8')
            with patch.object(yt,'keyring'),patch.object(yt.subprocess,'run') as cmd:
                cmd.return_value.returncode=0
                for mode in ['upload','upload','verify']:
                    a.mode=mode
                    yt.transfer(a,client,'demo',('sim/','sim/',d,'mock',lambda *x:None,stop,save,read,lambda r:r.json()))
                self.assertEqual(client.count,1)
                result=read(next((d/'youtube-receipts').glob('*.json')))
                self.assertEqual(result['thumbnail'],f.name)
                self.assertTrue(all(result['verified'].values()))
if __name__=='__main__':unittest.main()
