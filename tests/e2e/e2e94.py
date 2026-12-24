"""The photo editor: open an attached photo, draw, hide a part, add Impact text, crop, turn, undo; what's
sent is that picture. Opening it again goes on where you left off; cancelling changes nothing; on a phone it fits."""
import sys, time, json, base64, io, urllib.request
from PIL import Image
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
sent = lambda: [s for s in json.loads(urllib.request.urlopen('http://127.0.0.1:8080/mock/sent').read()) if s.get('base64_attachments')]
W, H = 1200, 800
src = Image.new('RGB', (W, H), (40, 90, 200))
for x in range(600, 1200, 4):  # the right half: thin stripes
    src.paste((255, 255, 255), (x, 0, x + 2, H))
buf = io.BytesIO(); src.save(buf, 'JPEG', quality=95); FILE = {'name': 'foto.jpg', 'mimeType': 'image/jpeg', 'buffer': buf.getvalue()}
near = lambda a, b, d=45: all(abs(x - y) <= d for x, y in zip(a, b))
with sync_playwright() as p:
    b = p.chromium.launch()
    def start(**kw):
        page = b.new_context(**kw).new_page(); page.on('pageerror', lambda e: errors.append(str(e)))
        page.on('dialog', lambda d: d.accept())
        page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
        page.wait_for_selector('.chat-row:has-text("Alice")', timeout=20000); page.click('.chat-row:has-text("Alice")'); page.wait_for_selector('.msg')
        page.set_input_files('input.attach-photos', FILE); page.click('button[aria-label="Edit foto.jpg"]'); page.wait_for_selector('.photo-canvas canvas'); time.sleep(0.4)
        return page
    page = start(viewport={'width': 1300, 'height': 900})
    def at(fx, fy):
        r = page.locator('.photo-canvas canvas').bounding_box(); return r['x'] + fx * r['width'], r['y'] + fy * r['height']
    def drag(x0, y0, x1, y1):
        page.mouse.move(*at(x0, y0)); page.mouse.down(); page.mouse.move(*at((x0 + x1) / 2, (y0 + y1) / 2), steps=4); page.mouse.move(*at(x1, y1), steps=4); page.mouse.up()
    tool = lambda t: page.click(f'.photo-tools button:has-text("{t}")')
    def finish():
        n = len(sent()); page.click('.photo-editor button:has-text("Done")'); page.wait_for_selector('.photo-editor', state='detached')
        page.wait_for_selector('.edit-photo:has-text("Edited")'); return n
    def send(n):
        page.click('.composer-row textarea'); page.keyboard.press('Enter')
        for _ in range(60):
            if len(sent()) > n: break
            time.sleep(0.2)
        head = sent()[-1]['base64_attachments'][0][:40]; time.sleep(1)  # the fake Signal shortens what it keeps: the picture itself from the app
        data = page.evaluate('''async () => {
            const id = [...document.querySelectorAll('.msg.out .img-btn img')].pop().getAttribute('src').match(/attachments\\/([^/?]+)/)[1];
            const b = await (await fetch('/api/attachments/' + id)).blob();
            return await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result.split(',')[1]); r.readAsDataURL(b); });
        }''')
        return head, Image.open(io.BytesIO(base64.b64decode(data))).convert('RGB')

    drag(0.05, 0.9, 0.45, 0.9)                              # a red pen line
    tool('Hide'); drag(0.55, 0.3, 0.95, 0.7)                # blocks over the stripes
    tool('Text'); page.mouse.click(*at(0.25, 0.3))
    page.wait_for_selector('.photo-text textarea:focus'); page.keyboard.type('one does not')
    on = lambda: page.locator('.photo-fonts button.on').all_inner_texts(); color = lambda: page.get_attribute('.photo-colors button.on', 'aria-label')
    assert on() == ['Plain'] and color() == 'Color #e53935', (on(), color())  # plain unless you choose another
    page.click('.photo-fonts button:has-text("Impact")'); assert on() == ['Impact', 'Outline'] and color() == 'Color #ffffff', (on(), color())
    tool('Box'); drag(0.02, 0.02, 0.1, 0.1); page.keyboard.press('Control+z')  # undone
    tool('Text'); page.mouse.click(*at(0.25, 0.3)); page.wait_for_selector('.photo-text textarea')
    page.screenshot(path=S + '/e2e94.png')
    n = finish(); page.locator('.pending-files').screenshot(path=S + '/e2e94-chip.png')
    # again: still there to change; cancelling leaves the photo as it was
    page.click('.edit-photo'); page.wait_for_selector('.photo-canvas canvas'); time.sleep(0.3)
    tool('Text'); page.mouse.click(*at(0.25, 0.3)); assert page.input_value('.photo-text textarea') == 'one does not'
    page.keyboard.press('Escape'); page.click('.photo-editor button[aria-label=Cancel]'); page.wait_for_selector('.photo-editor', state='detached')
    head, im = send(n); im.save(S + '/e2e94-sent.png'); print('sent:', head, im.size)
    assert head.startswith('data:image/jpeg') and im.size == (W, H)
    assert near(im.getpixel((300, 720)), (229, 57, 53)), ('pen', im.getpixel((300, 720)))
    assert near(im.getpixel((50, 25)), (40, 90, 200), 25), 'the undone box is there'
    hidden = [im.getpixel((x, 400)) for x in range(720, 1080)]; spread = max(c[0] for c in hidden) - min(c[0] for c in hidden); print('hidden part, spread:', spread)
    assert spread < 60, 'the stripes can still be seen'
    area = im.crop((100, 170, 500, 310)); px = [area.getpixel((x, y)) for x in range(area.width) for y in range(area.height)]
    white, black = sum(min(c) > 230 for c in px), sum(max(c) < 40 for c in px); print('text: white', white, 'black', black); assert white > 2500 and black > 1500
    print('drawing ok')

    # Crop to the left half, then turn
    page.set_input_files('input.attach-photos', FILE); page.click('button[aria-label="Edit foto.jpg"]'); page.wait_for_selector('.photo-canvas canvas'); time.sleep(0.4)
    tool('Crop'); drag(1, 0.5, 0.5, 0.5); page.screenshot(path=S + '/e2e94-crop.png'); page.click('.photo-options button:has-text("Turn")')
    n = finish(); head, im = send(n); print('cropped and turned:', im.size); assert abs(im.size[0] - 800) <= 2 and abs(im.size[1] - 600) <= 6, im.size
    assert near(im.getpixel((20, 20)), (40, 90, 200), 25) and near(im.getpixel((780, 560)), (40, 90, 200), 25)
    print('crop ok')

    page = start(viewport={'width': 390, 'height': 760}, has_touch=True, is_mobile=True)
    tool('Text'); page.touchscreen.tap(*at(0.5, 0.5)); page.wait_for_selector('.photo-text textarea'); page.fill('.photo-text textarea', 'telefoon 😀'); page.screenshot(path=S + '/e2e94-phone.png')
    assert page.evaluate('document.documentElement.scrollWidth') <= 390
    for sel in ('.photo-tools button >> nth=0', '.photo-tools button >> nth=7', '.photo-editor .btn.primary', '.photo-canvas canvas'):
        r = page.locator(sel).bounding_box(); assert r['x'] >= -1 and r['x'] + r['width'] <= 391 and r['y'] + r['height'] <= 761, (sel, r)
    b.close()
print('ERRORS:', errors)
assert not errors
