"""Zooming in the photo viewer: scrolling zooms towards the mouse (that point stays put), dragging looks
around, double click zooms in and back, + − 0 keys, pinching on a phone (a swipe doesn't step to the next photo then)."""
import sys, time
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
IMG = '.lightbox img'
with sync_playwright() as p:
    b = p.chromium.launch()
    def start(**kw):
        page = b.new_context(**kw).new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
        page.wait_for_selector('.chat-row:has-text("Alice")', timeout=20000); page.click('.chat-row:has-text("Alice")')
        page.click('.img-btn:has(img[alt="view.png"])', timeout=15000); page.wait_for_selector(IMG); time.sleep(0.8)
        return page
    page = start(viewport={'width': 1300, 'height': 900})
    box = lambda pg=page: pg.locator(IMG).bounding_box()
    a = box(); x, y = a['x'] + a['width'] * 0.75, a['y'] + a['height'] * 0.6
    page.mouse.move(x, y)
    for _ in range(6): page.mouse.wheel(0, -200); time.sleep(0.05)
    c = box(); print('zoomed', round(c['width'] / a['width'], 2), 'x')
    assert c['width'] > a['width'] * 3
    fx, fy = (x - c['x']) / c['width'], (y - c['y']) / c['height']; print('under the mouse:', round(fx, 3), round(fy, 3))
    assert abs(fx - 0.75) < 0.01 and abs(fy - 0.6) < 0.01, 'the point under the mouse moved'
    page.screenshot(path=S + '/e2e93.png')
    page.mouse.down(); page.mouse.move(x + 80, y + 50, steps=5); page.mouse.up(); d = box()
    assert abs(d['x'] - c['x'] - 80) < 2 and abs(d['y'] - c['y'] - 50) < 2, (c, d)
    assert page.locator('.lightbox').count() == 1, 'dragging closed it'
    for _ in range(12): page.mouse.wheel(0, 300)
    time.sleep(0.2); assert abs(box()['width'] - a['width']) < 1 and abs(box()['x'] - a['x']) < 1, 'not back to normal'
    page.mouse.dblclick(x, y); time.sleep(0.2); assert box()['width'] > a['width'] * 2
    page.mouse.dblclick(x, y); time.sleep(0.2); assert abs(box()['width'] - a['width']) < 1
    page.keyboard.press('+'); assert box()['width'] > a['width'] * 1.3; page.keyboard.press('0'); time.sleep(0.1); assert abs(box()['width'] - a['width']) < 1
    page.keyboard.press('Escape'); page.wait_for_selector('.lightbox', state='detached')
    print('mouse ok')
    ph = start(viewport={'width': 390, 'height': 800}, has_touch=True, is_mobile=True); a = box(ph)
    count = lambda: ph.locator('.lightbox-count').inner_text() if ph.locator('.lightbox-count').count() else ''
    before = count(); cdp = ph.context.new_cdp_session(ph)
    def touch(kind, *pts): cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]}); time.sleep(0.03)
    touch('touchStart', (180, 400)); touch('touchStart', (180, 400), (210, 400))
    for k in range(1, 7): touch('touchMove', (180 - 12 * k, 400), (210 + 12 * k, 400))
    touch('touchEnd'); time.sleep(0.3); c = box(ph); print('pinched', round(c['width'] / a['width'], 2), 'x')
    assert c['width'] > a['width'] * 2.5
    touch('touchStart', (300, 400)); [touch('touchMove', (300 - 20 * k, 400)) for k in range(1, 7)]; touch('touchEnd'); time.sleep(0.4)
    assert box(ph)['x'] < c['x'] - 60 and count() == before, 'dragging a zoomed photo should move it, not step'
    print('touch ok')
    b.close()
print('ERRORS:', errors)
assert not errors
