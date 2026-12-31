"""What other people send can't break the app or be passed off as someone else's (the security review of
December 2026): edits, HD copies and quotes by the wrong person, impossible dates, odd reactions, texts and pages
made to be slow, disguised file names, a full disk; and signing in and out."""
import http.client, json, os, sqlite3, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
def post(port, path, data):
    r = urllib.request.Request(f'http://127.0.0.1:{port}{path}', data=json.dumps(data).encode(), headers={'content-type': 'application/json'}, method='POST')
    return json.loads(urllib.request.urlopen(r).read() or b'null')
sig = lambda path, data: post(8080, path, data)
wa = lambda path, data: post(8090, path, data)
def until(fn, what, secs=10):
    end = time.time() + secs
    while time.time() < end:
        v = fn()
        if v: return v
        time.sleep(0.2)
    raise AssertionError('timed out: ' + what)
row = lambda t: f'.chat-row-wrap:has(.chat-title:text-is("{t}"))'
def db(q, *a):
    c = sqlite3.connect(os.path.join(os.environ['E2E_DATA'], 'signal-web.db'), timeout=10)
    try:
        with c: return c.execute(q, a).fetchall()
    finally: c.close()
def node(code, **env):
    e = {**os.environ, 'DATA_DIR': tempfile.mkdtemp(), 'APP_PASSWORD': 'testpassword', 'DIST': f'file://{ROOT}/server/dist/', **env}
    r = subprocess.run(['node', '--no-warnings', '--input-type=module', '-e', code], env=e, capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr[-1500:]
    return r.stdout.strip()

# ---------- the parts on their own ----------
out = node("""const r = await import(process.env.DIST + 'richtext.js'); const l = await import(process.env.DIST + 'linkpreview.js'); let worst = 0;
  const time = (fn) => { const t = performance.now(); fn(); worst = Math.max(worst, performance.now() - t); };
  for (const p of ['*a ', '_a ', '~a *b ', '`a ', '```a ', '*_~a ', '*a\\n']) time(() => r.parseWaMarkup(p.repeat(64000 / p.length)));
  for (const p of ['<title>', '<meta ', '<meta', '<title', '<meta name="og:title" ']) time(() => l.parsePage(p.repeat(300000 / p.length), 'https://a.b/'));
  const page = l.parsePage('<title lang="nl"> Een <b> titel </title><meta property="og:description" content="1 < 2 en meer"><META name=x>', 'https://a.b/');
  console.log(JSON.stringify([Math.round(worst), page.title, page.description])); process.exit(0)""")
worst, title, desc = json.loads(out); print('slowest text or page:', worst, 'ms'); assert worst < 1000 and title == 'Een <b> titel' and desc == '1 < 2 en meer', out
CODE = """const a = await import(process.env.DIST + 'auth.js'); const was = a.signOutIfPasswordChanged(); a.createSession(); console.log(was, a.activeSessionCount()); process.exit(0)"""
d = tempfile.mkdtemp(); got = [node(CODE, DATA_DIR=d, APP_PASSWORD=p) for p in ('eerste-wachtwoord', 'eerste-wachtwoord', 'tweede-wachtwoord')]
assert got == ['false 1', 'false 2', 'true 1'], got; print('new password signs out ok')
out = node("""import fs from 'node:fs'; const m = await import(process.env.DIST + 'attachments.js'); fs.mkdirSync(process.env.DATA_DIR + '/attachments', { recursive: true });
  let msg = 'saved'; try { await m.saveDownload(new Response('abc'), m.localPath('x.bin')); } catch (e) { msg = e.message; } console.log(msg, fs.readdirSync(process.env.DATA_DIR + '/attachments').length); process.exit(0)""", KEEP_FREE_MB='999999999999')
assert out == 'not enough free disk space to download files 0', out; print('full disk ok')

with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={'width': 1300, 'height': 900}); page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
    page.wait_for_selector(row('Weekend plans'), timeout=20000); page.wait_for_selector(row('Familie'), timeout=20000); time.sleep(3)

    # ---------- Signal ----------
    page.click(row('Weekend plans')); page.wait_for_selector('.msg')
    ts = sig('/mock/incoming', {'from': 'bob', 'text': 'Echt van Bob', 'group': True})['timestamp']; page.wait_for_selector('.msg:has-text("Echt van Bob")')
    gid = lambda: json.loads(json.dumps({'groupInfo': {'groupId': db("SELECT group_id FROM conversations WHERE group_name = 'Weekend plans'")[0][0], 'type': 'DELIVER'}}))
    def edit(who, text): sig('/mock/envelope', {'from': who, 'envelope': {'editMessage': {'targetSentTimestamp': ts, 'dataMessage': {'timestamp': int(time.time() * 1000), 'message': text, **gid()}}}})
    edit('carol', 'Vervalst door Carol'); time.sleep(1); assert page.locator('.msg:has-text("Echt van Bob")').count() == 1, 'someone else edited it'
    edit('bob', 'Verbeterd door Bob'); page.wait_for_selector('.msg:has-text("Verbeterd door Bob")'); print('edits ok')
    ts = sig('/mock/incoming', {'from': 'bob', 'text': 'Ik kom niet', 'group': True})['timestamp']; bob = db("SELECT author, author_number FROM messages WHERE sent_ts = ?", ts)[0]
    sig('/mock/incoming', {'from': 'carol', 'text': 'zie je wel', 'group': True, 'extra': {'quote': {'id': ts, 'authorNumber': '+31622222222', 'author': '+31622222222', 'text': 'Ik kom wel'}}})
    q = page.wait_for_selector('.msg:has-text("zie je wel") .quote').inner_text(); assert 'Ik kom niet' in q and 'wel' not in q, q; print('quote ok')
    page.fill('.composer-row textarea', 'Van mij'); page.keyboard.press('Enter'); page.wait_for_selector('.msg.out:has-text("Van mij")')
    mine = until(lambda: db("SELECT id, sent_ts FROM messages WHERE body = 'Van mij' AND status != 'pending'"), 'sent')[0]; time.sleep(1.5); mine = db("SELECT id, sent_ts FROM messages WHERE id = ?", mine[0])[0]
    sig('/mock/incoming', {'from': 'bob', 'text': None, 'group': True, 'extra': {'adminDelete': {'targetSentTimestamp': mine[1]}}})
    until(lambda: db('SELECT deleted FROM messages WHERE id = ?', mine[0]) == [(1,)], 'deleted'); assert db('SELECT body FROM deleted_messages WHERE message_id = ?', mine[0]) == [('Van mij',)], 'no copy of my message'; print('admin deletion keeps a copy ok')
    # reactions named like built-in things
    r = {'targetAuthorNumber': '+31622222222', 'targetSentTimestamp': ts, 'isRemove': False}
    for who, e in (('carol', 'constructor'), ('alice', '__proto__')): sig('/mock/incoming', {'from': who, 'text': None, 'group': True, 'extra': {'reaction': {**r, 'emoji': e}}})
    page.wait_for_selector('.msg:has-text("Ik kom niet") .reactions:has-text("constructor")'); print('odd reactions ok')
    # impossible and far-away dates
    for n, t in enumerate((9_000_000_000_000_000, 4_000_000_000_000, 'morgen')): sig('/mock/incoming', {'from': 'alice', 'text': f'Rare datum {n}', 'ts': t})
    until(lambda: len(db("SELECT 1 FROM messages WHERE body LIKE 'Rare datum%'")) == 3, 'odd dates stored'); now = time.time() * 1000
    assert all(abs(x[0] - now) < 60_000 for x in db("SELECT sent_ts FROM messages WHERE body LIKE 'Rare datum%'")), 'odd dates kept'
    # one stored before this was checked: the page still works
    db("UPDATE messages SET sent_ts = 9000000000000000 WHERE body = 'Rare datum 0'"); db("UPDATE conversations SET last_message_at = 9000000000000000 WHERE id = (SELECT conversation_id FROM messages WHERE body = 'Rare datum 0')")
    sig('/mock/incoming', {'from': 'alice', 'text': '', 'extra': {'attachments': [{'id': 'raar.bin', 'contentType': 'application/octet-stream', 'filename': 'foto\u202egpj.exe', 'size': 3}]}})
    page.reload(); page.click(row('Alice de Vries')); page.wait_for_selector('.msg:has-text("Rare datum 0")'); page.wait_for_selector('.msg:has-text("fotogpj.exe")'); page.screenshot(path=S + '/e2e96.png'); print('odd dates and file names ok')

    # ---------- WhatsApp ----------
    page.click(row('Familie')); page.wait_for_selector('.msg:has-text("jij toch")')
    photo = wa('/mock/incoming', {'from': 'jan', 'group': True, 'text': 'Foto van Jan', 'media': 'image/png'}); page.wait_for_selector('.msg:has-text("Foto van Jan")')
    raw = photo['_data']['id']['id']; atts = lambda: db("SELECT attachments FROM messages WHERE body = 'Foto van Jan'")[0][0]; was = until(atts, 'photo')
    for kind, mime in (('HD_IMAGE_DUAL_UPLOAD', 'image/jpeg'), ('MOTION_PHOTO', 'video/mp4')):
        wa('/mock/incoming', {'from': 'sanne', 'group': True, 'text': f'Nep {kind}', 'media': mime, 'extra': {'data': {'associationType': kind, 'parentMsgKey': {'id': raw}, 'size': 9_000_000}}})
        until(lambda: db('SELECT 1 FROM messages WHERE body = ?', f'Nep {kind}'), 'kept as a message of its own'); assert json.loads(atts())[0]['id'] == json.loads(was)[0]['id'] and len(json.loads(atts())) == 1, 'photo swapped'
    ev = lambda who, text: wa('/mock/event', {'event': 'message.edited', 'payload': {'id': 'e', 'from': '120363000000000001@g.us', 'participant': who, 'fromMe': False, 'body': text, 'editedMessageId': photo['id']}})
    ev('31655500002@c.us', 'Door Sanne'); time.sleep(1); assert db("SELECT 1 FROM messages WHERE body = 'Foto van Jan'"), 'someone else edited it'
    ev('31655500001@c.us', 'Door Jan zelf'); until(lambda: db("SELECT 1 FROM messages WHERE body = 'Door Jan zelf'"), 'his own edit'); print('whatsapp edits and photos ok')
    # a deletion from another chat does nothing; one of mine by somebody else keeps a copy
    keep = wa('/mock/incoming', {'from': 'jan', 'group': True, 'text': 'Blijft staan'}); until(lambda: db("SELECT 1 FROM messages WHERE body = 'Blijft staan'"), 'in')
    wa('/mock/event', {'event': 'message.revoked', 'payload': {'after': {'id': 'x', 'from': '31655500002@c.us', 'fromMe': False}, 'before': None, 'revokedMessageId': keep['_data']['id']['id']}}); time.sleep(1)
    assert db("SELECT 1 FROM messages WHERE body = 'Blijft staan' AND deleted = 0"), 'deleted from another chat'; print('whatsapp deletions ok')
    # long texts: the server keeps answering
    t = time.time(); wa('/mock/incoming', {'from': 'jan', 'text': '*a ' * 21000}); wa('/mock/incoming', {'from': 'jan', 'group': True, 'text': ' '.join(f'@{10**14 + i}' for i in range(3000))})
    urllib.request.urlopen('http://127.0.0.1:3000/healthz', timeout=5).read(); until(lambda: len(db('SELECT 1 FROM messages WHERE length(body) > 5000')) == 2, 'long texts stored', 15)
    asked = db("SELECT count(*) FROM kv WHERE key LIKE 'lid:1000000000%'")[0][0]; print('long texts:', round(time.time() - t, 1), 's,', asked, 'ids asked about'); assert time.time() - t < 8 and asked <= 50
    assert not errors, errors

    # ---------- signing in and out ----------
    def call(path, body=None, method='POST', **h):
        c = http.client.HTTPConnection('127.0.0.1', 3000, timeout=10); c.request(method, path, json.dumps(body) if body is not None else None, {**({'content-type': 'application/json'} if body is not None else {}), **{k.replace('_', '-'): v for k, v in h.items()}}); return c.getresponse()
    login = lambda **h: call('/api/login', {'password': 'testpassword'}, **h).getheader('set-cookie').split(';')[0]
    me = login(); other = login()
    assert call('/api/conversations/read-all', cookie=me, origin='http://127.0.0.1:8123').status == 403 and call('/api/logout', cookie=me, origin='null').status == 403
    assert call('/api/conversations/read-all', cookie=me, origin='http://127.0.0.1:3000').status == 200 and call('/api/conversations/read-all', cookie=me, origin='https://chat.example', x_messenger='1').status == 200
    live, live2 = call('/api/events', method='GET', cookie=me), call('/api/events', method='GET', cookie=other); live.fp.raw._sock.settimeout(5); live2.fp.raw._sock.settimeout(1.5)
    call('/api/logout', cookie=me); live.read()  # ends (or this times out)
    try: live2.read(); raise AssertionError('the other sign-in was cut off too')
    except TimeoutError: pass
    print('other sites and signing out ok')
    codes = [call('/api/login', {'password': 'fout'}, x_forwarded_for=f'10.1.{n}.1').status for n in range(55)]
    assert codes[:50] == [401] * 50 and codes[50:] == [429] * 5, codes; print('sign-in limit ok')
    b.close()
print('ERRORS:', errors)
assert not errors
