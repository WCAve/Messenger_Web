"""Pasting a moving .gif file into the message box: WhatsApp gets it as a video that plays as a GIF, Signal as
the .gif itself (signal-cli can't mark a video as a GIF; Signal's apps play a .gif as it is). With a caption;
several at once each go as a GIF. A GIF copied from a web page (its first frame as PNG, plus HTML with the address)
is fetched and goes as the moving GIF too; when it can't be had, the still goes, and it says so."""
import os, sys, time, json, base64, threading, http.server, urllib.request
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
GIF = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'fake.gif'), 'rb').read()
PNG = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'photo.png'), 'rb').read()
STILL = bytes.fromhex('47494638396101000100800000000000ffffff21f90401000000002c00000000010001000002024401003b')
asked = []
class Site(http.server.BaseHTTPRequestHandler):  # the web page's pictures
    def do_GET(self):
        asked.append(self.path); name = self.path.split('?')[0]
        body = {'/kat.gif': GIF, '/slow.gif': GIF, '/200.gif': GIF, '/still.gif': STILL}.get(name)
        if name == '/slow.gif': time.sleep(2)
        self.send_response(200 if body else 404); self.end_headers(); self.wfile.write(body or b'')
    def log_message(self, *a): pass
site = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Site); threading.Thread(target=site.serve_forever, daemon=True).start()
WEB = f'http://127.0.0.1:{site.server_port}'
sent = lambda port: json.loads(urllib.request.urlopen(f'http://127.0.0.1:{port}/mock/sent').read())
wa = lambda: [s for s in sent(8090) if s['path'] in ('/api/sendFile', '/api/sendVideo', '/api/sendImage')]
sig = lambda: [s for s in sent(8080) if s.get('base64_attachments')]
def until(fn, what, secs=10):
    end = time.time() + secs
    while time.time() < end:
        if fn(): return
        time.sleep(0.2)
    raise AssertionError('timed out: ' + what)
row = lambda t: f'.chat-row-wrap:has(.chat-title:text-is("{t}"))'
MSG = '.composer-row textarea'
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={'width': 1300, 'height': 900}); page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
    page.wait_for_selector(row('Alice de Vries'), timeout=20000); page.wait_for_selector(row('Jan Bakker'), timeout=20000)
    def paste(names):  # what the browser gives when you copy files in a file manager and paste them
        page.click(MSG)
        page.evaluate("""([sel, b64, names]) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const d = new DataTransfer();
          for (const n of names) d.items.add(new File([bytes], n, { type: 'image/gif' }));
          document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }""", [MSG, base64.b64encode(GIF).decode(), names])

    page.click(row('Jan Bakker')); page.wait_for_selector('.msg:has-text("Kijk eens")'); n = len(wa())
    paste(['kat.gif']); page.keyboard.type('geplakt'); page.screenshot(path=S + '/e2e95.png'); page.keyboard.press('Enter')
    until(lambda: len(wa()) == n + 1, 'sent to WhatsApp'); s = wa()[-1]
    assert s['path'] == '/api/sendVideo' and s['convert'] is True and s['file']['mimetype'] == 'image/gif' and s['caption'] == 'geplakt', (s['path'], s.get('convert'), s.get('caption'))
    page.wait_for_selector('.msg.out:has(.body:has-text("geplakt")) .gif-tag'); print('whatsapp ok')
    paste(['een.gif', 'twee.gif']); page.keyboard.press('Enter'); until(lambda: len(wa()) == n + 3, 'both sent'); assert all(x['path'] == '/api/sendVideo' for x in wa()[-2:]); print('two at once ok')

    # "Copy image" on a web page
    def copied(src):
        page.click(MSG)
        page.evaluate("""([sel, b64, src]) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); const d = new DataTransfer();
          d.items.add(new File([bytes], 'image.png', { type: 'image/png' })); d.setData('text/html', `<meta charset='utf-8'><img src="${src}" alt="x"/>`);
          document.querySelector(sel).dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }""", [MSG, base64.b64encode(PNG).decode(), src])
    def goes(src, path, what):
        n = len(wa()); copied(src); page.keyboard.type(what); page.wait_for_selector('.pending-file'); page.wait_for_selector('.composer .send-btn:enabled')
        note = page.locator('.pending-file:has-text("Only a still picture")').count(); page.click(MSG); page.keyboard.press('Enter')
        until(lambda: len(wa()) == n + 1, what); assert wa()[-1]['path'] == path and wa()[-1]['caption'] == what, (what, wa()[-1]['path']); return note
    copied(WEB + '/slow.gif'); page.wait_for_selector('.pending-file:has-text("Getting the moving GIF")'); page.screenshot(path=S + '/e2e95-fetching.png')
    n = len(wa()); page.keyboard.press('Enter'); time.sleep(0.5); assert len(wa()) == n, 'sent the first frame before the GIF was there'
    page.wait_for_selector('.pending-file:has-text("slow.gif")'); page.keyboard.press('Enter'); until(lambda: len(wa()) == n + 1, 'copied GIF'); assert wa()[-1]['path'] == '/api/sendVideo'
    assert wa()[-1]['file']['mimetype'] == 'image/gif' and wa()[-1]['file']['data'].startswith('R0lGOD'), wa()[-1]['file']
    assert goes(WEB + '/kat.gif?a=1&amp;b=2', '/api/sendVideo', 'met vraagteken') == 0 and '/kat.gif?a=1&b=2' in asked
    assert goes(WEB + '/200.webp?x=giphy', '/api/sendVideo', 'giphy webp') == 0
    assert goes('data:image/gif;base64,' + base64.b64encode(GIF).decode(), '/api/sendVideo', 'in de pagina') == 0
    assert goes(WEB + '/weg.gif', '/api/sendImage', 'bestaat niet') == 1, 'should say only a still picture is there'
    assert goes(WEB + '/still.gif', '/api/sendImage', 'staat stil') == 0
    k = len(asked); assert goes(WEB + '/foto.jpg', '/api/sendImage', 'gewone foto') == 0 and len(asked) == k, 'an ordinary picture is not fetched'
    # the same through the browser's real clipboard and Ctrl+V
    page.context.grant_permissions(['clipboard-read', 'clipboard-write']); n = len(wa())
    page.evaluate("""([b64, src]) => navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }),
      'text/html': new Blob([`<img src="${src}">`], { type: 'text/html' }) })])""", [base64.b64encode(PNG).decode(), WEB + '/kat.gif'])
    page.click(MSG); page.keyboard.press('Control+v'); page.wait_for_selector('.pending-file:has-text("kat.gif")'); page.keyboard.press('Enter')
    until(lambda: len(wa()) == n + 1, 'real paste'); assert wa()[-1]['path'] == '/api/sendVideo'; print('real Ctrl+V ok')
    print('copied from a page ok')

    page.click(row('Alice de Vries')); page.wait_for_selector('.msg'); n = len(sig())
    paste(['kat.gif']); page.keyboard.type('ook hier'); page.keyboard.press('Enter'); until(lambda: len(sig()) == n + 1, 'sent to Signal'); s = sig()[-1]
    assert s['message'] == 'ook hier' and 'image/gif' in s['base64_attachments'][0][:40]
    page.wait_for_selector('.msg.out:has(.body:has-text("ook hier")) .gif-tag'); print('signal ok')
    b.close()
print('ERRORS:', errors)
assert not errors
