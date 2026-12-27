import sys,urllib.request,urllib.error,threading,base64,re,json,cv2,numpy as np,zipfile,io
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'合账'))
import transfer
assert transfer.iphone_address('0.0.0.0 0.0.0.0 172.20.10.1 172.20.10.3 35')=='172.20.10.3'
assert transfer.iphone_address('0.0.0.0 0.0.0.0 10.1.1.1 10.1.1.2 35') is None
assert transfer.iphone_address('0.0.0.0 0.0.0.0 172.20.10.1 172.20.10.15 35') is None
assert transfer.iphone_address('0.0.0.0 0.0.0.0 172.20.10.2 172.20.10.3 35') is None
binary=transfer.PACKAGE.read_bytes()
offline=transfer.OCR_PACKAGE.read_bytes()
ocr_name='hezhang-ocr-v1.zip'
assert transfer.OCR_PACKAGE==transfer.PACKAGE.parent/'ocr'/ocr_name
assert transfer.offline_pack()==offline
assert json.loads(binary)['name']=='合账识别版'
def get(u,data=None):
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(u,data=data,timeout=3) as r:
        return r.read()
with transfer.DownloadServer('127.0.0.1',binary,2) as srv:
    th=threading.Thread(target=srv.run,daemon=True);th.start()
    landing=get(srv.url)
    url=srv.url+'hezhang.scriptable'
    assert get(url)==binary
    assert srv.download.encode('utf-8') in landing
    for path,payload in [('',None),('transfer.py',None),(srv.path,b'none'),
                         (ocr_name,None),('wrong/'+ocr_name,None),(srv.ocr_download,b'none'),
                         (srv.path+'ocr/'+ocr_name,None),(srv.ocr_download+'?file=book.json',None)]:
        try:get('http://'+srv.authority+'/'+path.lstrip('/'),payload)
        except urllib.error.HTTPError as er:assert er.code in [404,501,405]
        else:raise Exception('unexpected request allowed')
    html=transfer.desktop_page(srv.url)
    png=base64.b64decode(re.search(r'base64,([^"]+)',html)[1])
    img=cv2.imdecode(np.frombuffer(png,np.uint8),0)
    assert cv2.QRCodeDetector().detectAndDecode(img)[0]==srv.url
    th.join(4)
    assert not th.is_alive()
    print('loopback package, QR, expiry, unrelated paths and POST checks passed')

with transfer.DownloadServer('127.0.0.1',binary,10) as srv, transfer.DownloadServer('127.0.0.1',binary,10,dashboard=srv) as board:
    for server in (srv,board):
        threading.Thread(target=server.run,daemon=True).start()
    status=lambda: json.loads(get(board.url+'status'))
    html=get(board.url).decode()
    assert '请重新' in html and '合账手机安装.zip' in html
    assert not status()['opened'] and not status()['sent']
    data=re.search(r'data:application/zip;base64,([^"]+)',html)[1]
    with zipfile.ZipFile(io.BytesIO(base64.b64decode(data))) as z:
        assert z.namelist()==['合账识别版.scriptable'] and z.read(z.namelist()[0])==binary
    landing=get(srv.url).decode('utf-8')
    assert '下载离线识别包' in landing and '不用解压或重新下载' in landing
    assert srv.ocr_download==srv.path+ocr_name and f'href="{srv.ocr_download}"' in landing
    assert status()['opened'] and not status()['sent']
    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}))
    for method in ['HEAD','GET']:
        request=urllib.request.Request(srv.url+ocr_name,method=method)
        with opener.open(request,timeout=5) as r:
            assert r.status==200 and r.getheader('Content-Type')=='application/zip'
            assert int(r.getheader('Content-Length'))==len(offline)
            assert r.getheader('Content-Disposition')==f'attachment; filename="{ocr_name}"'
            assert r.read()==(offline if method=='GET' else b'')
    assert not status()['sent'], '识别包下载不得误报脚本安装文件已发出'
    assert get(srv.url+'hezhang.scriptable')==binary
    assert status()['sent']
    for blocked in [board.url+'hezhang.scriptable',board.url+ocr_name,srv.url+'status']:
        try:get(blocked)
        except urllib.error.HTTPError as err: assert err.code==404
        else:raise AssertionError('unexpected resource')
    print('dashboard state, phone-only routes and ZIP fallback passed')
    srv.deadline=board.deadline=0

with patch.object(transfer,'OCR_SHA256','0'*64), transfer.DownloadServer('127.0.0.1',binary,3) as srv:
    threading.Thread(target=srv.run,daemon=True).start()
    assert '下载离线识别包' not in get(srv.url).decode('utf-8')
    assert get(srv.url+'hezhang.scriptable')==binary
    try:get(srv.url+ocr_name)
    except urllib.error.HTTPError as err:assert err.code==404
    else:raise AssertionError('unverified offline pack should not be served')
    srv.deadline=0
