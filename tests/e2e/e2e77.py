"""Reading on your phone clears the unread count here, on GOWS (whatsmeow's read receipts from you: "read",
or "read-self" with read receipts off; and
"mark chat as read/unread", which WAHA only passes on as raw engine events). Also: the resync after
WhatsApp's connection was down (read up to the message it names, not newer ones), and a chat named by a
privacy id WAHA couldn't place at first (asked again)."""
# server-env: MOCK_WA_ENGINE=GOWS WA_LID_RETRY_MS=500
import sys, time, json, urllib.request
from datetime import datetime, timezone
from playwright.sync_api import sync_playwright
S = sys.argv[1]; errors = []
def wa(path, data):
    r = urllib.request.Request('http://127.0.0.1:8090' + path, data=json.dumps(data).encode(), headers={'content-type': 'application/json'}, method='POST')
    return json.loads(urllib.request.urlopen(r).read() or b'null')
raw = lambda mid: mid.split('_')[2]
iso = lambda: datetime.now(timezone.utc).isoformat()
row = lambda t: f'.chat-row-wrap:has(.chat-title:text-is("{t}"))'
def badge(t):
    texts = page.locator(row(t) + ' .badge').all_inner_texts()  # one step: the badge can go in between
    return texts[0].strip() if texts else ''
def until(fn, what, secs=10):
    end = time.time() + secs
    while time.time() < end:
        if fn(): return
        time.sleep(0.25)
    raise AssertionError('timed out: ' + what)
