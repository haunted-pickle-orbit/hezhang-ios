"""Short-lived, read-only LAN download for the packaged Scriptable file."""
import base64
import hashlib
import html
import ipaddress
import os
from pathlib import Path
import re
import secrets
import socket
import sys
import subprocess
import json
import threading
import io
import zipfile
from http.client import HTTPConnection
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote

PACKAGE = Path(__file__).resolve().parent.parent / '合账识别版.scriptable'
OCR_PACKAGE = PACKAGE.parent / 'ocr' / 'hezhang-ocr-v1.zip'
OCR_SHA256 = 'a423ae52c6c545eb043d40d8cd681f9f0a1134e4737766ab52376325543e873a'
NETWORKS = tuple(map(ipaddress.ip_network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
LIFETIME = 15 * 60


def private(ip):
    try:
        address = ipaddress.IPv4Address(ip)
    except ValueError:
        return False
    return any(address in network for network in NETWORKS)


def network_info(command, *args):
    # Only inspect local adapter and routing information. No probes are sent.
    path = Path(os.environ['SystemRoot']) / 'System32' / command
    result = subprocess.run([str(path), *args], capture_output=True, timeout=8,
                            creationflags=subprocess.CREATE_NO_WINDOW)
    return result.stdout.decode('ascii', errors='ignore')


def select_ip():
    addresses = network_info('ipconfig.exe')
    local = list(dict.fromkeys(ip for ip in re.findall(r'IPv4[^\r\n:]*:\s*([\d.]+)', addresses) if private(ip)))
    if not local:
        raise ValueError('没有可用的局域网 IPv4 地址。请先让电脑和 iPhone 连上同一个可信的 Wi-Fi。')
    routes = network_info('route.exe', 'PRINT', '-4')
    default = []
    for line in routes.splitlines():
        fields = line.split()
        if len(fields) >= 5 and fields[:2] == ['0.0.0.0', '0.0.0.0'] and fields[-2] in local:
            default.append(fields[-2])
    choices = list(dict.fromkeys(default)) or local
    if len(choices) == 1:
        return choices[0]
    print('检测到多个网卡，请选择和 iPhone 在同一局域网的电脑地址。')
    for index, ip in enumerate(choices, 1):
        print(f'  {index}. {ip}')
    choice = input('输入序号后回车，其他输入取消：').strip()
    if choice not in {str(i) for i in range(1, len(choices) + 1)}:
        raise ValueError('已取消传输。')
    return choices[int(choice) - 1]


def layout(title, content, nonce=''):
    controls = ("; connect-src 'self'; script-src 'nonce-" + nonce + "'") if nonce else ''
    return f'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'{controls}">
<title>{title} · 合账</title>
<style>
*{{box-sizing:border-box}}body{{background:#f4f7fc;color:#11213a;margin:0;font:16px/1.65 -apple-system,"Microsoft YaHei",sans-serif}}
main{{max-width:510px;margin:6vh auto;padding:0 26px}}small{{font-size:14px;color:#536984}}
h1{{font-size:29px;line-height:1.3;margin:12px 0 20px}}strong,a{{color:#1761db}}
a.button{{display:block;text-align:center;text-decoration:none;font-weight:600;color:white;background:#236cf2;border-radius:17px;padding:13px 8px;margin:18px 0}}
img{{display:block;width:min(100%,300px);margin:18px auto;border-radius:14px;image-rendering:pixelated}}
code{{display:block;overflow-wrap:anywhere;font-size:14px;user-select:all;margin:12px 0}}hr{{border:0;border-top:1px solid #cedbd5;margin:24px 0}}
[hidden]{{display:none!important}}#status{{border-radius:14px;padding:10px 15px;color:#07583f;background:#dff4ed;font-weight:600}}
#status.warn{{color:#753b08;background:#fff0d7}}#scan img{{width:min(100%,250px);margin:12px auto}}#scan small{{text-align:center;display:block}}
main{{margin:24px auto;padding-bottom:20px}}h1{{margin:6px 0 12px}}p{{margin:10px 0}}a.button{{margin:10px 0}}hr{{margin:17px 0}}
</style></head><body><main><strong>合账</strong><h1>{title}</h1>{content}</main></body></html>'''


def offline_pack():
    # 只提供和手机端校验值一致的固定识别包，缺失或损坏不影响脚本传输。
    try:
        if (not OCR_PACKAGE.is_file() or OCR_PACKAGE.is_symlink()
                or OCR_PACKAGE.resolve() != OCR_PACKAGE or OCR_PACKAGE.stat().st_size != 17281240):
            return None
        data = OCR_PACKAGE.read_bytes()
        return data if hashlib.sha256(data).hexdigest() == OCR_SHA256 else None
    except (OSError, RuntimeError):
        return None


def phone_page(path, ocr_path=None):
    offline = (f'<p><a href="{ocr_path}" download="hezhang-ocr-v1.zip">还没有 ZIP？下载离线识别包（17.3 MB）</a></p>'
               if ocr_path else '')
    return layout('合账识别版 1.0.0', f'''
<p>先<a rel="noreferrer" href="https://apps.apple.com/cn/app/scriptable/id1405459188">安装 Scriptable</a>。升级前请备份旧账本。</p>
<a class="button" href="{path}" download="合账识别版.scriptable">下载合账识别版.scriptable</a>
<p>在 Safari 下载列表打开文件，用 Scriptable 导入并运行。已有快捷指令请改选新脚本。</p>
<p><strong>导入 → 相册截图</strong> 可混选收支和余额截图。只更新余额时，点「账户 → 从相册更新余额」。已有 hezhang-ocr-v1.zip 时，点「选择本地 ZIP」，不用解压或重新下载。</p>
{offline}
<small>也可导入表格或用操作按钮记账。无法全自动记账，尚未在真机验证。</small>
<hr><small>此页只提供安装文件，不接收账单。下载后可关闭电脑上的传输窗口。</small>''').encode('utf-8')


def desktop_page(url, payload=None):
    nonce=secrets.token_urlsafe(18)
    try:
        import cv2
        import numpy as np
        raw = cv2.QRCodeEncoder_create().encode(url)
        detector=cv2.QRCodeDetector()
        for scale in (9, 7, 10, 12, 6):
            bitmap = np.pad(raw, 4, constant_values=255).repeat(scale, 0).repeat(scale, 1)
            if detector.detectAndDecode(bitmap)[0]==url:
                break
        else:
            raise ValueError('QR verification failed')
        ok, data = cv2.imencode('.png', bitmap)
        if not ok:
            raise ValueError('QR encoding failed')
        image = base64.b64encode(data).decode('ascii')
        code = f'<img alt="合账下载页二维码" src="data:image/png;base64,{image}">'
    except Exception:
        code = '<p>未能生成二维码，请用 Safari 手动打开下面的地址。</p>'
    pack = io.BytesIO()
    with zipfile.ZipFile(pack, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr(PACKAGE.name, payload if payload is not None else PACKAGE.read_bytes())
    encoded = base64.b64encode(pack.getvalue()).decode("ascii")
    address = url.split('/')[2].split(':')[0]
    return layout('合账识别版 1.0.0', f"""
<div id="status" aria-live="polite">正在检查传输服务…</div>
<div id="scan" hidden>
{code}
<small>电脑地址 {html.escape(address)}　·　剩余 <span id="clock"></span></small>
<p>用系统相机扫码，选 Safari 打开。切换网络后请重新运行「传到手机」。</p>
<details><summary>查看手机访问地址</summary><code>{html.escape(url)}</code></details>
</div>
<hr><b>扫码一直加载？用微信传给自己</b>
<p>将下面的 ZIP 发给自己的「文件传输助手」。手机上只解压「合账手机安装.zip」，用 Scriptable 打开里面的脚本。识别包 hezhang-ocr-v1.zip 保持原样。</p>
<a class="button" download="合账手机安装.zip" href="data:application/zip;base64,{encoded}">保存手机安装包</a>
<small>只有空白程序，不含账单。此页不会代发微信。传输窗口 15 分钟后自动退出。</small>
<script nonce="{nonce}">"""+DASH_JS+'</script>',nonce=nonce)


DASH_JS = """
const statusBox=document.getElementById('status'),scan=document.getElementById('scan')
let first=Date.now()
function show(msg,warn=false){statusBox.textContent=msg;statusBox.className=warn?'warn':''}
async function poll(){
  const ac=new AbortController(),timeout=setTimeout(()=>ac.abort(),2500)
  try{
    const r=await fetch('./status',{cache:'no-store',signal:ac.signal})
    if(!r.ok)throw Error()
    const state=await r.json()
    if(state.changed||state.left<=0){
      scan.hidden=true
      show(state.changed?'电脑网络已切换。请重新双击「传到手机」生成新码。':'二维码已过期。请重新运行「传到手机」。',true)
      return
    }
    scan.hidden=false
    const seconds=state.left
    document.getElementById('clock').textContent=Math.floor(seconds/60)+' 分 '+String(seconds%60).padStart(2,'0')+' 秒'
    if(state.sent)show('安装文件已发出，请在 iPhone 的下载列表中打开。')
    else if(state.opened)show('手机已打开下载页，请点「下载合账识别版.scriptable」。')
    else if(Date.now()-first>25000)show('仍未收到手机请求。若一直转圈，可以用下方的微信方式。',true)
    else show('传输服务已就绪，正在等待手机扫码')
    setTimeout(poll,1500)
  }catch(e){
    scan.hidden=true
    show('传输服务已停止或已过期。请重新双击「传到手机」，或直接用下方安装包。',true)
  }finally{clearTimeout(timeout)}
}
poll()
"""


def bound_ip(ip):
    if ip=='127.0.0.1':
        return True
    try:
        with socket.socket(socket.AF_INET,socket.SOCK_DGRAM) as sock:
            sock.bind((ip,0))
        return True
    except OSError:
        return False


class DownloadServer(ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True

    def __init__(self, ip, payload, lifetime=LIFETIME, dashboard=None):
        if not private(ip) and ip != '127.0.0.1':
            raise ValueError('只能绑定本机的一个私有 IPv4 地址。')
        self.deadline = time.monotonic() + min(lifetime, LIFETIME)
        self.path = '/' + secrets.token_urlsafe(24) + '/'
        self.download = self.path + 'hezhang.scriptable'
        self.dashboard = dashboard
        self.opened = self.sent = False
        if dashboard is not None and ip != '127.0.0.1':
            raise ValueError('控制页仅允许电脑本机访问。')
        self.ocr_payload = offline_pack() if dashboard is None else None
        self.ocr_download = self.path + 'hezhang-ocr-v1.zip' if self.ocr_payload else None
        self.page = phone_page(self.download, self.ocr_download) if dashboard is None else desktop_page(dashboard.url, payload).encode('utf-8')
        self.payload = payload
        super().__init__((ip, 0), Handler)
        self.authority = f'{ip}:{self.server_port}'
        self.url = 'http://' + self.authority + self.path

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        # Avoid HTTPServer.server_bind's host lookup.
        self.socket.bind(self.server_address)
        self.server_address = self.socket.getsockname()
        self.server_name, self.server_port = self.server_address

    def verify_request(self, request, client_address):
        ip = client_address[0]
        return ip == '127.0.0.1' or (self.dashboard is None and private(ip))

    def handle_error(self, request, client_address):
        pass

    def run(self):
        while (remaining := self.deadline - time.monotonic()) > 0:
            self.timeout = min(1, remaining)
            self.handle_request()


class Handler(BaseHTTPRequestHandler):
    timeout = 5

    def log_message(self, *args):
        pass

    def send_error(self, code, *args, **kwargs):
        self.close_connection = True
        self.send_response_only(code)
        self.send_header('Connection', 'close')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        server = self.server
        desktop = server.dashboard is not None
        accepted = (server.path,server.path+'status') if desktop else (server.path,server.download,server.ocr_download)
        if (self.headers.get('Host') != server.authority or time.monotonic() >= server.deadline
                or self.requestline.split()[1] != self.path
                or self.path not in accepted):
            return self.send_error(404)
        downloading = self.path == server.download
        offline = self.path == server.ocr_download
        data = server.payload if downloading else server.page
        kind = 'application/octet-stream' if downloading else 'text/html; charset=utf-8'
        if offline:
            data = server.ocr_payload
            kind = 'application/zip'
        if desktop and self.path != server.path:
            peer=server.dashboard
            data=json.dumps({'left':max(0,int(peer.deadline-time.monotonic())),
                             'changed':not bound_ip(peer.server_address[0]),
                             'opened':peer.opened,'sent':peer.sent}).encode('ascii')
            kind='application/json'
        self.send_response_only(200)
        self.send_header('Content-Type', kind)
        if downloading:
            self.send_header('Content-Disposition', 'attachment; filename="Hezhang-WeChat.scriptable"; filename*=UTF-8' + "''" + quote(PACKAGE.name))
        elif offline:
            self.send_header('Content-Disposition', 'attachment; filename="hezhang-ocr-v1.zip"')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Connection', 'close')
        self.send_header('Content-Length', str(len(data)))
        self.end_headers()
        if self.command == 'GET':
            self.wfile.write(data)
            if not desktop and (self.client_address[0]!=server.server_address[0] or self.client_address[0]=='127.0.0.1'):
                if downloading:
                    server.sent=True
                    print('已向请求设备发出安装文件。',flush=True)
                elif offline:
                    print('已向请求设备发出离线识别包。',flush=True)
                else:
                    server.opened=True
                    print('已收到下载页请求。',flush=True)

    do_HEAD = do_GET


def iphone_address(routes):
    for line in routes.splitlines():
        words = line.split()
        if len(words) < 5 or words[:3] != ['0.0.0.0', '0.0.0.0', '172.20.10.1']:
            continue
        if re.fullmatch(r'172\.20\.10\.(?:[2-9]|1[0-4])', words[3]):
            return words[3]
    return None


def wait_for_iphone():
    deadline = time.monotonic() + LIFETIME
    print('等候之前的 iPhone 热点，最长 15 分钟，期间不开放下载。', flush=True)
    while time.monotonic() < deadline:
        ip = iphone_address(network_info('route.exe', 'PRINT', '-4'))
        if ip and bound_ip(ip):
            return ip
        time.sleep(3)
    raise ValueError('未连上 iPhone 热点。连接后双击「传到手机」重试。')


def main():
    if not PACKAGE.is_file() or PACKAGE.is_symlink() or not PACKAGE.stat().st_size:
        raise ValueError('未找到合账识别版.scriptable。请先完整解压安装包，保留文件和文件夹的相对位置。')
    ip = wait_for_iphone() if sys.argv[1:] == ['--wait-iphone'] else select_ip()
    with DownloadServer(ip, PACKAGE.read_bytes()) as server:
        print('仅供同一可信网络内的 iPhone 下载，15 分钟后自动停止。',flush=True)
        print('电脑当前地址',server.server_address[0],flush=True)
        print('手机端口',server.server_port,flush=True)
        print('请保持窗口开启。传输完成后按 Ctrl+C 结束。',flush=True)
        with DownloadServer('127.0.0.1',server.payload,dashboard=server) as board:
            threads=[threading.Thread(target=x.run,daemon=True) for x in (server,board)]
            for th in threads: th.start()
            try:
                conn=HTTPConnection(server.server_address[0],server.server_port,timeout=4)
                try:
                    conn.request('HEAD',server.download)
                    reply=conn.getresponse()
                    if reply.status != 200 or int(reply.getheader('Content-Length','0'))!=len(server.payload):
                        raise ValueError('电脑自检未通过，请使用合账手机安装.zip。')
                finally:
                    conn.close()
                print('下载服务本机自检通过。',flush=True)
                print('本机控制页',board.url,flush=True)
                try:
                    os.startfile(board.url)
                except OSError:
                    print('请在电脑浏览器中打开',board.url,flush=True)
                while threads[0].is_alive():
                    threads[0].join(1)
                    if not bound_ip(server.server_address[0]):
                        print('网络地址已变，请关闭页面并重新运行。',flush=True)
                        break
            finally:
                server.deadline=board.deadline=0
                for th in threads: th.join(1.2)
    print('本次传输已结束。')


if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print('\n已停止传输。')
    except (ValueError, OSError, subprocess.SubprocessError, EOFError) as exc:
        print('无法传输，请检查网络和文件后重试。', exc)
        raise SystemExit(1)
