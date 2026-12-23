"""Files sent to Signal arrive as what they are: a sticker of your own (WebP) as a picture, not a voice
message, also when it's forwarded; and files with spaces, brackets or accents in their name aren't refused."""
import sys, time, json, base64, urllib.request
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
WEBP = base64.b64decode('UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==')  # 1 pixel
PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
def sends(): return [x for x in json.loads(urllib.request.urlopen('http://127.0.0.1:8080/mock/sent').read()) if x.get('base64_attachments')]
def sent(n, secs=15):
    end = time.time() + secs
    while time.time() < end:
        if len(sends()) >= n: return sends()[n - 1]
        time.sleep(0.25)
    raise AssertionError(f'send {n} never reached Signal')
row = lambda t: f'.chat-row-wrap:has(.chat-title:text-is("{t}"))'
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={'width': 1300, 'height': 950})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
    page.wait_for_selector(row('Alice de Vries'), timeout=20000)
    api = lambda method, path, body=None: page.evaluate("([m, p, b]) => fetch(p, {method: m, headers: {'content-type': 'application/json'}, body: b ? JSON.stringify(b) : undefined}).then(r => r.json())", [method, path, body])
    chats = {c['title']: c['id'] for c in api('GET', '/api/conversations')}
    alice, bob = chats['Alice de Vries'], chats['Weekend plans']

    # A sticker of your own, in a Signal chat
    api('POST', '/api/stickers/images', {'images': ['data:image/webp;base64,' + base64.b64encode(WEBP).decode()]})
    sticker = api('GET', '/api/stickers')['local']['unsorted'][0]
    m = api('POST', f'/api/conversations/{alice}/local-sticker', {'id': sticker['id']})
    s = sent(1); print('sticker:', s['attachment_names'], s['attachment_types'])
    assert s['attachment_types'] == ['image/webp'], s['attachment_types']

    # The same one forwarded
    api('POST', f"/api/messages/{m['id']}/forward", {'conversationIds': [bob]})
    s = sent(2); print('forwarded:', s['attachment_names'], s['attachment_types'])
    assert s['attachment_types'] == ['image/webp'], s['attachment_types']

    # Names the API only takes in quotes; they arrive unchanged
    for i, name in enumerate(['my photo (1).png', 'café.png', 'plain.png']):
        api('POST', f'/api/conversations/{alice}/messages', {'text': '', 'attachments': [{'name': name, 'type': 'image/png', 'data': PNG}]})
        s = sent(3 + i); print('file:', s['attachment_names'], s['attachment_types'])
        assert s['attachment_names'] == [name] and s['attachment_types'] == ['image/png'], s
    b.close()
print('ERRORS:', errors)
assert not errors
