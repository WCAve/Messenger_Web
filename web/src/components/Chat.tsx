/**
 * The open chat: header (name, online/typing, menu), the message list and the composer.
 *
 *   ChatView      header + list + composer; also the "you left / only admins can send / blocked" bars
 *   MessageList   paging (older on scroll up, newer when you jumped back in time), day dividers, the
 *                 unread divider, keeping the scroll position, hover toolbar (react, reply, …)
 *   RichBody      text with mentions, styles, links and big-emoji; LinkPreviewCard, polls (Extras.tsx)
 *   AttachmentView / PendingImage / PendingPlayable / MissingMedia
 *                 files; WhatsApp history files that aren't downloaded yet ask the server and show a
 *                 placeholder instead of holding a request open (browsers allow only ~6 per site)
 *   Lightbox      full-screen photos/videos; ← → step through the chat's photos and videos (GET /media)
 *   Composer      text box (formatting, :shortcodes:, @mentions, drafts), files, voice messages,
 *                 stickers/emoji/GIFs (Picker.tsx), replies, edits, typing indicator
 *
 * What each network can do comes from capsFor (networks.ts); the server decides how to send.
 */
import { type ClipboardEvent, type DragEvent, Fragment, type KeyboardEvent, type ReactNode, type SyntheticEvent, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { type RichText, type UploadLimits, api, attachmentUrl, thumbUrl, tinyBehind, uploadInPieces } from '../api';
import { emojiForCode, replaceShortcodes, searchEmoji } from '../emoji';
import { Emojified } from '../emoji/render';
import { refreshUsageSoon, rememberAlias } from '../emoji/usage';
import { refreshQuickReactions, useQuickReactions } from '../quickReactions';
import { type ComposerMention, FORMATS, composerToRich, messageToComposer, pieces, toggleFormat } from '../format';
import { jumpToMessage, loadLatest } from '../jump';
import { VoicePlayer } from './VoicePlayer';
import { mightShrink, shrinkPhoto } from '../shrink';
import { getPrefs, usePrefs } from '../prefs';
import { abandonLoading, finishLoading, getState, setDraft, setHasNewer, setState, startLoading, upsertConversation, upsertMessages, useStore } from '../store';
import type { Attachment, Conversation, LinkPreview, MediaItem, Message, Network } from '../types';
import { NETWORK_LABEL, capsFor, useNetworkReady, useWaFeature } from '../networks';
import { durationLabel, fileToBase64, formatDay, formatSize, formatTime, isoTime, hueFor, isJumbomoji, safeHref, sameDay, untilLabel } from '../util';
import type { Markup } from '../markup';
import { PhotoEditor } from './PhotoEditor';
import { type PickedGif, type PickedSticker, Picker, type PickerTab } from './Picker';
import { ErrorBoundary } from './ErrorBoundary';
import { Dialog, GifDialog, PollDialog, PollView } from './Extras';
import { ContactCards, ShareContactDialog } from './ContactCards';
import { ChatRowMenu } from './Sidebar';
import { type Command, type CommandContext, findCommand, matchCommands, parseCommand } from '../commands';
import { Avatar, Icon, StatusMark, useMenu } from './ui';

const PAGE = 50;
const NO_TYPING: never[] = []; // stable reference: store selectors must not allocate
const reducedMotion = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface LightboxItem {
  att: Attachment;
  authorName: string;
  sentAt: number;
  /** Where it came from: with these, ← → step through the chat's other photos and videos. */
  conversationId?: number;
  messageId?: number;
  /** Shown from here instead of the attachment's own address (Signal pack stickers aren't attachments) */
  src?: string;
  /** With `src`: the name to save it as (a sticker otherwise) */
  downloadName?: string;
}

/** A group member's profile in the side panel (their name or picture in a group message). */
const openPerson = (key: string, name: string) => setState({ panel: { kind: 'person', key, name } });

const EDIT_WINDOW_MS = 24 * 3600_000 - 60_000; // Signal allows edits for 24 hours

/** Your own sent text message, less than 24 hours old (Signal's edit rules). */
export function canEdit(m: Message, network: Network = 'signal') {
  return (
    m.outgoing &&
    m.kind === 'message' &&
    !m.deleted &&
    !!m.body &&
    !m.attachments.length &&
    (m.status === 'sent' || m.status === 'delivered' || m.status === 'read') &&
    Date.now() - m.sentAt < (network === 'whatsapp' ? capsFor({ network }).editWindowMs : EDIT_WINDOW_MS)
  );
}

/** Media that loops silently: animated GIF images and Signal's GIF-style videos. */
function isLoopingMedia(a: Attachment) {
  return a.contentType === 'image/gif' || (a.contentType.startsWith('video/') && a.gif === true);
}

export function ChatView({ conversation, onOpenMedia }: { conversation: Conversation; onOpenMedia: (item: LightboxItem) => void }) {
  const id = conversation.id;
  const messages = useStore((s) => s.messages[id]);
  const hasMore = useStore((s) => s.hasMore[id] ?? true);
  const typing = useStore((s) => s.typing[id] ?? NO_TYPING);
  const connected = useNetworkReady(conversation.network);
  const selecting = useStore((s) => s.selecting);
  useEffect(() => {
    const sel = getState().selecting;
    if (sel && sel.conversationId !== conversation.id) setState({ selecting: null }); // another chat: stop selecting
  }, [conversation.id]);
  const multiNetwork = useStore((s) => s.whatsapp.status !== 'disabled' && s.signal.status !== 'disabled');
  const panel = useStore((s) => s.panel?.kind ?? null);
  const [chatMenu, setChatMenu, chatMenuRef] = useMenu();
  const hasNewer = useStore((s) => s.hasNewer[id] ?? false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  // Reply privately: your one-to-one chat with whoever sent this group message, with it in the reply bar.
  const replyPrivately = async (m: Message) => {
    try {
      const k = m.author;
      const c = await api.startChat(k.startsWith('wa:') ? { network: 'whatsapp', jid: k.slice(3) } : k.startsWith('+') ? { number: k } : { uuid: k });
      upsertConversation(c);
      setState({ pendingReply: { conversationId: c.id, message: m }, activeId: c.id, panel: null });
    } catch (e) {
      alert((e as Error).message);
    }
  };
  const [reactTo, setReactTo] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dropped, setDropped] = useState<File[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Initial load
  useEffect(() => {
    // "Reply privately" in a group opened this chat with that message in the reply bar
    const pending = getState().pendingReply;
    if (pending?.conversationId === id) setState({ pendingReply: null });
    setReplyTo(pending?.conversationId === id ? pending.message : null);
    setReactTo(null);
    setEditing(null);
    setLoadError(null);
    if (getState().messages[id]) return;
    const started = performance.now();
    startLoading(id); // what arrives while this loads is added afterwards
    api
      .messages(id, undefined, PAGE)
      .then((list) => {
        const fetched = performance.now();
        finishLoading(id, list, { hasMore: list.length === PAGE });
        // Slow? Say where the time went, in the server's log (see reportSlowOpen)
        requestAnimationFrame(() => requestAnimationFrame(() => reportSlowOpen(id, started, fetched, list.length)));
      })
      .catch((e) => (abandonLoading(id), setLoadError(e.message)));
  }, [id]);

  // Tell the server (WhatsApp then starts sending "typing…" for this chat).
  useEffect(() => {
    api
      .opened(id)
      .then((r) => r.presence && setState((s) => ({ presence: { ...s.presence, [id]: r.presence! } })))
      .catch(() => {});
  }, [id]);
  const presence = useStore((s) => s.presence[id]);
  const showPresence = usePrefs().showPresence;

  // Mark read while the chat is open and the window is visible.
  useEffect(() => {
    if (!conversation.unread && !conversation.markedUnread) return;
    const mark = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) api.markRead(id).catch(() => {});
    };
    mark();
    window.addEventListener('focus', mark);
    document.addEventListener('visibilitychange', mark);
    return () => {
      window.removeEventListener('focus', mark);
      document.removeEventListener('visibilitychange', mark);
    };
  }, [id, conversation.unread, conversation.markedUnread]);

  let subtitle: string;
  if (typing.length > 0) {
    const who = conversation.kind === 'group' ? typing.map((t) => t.authorName.split(' ')[0]).join(', ') + ' ' : '';
    subtitle = who + (typing.every((t) => t.recording) ? 'recording audio…' : 'typing…');
  } else if (conversation.kind === 'group') {
    // WhatsApp-style: known names alphabetically, "You" last, unknown people counted.
    const all = conversation.members ?? [];
    const named = all.filter((m) => m.key !== 'self' && m.name !== 'Unknown').map((m) => m.name).sort((a, b) => a.localeCompare(b));
    const unknown = all.filter((m) => m.name === 'Unknown').length;
    subtitle = [...named, ...(all.some((m) => m.key === 'self') ? ['You'] : []), ...(unknown ? [`${unknown} other${unknown > 1 ? 's' : ''}`] : [])].join(', ');
  } else if (showPresence && conversation.network === 'whatsapp' && presence && (presence.online || presence.lastSeen)) {
    subtitle = presence.online ? 'online' : `last seen ${lastSeenLabel(presence.lastSeen!)}`;
  } else {
    subtitle = conversation.number ?? (conversation.username ? '@' + conversation.username : '');
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer.files.length) setDropped(Array.from(e.dataTransfer.files));
  }

  const openInfo = () => setState((s) => ({ panel: s.panel?.kind === 'chat' ? null : { kind: 'chat' } }));

  return (
    <section
      className="chat"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
      onDrop={onDrop}
    >
      <header className="chat-head">
        <button className="icon-btn back-btn" onClick={() => setState({ activeId: null, panel: null })} aria-label="Back to chats">
          <Icon name="back" />
        </button>
        <button className="chat-head-main" onClick={openInfo} title={conversation.kind === 'group' ? 'Group info' : 'Contact info'}>
          <Avatar
            name={conversation.title}
            seed={String(conversation.number ?? conversation.title)}
            group={conversation.kind === 'group'}
            size={40}
            src={conversation.avatar}
            network={multiNetwork ? conversation.network : undefined}
          />
          <span className="chat-head-text">
            <h2>
              <Emojified text={conversation.title} />
              {conversation.expireTimer > 0 && (
                <span className="timer-badge" title={`Disappearing messages: ${durationLabel(conversation.expireTimer)}`}>
                  <Icon name="timer" size={14} />
                  {durationLabel(conversation.expireTimer, true)}
                </span>
              )}
            </h2>
            <p className={typing.length ? 'typing-text' : undefined}>{subtitle}</p>
          </span>
        </button>
        <button
          className={`icon-btn${panel === 'search' ? ' on' : ''}`}
          onClick={() => setState((s) => ({ panel: s.panel?.kind === 'search' ? null : { kind: 'search' } }))}
          aria-label="Search in this chat"
          title="Search in this chat"
        >
          <Icon name="search" />
        </button>
        <div className="menu-wrap" ref={chatMenuRef}>
          <button className={`icon-btn${chatMenu ? ' on' : ''}`} onClick={() => setChatMenu((v) => !v)} aria-label="Chat options" aria-expanded={chatMenu} title="Pin, mute or archive">
            <Icon name="more" />
          </button>
          {chatMenu && <ChatRowMenu c={conversation} onClose={() => setChatMenu(false)} className="head-menu" />}
        </div>
      </header>

      <PinnedBar conversation={conversation} />

      {loadError ? (
        <div className="chat-empty">
          <p className="form-error">{loadError}</p>
        </div>
      ) : (
        <MessageList
          conversation={conversation}
          messages={messages}
          hasMore={hasMore}
          hasNewer={hasNewer}
          onReply={(m) => (setEditing(null), setReplyTo(m))}
          onReplyPrivately={(m) => void replyPrivately(m)}
          onEdit={(m) => (setReplyTo(null), setEditing(m))}
          onMoreReactions={setReactTo}
          onOpenImage={(att, msg, src) => onOpenMedia({ att, authorName: msg.authorName, sentAt: msg.sentAt, conversationId: conversation.id, messageId: msg.id, src })}
        />
      )}

      {selecting?.conversationId === conversation.id ? (
        <SelectionBar conversation={conversation} ids={selecting.ids} />
      ) : conversation.blocked ? (
        <BlockedBar conversation={conversation} />
      ) : conversation.left ? (
        <div className="blocked-bar">
          <span>You're no longer in this group.</span>
        </div>
      ) : conversation.sendAdminsOnly && !conversation.admin ? (
        <div className="blocked-bar">
          <span>Only admins can send messages.</span>
          <button className="link-btn" onClick={() => setState({ panel: { kind: 'chat' } })}>
            Group info
          </button>
        </div>
      ) : (
      <Composer
        key={id}
        conversation={conversation}
        replyTo={replyTo}
        clearReply={() => setReplyTo(null)}
        reactTo={reactTo}
        clearReact={() => setReactTo(null)}
        editing={editing}
        setEditing={setEditing}
        dropped={dropped}
        clearDropped={() => setDropped([])}
        disabled={!connected}
      />
      )}

      {dragging && <div className="drop-overlay">Drop files to send to {conversation.title}</div>}
    </section>
  );
}

// ---------------------------------------------------------------------------

