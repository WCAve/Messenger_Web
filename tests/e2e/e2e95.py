"""Pasting a moving .gif file into the message box: WhatsApp gets it as a video that plays as a GIF, Signal as
the .gif itself (signal-cli can't mark a video as a GIF; Signal's apps play a .gif as it is). With a caption;
several at once each go as a GIF."""
import os, sys, time, json, base64, urllib.request
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
GIF = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'fake.gif'), 'rb').read()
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

    page.click(row('Alice de Vries')); page.wait_for_selector('.msg'); n = len(sig())
    paste(['kat.gif']); page.keyboard.type('ook hier'); page.keyboard.press('Enter'); until(lambda: len(sig()) == n + 1, 'sent to Signal'); s = sig()[-1]
    assert s['message'] == 'ook hier' and 'image/gif' in s['base64_attachments'][0][:40]
    page.wait_for_selector('.msg.out:has(.body:has-text("ook hier")) .gif-tag'); print('signal ok')
    b.close()
print('ERRORS:', errors)
assert not errors
