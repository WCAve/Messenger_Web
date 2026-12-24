"""A photo or video with a long text: the text wraps under it, instead of stretching the bubble and leaving
an empty area beside the picture. Also with a long quote, a portrait video, and on a phone; plain text
messages stay wide."""
import sys, time, json, urllib.request
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
LONG = "Ah ja. Fantastisch, zo'n webshop waar je met punten een cadeautje uit mag kiezen. En er zit vrijwel alleen rommel tussen"
def post(path, body):
    r = urllib.request.Request('http://127.0.0.1:8080' + path, json.dumps(body).encode(), {'content-type': 'application/json'})
    return json.loads(urllib.request.urlopen(r).read())
photo = {'contentType': 'image/png', 'filename': 'view.png', 'id': 'mockphoto1.png', 'size': 1000, 'width': 640, 'height': 420}
clip = {'contentType': 'video/mp4', 'filename': 'clip.mp4', 'id': 'mockclip1.mp4', 'size': 1000, 'width': 90, 'height': 160}
quote = {'id': 1700000000000, 'author': '+31600000001', 'authorNumber': '+31600000001', 'authorUuid': '00000000-0000-4000-8000-000000000001', 'text': 'Geciteerd: ' + LONG}
def send(text, **extra): post('/mock/incoming', {'from': 'alice', 'text': text, 'extra': extra})
row = lambda t: f'.chat-row-wrap:has(.chat-title:text-is("{t}"))'
with sync_playwright() as p:
    b = p.chromium.launch()
    def open_chat(w, h):
        page = b.new_page(viewport={'width': w, 'height': h}); page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
        page.wait_for_selector(row('Alice de Vries'), timeout=20000); page.click(row('Alice de Vries')); page.wait_for_selector('.msg')
        return page
    page = open_chat(1500, 950)
    send('FOTO ' + LONG, attachments=[photo]); send('VIDEO ' + LONG, attachments=[clip])
    send('CITAAT', attachments=[photo], quote=quote); send('TEKST ' + LONG)
    page.wait_for_selector('.msg:has-text("TEKST")')
    def widths(pg, text, media):
        m = pg.locator(f'.msg:has(.body:has-text("{text}")) .bubble').last
        return m.bounding_box()['width'], m.locator(media).first.bounding_box()['width']
    def check(pg, where):
        for text, media in (('FOTO', '.images'), ('VIDEO', '.video'), ('CITAAT', '.images')):
            bubble, pic = widths(pg, text, media); print(where, text, 'bubble', round(bubble), 'picture', round(pic))
            assert bubble - pic <= 24, f'{where} {text}: {bubble - pic:.0f}px empty beside the picture'
    time.sleep(1); page.screenshot(path=S + '/e2e91.png'); check(page, 'computer')
    assert page.locator('.msg:has(.body:has-text("TEKST")) .bubble').last.bounding_box()['width'] > 500, 'plain text got narrow'
    phone = open_chat(390, 844); phone.wait_for_selector('.msg:has-text("TEKST")'); time.sleep(1)
    phone.screenshot(path=S + '/e2e91-phone.png'); check(phone, 'phone')
    b.close()
print('ERRORS:', errors)
assert not errors
