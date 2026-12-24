"""Picking a GIF opens a window with room for a caption; nothing is sent before that. With and without a
caption, on Signal and WhatsApp; what was already typed becomes the caption; Esc goes back to the GIFs;
when sending fails the caption stays; fits on a phone."""
import os, sys, time, json, urllib.request
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
GIF = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures', 'fake.gif'), 'rb').read()
CORS = {'access-control-allow-origin': '*'}
def fake_giphy(route):
    if 'api.giphy.com' in route.request.url:
        data = [{'id': f'g{i}', 'title': f'cat {i}', 'images': {'fixed_width': {'url': f'https://media.giphy.com/media/g{i}/200w.gif', 'width': '200', 'height': '150'},
                 'downsized': {'url': f'https://media.giphy.com/media/g{i}/big.gif'}}} for i in range(12)]
        return route.fulfill(status=200, content_type='application/json', body=json.dumps({'data': data}), headers=CORS)
    route.fulfill(status=200, content_type='image/gif', body=GIF, headers=CORS)
sent = lambda port: json.loads(urllib.request.urlopen(f'http://127.0.0.1:{port}/mock/sent').read())
sig = lambda: [s for s in sent(8080) if s.get('base64_attachments')]
wa = lambda: [s for s in sent(8090) if s['path'] == '/api/sendFile']
def until(fn, what, secs=10):
    end = time.time() + secs
    while time.time() < end:
        if fn(): return
        time.sleep(0.2)
    raise AssertionError('timed out: ' + what)
row = lambda t: f'.chat-row-wrap:has(.chat-title:text-is("{t}"))'
BOX = '.gif-dialog textarea'; MSG = '.composer-row textarea'
with sync_playwright() as p:
    b = p.chromium.launch()
    def start(**kw):
        ctx = b.new_context(**kw); ctx.route('https://*.giphy.com/**', fake_giphy)
        page = ctx.new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
        page.wait_for_selector(row('Alice de Vries'), timeout=20000); page.wait_for_selector(row('Jan Bakker'), timeout=20000)
        return page
    def pick(page):
        page.click('.composer button[aria-label=GIF]'); page.wait_for_selector('.gif-cell img'); page.locator('.gif-cell').nth(1).click(); page.wait_for_selector('.gif-dialog img')
    closed = lambda page: page.locator('.gif-dialog').count() == 0 and page.locator('.picker-panel').count() == 0
    page = start(viewport={'width': 1300, 'height': 900})

    page.click(row('Alice de Vries')); page.wait_for_selector('.msg'); n = len(sig())
    pick(page); time.sleep(1); assert len(sig()) == n, 'sent before the caption'
    page.screenshot(path=S + '/e2e92.png')
    page.keyboard.press('Escape'); until(lambda: not page.locator('.gif-dialog').count(), 'Esc closes the window')
    assert page.locator('.gif-cell').count() == 12, 'Esc should go back to the GIFs'
    page.locator('.gif-cell').nth(1).click(); page.wait_for_selector(BOX + ':focus')
    page.keyboard.type('Kijk *deze* kat :thumbsup:'); page.keyboard.press('Enter')
    until(lambda: len(sig()) == n + 1 and closed(page), 'sent to Signal')
    s = sig()[-1]; print('Signal:', s['message'], s.get('attachment_types')); assert 'deze' in s['message'] and '👍' in s['message'] and 'image/gif' in s['base64_attachments'][0][:40]
    page.wait_for_selector('.msg.out:has(.gif-tag):has(.body:has-text("Kijk deze kat"))')
    # without a caption: Enter straight away
    pick(page); page.keyboard.press('Enter'); until(lambda: len(sig()) == n + 2 and closed(page), 'sent without a caption'); assert not sig()[-1]['message']
    # already typed: becomes the caption, and leaves the box; erased from the caption: stays in the box
    page.fill(MSG, 'alvast getypt'); pick(page); assert page.input_value(BOX) == 'alvast getypt'
    page.fill(BOX, ''); page.keyboard.press('Enter'); until(lambda: len(sig()) == n + 3 and closed(page), 'third'); assert page.input_value(MSG) == 'alvast getypt'
    pick(page); page.keyboard.press('Enter'); until(lambda: len(sig()) == n + 4 and closed(page), 'fourth')
    assert sig()[-1]['message'] == 'alvast getypt' and page.input_value(MSG) == ''
    print('signal ok')

    # Giphy unreachable: said in the window, the caption stays
    page.click(row('Jan Bakker')); page.wait_for_selector('.msg:has-text("Kijk eens")'); n = len(wa())
    pick(page); page.fill(BOX, 'voor Jan')
    page.context.route('**/big.gif', lambda r: r.abort()); page.keyboard.press('Enter')
    page.wait_for_selector('.gif-dialog .form-error:has-text("download the GIF")'); assert page.input_value(BOX) == 'voor Jan' and len(wa()) == n
    page.context.unroute('**/big.gif'); page.click('.gif-dialog button[aria-label="Send GIF"]')
    until(lambda: len(wa()) == n + 1 and closed(page), 'sent to WhatsApp'); s = wa()[-1]; print('WhatsApp:', s.get('caption')); assert s['caption'] == 'voor Jan'
    print('whatsapp ok')

    phone = start(viewport={'width': 390, 'height': 700}, has_touch=True, is_mobile=True, color_scheme='dark')
    phone.click(row('Alice de Vries')); phone.wait_for_selector('.msg'); pick(phone); time.sleep(0.5); phone.screenshot(path=S + '/e2e92-phone.png')
    for sel in ('.gif-dialog img', BOX, '.gif-dialog .send-btn'):
        r = phone.locator(sel).bounding_box(); assert r['x'] >= 0 and r['x'] + r['width'] <= 390 and r['y'] + r['height'] <= 700, (sel, r)
    b.close()
print('ERRORS:', errors)
assert not errors