function MessageList({
  conversation,
  messages,
  hasMore,
  hasNewer,
  onReply,
  onReplyPrivately,
  onEdit,
  onMoreReactions,
  onOpenImage,
}: {
  conversation: Conversation;
  messages: Message[] | undefined;
  hasMore: boolean;
  hasNewer: boolean;
  onReply: (m: Message) => void;
  onReplyPrivately: (m: Message) => void;
  onEdit: (m: Message) => void;
  onMoreReactions: (m: Message) => void;
  onOpenImage: (a: Attachment, m: Message, src?: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // keep pinned to the bottom while the user is there
  const prevHeight = useRef(0);
  const loadingOlder = useRef(false);
  const loadingNewer = useRef(false);
  const prevLastId = useRef<number | undefined>(undefined);
  const [selected, setSelected] = useState<number | null>(null);
  const [away, setAway] = useState(false); // scrolled up from the newest messages
  const focus = useStore((s) => s.focus);
  const id = conversation.id;
  const last = messages?.[messages.length - 1];
  // Unread count when this chat was opened (it drops to 0 right after, once it's marked read).
  const openInfo = useRef<{ id: number; unread: number; dividerId?: number | null; scrolled?: boolean }>({ id, unread: conversation.unread });
  if (openInfo.current.id !== id) openInfo.current = { id, unread: conversation.unread };

  useLayoutEffect(() => {
    stick.current = true;
    setAway(false);
  }, [id]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const newLast = last?.id !== prevLastId.current;
    prevLastId.current = last?.id;
    if (loadingOlder.current) {
      el.scrollTop += el.scrollHeight - prevHeight.current; // keep position after prepending
      loadingOlder.current = false;
    } else if (loadingNewer.current) {
      loadingNewer.current = false; // appended below: nothing moves
    } else if (!hasNewer && (stick.current || (newLast && last?.outgoing))) {
      el.scrollTop = el.scrollHeight;
    }
    // On opening a chat with more unread messages than fit, start at the "unread" divider.
    if (!openInfo.current.scrolled && openInfo.current.dividerId !== undefined && messages?.length) {
      openInfo.current.scrolled = true;
      const divider = el.querySelector<HTMLElement>('.unread-divider');
      if (divider && divider.offsetTop < el.scrollTop) {
        el.scrollTop = Math.max(0, divider.offsetTop - 12);
        stick.current = false;
      }
    }
    prevHeight.current = el.scrollHeight;
  }, [messages, last?.id, last?.outgoing, hasNewer]);

  // Jump to a message (search result, quote): scroll it into view and flash it.
  useEffect(() => {
    if (!focus || focus.conversationId !== id || !messages) return;
    const el = ref.current?.querySelector<HTMLElement>(`[data-ts="${focus.sentAt}"]`);
    if (!el) return;
    stick.current = false;
    const container = ref.current!;
    const visible = isFullyVisible(container, el);
    if (!visible) el.scrollIntoView({ block: 'center' });
    flashMessage(container, el, visible);
    setState({ focus: null });
  }, [focus, id, messages]);

  // The list gets shorter when the composer grows (reply/edit bar, pickers): stay pinned to the bottom.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [messages === undefined]);

  // Images/GIFs finish loading after layout: stay pinned to the bottom when they do.
  const onMediaLoad = useCallback(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, []);

  const loadOlder = useCallback(async () => {
    if (loadingOlder.current || !hasMore || !messages?.length) return;
    loadingOlder.current = true;
    prevHeight.current = ref.current?.scrollHeight ?? 0;
    try {
      const older = await api.messages(id, messages[0].sentAt, PAGE);
      if (!older.length) loadingOlder.current = false;
      upsertMessages(id, older, { hasMore: older.length === PAGE });
    } catch {
      loadingOlder.current = false;
    }
  }, [id, hasMore, messages]);

  const loadNewer = useCallback(async () => {
    if (loadingNewer.current || !hasNewer || !messages?.length) return;
    loadingNewer.current = true;
    try {
      const newer = await api.messagesAfter(id, messages[messages.length - 1].sentAt, PAGE);
      if (!newer.length) loadingNewer.current = false;
      upsertMessages(id, newer);
      setHasNewer(id, newer.length === PAGE);
    } catch {
      loadingNewer.current = false;
    }
  }, [id, hasNewer, messages]);

  function onScroll() {
    const el = ref.current!;
    const fromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = !hasNewer && fromBottom < 80;
    setAway(hasNewer || fromBottom > 400);
    if (el.scrollTop < 200) void loadOlder();
    if (hasNewer && fromBottom < 300) void loadNewer();
  }

  async function toLatest() {
    if (hasNewer) await loadLatest(id).catch(() => {});
    stick.current = true;
    setAway(false);
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
  }

  const jumpTo = (sentAt: number) => {
    const el = ref.current?.querySelector<HTMLElement>(`[data-ts="${sentAt}"]`);
    if (!el) {
      void jumpToMessage(id, sentAt).catch(() => {}); // not loaded: fetch the messages around it
      return;
    }
    const container = ref.current!;
    const visible = isFullyVisible(container, el);
    if (!visible) el.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' });
    flashMessage(container, el, visible);
  };

  if (!messages) return <div className="messages" />;

  // "N unread messages": decided once when the chat opens, from its unread count at that moment.
  if (openInfo.current.dividerId === undefined && messages.length) {
    const n = openInfo.current.unread;
    const incoming = messages.filter((m) => !m.outgoing && m.kind !== 'system');
    openInfo.current.dividerId = n > 0 && incoming.length ? incoming[Math.max(0, incoming.length - n)].id : null;
  }
  const dividerId = openInfo.current.dividerId;

  const items: ReactNode[] = [];
  const labels = new Map((conversation.members ?? []).filter((x) => x.label).map((x) => [x.key, x.label!]));
  const avatars = new Map((conversation.members ?? []).filter((x) => x.avatar).map((x) => [x.key, x.avatar!]));
  messages.forEach((m, i) => {
    const prev = messages[i - 1];
    if (!prev || !sameDay(prev.sentAt, m.sentAt)) {
      items.push(
        <div className="day" key={`d${m.sentAt}`}>
          <span>{formatDay(m.sentAt)}</span>
        </div>,
      );
    }
    if (m.id === dividerId) {
      const n = openInfo.current.unread;
      items.push(
        <div className="unread-divider" key="unread">
          <span>
            {n} unread message{n === 1 ? '' : 's'}
          </span>
        </div>,
      );
    }
    const continued = !!prev && prev.author === m.author && sameDay(prev.sentAt, m.sentAt) && m.sentAt - prev.sentAt < 5 * 60_000 && prev.kind !== 'system';
    items.push(
      <ErrorBoundary key={m.id} fallback={<p className="system-line">This message can’t be shown.</p>}>
        <MessageItem
          m={m}
          group={conversation.kind === 'group'}
          label={labels.get(m.author)}
          avatar={avatars.get(m.author)}
          onOpenPerson={openPerson}
          network={conversation.network}
          continued={continued}
          selected={selected === m.id}
          onSelect={() => setSelected((s) => (s === m.id ? null : m.id))}
          onReply={onReply}
          onReplyPrivately={onReplyPrivately}
          onEdit={onEdit}
          onMoreReactions={onMoreReactions}
          onOpenImage={onOpenImage}
          onJump={jumpTo}
          onMediaLoad={onMediaLoad}
        />
      </ErrorBoundary>,
    );
  });

  return (
    <div className="messages-wrap">
      <div className="messages" ref={ref} onScroll={onScroll} role="log" aria-live={hasNewer ? 'off' : 'polite'}>
        <div className="messages-inner">
          {!hasMore && (
            <p className="history-start">
              {messages.length ? 'Start of the history on Messenger Web. Earlier messages are on your phone.' : 'No messages yet. Say hi.'}
            </p>
          )}
          {items}
        </div>
      </div>
      {(away || hasNewer) && (
        <button className="to-latest" onClick={() => void toLatest()} aria-label="Jump to the newest messages" title="Jump to the newest messages">
          <Icon name="down" size={24} />
          {conversation.unread > 0 && <span className="badge">{conversation.unread > 99 ? '99+' : conversation.unread}</span>}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

function groupTitle(conversationId: number) {
  return getState().conversations[conversationId]?.title ?? 'a group';
}

function isFullyVisible(container: HTMLElement, el: HTMLElement) {
  const c = container.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  return r.top >= c.top && r.bottom <= c.bottom;
}

/**
 * Light up a message you jumped to (a quote, a search result) so your eye finds it after the scroll.
 * It starts once the scroll has landed (or straight away when the message was already in view), and
 * starts over when you jump to the same one again.
 */
const flashTimers = new WeakMap<HTMLElement, ReturnType<typeof setTimeout>>();
function flashMessage(container: HTMLElement, el: HTMLElement, alreadyVisible: boolean) {
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    el.classList.remove('flash');
    void el.offsetWidth; // restart the animation if it was still running
    el.classList.add('flash');
    clearTimeout(flashTimers.get(el));
    flashTimers.set(el, setTimeout(() => el.classList.remove('flash'), reducedMotion ? 1600 : 2400)); // without a fade: a bit shorter
  };
  if (alreadyVisible) return start();
  // Wait until it's in view and has stopped moving (the smooth scroll has landed), checking every frame.
  let lastTop = NaN;
  let still = 0;
  const begun = performance.now();
  const check = () => {
    if (started) return;
    const top = el.getBoundingClientRect().top;
    still = Math.abs(top - lastTop) < 1 ? still + 1 : 0;
    lastTop = top;
    if ((still >= 4 && isFullyVisible(container, el)) || performance.now() - begun > 1500) return start();
    requestAnimationFrame(check);
  };
  requestAnimationFrame(check);
}

/** Message text with bold/italic/… styles, highlighted mentions, links and click-to-reveal spoilers. */
function RichBody({ m }: { m: Message }) {
  const [revealed, setRevealed] = useState<Set<number>>(() => new Set());
  const list = pieces(m.body ?? '', m.styles, m.mentions);
  return (
    <>
      {list.map((p, i) => {
        let node: ReactNode = <Emojified text={p.text} />;
        if (p.styles.has('MONOSPACE')) node = <code>{node}</code>;
        if (p.styles.has('BOLD')) node = <strong>{node}</strong>;
        if (p.styles.has('ITALIC')) node = <em>{node}</em>;
        if (p.styles.has('STRIKETHROUGH')) node = <s>{node}</s>;
        if (p.mention) {
          node = (
            <span className={`mention${p.mention.key === 'self' ? ' mention-me' : ''}`} style={{ ['--hue' as string]: hueFor(p.mention.key) }}>
              {node}
            </span>
          );
        }
        if (p.link) {
          node = (
            <a href={safeHref(p.link)} target="_blank" rel="noopener noreferrer">
              {node}
            </a>
          );
        }
        if (p.spoilerId !== undefined && !revealed.has(p.spoilerId)) {
          const sid = p.spoilerId;
          const reveal = (e: { preventDefault(): void; stopPropagation(): void }) => {
            e.preventDefault();
            e.stopPropagation();
            setRevealed((r) => new Set(r).add(sid));
          };
          node = (
            <span
              className="spoiler"
              role="button"
              tabIndex={0}
              aria-label="Spoiler, click to reveal"
              title="Click to reveal"
              onClick={reveal}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && reveal(e)}
            >
              {node}
            </span>
          );
        }
        return <Fragment key={i}>{node}</Fragment>;
      })}
    </>
  );
}

function LinkPreviewCard({ p, onLoad }: { p: LinkPreview; onLoad: () => void }) {
  let host = p.url;
  try {
    host = new URL(p.url).hostname.replace(/^www\./, '');
  } catch {
    /* keep the raw url */
  }
  return (
    <a className={`link-preview${p.image ? ' with-image' : ''}`} href={safeHref(p.url)} target="_blank" rel="noopener noreferrer">
      {p.image && <img src={attachmentUrl(p.image.id)} alt="" loading="lazy" onLoad={onLoad} onError={(e) => (e.currentTarget.style.display = 'none')} />}
      <span className="link-preview-text">
        <strong>{p.title || host}</strong>
        {p.description && <span className="link-preview-desc">{p.description}</span>}
        <small>{host}</small>
      </span>
    </a>
  );
}

/**
 * The space a photo, GIF or video takes before it has loaded: its real shape when we know it (the
 * server fills sizes in, mediasize.ts), else 4:3. So a chat full of pictures doesn't jump while it opens.
 */
function togglePick(m: Message) {
  const sel = getState().selecting;
  if (!sel) return;
  const ids = sel.ids.includes(m.id) ? sel.ids.filter((x) => x !== m.id) : [...sel.ids, m.id];
  setState({ selecting: ids.length ? { ...sel, ids } : null }); // the last one unpicked: done selecting
}

/** A message as plain text, for copying ("Photo" and the like when it has no text). */
function plainText(m: Message): string {
  if (m.body) return m.body;
  if (m.poll) return `📊 ${m.poll.question}`;
  if (m.sticker || m.kind === 'sticker') return 'Sticker';
  const a = m.attachments[0];
  if (a) return a.contentType.startsWith('image/') ? 'Photo' : a.contentType.startsWith('video/') ? 'Video' : a.contentType.startsWith('audio/') ? 'Voice message' : a.filename || 'File';
  return '';
}

/**
 * In place of the message box while selecting: how many, Copy (in chat order; with names when there's
 * more than one), Forward (to up to 5 chats), Delete for everyone (only when all are yours), Cancel.
 */
function SelectionBar({ conversation, ids }: { conversation: Conversation; ids: number[] }) {
  const all = useStore((s) => s.messages[conversation.id] ?? []);
  const chosen = all.filter((m) => ids.includes(m.id) && !m.deleted); // in chat order
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = () => setState({ selecting: null });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && done();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const canDelete = chosen.length > 0 && chosen.every((m) => m.outgoing && m.status !== 'pending');
  async function copy() {
    const text = chosen.length === 1 ? plainText(chosen[0]) : chosen.map((m) => `${m.outgoing ? 'You' : m.authorName}: ${plainText(m)}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setNote(`Copied ${chosen.length} message${chosen.length === 1 ? '' : 's'}`);
      setTimeout(done, 700);
    } catch {
      setNote('Copying isn’t allowed here');
    }
  }
  async function remove() {
    if (!confirm(`Delete ${chosen.length} message${chosen.length === 1 ? '' : 's'} for everyone?`)) return;
    setBusy(true);
    try {
      for (const m of chosen) upsertMessages(conversation.id, [await api.remove(m.id)]);
      done();
    } catch (e) {
      setNote((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="selection-bar" role="toolbar" aria-label="Selected messages">
      <button className="icon-btn" onClick={done} aria-label="Cancel" title="Cancel (Esc)">
        <Icon name="close" />
      </button>
      <strong className="selection-count">{note ?? `${chosen.length} selected`}</strong>
      <button className="icon-btn" onClick={() => void copy()} disabled={!chosen.length || busy} aria-label="Copy" title="Copy">
        <Icon name="copy" />
      </button>
      <button className="icon-btn" onClick={() => (setState({ forwarding: chosen }), done())} disabled={!chosen.length || busy || chosen.some((m) => m.kind === 'poll')} aria-label="Forward" title={chosen.some((m) => m.kind === 'poll') ? 'Polls can’t be forwarded' : 'Forward'}>
        <Icon name="forward" />
      </button>
      <button className="icon-btn" onClick={() => void remove()} disabled={!canDelete || busy} aria-label="Delete for everyone" title={canDelete ? 'Delete for everyone' : 'Only your own messages can be deleted'}>
        <Icon name="trash" />
      </button>
    </div>
  );
}

/** How long a message's toolbar stays after the pointer leaves it, and whose toolbar that is now. */
const LINGER_MS = 500;
let lingeringNow: (() => void) | null = null;

const shapeOf = (a: Attachment) => (a.width && a.height ? `${a.width} / ${a.height}` : '4 / 3');

/**
 * A motion photo: "▶ Motion" on the photo plays its short video over it, once, with sound; then the
 * photo again. (Inside the photo's button, so it's a span: a click on it doesn't open the photo.)
 */
function MotionPlay({ video }: { video: Attachment }) {
  const [playing, setPlaying] = useState(false);
  const toggle = (e: SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
    setPlaying((p) => !p);
  };
  return (
    <>
      {playing && (
        <video className="motion-video" src={attachmentUrl(video.id)} autoPlay playsInline disablePictureInPicture onEnded={() => setPlaying(false)} onClick={toggle} aria-label="Motion" />
      )}
      <span
        className={`motion-tag${playing ? ' on' : ''}`}
        role="button"
        tabIndex={0}
        onClick={toggle}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggle(e)}
        aria-label={playing ? 'Stop the motion' : 'Play the motion'}
        title={playing ? 'Stop' : 'Motion photo: play it'}
      >
        {playing ? '■' : '▶\uFE0E'} Motion
      </span>
    </>
  );
}

function GifVideo({ a, onLoad, single }: { a: Attachment; onLoad?: () => void; single: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  return (
    <video
      ref={ref}
      className="gif-video"
      src={attachmentUrl(a.id)}
      poster={thumbUrl(a)}
      autoPlay={!reducedMotion}
      loop
      muted
      playsInline
      disablePictureInPicture
      onLoadedData={onLoad}
      // A click opens it large (the button around it), where it plays even with reduced motion.
      style={{ ...tinyBehind(a), ...(single ? { aspectRatio: shapeOf(a) } : {}) }}
      aria-label="GIF"
    />
  );
}

const MessageItem = memo(function MessageItem({
  m,
  group,
  label,
  avatar,
  onOpenPerson,
  network,
  continued,
  selected,
  onSelect,
  onReply,
  onReplyPrivately,
  onEdit,
  onMoreReactions,
  onOpenImage,
  onJump,
  onMediaLoad,
}: {
  m: Message;
  group: boolean;
  label?: string;
  avatar?: string | null; // the sender's picture (groups)
  onOpenPerson?: (key: string, name: string) => void;
  network: Network;
  continued: boolean;
  selected: boolean;
  onSelect: () => void;
  onReply: (m: Message) => void;
  onReplyPrivately: (m: Message) => void;
  onEdit: (m: Message) => void;
  onMoreReactions: (m: Message) => void;
  onOpenImage: (a: Attachment, m: Message, src?: string) => void;
  onJump: (sentAt: number) => void;
  onMediaLoad: () => void;
}) {
  const [picker, setPicker] = useState(false);
  const [pinMenu, setPinMenu] = useState(false);
  const [hovered, setHovered] = useState(false); // once hovered: the sticker ☆ looks up its state
  const waPin = useWaFeature('pinMessages');
  const pinned = useStore((s) => !!s.pins[m.conversationId]?.some((p) => p.messageId === m.id && (!p.expiresAt || p.expiresAt > Date.now())));
  const quickReactions = useQuickReactions();
  // Selecting messages: undefined when not selecting in this chat, else whether this one is picked
  const picked = useStore((s) => (s.selecting?.conversationId === m.conversationId ? s.selecting.ids.includes(m.id) : undefined));
  const picking = picked !== undefined;
  // The toolbar (and its reaction row) stays a moment after the pointer leaves the message, so it can be
  // reached on a slanted path; pointing at another message ends that at once (see endLinger).
  const [lingering, setLingering] = useState(false);
  const lingerTimer = useRef<number | undefined>(undefined);
  const stopLinger = useRef(() => {
    window.clearTimeout(lingerTimer.current);
    setLingering(false);
    setPicker(false);
    setPinMenu(false);
  });
  const [error, setError] = useState<string | null>(null);

  if (m.kind === 'system') {
    return (
      <div className="system-line" data-ts={m.sentAt}>
        <span>
          <Emojified text={m.body} />
        </span>
      </div>
    );
  }

  // A WhatsApp sticker is an attachment marked as one (Signal's come from sticker packs).
  const waSticker = !m.deleted && m.kind === 'sticker' && !m.sticker ? m.attachments.find((a) => a.sticker) ?? null : null;
  // A motion photo's short video goes with its photo (played from the photo), not as a video of its own
  const motion = m.attachments.find((a) => a.motion && !a.missing && !a.pending) ?? null;
  const shown = m.attachments.filter((a) => !a.motion);
  const visual = waSticker ? [] : shown.filter((a) => a.contentType.startsWith('image/') || isLoopingMedia(a));
  const others = waSticker ? [] : shown.filter((a) => !visual.includes(a));
  // A photo or video sets the bubble's width: a long text wraps under it (styles.css, .has-media)
  const hasMedia = visual.length > 0 || others.some((a) => a.contentType.startsWith('video/') && !a.pending && !a.missing);
  const jumbo = !m.deleted && !m.attachments.length && !m.quote && isJumbomoji(m.body);
  const sticker = !m.deleted && m.kind === 'sticker' ? m.sticker : null;
  const canAct = !m.deleted && m.status !== 'pending' && m.status !== 'failed';

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    try {
      await fn();
      refreshUsageSoon();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const grouped = m.reactions.reduce<Record<string, string[]>>((acc, r) => ((acc[r.emoji] ??= []).push(r.authorName), acc), Object.create(null)); // no built-in names: a reaction can be any text
  // Groups: the sender's picture beside their first message in a row; their name and picture open their profile
  const showAvatar = group && !m.outgoing; // system lines aren't MessageItems
  const person = m.author && m.author !== 'unknown' && onOpenPerson ? () => onOpenPerson(m.author, m.authorName) : undefined;
  const myReaction = m.reactions.find((r) => r.author === 'self')?.emoji;

  return (
    <div
      className={`msg ${m.outgoing ? 'out' : 'in'}${showAvatar ? ' with-avatar' : ''}${continued ? ' cont' : ''}${selected ? ' selected' : ''}${m.reactions.length ? ' has-reactions' : ''}${lingering ? ' lingering' : ''}${picking ? ' picking' : ''}${picked ? ' picked' : ''}`}
      data-ts={m.sentAt}
      onClickCapture={(e) => {
        if (!picking) return;
        e.preventDefault(); // while selecting, a click picks the message (not its link, photo or button)
        e.stopPropagation();
        togglePick(m);
      }}
      aria-selected={picking ? picked : undefined}
      onMouseEnter={() => {
        setHovered(true);
        window.clearTimeout(lingerTimer.current);
        if (lingeringNow && lingeringNow !== stopLinger.current) lingeringNow(); // another message's toolbar goes
        lingeringNow = null;
        setLingering(false);
      }}
      onMouseLeave={() => {
        setLingering(true);
        lingeringNow = stopLinger.current;
        lingerTimer.current = window.setTimeout(() => {
          stopLinger.current();
          if (lingeringNow === stopLinger.current) lingeringNow = null;
        }, LINGER_MS);
      }}
    >
      {showAvatar && !continued && (
        <button className="msg-avatar" onClick={person} disabled={!person} aria-label={`${m.authorName}: profile`} title={m.authorName} tabIndex={-1}>
          <Avatar name={m.authorName} seed={m.author} size={30} src={avatar} />
        </button>
      )}
      {picking && (
        <span className="pick-mark" aria-hidden="true">
          {picked && <Icon name="check" size={16} />}
        </span>
      )}
      <div
        className={`bubble${jumbo ? ' jumbo' : ''}${sticker || waSticker ? ' sticker' : ''}${m.deleted ? ' deleted' : ''}${visual.length && !m.body && !m.quote ? ' media-only' : ''}${hasMedia ? ' has-media' : ''}`}
        onClick={(e) => {
          if ((e.target as HTMLElement).closest('a,button,video,audio,img')) return;
          onSelect();
        }}
      >
        {group && !m.outgoing && !continued && (
          <div className="author" style={{ ['--hue' as string]: hueFor(m.author) }}>
            {person ? (
              <button className="author-name" onClick={person} title={`${m.authorName}: profile`}>
                <Emojified text={m.authorName} />
              </button>
            ) : (
              <Emojified text={m.authorName} />
            )}
            {label && <span className="author-label">{label}</span>}
          </div>
        )}
        {!!m.forwarded && !m.deleted && (
          <div className="forwarded">
            <Icon name="forward" size={14} /> {m.forwarded > 1 ? 'Forwarded many times' : 'Forwarded'}
          </div>
        )}
        {m.quote && (
          <button
            className="quote"
            onClick={() => (m.quote!.chat ? void jumpToMessage(m.quote!.chat.id, m.quote!.sentAt).catch(() => {}) : onJump(m.quote!.sentAt))}
            title={m.quote.chat ? `Open it in ${m.quote.chat.title}` : undefined}
            style={{ ['--hue' as string]: m.quote.author === 'self' ? 'var(--self-hue)' : hueFor(m.quote.author) }}>
            <strong>
              {m.quote.author === 'self' ? 'You' : m.quote.authorName}
              {m.quote.chat && <span className="quote-note"> · {m.quote.chat.title}</span>}
              {m.quote.unlinked && <span className="quote-note" title="WhatsApp no longer had this message, so the reply was sent with the quoted text"> · quoted as text</span>}
            </strong>
            <span>
              <Emojified text={m.quote.text || m.quote.media?.label || 'Attachment'} />
            </span>
            {m.quote.media?.thumb && <img className={`quote-thumb${m.quote.media.kind === 'sticker' ? ' sticker' : ''}`} src={m.quote.media.thumb} alt="" loading="lazy" />}
          </button>
        )}
        {visual.length > 0 && (
          <div className={`images n${Math.min(visual.length, 4)}`}>
            {visual.slice(0, 4).map((a, i) =>
              a.missing ? (
                <MissingMedia key={a.id} a={a} />
              ) : a.pending ? (
                <PendingImage key={a.id} a={a} />
              ) : a.contentType.startsWith('video/') ? (
                <button key={a.id} className="img-btn" onClick={() => onOpenImage(a, m)} aria-label="Open GIF">
                  <GifVideo a={a} onLoad={onMediaLoad} single={visual.length === 1} />
                  <span className="gif-tag">GIF</span>
                </button>
              ) : (
                <button key={a.id} className="img-btn" onClick={() => onOpenImage(a, m)} aria-label={`Open image ${a.filename ?? ''}`}>
                  <img
                    src={thumbUrl(a)}
                    alt={a.caption ?? a.filename ?? 'Image'}
                    loading="lazy"
                    onLoad={onMediaLoad}
                    onError={(e) => a.id.startsWith('wa-') && e.currentTarget.parentElement?.classList.add('failed')}
                    style={{ ...tinyBehind(a), ...(visual.length === 1 ? { aspectRatio: shapeOf(a) } : {}) }}
                  />
                  {i === 3 && visual.length > 4 && <span className="more-images">+{visual.length - 4}</span>}
                  {isLoopingMedia(a) && <span className="gif-tag">GIF</span>}
                  {i === 0 && motion && <MotionPlay video={motion} />}
                </button>
              ),
            )}
          </div>
        )}
        {others.map((a) => (
          <AttachmentView key={a.id} a={a} m={m} />
        ))}
        {!m.deleted && m.preview && <LinkPreviewCard p={m.preview} onLoad={onMediaLoad} />}
        {m.deleted ? (
          m.kept ? (
            <button className="body deleted-show" onClick={() => setState({ deletedView: m })} title="See what it said">
              <em>{m.kept === 'expired' ? 'This message disappeared' : 'This message was deleted'}</em>
              <span className="deleted-show-label">Show</span>
            </button>
          ) : (
            <p className="body">
              <em>{m.outgoing ? 'You deleted this message' : 'This message was deleted'}</em>
            </p>
          )
        ) : waSticker ? (
          waSticker.missing ? (
            <MissingMedia a={waSticker} />
          ) : waSticker.pending ? (
            <PendingImage a={waSticker} />
          ) : (
            <button className="sticker-btn" onClick={() => onOpenImage(waSticker, m)} aria-label="Open sticker">
              <img className="sticker-img" src={attachmentUrl(waSticker.id)} alt="Sticker" width={180} height={180} onLoad={onMediaLoad} />
            </button>
          )
        ) : sticker ? (
          <StickerImage
            sticker={sticker}
            onLoad={onMediaLoad}
            onOpen={() => onOpenImage({ id: `sticker-${sticker.packId}-${sticker.stickerId}`, contentType: 'image/webp', filename: 'sticker.webp', sticker: true }, m, sticker.url)}
          />
        ) : m.kind === 'sticker' ? (
          <p className="body">
            <em>Sticker</em>
          </p>
        ) : m.kind === 'poll' && m.poll ? (
          <PollView m={m} canEnd={capsFor({ network }).endPoll} />
        ) : m.contacts?.length ? (
          <ContactCards m={m} network={network} />
        ) : (
          m.body && (
            <p className="body">
              <RichBody m={m} />
            </p>
          )
        )}
        <span className="meta">
          {!!m.expiresIn && !m.deleted && (
            <span className="expiry" title={m.expiresAt ? `Disappears in ${untilLabel(m.expiresAt)}` : `Disappears ${durationLabel(m.expiresIn)} after you read it`}>
              <Icon name="timer" size={12} />
            </span>
          )}
          {m.edited &&
            (m.editVersions > 0 ? (
              <button className="edited-btn" onClick={() => setState({ editHistory: m })} title="See earlier versions">
                edited
              </button>
            ) : (
              <span title="Edited before edit history was kept">edited</span>
            ))}
          <time dateTime={isoTime(m.sentAt)}>{formatTime(m.sentAt)}</time>
          {m.outgoing && <StatusMark status={m.status} />}
        </span>
      </div>

      {Object.keys(grouped).length > 0 && (
        <div className="reactions">
          {Object.entries(grouped).map(([emoji, names]) => (
            <button
              key={emoji}
              className={`reaction${emoji === myReaction ? ' mine' : ''}`}
              title={names.join(', ')}
              onClick={() => canAct && act(() => api.react(m.id, emoji).finally(() => refreshQuickReactions()))}
            >
              <Emojified text={emoji} />
              {names.length > 1 && <span>{names.length}</span>}
            </button>
          ))}
        </div>
      )}

      {m.status === 'failed' && (
        <div className="failed-note">
          Not sent{m.error ? `: ${m.error.replace(/^.*?failed \(\d+\): /, '')}` : ''}.{' '}
          <button className="link-btn" onClick={() => act(() => api.retry(m.id))}>
            Try again
          </button>
        </div>
      )}
      {error && <div className="failed-note">{error}</div>}

      {!m.deleted && (
        <div className="actions">
          {canAct && (
            <button className="icon-btn sm" onClick={() => setPicker((p) => !p)} aria-label="React" title="React">
              <Icon name="smile" size={18} />
            </button>
          )}
          {canAct && (
            <button className="icon-btn sm" onClick={() => onReply(m)} aria-label="Reply" title="Reply">
              <Icon name="reply" size={18} />
            </button>
          )}
          {canAct && group && !m.outgoing && m.author !== 'unknown' && (
            <button className="icon-btn sm" onClick={() => onReplyPrivately(m)} aria-label="Reply privately" title={`Reply privately to ${m.authorName}`}>
              <Icon name="reply-private" size={18} />
            </button>
          )}
          {canEdit(m, network) && (
            <button className="icon-btn sm" onClick={() => onEdit(m)} aria-label="Edit" title="Edit (↑ in an empty message box edits your last message)">
              <Icon name="pencil" size={17} />
            </button>
          )}
          {canAct && m.kind !== 'poll' && (
            <button className="icon-btn sm" onClick={() => setState({ forwarding: m })} aria-label="Forward" title="Forward">
              <Icon name="forward" size={18} />
            </button>
          )}
          {m.body && m.kind !== 'poll' && (
            <button className="icon-btn sm" onClick={() => navigator.clipboard?.writeText(m.body ?? '')} aria-label="Copy text" title="Copy text">
              <Icon name="copy" size={17} />
            </button>
          )}
          {m.outgoing && (
            <button className="icon-btn sm" onClick={() => setState({ panel: { kind: 'message', messageId: m.id } })} aria-label="Message info" title="Message info">
              <Icon name="info" size={18} />
            </button>
          )}
          {canAct && pinned && canPinIn(network, group, waPin) && (
            <button className="icon-btn sm" onClick={() => act(() => api.unpin(m.id))} aria-label="Unpin" title="Unpin message">
              <Icon name="pin" size={17} />
            </button>
          )}
          {canAct && !pinned && (
            <button
              className="icon-btn sm"
              onClick={() => canPinIn(network, group, waPin) && (setPicker(false), setPinMenu((v) => !v))}
              aria-label="Pin"
              aria-disabled={!canPinIn(network, group, waPin)}
              title={canPinIn(network, group, waPin) ? 'Pin message' : pinBlocked(network)}
            >
              <Icon name="pin" size={17} />
            </button>
          )}
          {hovered && (m.kind === 'sticker' || m.sticker || m.attachments.some((a) => a.sticker && !a.missing && !a.pending)) && <StickerFavButton messageId={m.id} />}
          {canAct && (
            <button className="icon-btn sm" onClick={() => setState({ selecting: { conversationId: m.conversationId, ids: [m.id] } })} aria-label="Select" title="Select messages">
              <Icon name="check" size={18} />
            </button>
          )}
          {m.outgoing && (
            <button
              className="icon-btn sm"
              onClick={() => confirm('Delete this message for everyone?') && act(() => api.remove(m.id))}
              aria-label="Delete for everyone"
              title="Delete for everyone"
            >
              <Icon name="trash" size={17} />
            </button>
          )}
          {pinMenu && (
            <div className="menu pin-menu" role="menu">
              {PIN_CHOICES.map(([label, seconds]) => (
                <button key={seconds} role="menuitem" onClick={() => (setPinMenu(false), act(() => api.pin(m.id, seconds)))}>
                  Pin for {label}
                </button>
              ))}
            </div>
          )}
          {picker && (
            <div className="quick-react" role="menu">
              {quickReactions.map((e) => (
                <button key={e} className={e === myReaction ? 'mine' : undefined} onClick={() => (setPicker(false), act(() => api.react(m.id, e).finally(() => refreshQuickReactions())))}>
                  <Emojified text={e} />
                </button>
              ))}
              <button className="more" onClick={() => (setPicker(false), onMoreReactions(m))} aria-label="More reactions" title="More reactions">
                <Icon name="plus" size={20} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

/** ☆ on a sticker in a chat: make it one of your favourites (⭐ in the sticker picker), or not. */
function StickerFavButton({ messageId }: { messageId: number }) {
  const [info, setInfo] = useState<{ key: string; favorite: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    api.messageSticker(messageId).then(
      (r) => live && setInfo(r),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [messageId]);
  if (!info) return null;
  const toggle = async () => {
    setBusy(true);
    try {
      await api.stickerFavorite(info.key, !info.favorite);
      setInfo({ ...info, favorite: !info.favorite });
    } finally {
      setBusy(false);
    }
  };
  const label = info.favorite ? 'Remove from favourite stickers' : 'Add to favourite stickers';
  return (
    <button className={`icon-btn sm sticker-fav-btn${info.favorite ? ' on' : ''}`} onClick={() => void toggle()} disabled={busy} aria-label={label} title={label}>
      {info.favorite ? '★' : '☆'}
    </button>
  );
}

function StickerImage({ sticker, onLoad, onOpen }: { sticker: NonNullable<Message['sticker']>; onLoad: () => void; onOpen?: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <p className="body">
        <em>{[sticker.emoji, 'Sticker'].filter(Boolean).join(' ')}</em>
      </p>
    );
  }
  const img = (
    <img
      className="sticker-img"
      src={sticker.url}
      alt={sticker.emoji ? `Sticker ${sticker.emoji}` : 'Sticker'}
      width={180}
      height={180}
      onLoad={onLoad}
      onError={() => setFailed(true)}
    />
  );
  return onOpen ? (
    <button className="sticker-btn" onClick={onOpen} aria-label="Open sticker">
      {img}
    </button>
  ) : (
    img
  );
}

/** A WhatsApp file from imported history that WhatsApp can't provide any more. */
function MissingMedia({ a }: { a: Attachment }) {
  const what = a.contentType.startsWith('image/') ? 'Photo' : a.contentType.startsWith('video/') ? 'Video' : a.voiceNote ? 'Voice message' : a.contentType.startsWith('audio/') ? 'Audio' : a.filename || 'File';
  return (
    <div className="file missing" title="WhatsApp no longer has this file. It may still be on your phone.">
      <Icon name="file" size={26} />
      <span>
        <strong>{what}</strong>
        <small>Not available any more · open it on your phone</small>
      </span>
    </div>
  );
}

const askedFor = new Set<string>(); // files we've asked the server to fetch this session

/**
 * A photo from imported WhatsApp history that isn't on the server yet. Once it's on screen, the server
 * is asked to fetch it (in the background); the message updates when it's there, or says it's gone.
 */
function PendingImage({ a }: { a: Attachment }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || askedFor.has(a.id)) return;
    const go = () => {
      if (askedFor.has(a.id)) return;
      askedFor.add(a.id);
      api.fetchAttachment(a.id).catch(() => askedFor.delete(a.id));
    };
    if (typeof IntersectionObserver === 'undefined') return go();
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.isIntersecting)) {
        io.disconnect();
        go();
      }
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [a.id]);
  return (
    <div ref={ref} className="img-btn pending" title="Getting it from WhatsApp…" style={{ ...tinyBehind(a), aspectRatio: shapeOf(a) }}>
      <span className="pending-label">{a.contentType.startsWith('video/') ? 'GIF' : 'Photo'} · getting it from WhatsApp…</span>
    </div>
  );
}

/** Video or audio from imported WhatsApp history: fetched when you press play, not when the chat opens. */
function PendingPlayable({ a }: { a: Attachment }) {
  const [asked, setAsked] = useState(askedFor.has(a.id));
  const video = a.contentType.startsWith('video/');
  return (
    <button
      className="file pending-media"
      disabled={asked}
      onClick={() => {
        askedFor.add(a.id);
        setAsked(true);
        api.fetchAttachment(a.id).catch(() => (askedFor.delete(a.id), setAsked(false)));
      }}
    >
      {asked ? <span className="spinner small" /> : <Icon name="play" size={26} />}
      <span>
        <strong>{video ? 'Video' : a.voiceNote ? 'Voice message' : 'Audio'}</strong>
        <small>{asked ? 'Getting it from WhatsApp… this can take a minute' : [formatSize(a.size), 'tap to load from WhatsApp'].filter(Boolean).join(' · ')}</small>
      </span>
    </button>
  );
}

/**
 * A video in a chat: its final size straight away (its own shape, at most 420 px high), and the video
 * itself only once it's scrolled near (until then a play sign), so opening a chat full of videos
 * doesn't start loading all of them.
 */
function LazyVideo({ a }: { a: Attachment }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && (io.disconnect(), setNear(true)), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  // Its size unknown (not filled in yet): 16:9 until the video says its own shape, then that
  const [seen, setSeen] = useState<number | null>(null);
  const ratio = a.width && a.height ? a.width / a.height : (seen ?? 16 / 9);
  return (
    <div ref={box} className="video" style={{ ...tinyBehind(a), aspectRatio: String(ratio), width: `min(340px, 60vw, ${Math.round(420 * ratio)}px)` }}>
      {near ? (
        <video
          src={attachmentUrl(a.id)}
          poster={thumbUrl(a)}
          controls
          preload="metadata"
          onLoadedMetadata={(e) => !(a.width && a.height) && e.currentTarget.videoWidth > 0 && setSeen(e.currentTarget.videoWidth / e.currentTarget.videoHeight)}
        />
      ) : (
        <span className="video-wait" aria-label="Video">
          <img src={thumbUrl(a)} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = 'none')} />
          <Icon name="play" size={34} />
        </span>
      )}
    </div>
  );
}

function AttachmentView({ a, m }: { a: Attachment; m?: Message }) {
  const url = attachmentUrl(a.id);
  if (a.missing) return <MissingMedia a={a} />;
  const playable = a.contentType.startsWith('video/') || a.contentType.startsWith('audio/') || a.voiceNote;
  if (a.pending && playable) return <PendingPlayable a={a} />;
  if (a.contentType.startsWith('video/')) return <LazyVideo a={a} />;
  if (a.contentType.startsWith('audio/') || a.voiceNote) return m ? <VoicePlayer a={a} m={m} /> : <audio className="audio" src={url} controls preload="metadata" />;
  return (
    <a className="file" href={attachmentUrl(a.id, a.filename ?? a.id)}>
      <Icon name="file" size={26} />
      <span>
        <strong>{a.filename ?? 'File'}</strong>
        <small>{formatSize(a.size)}</small>
      </span>
      <Icon name="download" size={20} />
    </a>
  );
}

/** "Sticker", "Photo", "Video" … for a message without text (the bar above the box while replying). */
function mediaLabel(m: Message): string {
  if (m.sticker) return 'Sticker';
  const a = m.attachments[0];
  if (!a) return '';
  if (a.sticker) return 'Sticker';
  if (a.gif) return 'GIF';
  if (a.contentType.startsWith('image/')) return m.attachments.length > 1 ? `${m.attachments.length} photos` : 'Photo';
  if (a.contentType.startsWith('video/')) return 'Video';
  if (a.contentType.startsWith('audio/')) return a.voiceNote ? 'Voice message' : 'Audio';
  return a.filename || 'File';
}
function mediaThumb(m: Message): string | null {
  if (m.sticker) return m.sticker.url;
  const a = m.attachments[0];
  return a && !a.missing && !a.gif && a.contentType.startsWith('image/') ? thumbUrl(a) : null;
}

/** Edit history: the message as it is now, then each earlier version, newest first. */
export function EditHistory() {
  const m = useStore((s) => s.editHistory);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.messageEdits>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    setError(null);
    if (m) api.messageEdits(m.id).then(setData, (e) => setError(e.message));
  }, [m?.id, m?.rev]);
  if (!m) return null;
  const close = () => setState({ editHistory: null });
  const version = (body: Pick<Message, 'body' | 'styles' | 'mentions'>) => <RichBody m={{ ...m, ...body }} />;
  return (
    <Dialog title="Edit history" onClose={close}>
      <div className="dialog-body edit-history">
        {error && <p className="form-error">{error}</p>}
        {!data && !error && <div className="spinner" aria-label="Loading" />}
        {data && (
          <ol>
            <li className="current">
              <small>Now</small>
              <div className="edit-text">{version(data.current)}</div>
            </li>
            {data.earlier.map((e, i) => (
              <li key={i}>
                <small>
                  {e.original ? 'Original' : 'Earlier'}, until{' '}
                  {new Date(e.replacedAt).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                </small>
                <div className="edit-text">{version({ body: e.body, styles: e.styles, mentions: e.mentions })}</div>
              </li>
            ))}
          </ol>
        )}
        <p className="muted setting-note">Versions from before Messenger Web kept edit history, or edited while it wasn't running, can't be shown.</p>
      </div>
    </Dialog>
  );
}

/** What a deleted message said (someone else deleted it, or a disappearing message ran out). */
export function DeletedMessage({ onOpenMedia }: { onOpenMedia: (item: LightboxItem) => void }) {
  const m = useStore((s) => s.deletedView);
  const [data, setData] = useState<Awaited<ReturnType<typeof api.deletedMessage>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
    setError(null);
    if (m) api.deletedMessage(m.id).then(setData, (e) => setError(e.message));
  }, [m?.id]);
  if (!m) return null;
  const close = () => setState({ deletedView: null });
  const when = (t: number) => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <Dialog title={m.kept === 'expired' ? 'Disappeared message' : 'Deleted message'} onClose={close}>
      <div className="dialog-body deleted-view">
        {error && <p className="form-error">{error}</p>}
        {!data && !error && <div className="spinner" aria-label="Loading" />}
        {data && (
          <>
            <small className="muted">
              {m.authorName}, {when(m.sentAt)}
            </small>
            {data.sticker && <img className="deleted-sticker" src={data.sticker.url} alt={data.sticker.emoji ?? 'Sticker'} />}
            {data.attachments.map((a) =>
              a.contentType.startsWith('image/') && !a.sticker ? (
                <button key={a.id} className="deleted-media" onClick={() => (close(), onOpenMedia({ att: a, authorName: m.authorName, sentAt: m.sentAt }))}>
                  <img src={attachmentUrl(a.id)} alt={a.filename ?? 'Photo'} />
                </button>
              ) : a.sticker ? (
                <img key={a.id} className="deleted-sticker" src={attachmentUrl(a.id)} alt="Sticker" />
              ) : a.contentType.startsWith('video/') ? (
                <video key={a.id} className="deleted-media" src={attachmentUrl(a.id)} controls={!a.gif} autoPlay={a.gif} loop={a.gif} muted={a.gif} />
              ) : (
                <AttachmentView key={a.id} a={a} />
              ),
            )}
            {data.poll && (
              <p>
                <strong>Poll:</strong> {data.poll}
              </p>
            )}
            {data.body && (
              <div className="edit-text">
                <RichBody m={{ ...m, body: data.body, styles: data.styles, mentions: data.mentions }} />
              </div>
            )}
            {data.preview && !data.body.includes(data.preview.url) && <p className="muted">{data.preview.url}</p>}
            <p className="muted setting-note">
              {data.reason === 'expired' ? 'Disappeared' : 'Deleted'} {when(data.deletedAt)}. Only you can see this; for everyone else it's gone.
            </p>
          </>
        )}
      </div>
    </Dialog>
  );
}

const MEDIA_PAGE = 40;

/**
 * Full-screen photo or video. When it's from a chat, ← → (keys, the ‹ › buttons, or swiping) step
 * through all the chat's photos and videos, oldest to newest, loading more from the server as needed.
 * Closing after stepping jumps the chat to the one you ended on.
 */
export function Lightbox({ item, onClose }: { item: LightboxItem; onClose: () => void }) {
  const { conversationId, messageId } = item;
  const cache = useRef(new Map<number, MediaItem>()); // position in the chat's list → item
  const loading = useRef(new Set<number>()); // page offsets being fetched
  const [total, setTotal] = useState(0);
  const [pos, setPos] = useState<number | null>(null);
  const [, setVersion] = useState(0);

  const store = (r: { offset: number; items: MediaItem[]; total: number }) => {
    r.items.forEach((x, i) => cache.current.set(r.offset + i, x));
    setTotal(r.total);
    setVersion((v) => v + 1);
  };
  const load = useCallback(
    async (at: number) => {
      if (conversationId === undefined || cache.current.has(at)) return;
      const offset = Math.max(0, at - MEDIA_PAGE / 2);
      if (loading.current.has(offset)) return;
      loading.current.add(offset);
      try {
        store(await api.conversationMedia(conversationId, { offset, limit: MEDIA_PAGE }));
      } finally {
        loading.current.delete(offset);
      }
    },
    [conversationId],
  );

  useEffect(() => {
    if (conversationId === undefined || messageId === undefined || item.att.sticker) return; // a sticker: on its own
    let cancelled = false;
    api
      .conversationMedia(conversationId, { around: messageId, attachment: item.att.id, limit: MEDIA_PAGE })
      .then((r) => {
        if (cancelled || r.index === null) return; // a GIF or sticker: shown on its own
        store(r);
        setPos(r.index);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [conversationId, messageId, item.att.id]);

  const current = pos !== null ? cache.current.get(pos) : undefined;
  const shown = current ? { att: current.attachment, authorName: current.authorName, sentAt: current.sentAt } : item;
  const canPrev = pos !== null && pos > 0;
  const canNext = pos !== null && pos < total - 1;

  const go = useCallback(
    async (d: number) => {
      if (pos === null) return;
      const next = pos + d;
      if (next < 0 || next >= total) return;
      if (!cache.current.has(next)) await load(next).catch(() => {});
      if (!cache.current.has(next)) return;
      setPos(next);
      // Keep a few ahead loaded in the direction you're going.
      const ahead = next + d * 5;
      if (ahead >= 0 && ahead < total && !cache.current.has(ahead)) void load(ahead).catch(() => {});
    },
    [pos, total, load],
  );

  const close = useCallback(() => {
    if (current && conversationId !== undefined && current.messageId !== messageId) void jumpToMessage(conversationId, current.sentAt);
    onClose();
  }, [current, conversationId, messageId, onClose]);

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault(); // not seeking in a video: these step to the previous/next one
        void go(e.key === 'ArrowLeft' ? -1 : 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [close, go]);

  const touchX = useRef<number | null>(null);
  const att = shown.att;
  const video = att.contentType.startsWith('video/');
  return (
    <div
      className="lightbox"
      role="dialog"
      aria-label={video ? 'Video' : 'Image'}
      onClick={close}
      onTouchStart={(e) => (touchX.current = e.touches.length === 1 ? e.touches[0].clientX : null)} // two fingers: zooming
      onTouchEnd={(e) => {
        const start = touchX.current;
        touchX.current = null;
        const dx = start === null ? 0 : (e.changedTouches[0]?.clientX ?? start) - start;
        if (Math.abs(dx) > 50 && !e.currentTarget.querySelector('img.zoomed')) void go(dx > 0 ? -1 : 1); // swipe right: the older one, like turning a page back
      }}
    >
      <header onClick={(e) => e.stopPropagation()}>
        <span>
          <strong>{shown.authorName}</strong> {shown.sentAt ? `${formatDay(shown.sentAt)}, ${formatTime(shown.sentAt)}` : ''}
          {pos !== null && total > 1 && <span className="lightbox-count">{`${pos + 1} of ${total}`}</span>}
        </span>
        <a className="icon-btn" href={pos === null && item.src ? item.src : attachmentUrl(att.id, att.filename ?? att.id)} download={pos === null && item.src ? (item.downloadName ?? 'sticker.webp') : undefined} aria-label="Download">
          <Icon name="download" />
        </a>
        <button className="icon-btn" onClick={close} aria-label="Close">
          <Icon name="close" />
        </button>
      </header>
      <LightboxMedia key={att.id} att={att} src={pos === null ? item.src : undefined} what={item.downloadName ? 'picture' : 'sticker'} />
      {canPrev && (
        <button className="lightbox-nav prev" onClick={(e) => (e.stopPropagation(), void go(-1))} aria-label="Previous photo or video">
          <Icon name="prev" size={32} />
        </button>
      )}
      {canNext && (
        <button className="lightbox-nav next" onClick={(e) => (e.stopPropagation(), void go(1))} aria-label="Next photo or video">
          <Icon name="next" size={32} />
        </button>
      )}
    </div>
  );
}

const MAX_ZOOM = 8;

/**
 * The photo in the viewer: scroll (or pinch, or + and −) to zoom towards the mouse, drag to look around,
 * double click to zoom in and back. The picture moves with a CSS transform: `z` times as large, its middle
 * `x`,`y` pixels from where it is without zoom.
 */
function ZoomImage({ src, alt, sticker, onError, onLoad }: { src: string; alt: string; sticker: boolean; onError: () => void; onLoad: () => void }) {
  const ref = useRef<HTMLImageElement>(null);
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const now = useRef(view);
  const fingers = useRef(new Map<number, { x: number; y: number }>());

  const put = useCallback((z: number, x: number, y: number) => {
    const el = ref.current;
    if (!el) return;
    z = Math.min(MAX_ZOOM, Math.max(1, z));
    // It always covers the place it has without zoom, so it can't get lost and ends up there when zooming out
    const maxX = (el.offsetWidth * (z - 1)) / 2;
    const maxY = (el.offsetHeight * (z - 1)) / 2;
    now.current = { z, x: Math.min(maxX, Math.max(-maxX, x)), y: Math.min(maxY, Math.max(-maxY, y)) };
    setView(now.current);
  }, []);
  /** `factor` × as large, with the point of the photo at (cx, cy) on the screen staying there. */
  const zoomAt = useCallback(
    (factor: number, cx?: number, cy?: number) => {
      const el = ref.current;
      if (!el) return;
      const v = now.current;
      const r = el.getBoundingClientRect();
      const z = Math.min(MAX_ZOOM, Math.max(1, v.z * factor));
      const dx = (cx ?? r.left + r.width / 2) - (r.left + r.width / 2);
      const dy = (cy ?? r.top + r.height / 2) - (r.top + r.height / 2);
      put(z, v.x + dx * (1 - z / v.z), v.y + dy * (1 - z / v.z));
    },
    [put],
  );

  useEffect(() => {
    const box = ref.current?.closest<HTMLElement>('.lightbox');
    if (!box) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault(); // also Ctrl+scroll (a touchpad pinch): the photo, not the page
      const px = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 300 : 1); // Firefox counts lines
      zoomAt(Math.exp(-Math.max(-300, Math.min(300, px)) * (e.ctrlKey ? 0.01 : 0.002)), e.clientX, e.clientY);
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      if (e.key === '+' || e.key === '=') zoomAt(1.4);
      else if (e.key === '-') zoomAt(1 / 1.4);
      else if (e.key === '0') put(1, 0, 0);
    };
    const onResize = () => put(now.current.z, now.current.x, now.current.y);
    box.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    return () => {
      box.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
    };
  }, [zoomAt, put]);

  return (
    <img
      ref={ref}
      className={[sticker && 'lightbox-sticker', view.z > 1 && 'zoomed'].filter(Boolean).join(' ') || undefined}
      src={src}
      alt={alt}
      draggable={false}
      style={view.z > 1 ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` } : undefined}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => (now.current.z > 1 ? put(1, 0, 0) : zoomAt(2.5, e.clientX, e.clientY))}
      onError={onError}
      onLoad={onLoad}
      onPointerDown={(e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const f = fingers.current;
        const was = f.get(e.pointerId);
        if (!was) return;
        const v = now.current;
        const other = [...f].find(([id]) => id !== e.pointerId)?.[1];
        f.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (other) {
          const d0 = Math.hypot(was.x - other.x, was.y - other.y);
          const d1 = Math.hypot(e.clientX - other.x, e.clientY - other.y);
          if (d0 > 0) zoomAt(d1 / d0, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
        } else if (v.z > 1) put(v.z, v.x + e.clientX - was.x, v.y + e.clientY - was.y);
      }}
      onPointerUp={(e) => fingers.current.delete(e.pointerId)}
      onPointerCancel={(e) => fingers.current.delete(e.pointerId)}
    />
  );
}

/** One photo or video in the viewer. Remounted per item, so a playing video stops when you step away. A
 *  file from imported WhatsApp history that isn't here yet is fetched; it's tried again until it arrives. */
function LightboxMedia({ att, src: own, what = 'sticker' }: { att: Attachment; src?: string; what?: string }) {
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const retry = () => {
    if (tries >= 20) return setFailed(true);
    setTimeout(() => setTries((t) => t + 1), 3000);
  };
  const waiting = tries > 0 && !loaded && !failed;
  const src = own ?? attachmentUrl(att.id) + (tries ? `?try=${tries}` : '');
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  if (failed) return <p className="lightbox-note">{own ? `This ${what} couldn’t be loaded.` : 'Couldn’t get this from WhatsApp.'}</p>;
  return (
    <>
      {att.contentType.startsWith('video/') ? (
        att.gif ? (
          <video key={tries} src={src} autoPlay loop muted playsInline onClick={stop} onError={retry} onLoadedData={() => setLoaded(true)} />
        ) : (
          <video key={tries} src={src} controls autoPlay onClick={stop} onError={retry} onLoadedData={() => setLoaded(true)} />
        )
      ) : (
        <ZoomImage
          key={tries}
          sticker={!!att.sticker}
          src={src}
          alt={att.sticker ? 'Sticker' : (att.caption ?? att.filename ?? 'Image')}
          onError={own ? () => setFailed(true) : retry}
          onLoad={() => setLoaded(true)}
        />
      )}
      {waiting && <p className="lightbox-note">Getting this from WhatsApp…</p>}
    </>
  );
}

/**
 * Opening a chat that isn't in memory yet should take well under a second. When it took more than
 * 1.5 s, the server's log gets where the time went: waiting for a free connection (the browser has only
 * a few per site), the server working, the download, and drawing the messages.
 */
function reportSlowOpen(id: number, started: number, fetched: number, count: number) {
  const total = performance.now() - started;
  if (total < 1500) return;
  const entry = performance
    .getEntriesByType('resource')
    .filter((e): e is PerformanceResourceTiming => e.name.includes(`/api/conversations/${id}/messages`) && e.startTime >= started - 5)
    .pop();
  const ms = (n: number) => `${Math.round(n)} ms`;
  const parts = entry
    ? [`waiting for a connection ${ms(entry.requestStart - entry.startTime)}`, `server ${ms(entry.responseStart - entry.requestStart)}`, `download ${ms(entry.responseEnd - entry.responseStart)}`]
    : [`fetch ${ms(fetched - started)}`];
  const busy = performance.getEntriesByType('resource').filter((e) => e !== entry && e.startTime < fetched && e.startTime + e.duration > started).length;
  void api
    .clientLog(`opening chat ${id} took ${ms(total)}: ${parts.join(', ')}, drawing ${count} messages ${ms(performance.now() - fetched)}; ${busy} other downloads at the same time`)
    .catch(() => {});
}

// ---------------------------------------------------------------------------

interface Pending {
  key: number;
  file: File; // what will be sent (made smaller, when it had to be)
  preview?: string;
  original?: File; // set when `file` is a smaller version
  useOriginal?: boolean; // "Send the original as a file instead"
  shrinking?: boolean;
  fetching?: boolean; // a GIF copied from a web page: the moving one is on its way (now: its first frame)
  stillNote?: boolean; // … and it couldn't be had: only the first frame
  problem?: string; // can't be sent (too big): says why
  bigNote?: string; // a big video the server will make smaller
  progress?: number; // 0–1 while it's uploaded in pieces
  voiceNote?: boolean; // recorded here: sent as a voice message
  audioUrl?: string; // to listen to it before sending
  edited?: { source: File; markup: Markup }; // drawn on (PhotoEditor): the photo without it, and what's on it
}
/** Photos you can draw on. Not GIFs: they'd stop moving. */
const canDrawOn = (p: Pending) => !!p.preview && !/gif|svg/.test(p.file.type) && !p.shrinking && !p.fetching && p.progress === undefined && !p.useOriginal;

/**
 * "Copy image" on a GIF in a browser gives its first frame as a PNG, and a bit of HTML with the address of
 * the real one. That address, when it looks like a GIF (other pictures are fine as they are).
 */
function copiedGifUrl(d: DataTransfer): string | null {
  if (d.files.length !== 1 || !d.files[0].type.startsWith('image/') || d.files[0].type === 'image/gif') return null;
  const html = d.getData('text/html');
  if (!html) return null;
  const imgs = new DOMParser().parseFromString(html, 'text/html').images;
  const src = imgs.length === 1 ? (imgs[0].getAttribute('src') ?? '') : '';
  if (/^data:image\/gif;base64,/i.test(src)) return src;
  return /^https?:\/\//i.test(src) && /gif|giphy|tenor/i.test(src) ? src : null;
}
let pendingKey = 0;
const MAX_RECORDING_MS = 15 * 60_000;

// What the server takes (asked once); until it answers, the usual values.
const MB = 1024 * 1024;
const PIECES_OVER = 20 * MB; // bigger files are uploaded in pieces, with progress
let limits: UploadLimits = { sendLimitMb: 95, waSendLimitMb: 36, maxFileMb: 2048, oneGoMb: 100, canShrinkVideo: true };
let limitsAsked: Promise<UploadLimits> | null = null;
function getLimits() {
  limitsAsked ??= api.uploadLimits().then(
    (l) => (limits = l),
    () => ((limitsAsked = null), limits),
  );
  return limitsAsked;
}
const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mp4|m4v|mov|mkv|webm|avi|wmv|mpe?g|3gp|mts|flv)$/i.test(f.name);
const sizeText = (mb: number) => (mb >= 1024 ? `${+(mb / 1024).toFixed(1)} GB` : `${mb} MB`);

/** A note for a file that's too big to send as it is (or at all), from its size. */
function sizeCheck(f: File, l: UploadLimits, network: Network): { problem?: string; bigNote?: string } {
  if (f.size > l.maxFileMb * MB) return { problem: `Too big: ${formatSize(f.size)} (at most ${sizeText(l.maxFileMb)})` };
  const limit = network === 'whatsapp' ? l.waSendLimitMb : l.sendLimitMb;
  if (f.size <= limit * MB || f.type.startsWith('image/')) return {}; // photos are made smaller anyway
  if (isVideo(f) && l.canShrinkVideo)
    return { bigNote: `Big video (${formatSize(f.size)}): it'll be made smaller on the server to fit (about ${limit} MB). That can take a few minutes.` };
  return { problem: `Too big to send: ${NETWORK_LABEL[network]} takes files up to ${limit} MB (this is ${formatSize(f.size)})` };
}

/** The "@name" being typed right before the caret, if any (group chats). */
function mentionAtCaret(text: string, caret: number): { start: number; term: string } | null {
  const m = /(^|[\s(])@([^\s@]{0,30})$/u.exec(text.slice(0, caret));
  if (!m) return null;
  return { start: caret - m[2].length - 1, term: m[2] };
}

/** Wrap the selection in a formatting marker (Ctrl+B and friends). */
const SHORTCUTS: Record<string, string> = { b: '*', i: '_', x: '~', m: '`' }; // x and m with Shift

/** The ":shortcode" being typed right before the caret, if any. */
function shortcodeAtCaret(text: string, caret: number): { start: number; term: string } | null {
  const m = /(^|[\s(])(:[a-z0-9_+-]{2,40})$/i.exec(text.slice(0, caret));
  if (!m) return null;
  return { start: caret - m[2].length, term: m[2].slice(1) };
}

/** "today at 14:03", "yesterday at 09:12", "3 Nov at 18:40". */
function lastSeenLabel(ts: number) {
  const d = new Date(ts);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const day = new Date();
  day.setHours(0, 0, 0, 0);
  if (ts >= day.getTime()) return `today at ${time}`;
  if (ts >= day.getTime() - 86400_000) return `yesterday at ${time}`;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) })} at ${time}`;
}

/** In place of the message box, like WhatsApp: you can't message someone you blocked. */
function BlockedBar({ conversation }: { conversation: Conversation }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="blocked-bar">
      <span>You blocked this contact.</span>
      <button
        className="link-btn"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            upsertConversation(await api.block(conversation.id, false));
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Tap to unblock
      </button>
      {error && <span className="form-error">{error}</span>}
    </div>
  );
}

function Composer({
  conversation,
  replyTo,
  clearReply,
  reactTo,
  clearReact,
  editing,
  setEditing,
  dropped,
  clearDropped,
  disabled,
}: {
  conversation: Conversation;
  replyTo: Message | null;
  clearReply: () => void;
  reactTo: Message | null;
  clearReact: () => void;
  editing: Message | null;
  setEditing: (m: Message | null) => void;
  dropped: File[];
  clearDropped: () => void;
  disabled: boolean;
}) {
  const [text, setText] = useState(() => getState().drafts[conversation.id]?.text ?? '');
  const [files, setFiles] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [panel, setPanel] = useState<PickerTab | null>(null);
  const [suggest, setSuggest] = useState<{ start: number; term: string; items: ReturnType<typeof searchEmoji>; index: number } | null>(null);
  const [mentionSuggest, setMentionSuggest] = useState<{ start: number; items: { key: string; name: string }[]; index: number } | null>(null);
  // WhatsApp only links a reply when WhatsApp Web still has the message; say so before sending.
  const [unlinkable, setUnlinkable] = useState<number | null>(null);
  useEffect(() => {
    setUnlinkable(null);
    if (!replyTo || conversation.network !== 'whatsapp') return;
    let cancelled = false;
    api
      .replyable(replyTo.id)
      .then((r) => !cancelled && !r.linkable && setUnlinkable(replyTo.id))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [replyTo?.id, conversation.network]);
  const mentions = useRef<ComposerMention[]>(getState().drafts[conversation.id]?.mentions ?? []); // people picked from the @ suggestions
  const [pollOpen, setPollOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  // Slash commands: the list while the name is typed (commands.ts)
  const [cmdSuggest, setCmdSuggest] = useState<{ items: Command[]; index: number } | null>(null);
  const [gifQuery, setGifQuery] = useState<string | undefined>(undefined);
  const [drawing, setDrawing] = useState<number | null>(null); // the attached photo that's open in the editor
  const [gif, setGif] = useState<PickedGif | null>(null); // picked: its window with a caption is open
  const gifDraft = text.trim().startsWith('/') ? '' : text.trim(); // already typed: becomes the caption
  // Recording a voice message: the time so far while it runs (the recording then waits in `files`)
  const [recording, setRecording] = useState<number | null>(null);
  const recorder = useRef<{ rec: MediaRecorder; stream: MediaStream; started: number; cancelled: boolean; timer: number } | null>(null);

  async function startRecording() {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      return setError('Recording needs the microphone, which browsers only allow over https.');
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return setError('The microphone isn’t available (not allowed in the browser, or none connected).');
    }
    const mime = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: Blob[] = [];
    const started = Date.now();
    const state = { rec, stream, started, cancelled: false, timer: 0 };
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => {
      window.clearInterval(state.timer);
      for (const t of stream.getTracks()) t.stop();
      recorder.current = null;
      setRecording(null);
      if (state.cancelled || !chunks.length) return;
      const type = (rec.mimeType || mime || 'audio/webm').split(';')[0];
      const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
      const at = new Date(started);
      const file = new File(chunks, `Voice message ${at.toLocaleDateString('sv-SE')} ${at.toTimeString().slice(0, 5).replace(':', '.')}.${ext}`, { type });
      setFiles((prev) => [...prev, { key: ++pendingKey, file, voiceNote: true, audioUrl: URL.createObjectURL(file) }]);
      setTimeout(() => document.querySelector<HTMLButtonElement>('.composer .send-btn')?.focus(), 0);
    };
    rec.start(250);
    state.timer = window.setInterval(() => {
      const ms = Date.now() - started;
      setRecording(ms);
      if (ms >= MAX_RECORDING_MS) rec.stop();
    }, 250);
    recorder.current = state;
    setRecording(0);
  }
  function stopRecording(cancel = false) {
    const r = recorder.current;
    if (!r) return;
    r.cancelled = cancel;
    if (r.rec.state !== 'inactive') r.rec.stop();
  }
  useEffect(() => () => stopRecording(true), []); // leaving the chat: throw it away
  useEffect(() => {
    if (recording === null) return;
    const onKey = (e: globalThis.KeyboardEvent) => e.key === 'Escape' && stopRecording(true);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [recording === null]);
  useEffect(() => {
    if (panel !== 'gif') setGifQuery(undefined); // only for the GIF panel /gif opened
  }, [panel]);
  useEffect(() => {
    document.querySelector('.cmd-suggest li.on')?.scrollIntoView({ block: 'nearest' }); // arrow keys past the visible part
  }, [cmdSuggest?.index]);
  const [linkCard, setLinkCard] = useState<{ url: string; title: string; description: string | null; image: string | null } | null>(null);
  const dismissedLinks = useRef(new Set<string>());
  const pendingSelection = useRef<number | null>(null);
  const editOriginal = useRef('');
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null); // Attach → Document: sent as a file, as it is
  const [formatOpen, setFormatOpen, formatRef] = useMenu();
  const [attachOpen, setAttachOpen, attachRef] = useMenu();
  const typingSent = useRef(0);
  const typingStop = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pendingCaret = useRef<number | null>(null);
  const id = conversation.id;

  useEffect(() => {
    area.current?.focus();
  }, [replyTo]);

  // Put the caret back right after React commits the new text, before any further keystroke.
  useLayoutEffect(() => {
    const el = area.current;
    if (el && pendingCaret.current !== null) {
      el.focus();
      el.setSelectionRange(pendingCaret.current, pendingSelection.current ?? pendingCaret.current);
      pendingCaret.current = null;
      pendingSelection.current = null;
    }
  }, [text]);

  useEffect(() => {
    if (reactTo) setPanel('emoji');
  }, [reactTo]);

  // Entering edit mode puts the message text in the box; leaving it clears the box again.
  const draftBeforeEdit = useRef('');
  useEffect(() => {
    if (editing) {
      draftBeforeEdit.current = text;
      setPanel(null);
      const c = messageToComposer(editing);
      mentions.current = c.mentions;
      editOriginal.current = c.text;
      setTextAndCaret(c.text, c.text.length);
    }
  }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  function stopEditing() {
    setEditing(null);
    setTextAndCaret(draftBeforeEdit.current, draftBeforeEdit.current.length);
    draftBeforeEdit.current = '';
  }

  useEffect(() => {
    if (dropped.length) {
      addFiles(dropped);
      clearDropped();
    }
  }, [dropped]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview)), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep what you typed per chat, so switching chats doesn't lose it.
  useEffect(() => {
    if (!editing) setDraft(id, { text, mentions: mentions.current });
  }, [text, editing, id]);

  // Link preview for the first https link in the message, like Signal Desktop.
  const firstLink = !editing && !files.length ? /https:\/\/[^\s<]+[^\s<.,:;"')\]!?]/.exec(text)?.[0] ?? null : null;
  useEffect(() => {
    if (!firstLink || dismissedLinks.current.has(firstLink)) return setLinkCard(null);
    if (linkCard?.url === firstLink) return;
    let cancelled = false;
    const t = setTimeout(() => {
      api
        .linkPreview(firstLink)
        .then((r) => !cancelled && setLinkCard(r.preview && r.preview.url === firstLink ? r.preview : null))
        .catch(() => !cancelled && setLinkCard(null));
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [firstLink]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-grow the textarea
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 180) + 'px';
  }, [text]);

  function addFiles(list: File[], opts: { asDocument?: boolean } = {}) {
    // As a document: photos and videos go as a plain file (not made smaller, not shown as a photo)
    if (opts.asDocument) list = list.map((f) => (/^(image|video)\//.test(f.type) ? new File([f], f.name, { type: 'application/octet-stream', lastModified: f.lastModified }) : f));
    const added = list.map((file) => ({ key: ++pendingKey, file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined, shrinking: mightShrink(file), ...sizeCheck(file, limits, conversation.network) }));
    setFiles((prev) => [...prev, ...added]);
    // Check again with what this server takes (asked once)
    void getLimits().then((l) => setFiles((prev) => prev.map((x) => (added.some((a) => a.key === x.key) ? { ...x, problem: undefined, bigNote: undefined, ...sizeCheck(x.original ?? x.file, l, conversation.network) } : x))));
    // Large photos are made smaller here before sending (shrink.ts); the chip says so.
    for (const p of added.filter((x) => x.shrinking)) makeSmaller(p.key, p.file);
  }
  function makeSmaller(key: number, file: File) {
    void shrinkPhoto(file)
      .catch(() => null)
      .then((small) => setFiles((prev) => prev.map((x) => (x.key === key ? { ...x, shrinking: false, ...(small ? { file: small, original: file } : {}) } : x))));
  }
  /** A GIF copied from a web page: its first frame shows while the server fetches the moving one. */
  async function addCopiedGif(frame: File, url: string) {
    const key = ++pendingKey;
    setFiles((prev) => [...prev, { key, file: frame, preview: URL.createObjectURL(frame), fetching: true }]);
    const got = await (url.startsWith('data:') ? Promise.resolve({ gif: url.slice(url.indexOf(',') + 1), still: undefined }) : api.fetchGif(url)).catch(() => null);
    let gif: File | null = null;
    try {
      const name = /([^/?#]+?)(?:\.\w{2,5})?(?:[?#]|$)/.exec(url.startsWith('data:') ? 'image' : new URL(url).pathname.split('/').pop() || 'image')?.[1] ?? 'image';
      if (got?.gif) gif = new File([Uint8Array.from(atob(got.gif), (c) => c.charCodeAt(0))], `${name}.gif`, { type: 'image/gif' });
    } catch {
      /* not usable: the first frame stays */
    }
    const small = !gif && mightShrink(frame);
    const l = await getLimits();
    setFiles((prev) =>
      prev.map((x) =>
        x.key !== key ? x : gif ? { ...x, fetching: false, file: gif, preview: URL.createObjectURL(gif), ...sizeCheck(gif, l, conversation.network) } : { ...x, fetching: false, shrinking: small, stillNote: !got?.still, ...sizeCheck(frame, l, conversation.network) },
      ),
    );
    if (small) makeSmaller(key, frame);
  }
  const shrinking = files.some((f) => f.shrinking || f.fetching); // not ready to send yet
  const unsendable = files.some((f) => f.problem);
  const drawn = drawing === null ? undefined : files.find((f) => f.key === drawing);
  // Typing what goes after a command ("/gif ca…"): what it takes, as a reminder
  const typedCommand = !editing && /^\/[a-z]+\s/i.test(text) ? parseCommand(text) : null;
  const commandHint = typedCommand ? findCommand(typedCommand.name, conversation) : undefined;
  const uploadAbort = useRef<AbortController | null>(null);

  function stopTyping() {
    clearTimeout(typingStop.current);
    if (typingSent.current) {
      typingSent.current = 0;
      api.typing(id, false).catch(() => {});
    }
  }

  function updateSuggest(value: string, caret: number) {
    // "/na…" at the very start, still typing the name: the commands that match
    const cm = !editing && /^\/([a-z]*)$/i.exec(value.slice(0, caret)) && !/\s/.test(value);
    if (cm) {
      const items = matchCommands(value.slice(1, caret), conversation);
      setCmdSuggest(items.length ? { items, index: 0 } : null);
      setSuggest(null);
      return setMentionSuggest(null);
    }
    setCmdSuggest(null);
    const mc = conversation.kind === 'group' ? mentionAtCaret(value, caret) : null;
    if (mc) {
      const term = mc.term.toLowerCase();
      const items = (conversation.members ?? [])
        .filter((m) => m.key !== 'self' && m.name !== 'Unknown')
        .filter((m) => !term || m.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(term)) || m.name.toLowerCase().startsWith(term))
        .slice(0, 8);
      setMentionSuggest(items.length ? { start: mc.start, items, index: 0 } : null);
      return setSuggest(null);
    }
    setMentionSuggest(null);
    const sc = shortcodeAtCaret(value, caret);
    if (!sc) return setSuggest(null);
    const items = searchEmoji(sc.term, 8);
    setSuggest(items.length ? { ...sc, items, index: 0 } : null);
  }

  function setTextAndCaret(value: string, caret: number) {
    pendingCaret.current = caret;
    setText(value);
  }

  function onChange(v: string, caret: number) {
    // Typing the closing colon of a known :shortcode: turns it into the emoji right away.
    const done = /:([a-z0-9_+-]{1,40}):$/i.exec(v.slice(0, caret));
    const e = done && emojiForCode(done[1]);
    if (done && e) {
      rememberAlias(e, done[1].toLowerCase());
      const start = caret - done[0].length;
      v = v.slice(0, start) + e + v.slice(caret);
      caret = start + e.length;
      setTextAndCaret(v, caret);
      setSuggest(null);
    } else {
      setText(v);
      updateSuggest(v, caret);
    }
    if (!v) return stopTyping();
    const now = Date.now();
    if (now - typingSent.current > 8000) {
      typingSent.current = now;
      api.typing(id, true).catch(() => {});
    }
    clearTimeout(typingStop.current);
    typingStop.current = setTimeout(stopTyping, 4000);
  }

  function chooseSuggestion(i: number) {
    if (!suggest) return;
    const caret = area.current?.selectionStart ?? text.length;
    const e = suggest.items[i].entry.e;
    rememberAlias(e, suggest.items[i].code);
    const after = text.slice(caret);
    const insert = e + (after.startsWith(' ') ? '' : ' ');
    setTextAndCaret(text.slice(0, suggest.start) + insert + after, suggest.start + insert.length);
    setSuggest(null);
  }

  function chooseMention(i: number) {
    if (!mentionSuggest) return;
    const caret = area.current?.selectionStart ?? text.length;
    const person = mentionSuggest.items[i];
    const after = text.slice(caret);
    const insert = '@' + person.name + (after.startsWith(' ') ? '' : ' ');
    mentions.current = [...mentions.current.filter((m) => m.key !== person.key), { name: person.name, key: person.key }];
    setTextAndCaret(text.slice(0, mentionSuggest.start) + insert + after, mentionSuggest.start + insert.length);
    setMentionSuggest(null);
  }

  function insertAtCaret(s: string) {
    const el = area.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setTextAndCaret(text.slice(0, start) + s + text.slice(end), start + s.length);
  }

  /**
   * From the list: a command with nothing to add (/pin) runs straight away; one that takes something
   * (/gif [search], /mock text) becomes "/name " to go on typing, and Enter then runs it. Tab: always that.
   */
  function chooseCommand(i: number, completeOnly = false) {
    const cmd = cmdSuggest?.items[i];
    if (!cmd) return;
    setCmdSuggest(null);
    if (completeOnly || cmd.args) return setTextAndCaret(`/${cmd.name} `, cmd.name.length + 2);
    void runCommand(`/${cmd.name}`);
  }

  const commandContext: CommandContext = {
    conversation,
    myName: async () => {
      if (conversation.network === 'whatsapp') return getState().whatsapp.name || 'Me';
      const p = await api.profile().catch(() => null);
      return [p?.givenName, p?.familyName].filter(Boolean).join(' ') || 'Me';
    },
    openGif: (q) => (setGifQuery(q || undefined), setPanel('gif')),
    openStickers: () => setPanel('sticker'),
    openFiles: () => fileInput.current?.click(),
    openPoll: () => setPollOpen(true),
    openContact: () => setContactOpen(true),
    createPoll: async (question, options) => upsertMessages(id, [await api.createPoll(id, { question, options, multiple: false })]),
    setFlags: async (f) => upsertConversation(await api.setFlags(id, f)),
    markUnread: async () => {
      if (getState().activeId === id) setState({ activeId: null });
      upsertConversation(await api.markUnread(id));
    },
    setTimer: async (seconds) => upsertConversation(await api.setTimer(id, seconds)),
    openSearch: (q) => setState({ panel: { kind: 'search', query: q || undefined } }),
    openExport: () => setState({ exportDialog: { preselect: [id] } }),
    openInfo: () => setState({ panel: { kind: 'chat' } }),
  };

  /**
   * A slash command (commands.ts). Actions just happen; text is sent like a typed message (with what's
   * attached and the reply, if any). Problems show under the box and the command stays, to fix it.
   */
  async function runCommand(typed: string) {
    const p = parseCommand(typed);
    const cmd = p && findCommand(p.name, conversation);
    if (!p || !cmd) return setError(`There's no command ${typed.split(/\s/)[0]}. To send a message that starts with “/”, start it with “//”.`);
    if (cmd.needsArgs && !p.arg.trim()) return setError(`/${cmd.name} needs something after it: /${cmd.name} ${cmd.args ?? ''}`.trim());
    setError(null);
    setCmdSuggest(null);
    let r;
    try {
      r = await cmd.run(p.arg, commandContext);
    } catch (e) {
      return setError((e as Error).message);
    }
    if ('error' in r) return setError(r.error);
    if ('done' in r) {
      setText('');
      mentions.current = [];
      return area.current?.focus();
    }
    const rich = composerToRich(replaceShortcodes(r.send), mentions.current);
    if (r.literal) rich.text = rich.text ? `${rich.text} ${r.literal}` : r.literal;
    await send(rich);
  }

  async function send(fromCommand?: RichText) {
    const typed = text.trim();
    // A slash command ("//…" is a message that starts with "/")
    if (!fromCommand && !editing && typed.startsWith('/') && !typed.startsWith('//')) return void runCommand(typed);
    const body = fromCommand ? fromCommand.text : replaceShortcodes(typed.startsWith('//') ? typed.slice(1) : typed);
    const rich = fromCommand ?? composerToRich(body, mentions.current);
    if (editing) {
      if (sending) return;
      if (!body) {
        // Everything erased: delete the message instead (after the same question as the delete button).
        const what = editing.attachments.length ? 'this message, with its attachment,' : 'this message';
        if (!confirm(`Delete ${what} for everyone?`)) return;
        setSending(true);
        setError(null);
        try {
          upsertMessages(id, [await api.remove(editing.id)]);
          setEditing(null);
          setText(draftBeforeEdit.current);
          draftBeforeEdit.current = '';
          mentions.current = [];
        } catch (e) {
          setError((e as Error).message);
        } finally {
          setSending(false);
          area.current?.focus();
        }
        return;
      }
      setSending(true);
      setError(null);
      setSuggest(null);
      try {
        const updated = await api.edit(editing.id, rich);
        upsertMessages(id, [updated]);
        setEditing(null);
        setText(draftBeforeEdit.current);
        draftBeforeEdit.current = '';
        mentions.current = [];
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setSending(false);
        area.current?.focus();
      }
      return;
    }
    if ((!body && !files.length) || sending || shrinking || unsendable) return;
    setSending(true);
    setError(null);
    setSuggest(null);
    stopTyping();
    try {
      const abort = (uploadAbort.current = new AbortController());
      const attachments: ({ name: string; type: string; data: string } | { name: string; type: string; upload: string })[] = [];
      for (const p of files) {
        // The original, when asked for: as a plain file, so the network doesn't try to treat it as a photo
        const f = p.useOriginal && p.original ? p.original : p.file;
        const meta = { name: f.name || 'file', type: p.useOriginal ? 'application/octet-stream' : f.type || 'application/octet-stream', ...(p.voiceNote ? { voiceNote: true } : {}) };
        if (f.size <= PIECES_OVER) {
          attachments.push({ ...meta, data: await fileToBase64(f) });
          continue;
        }
        // Big: uploaded in pieces first, with progress on its chip
        const setProgress = (progress: number | undefined) => setFiles((all) => all.map((x) => (x.key === p.key ? { ...x, progress } : x)));
        setProgress(0);
        try {
          attachments.push({ ...meta, upload: await uploadInPieces(f, setProgress, abort.signal) });
        } finally {
          setProgress(undefined);
        }
      }
      uploadAbort.current = null;
      const previewUrl = linkCard && linkCard.url === firstLink && rich.text.includes(linkCard.url) ? linkCard.url : undefined;
      const msg = await api.send(id, { ...rich, quoteId: replyTo?.id, attachments: attachments.length ? attachments : undefined, previewUrl });
      setLinkCard(null);
      dismissedLinks.current.clear();
      if (getState().hasNewer[id]) await loadLatest(id).catch(() => {}); // back to the bottom to see it
      upsertMessages(id, [msg]);
      refreshUsageSoon();
      files.forEach((f) => f.preview && URL.revokeObjectURL(f.preview));
      mentions.current = [];
      setText('');
      setFiles([]);
      clearReply();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      uploadAbort.current = null;
      setSending(false);
      area.current?.focus();
    }
  }

  /** From the GIF window (GifDialog), which shows what went wrong and keeps the caption. */
  async function sendGif(g: PickedGif, typed: string) {
    const res = await fetch(g.url, { referrerPolicy: 'no-referrer' }).catch(() => null);
    if (!res) throw new Error("Couldn't download the GIF from Giphy.");
    if (!res.ok) throw new Error(`Couldn't download the GIF (${res.status})`);
    const data = await fileToBase64(await res.blob());
    const name = (g.title || 'giphy').replace(/[^\w -]+/g, '').trim().slice(0, 40).replace(/\s+/g, '-') || 'giphy';
    const caption = composerToRich(replaceShortcodes(typed.trim()), mentions.current);
    const msg = await api.send(id, { ...caption, quoteId: replyTo?.id, attachments: [{ name: `${name}.gif`, type: 'image/gif', data }] });
    if (getState().hasNewer[id]) await loadLatest(id).catch(() => {}); // back to the bottom to see it
    upsertMessages(id, [msg]);
    refreshUsageSoon();
    if (gifDraft && caption.text) {
      // What was in the message box went along as the caption
      mentions.current = [];
      setText('');
    }
    setGif(null);
    setPanel(null);
    clearReply();
    area.current?.focus();
  }

  async function sendWaSticker(s: { id?: string; file?: File }) {
    setPanel(null);
    setError(null);
    try {
      const image = s.file ? `data:${s.file.type};base64,${await fileToBase64(s.file)}` : undefined;
      const msg = await api.sendWaSticker(id, { id: s.id, image, quoteId: replyTo?.id });
      upsertMessages(id, [msg]);
      clearReply();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      area.current?.focus();
    }
  }

  async function sendSticker(s: PickedSticker) {
    setPanel(null);
    setError(null);
    try {
      // Your own stickers: a WhatsApp sticker in WhatsApp chats, a picture in Signal chats (server decides).
      const msg = 'localId' in s ? await api.sendLocalSticker(id, s.localId, replyTo?.id) : await api.send(id, { text: '', quoteId: replyTo?.id, sticker: s });
      upsertMessages(id, [msg]);
      refreshUsageSoon();
      clearReply();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      area.current?.focus();
    }
  }

  async function react(e: string) {
    const target = reactTo;
    clearReact();
    setPanel(null);
    if (!target) return;
    try {
      await api.react(target.id, e);
      refreshQuickReactions();
      refreshUsageSoon();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  /** Bold, italic …: put the markers around the selection (or take them off). */
  function applyFormat(mark: string) {
    const el = area.current;
    if (!el) return;
    const r = toggleFormat(text, el.selectionStart ?? text.length, el.selectionEnd ?? text.length, mark);
    pendingSelection.current = r.end;
    setTextAndCaret(r.text, r.start);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (cmdSuggest) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = cmdSuggest.items.length;
        setCmdSuggest({ ...cmdSuggest, index: (cmdSuggest.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault();
        chooseCommand(cmdSuggest.index, e.key === 'Tab');
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setCmdSuggest(null);
        return;
      }
    }
    if (mentionSuggest) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = mentionSuggest.items.length;
        setMentionSuggest({ ...mentionSuggest, index: (mentionSuggest.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault();
        chooseMention(mentionSuggest.index);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setMentionSuggest(null);
        return;
      }
    }
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && !e.altKey && SHORTCUTS[key] && (key === 'b' || key === 'i' ? !e.shiftKey : e.shiftKey)) {
      e.preventDefault();
      applyFormat(SHORTCUTS[key]);
      return;
    }
    if (suggest) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = suggest.items.length;
        setSuggest({ ...suggest, index: (suggest.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
        return;
      }
      if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
        e.preventDefault();
        chooseSuggestion(suggest.index);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        setSuggest(null);
        return;
      }
    }
    if (e.key === 'ArrowUp' && !text && !files.length && !editing && !e.shiftKey && !e.altKey) {
      // Like Signal Desktop/Slack: ↑ in an empty box edits your last message.
      const list = getState().messages[id] ?? [];
      const last = [...list].reverse().find((m) => m.outgoing && !m.deleted && m.kind !== 'system');
      if (last && canEdit(last, conversation.network)) {
        e.preventDefault();
        clearReply();
        setEditing(last);
      }
      return;
    }
    if (e.key === 'Escape' && editing) {
      e.preventDefault();
      stopEditing();
      return;
    }
    const enterSends = getPrefs().enterToSend;
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && (enterSends || e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      void send();
    } else if (e.key === 'Escape' && replyTo) {
      clearReply();
    }
  }

  function onPaste(e: ClipboardEvent) {
    const pasted = Array.from(e.clipboardData.files);
    if (pasted.length) {
      e.preventDefault();
      const gifUrl = copiedGifUrl(e.clipboardData);
      if (gifUrl) return void addCopiedGif(pasted[0], gifUrl);
      addFiles(pasted);
    }
  }

  const closePanel = () => {
    setPanel(null);
    clearReact();
  };

  return (
    <footer className="composer">
      {panel && (
        <Picker
          tab={reactTo ? 'emoji' : panel}
          onTab={setPanel}
          allowGif={!reactTo}
          noTabs={!reactTo}
          stickerNetwork={conversation.network}
          gifQuery={gifQuery}
          onStickerImage={conversation.network === 'whatsapp' ? (f) => void sendWaSticker({ file: f }) : undefined}
          title={reactTo ? 'React' : undefined}
          onEmoji={(e) => (reactTo ? void react(e) : insertAtCaret(e))}
          onGif={setGif}
          onSticker={sendSticker}
          onClose={() => !gif && closePanel()} // Esc in the GIF window: back to the GIFs
        />
      )}
      {gif && <GifDialog gif={gif} initial={gifDraft} onSend={(caption) => sendGif(gif, caption)} onClose={() => setGif(null)} />}
      {editing && (
        <div className="reply-preview editing" style={{ ['--hue' as string]: 'var(--self-hue)' }}>
          <Icon name="pencil" size={18} />
          <div>
            <strong>Editing message</strong>
            <span>
              <Emojified text={editing.body} />
            </span>
          </div>
          <button className="icon-btn sm" onClick={stopEditing} aria-label="Cancel editing" title="Cancel (Esc)">
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      {replyTo && !editing && (
        <div className="reply-preview" style={{ ['--hue' as string]: replyTo.author === 'self' ? 'var(--self-hue)' : hueFor(replyTo.author) }}>
          <div>
            <strong>
              {replyTo.conversationId !== conversation.id ? `Replying privately to ${replyTo.authorName}` : `Replying to ${replyTo.author === 'self' ? 'yourself' : replyTo.authorName}`}
              {replyTo.conversationId !== conversation.id && <span className="quote-note"> · {groupTitle(replyTo.conversationId)}</span>}
            </strong>
            <span>
              <Emojified text={replyTo.body || mediaLabel(replyTo)} />
            </span>
            {unlinkable === replyTo.id && <small className="reply-note">Too old to link on WhatsApp: it will be sent with the quoted text</small>}
          </div>
          {mediaThumb(replyTo) && <img className={`quote-thumb${replyTo.sticker || replyTo.attachments[0]?.sticker ? ' sticker' : ''}`} src={mediaThumb(replyTo)!} alt="" />}
          <button className="icon-btn sm" onClick={clearReply} aria-label="Cancel reply">
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      {linkCard && !editing && (
        <div className="compose-preview">
          {linkCard.image && <img src={linkCard.image} alt="" />}
          <div>
            <strong>{linkCard.title}</strong>
            {linkCard.description && <span>{linkCard.description}</span>}
            <small>{linkCard.url.replace(/^https:\/\/(www\.)?/, '').split('/')[0]}</small>
          </div>
          <button
            className="icon-btn sm"
            onClick={() => (dismissedLinks.current.add(linkCard.url), setLinkCard(null), area.current?.focus())}
            aria-label="Send without link preview"
            title="Send without preview"
          >
            <Icon name="close" size={18} />
          </button>
        </div>
      )}
      {pollOpen && <PollDialog conversationId={id} onClose={() => (setPollOpen(false), area.current?.focus())} />}
      {contactOpen && <ShareContactDialog conversation={conversation} onClose={() => (setContactOpen(false), area.current?.focus())} />}
      {drawn && (
        <PhotoEditor
          source={drawn.edited?.source ?? drawn.original ?? drawn.file}
          initial={drawn.edited?.markup}
          onClose={() => (setDrawing(null), area.current?.focus())}
          onDone={(file, markup) => {
            if (drawn.preview) URL.revokeObjectURL(drawn.preview);
            const source = drawn.edited?.source ?? drawn.original ?? drawn.file;
            // No "send the original instead" any more: that one doesn't have what you hid
            setFiles((all) => all.map((x) => (x.key === drawn.key ? { key: x.key, file, preview: URL.createObjectURL(file), edited: { source, markup } } : x)));
            setDrawing(null);
            area.current?.focus();
          }}
        />
      )}
      {files.length > 0 && (
        <div className="pending-files">
          {files.map((p, i) => (
            <div key={p.key} className={`pending-file${p.original || p.shrinking || p.fetching || p.stillNote || p.problem || p.bigNote || p.progress !== undefined || p.voiceNote ? ' noted' : ''}${p.problem ? ' unsendable' : ''}${p.voiceNote ? ' voice-pending' : ''}`}>
              {p.preview && canDrawOn(p) ? (
                <button className="edit-photo" onClick={() => setDrawing(p.key)} disabled={sending} aria-label={`Edit ${p.file.name}`} title="Crop, draw or put text on it">
                  <img src={p.preview} alt="" />
                  <b>
                    <Icon name="pencil" size={12} /> {p.edited ? 'Edited' : 'Edit'}
                  </b>
                </button>
              ) : p.preview ? (
                <img src={p.preview} alt="" />
              ) : (
                <Icon name={p.voiceNote ? 'mic' : 'file'} size={28} />
              )}
              <span>{p.voiceNote ? 'Voice message' : p.useOriginal && p.original ? p.original.name : p.file.name}</span>
              {p.audioUrl && (
                <audio
                  className="voice-preview"
                  src={p.audioUrl}
                  controls
                  preload="metadata"
                  aria-label="Listen before sending"
                  onLoadedMetadata={(e) => {
                    // A fresh browser recording doesn't say how long it is (Chrome): jumping to the end once makes it find out
                    const el = e.currentTarget;
                    if (el.duration !== Infinity) return;
                    el.addEventListener('durationchange', () => el.duration !== Infinity && (el.currentTime = 0), { once: false });
                    el.currentTime = 1e9;
                  }}
                />
              )}
              {p.shrinking && <small className="shrink-note">Making it smaller…</small>}
              {p.fetching && <small className="shrink-note">Getting the moving GIF…</small>}
              {p.stillNote && <small className="shrink-note">Only a still picture: the moving GIF couldn’t be fetched. Save the GIF and add the file instead.</small>}
              {p.problem && (
                <small className="shrink-note problem" role="alert">
                  {p.problem}
                </small>
              )}
              {p.bigNote && p.progress === undefined && <small className="shrink-note">{p.bigNote}</small>}
              {p.progress !== undefined && (
                <small className="shrink-note upload-progress">
                  <span>Uploading… {Math.floor(p.progress * 100)}%</span>
                  <progress max={1} value={p.progress} aria-label={`Uploading ${p.file.name}`} />
                  <button className="link-btn" onClick={() => uploadAbort.current?.abort()}>
                    Cancel
                  </button>
                </small>
              )}
              {p.original && (
                <small className="shrink-note" title="Large photos are made smaller so they can be sent">
                  {p.useOriginal ? `Original, as a file (${formatSize(p.original.size)})` : `Made smaller: ${formatSize(p.original.size)} → ${formatSize(p.file.size)}`}
                  <button className="link-btn" onClick={() => setFiles((all) => all.map((x) => (x.key === p.key ? { ...x, useOriginal: !x.useOriginal } : x)))}>
                    {p.useOriginal ? 'Make it smaller' : 'Send the original as a file'}
                  </button>
                </small>
              )}
              <button className="remove" onClick={() => (uploadAbort.current?.abort(), setFiles((f) => f.filter((_, j) => j !== i)))} aria-label={`Remove ${p.file.name}`}>
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="composer-row">
        {mentionSuggest && (
          <ul className="emoji-suggest mention-suggest" role="listbox" aria-label="Mention someone">
            {mentionSuggest.items.map((p, i) => (
              <li
                key={p.key}
                role="option"
                aria-selected={i === mentionSuggest.index}
                className={i === mentionSuggest.index ? 'on' : undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                  chooseMention(i);
                }}
                onMouseEnter={() => setMentionSuggest({ ...mentionSuggest, index: i })}
              >
                <Avatar name={p.name} seed={p.key} size={28} src={null} />
                <span className="code">{p.name}</span>
              </li>
            ))}
          </ul>
        )}
        {cmdSuggest && (
          <ul className="emoji-suggest cmd-suggest" role="listbox" aria-label="Commands">
            {cmdSuggest.items.map((c, i) => (
              <li
                key={c.name}
                role="option"
                aria-selected={i === cmdSuggest.index}
                className={i === cmdSuggest.index ? 'on' : undefined}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep focus in the textarea
                  chooseCommand(i);
                }}
                onMouseEnter={() => setCmdSuggest({ ...cmdSuggest, index: i })}
              >
                <span className="cmd-name">
                  /{c.name}
                  {c.args && <span className="cmd-args"> {c.args}</span>}
                </span>
                <span className="cmd-desc">{c.description}</span>
              </li>
            ))}
          </ul>
        )}
        {!cmdSuggest && commandHint && (
          <div className="cmd-hint" aria-live="polite">
            <b>/{commandHint.name}</b>
            {commandHint.args && <span className="cmd-args"> {commandHint.args}</span>} · {commandHint.description}
          </div>
        )}
        {suggest && (
          <ul className="emoji-suggest" role="listbox" aria-label="Emoji suggestions">
            {suggest.items.map((s, i) => (
              <li
                key={s.entry.e}
                role="option"
                aria-selected={i === suggest.index}
                className={i === suggest.index ? 'on' : undefined}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep focus in the textarea
                  chooseSuggestion(i);
                }}
                onMouseEnter={() => setSuggest({ ...suggest, index: i })}
              >
                <span className="emoji">
                  <Emojified text={s.entry.e} />
                </span>
                <span className="code">:{s.code}:</span>
              </li>
            ))}
          </ul>
        )}
        <button
          className={`icon-btn${panel === 'emoji' ? ' on' : ''}`}
          onClick={() => (panel === 'emoji' ? closePanel() : setPanel('emoji'))}
          aria-label="Emoji"
          title="Emoji"
          aria-expanded={panel === 'emoji'}
        >
          <Icon name="smile" />
        </button>
        <button
          className={`icon-btn${panel === 'gif' ? ' on' : ''}`}
          onClick={() => (panel === 'gif' ? closePanel() : (clearReact(), setPanel('gif')))}
          aria-label="GIF"
          title="GIF"
          aria-expanded={panel === 'gif'}
          disabled={disabled || !!editing}
        >
          <Icon name="gif" size={26} />
        </button>
        <button
          className={`icon-btn${panel === 'sticker' ? ' on' : ''}`}
          onClick={() => (panel === 'sticker' ? closePanel() : (clearReact(), setPanel('sticker')))}
          aria-label="Stickers"
          title="Stickers"
          aria-expanded={panel === 'sticker'}
          disabled={disabled || !!editing}
        >
          <Icon name="sticker" />
        </button>
        <input
          ref={fileInput}
          className="attach-photos"
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = '';
          }}
        />
        <input
          ref={docInput}
          className="attach-docs"
          type="file"
          multiple
          hidden
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []), { asDocument: true });
            e.target.value = '';
          }}
        />
        {recording !== null && (
          <div className="recording" role="status" aria-live="polite">
            <span className="rec-dot" aria-hidden="true" />
            <span>Recording {Math.floor(recording / 60000)}:{String(Math.floor((recording / 1000) % 60)).padStart(2, '0')}</span>
            <button className="icon-btn" onClick={() => stopRecording(true)} aria-label="Cancel recording" title="Cancel (Esc)">
              <Icon name="trash" />
            </button>
          </div>
        )}
        <textarea
          ref={area}
          rows={1}
          hidden={recording !== null}
          value={text}
          placeholder={disabled ? `Waiting for ${NETWORK_LABEL[conversation.network]}…` : 'Message'}
          spellCheck
          onChange={(e) => onChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => {
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
              updateSuggest(text, e.currentTarget.selectionStart ?? text.length);
            }
          }}
          onClick={(e) => updateSuggest(text, e.currentTarget.selectionStart ?? text.length)}
          onPaste={onPaste}
          onBlur={() => {
            stopTyping();
            setTimeout(() => (setSuggest(null), setMentionSuggest(null)), 150);
          }}
          aria-label={`Message ${conversation.title}`}
          aria-autocomplete="list"
        />
        <div className="format-wrap" ref={formatRef}>
          <button
            className={`icon-btn${formatOpen ? ' on' : ''}`}
            onMouseDown={(e) => e.preventDefault()} // keep the selection in the message box
            onClick={() => setFormatOpen((o) => !o)}
            aria-label="Formatting"
            title="Formatting"
            aria-expanded={formatOpen}
            disabled={disabled}
          >
            <Icon name="format" />
          </button>
          {formatOpen && (
            <div className="menu format-menu" role="menu">
              {FORMATS.filter((f) => !f.signalOnly || conversation.network === 'signal').map((f) => (
                <button key={f.mark} role="menuitem" onMouseDown={(e) => e.preventDefault()} onClick={() => (applyFormat(f.mark), setFormatOpen(false))}>
                  <span className={`fmt-sample fmt-${f.label.toLowerCase()}`}>{f.label}</span>
                  <span className="fmt-hint">{f.keys ?? `${f.mark}text${f.mark}`}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="format-wrap attach-wrap" ref={attachRef}>
          <button
            className={`icon-btn${attachOpen ? ' on' : ''}`}
            onClick={() => setAttachOpen((o) => !o)}
            aria-label="Attach"
            title="Attach"
            aria-haspopup="menu"
            aria-expanded={attachOpen}
            disabled={disabled || !!editing}
          >
            <Icon name="attach" />
          </button>
          {attachOpen && (
            <div className="menu attach-menu" role="menu">
              <button role="menuitem" onClick={() => (setAttachOpen(false), fileInput.current?.click())}>
                <Icon name="image" size={20} /> Photos &amp; videos
              </button>
              <button role="menuitem" onClick={() => (setAttachOpen(false), docInput.current?.click())}>
                <Icon name="file" size={20} /> Document
              </button>
              <button role="menuitem" onClick={() => (setAttachOpen(false), setContactOpen(true))}>
                <Icon name="user" size={20} /> Contact
              </button>
              <button role="menuitem" onClick={() => (setAttachOpen(false), setPollOpen(true))}>
                <Icon name="poll" size={20} /> Poll
              </button>
            </div>
          )}
        </div>
        {recording !== null ? (
          <button className="send-btn" onClick={() => stopRecording()} aria-label="Stop recording" title="Stop: listen to it, then send">
            <Icon name="stop" />
          </button>
        ) : !editing && !text.trim() && !files.length ? (
          <button className="send-btn mic" onClick={() => void startRecording()} disabled={disabled} aria-label="Record a voice message" title="Record a voice message">
            <Icon name="mic" />
          </button>
        ) : (
        <button
          className="send-btn"
          onClick={() => void send()}
          disabled={disabled || sending || shrinking || unsendable || (!editing && !text.trim() && !files.length) || (!!editing && text.trim() === editOriginal.current.trim())}
          aria-label={editing ? (text.trim() ? 'Save edit' : 'Delete message') : 'Send'}
          title={editing ? (text.trim() ? 'Save edit' : 'Everything erased: delete the message') : undefined}
        >
          <Icon name={editing ? (text.trim() ? 'check' : 'trash') : 'send'} />
        </button>
        )}
      </div>
    </footer>
  );
}

// ---------------------------------------------------------------------------

/** Signal's API can only pin in groups; WhatsApp can pin anywhere, unless WAHA's engine can't (GOWS). */
export const canPinIn = (network: Network, group: boolean, waPin = true) => (network === 'whatsapp' ? waPin : group);
const pinBlocked = (network: Network) =>
  network === 'whatsapp' ? 'WhatsApp can’t pin messages from here with this WAHA engine (GOWS); pin on your phone' : 'Signal can only pin messages in groups from here';
const PIN_CHOICES: [string, number][] = [
  ['24 hours', 86400],
  ['7 days', 7 * 86400],
  ['30 days', 30 * 86400],
];

/**
 * The pinned messages, in a bar under the chat's header (like on the phones). Clicking it goes to the
 * pinned message shown and moves the bar on to the next one; with several, little stripes on the left
 * say which one it is.
 */
function PinnedBar({ conversation }: { conversation: Conversation }) {
  const id = conversation.id;
  const all = useStore((s) => s.pins[id]);
  const waPin = useWaFeature('pinMessages');
  const [now, setNow] = useState(Date.now());
  const [index, setIndex] = useState(0);
  useEffect(() => {
    setIndex(0);
    api
      .pins(id)
      .then((pins) => setState((s) => ({ pins: { ...s.pins, [id]: pins } })))
      .catch(() => {});
  }, [id]);
  const pins = (all ?? []).filter((p) => !p.expiresAt || p.expiresAt > now);
  // Pins run out while the chat is open: look again at the next end.
  const nextEnd = Math.min(...pins.map((p) => p.expiresAt ?? Infinity));
  useEffect(() => {
    if (!Number.isFinite(nextEnd)) return;
    const t = window.setTimeout(() => setNow(Date.now()), Math.min(Math.max(nextEnd - Date.now(), 0) + 500, 2 ** 31 - 1));
    return () => window.clearTimeout(t);
  }, [nextEnd]);
  if (!pins.length) return null;
  const i = index % pins.length;
  const p = pins[i];
  const canUnpin = canPinIn(conversation.network, conversation.kind === 'group', waPin);
  return (
    <div className="pinned-bar">
      <button
        className="pinned-main"
        onClick={() => {
          void jumpToMessage(id, p.sentAt).catch(() => {});
          setIndex(i + 1);
        }}
        title={pins.length > 1 ? 'Go to this message (and show the next pinned one)' : 'Go to this message'}
      >
        {pins.length > 1 && (
          <span className="pinned-stripes" aria-hidden>
            {pins.map((x, n) => (
              <span key={x.messageId} className={n === i ? 'on' : undefined} />
            ))}
          </span>
        )}
        <Icon name="pin" size={16} />
        <span className="pinned-text">
          <strong>{pins.length > 1 ? `Pinned message ${i + 1} of ${pins.length}` : 'Pinned message'}</strong>
          <span>
            {p.authorName}: <Emojified text={p.text} />
          </span>
        </span>
      </button>
      {canUnpin && (
        <button className="icon-btn sm" onClick={() => void api.unpin(p.messageId).catch((e) => alert(e instanceof Error ? e.message : String(e)))} aria-label="Unpin" title="Unpin">
          <Icon name="close" size={16} />
        </button>
      )}
    </div>
  );
}