raw_event = lambda name, data: wa('/mock/event', {'event': 'engine.event', 'payload': {'event': name, 'data': data}})
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={'width': 1300, 'height': 900}); page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('http://localhost:3000/'); page.fill('input[type=password]', 'testpassword'); page.click('button:has-text("Sign in")')
    page.wait_for_selector(row('Familie'), timeout=20000); time.sleep(4)

    # Read on the phone, one chat: read-self receipt for the newest messages
    m1 = wa('/mock/incoming', {'from': 'jan', 'text': 'Een'}); m2 = wa('/mock/incoming', {'from': 'jan', 'text': 'Twee'})
    until(lambda: badge('Jan Bakker') not in ('', '0'), 'Jan unread')
    raw_event('events.Receipt', {'Chat': '31655500001@s.whatsapp.net', 'Sender': '31600000009@s.whatsapp.net', 'IsFromMe': True, 'IsGroup': False, 'MessageIDs': [raw(m2['id'])], 'Timestamp': iso(), 'Type': 'read-self'})
    until(lambda: badge('Jan Bakker') == '', 'Jan read after read-self'); print('read-self ok')

    # A receipt of another kind (someone else read ours) changes nothing
    m3 = wa('/mock/incoming', {'from': 'jan', 'text': 'Drie'}); until(lambda: badge('Jan Bakker') == '1', 'Jan 1 unread')
    raw_event('events.Receipt', {'Chat': '31655500001@s.whatsapp.net', 'IsFromMe': False, 'MessageIDs': [raw(m3['id'])], 'Timestamp': iso(), 'Type': 'read'})
    time.sleep(1); assert badge('Jan Bakker') == '1', badge('Jan Bakker')
    # The usual case (read receipts on): opening the chat on your phone gives a plain "read" receipt from
    # you, in a group too
    raw_event('events.Receipt', {'Chat': '31655500001@s.whatsapp.net', 'Sender': '31600000009@s.whatsapp.net', 'IsFromMe': True, 'IsGroup': False, 'MessageIDs': [raw(m3['id'])], 'Timestamp': iso(), 'Type': 'read'})
    until(lambda: badge('Jan Bakker') == '', 'Jan read after a read receipt from you')
    g = wa('/mock/incoming', {'from': 'sanne', 'group': True, 'text': 'Groepje'}); until(lambda: badge('Familie') not in ('', '0'), 'Familie unread')
    raw_event('events.Receipt', {'Chat': '120363000000000001@g.us', 'Sender': '31600000009@s.whatsapp.net', 'IsFromMe': True, 'IsGroup': True, 'MessageIDs': [g['id'].split('_')[2]], 'Timestamp': iso(), 'Type': 'read'})
    until(lambda: badge('Familie') == '', 'Familie read after a read receipt from you'); print('read receipt from you ok')

    # Group: the whole chat marked read on the phone, then marked unread
    wa('/mock/incoming', {'from': 'sanne', 'group': True, 'text': 'Groepsbericht'}); until(lambda: badge('Familie') not in ('', '0'), 'Familie unread')
    raw_event('events.MarkChatAsRead', {'JID': '120363000000000001@g.us', 'Timestamp': iso(), 'Action': {'read': True, 'messageRange': {'lastMessageTimestamp': int(time.time())}}, 'FromFullSync': False})
    until(lambda: badge('Familie') == '', 'Familie read'); print('mark chat read ok')
    raw_event('events.MarkChatAsRead', {'JID': '120363000000000001@g.us', 'Timestamp': iso(), 'Action': {'read': False}, 'FromFullSync': False})
    until(lambda: page.locator(row('Familie') + ' .badge, ' + row('Familie') + ' .unread-dot').count() > 0, 'Familie marked unread')
    print('mark chat unread ok')

    # Resync after WhatsApp's connection was down: read up to the message it names; a newer one stays unread
    raw_event('events.MarkChatAsRead', {'JID': '120363000000000001@g.us', 'Timestamp': iso(), 'Action': {'read': True, 'messageRange': {'lastMessageTimestamp': int(time.time())}}, 'FromFullSync': False})
    until(lambda: badge('Familie') == '', 'Familie read again')
    wa('/mock/incoming', {'from': 'sanne', 'group': True, 'text': 'Een'}); until(lambda: badge('Familie') == '1', 'Familie 1')
    cut = int(time.time()); time.sleep(1.2)
    wa('/mock/incoming', {'from': 'sanne', 'group': True, 'text': 'Twee, later'}); until(lambda: badge('Familie') == '2', 'Familie 2')
    raw_event('events.MarkChatAsRead', {'JID': '120363000000000001@g.us', 'Timestamp': iso(), 'Action': {'read': True, 'messageRange': {'lastMessageTimestamp': cut}}, 'FromFullSync': True})
    until(lambda: badge('Familie') == '1', 'resync: read up to the first, the later one still unread'); print('resync ok')
    # A resync without a message to go by changes nothing
    raw_event('events.MarkChatAsRead', {'JID': '120363000000000001@g.us', 'Timestamp': iso(), 'Action': {'read': True}, 'FromFullSync': True})
    time.sleep(1); assert badge('Familie') == '1', badge('Familie')

    # A chat named by a privacy id WAHA can't place yet: nothing (and a line in the log); once WAHA
    # knows the number, the next read lands
    wa('/mock/incoming', {'from': 'jan', 'text': 'Vier'}); until(lambda: badge('Jan Bakker') not in ('', '0'), 'Jan unread again')
    lid = '55500011122233@lid'
    raw_event('events.MarkChatAsRead', {'JID': lid, 'Timestamp': iso(), 'Action': {'read': True}, 'FromFullSync': False})
    time.sleep(1); assert badge('Jan Bakker') not in ('', '0'), 'read in an unplaced chat'
    wa('/mock/config', {'lidMap': {lid: '31655500001@c.us'}}); time.sleep(0.7)
    raw_event('events.MarkChatAsRead', {'JID': lid, 'Timestamp': iso(), 'Action': {'read': True}, 'FromFullSync': False})
    until(lambda: badge('Jan Bakker') == '', 'Jan read via the privacy id once WAHA knows it'); print('privacy id ok')
    page.screenshot(path=S + '/e2e77.png')
    assert not errors, errors
    b.close()
print('e2e77 ok')
