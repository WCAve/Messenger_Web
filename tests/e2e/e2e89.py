"""WhatsApp motion photos: the photo and its short video (linked to it) show as one photo with "▶ Motion",
which plays the video over the photo; either order; the video isn't in the chat's media list."""
import sys, time, json, urllib.request
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
def req(base, path, data=None):
    r = urllib.request.Request(base + path, data=json.dumps(data).encode() if data is not None else None, headers={'content-type': 'application/json'}, method='POST' if data is not None else 'GET')
    return json.loads(urllib.request.urlopen(r).read() or b'null')
wa = lambda path, data=None: req('http://127.0.0.1:8090', path, data)
row = lambda t: f'.chat-row-wrap:has(.chat-title:text-is("{t}"))'
raw = lambda mid: mid.split('_')[2]
def until(fn, what, secs=12):
    end = time.time() + secs
    while time.time() < end:
        if fn(): return
        time.sleep(0.3)
    raise AssertionError('timed out: ' + what)
motion = lambda parent: {'data': {'associationType': 'MOTION_PHOTO', 'parentMsgKey': {'id': parent}}}
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={'width': 1400, 'height': 1000})
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
    page.wait_for_selector(row('Familie'), timeout=20000); time.sleep(2)
    page.click(row('Familie')); page.wait_for_selector('.msg')
    n0 = page.locator('.msg').count()

    # 1. The photo, then its video
    photo = wa('/mock/incoming', {'group': True, 'from': 'jan', 'text': 'Kijk dit', 'media': 'image/jpeg'})
    page.wait_for_selector('.msg:has-text("Kijk dit") img')
    wa('/mock/incoming', {'group': True, 'from': 'jan', 'text': '', 'media': 'video/mp4', 'extra': motion(raw(photo['id']))})
    page.wait_for_selector('.msg:has-text("Kijk dit") .motion-tag', timeout=10000); time.sleep(0.5)
    assert page.locator('.msg').count() == n0 + 1, page.locator('.msg').count() - n0
    page.screenshot(path=S + '/e2e89-motion.png')
    # ▶ Motion plays the video over the photo (and doesn't open the photo big)
    page.click('.msg:has-text("Kijk dit") .motion-tag'); page.wait_for_selector('.msg:has-text("Kijk dit") video.motion-video')
    assert not page.locator('.lightbox').count(), 'opened the photo'
    page.click('.msg:has-text("Kijk dit") .motion-tag'); page.wait_for_selector('.msg:has-text("Kijk dit") video.motion-video', state='detached')
    print('photo then video ok')

    # 2. The video first, then the photo (a moment later)
    n1 = page.locator('.msg').count()
    pid = 'false_120363000000000001@g.us_MOTION2PHOTO_31655500001@c.us'
    wa('/mock/incoming', {'group': True, 'from': 'jan', 'text': '', 'media': 'video/mp4', 'extra': motion('MOTION2PHOTO')})
    time.sleep(1)
    wa('/mock/incoming', {'group': True, 'from': 'jan', 'text': 'Andersom', 'media': 'image/jpeg', 'payload': {'id': pid}})
    page.wait_for_selector('.msg:has-text("Andersom") .motion-tag', timeout=12000); time.sleep(0.5)
    assert page.locator('.msg').count() == n1 + 1, page.locator('.msg').count() - n1
    print('video then photo ok')

    # Not in the chat's photos and videos
    conv = [c for c in page.evaluate("fetch('/api/conversations').then(r => r.json())") if c.get('title') == 'Familie'][0]
    media = page.evaluate("id => fetch('/api/conversations/' + id + '/media').then(r => r.json())", conv['id'])
    assert not [x for x in media['items'] if x['attachment'].get('motion')], 'motion video in the media list'
    assert not errors, errors
    b.close()
print('e2e89 ok')
