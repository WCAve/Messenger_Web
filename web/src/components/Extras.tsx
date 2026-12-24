/** Polls (showing, voting, creating), a caption with a GIF, and forwarding messages. */
import { type FormEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { getPrefs } from '../prefs';
import { setState, upsertMessages, useStore } from '../store';
import type { Message } from '../types';
import type { PickedGif } from './Picker';
import { Avatar, Icon } from './ui';
import { Emojified } from '../emoji/render';

export function Dialog({ title, onClose, children, label }: { title: string; onClose: () => void; children: ReactNode; label?: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-label={label ?? title}>
        <header className="dialog-head">
          <h2>{title}</h2>
          <button className="icon-btn sm" onClick={onClose} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

/** After picking a GIF: a look at it, with room for a caption. `onSend` throws when it didn't work (the caption stays). */
export function GifDialog({ gif, initial, onSend, onClose }: { gif: PickedGif; initial: string; onSend: (caption: string) => Promise<void>; onClose: () => void }) {
  const [caption, setCaption] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Not on a touch screen: the keyboard would cover the GIF before you've seen it
    if (window.matchMedia('(pointer: coarse)').matches) return;
    box.current?.focus();
    box.current?.setSelectionRange(initial.length, initial.length);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight + 2, 120) + 'px'; // + its border
  }, [caption]);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSend(caption);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      box.current?.focus();
    }
  }

  return (
    <Dialog title="Send GIF" onClose={() => !busy && onClose()}>
      <div className="dialog-body gif-dialog">
        <img
          className="gif-dialog-img"
          src={gif.url}
          alt={gif.title || 'GIF'}
          referrerPolicy="no-referrer"
          style={{ aspectRatio: String(gif.ratio), width: `min(100%, calc(min(320px, 45vh) * ${gif.ratio}))`, backgroundImage: `url("${gif.preview}")` }}
        />
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="gif-dialog-row">
          <textarea
            ref={box}
            rows={1}
            value={caption}
            readOnly={busy}
            spellCheck
            placeholder="Add a caption (optional)"
            aria-label="Caption"
            onChange={(e) => setCaption(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || !(getPrefs().enterToSend || e.ctrlKey || e.metaKey)) return;
              e.preventDefault();
              void submit();
            }}
          />
          <button className="send-btn" onClick={() => void submit()} disabled={busy} aria-label="Send GIF" title="Send GIF">
            {busy ? <span className="spinner" aria-hidden="true" /> : <Icon name="send" />}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

export function PollView({ m, canEnd = true }: { m: Message; canEnd?: boolean }) {
  const poll = m.poll!;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const max = Math.max(1, ...poll.options.map((o) => o.voters.length));

  async function vote(i: number) {
    if (poll.closed || busy) return;
    let next: number[];
    if (poll.multiple) next = poll.mine.includes(i) ? poll.mine.filter((x) => x !== i) : [...poll.mine, i];
    else next = [i];
    if (!next.length) return setError("Signal can't take back a vote; pick another option instead.");
    if (!poll.multiple && poll.mine.length === 1 && poll.mine[0] === i) return;
    setBusy(true);
    setError(null);
    try {
      upsertMessages(m.conversationId, [await api.vote(m.id, next)]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function end() {
    if (!confirm('End this poll? Nobody can vote after that.')) return;
    try {
      upsertMessages(m.conversationId, [await api.closePoll(m.id)]);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className={`poll${poll.closed ? ' closed' : ''}`}>
      <strong className="poll-q">
        <Emojified text={poll.question} />
      </strong>
      <small className="poll-kind">{poll.closed ? 'Poll ended' : poll.multiple ? 'Select one or more' : 'Select one'}</small>
      <ul>
        {poll.options.map((o, i) => {
          const mine = poll.mine.includes(i);
          return (
            <li key={i}>
              <button
                className={`poll-option${mine ? ' mine' : ''}`}
                onClick={() => void vote(i)}
                disabled={poll.closed || busy || m.status === 'pending'}
                aria-pressed={mine}
                title={o.voters.length ? o.voters.map((v) => v.name).join(', ') : 'No votes yet'}
              >
                <span className={`poll-check${poll.multiple ? ' square' : ''}`} aria-hidden>
                  {mine && <Icon name="check" size={14} />}
                </span>
                <span className="poll-text">
                  <Emojified text={o.text} />
                </span>
                <span className="poll-count">{o.voters.length}</span>
                <span className="poll-bar" style={{ width: `${(o.voters.length / max) * 100}%` }} />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="poll-foot">
        <span>
          {poll.totalVoters} {poll.totalVoters === 1 ? 'person voted' : 'people voted'}
        </span>
        {m.outgoing && !poll.closed && canEnd && (
          <button className="link-btn" onClick={() => void end()}>
            End poll
          </button>
        )}
      </div>
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}

export function PollDialog({ conversationId, onClose }: { conversationId: number; onClose: () => void }) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);

  function setOption(i: number, v: string) {
    const next = options.map((o, j) => (j === i ? v : o));
    // Always one empty field at the end, up to 10 options.
    if (next[next.length - 1].trim() && next.length < 10) next.push('');
    setOptions(next);
  }

  const filled = options.map((o) => o.trim()).filter(Boolean);
  const ok = question.trim() && filled.length >= 2 && new Set(filled).size === filled.length;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      const msg = await api.createPoll(conversationId, { question: question.trim(), options: filled, multiple });
      upsertMessages(conversationId, [msg]);
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <Dialog title="New poll" onClose={onClose}>
      <form className="dialog-body poll-form" onSubmit={submit}>
        <label className="field">
          <span>Question</span>
          <input ref={first} value={question} maxLength={200} onChange={(e) => setQuestion(e.target.value)} placeholder="Ask a question" />
        </label>
        <div className="field">
          <span>Options</span>
          {options.map((o, i) => (
            <div key={i} className="poll-form-option">
              <input value={o} maxLength={100} onChange={(e) => setOption(i, e.target.value)} placeholder={`Option ${i + 1}`} aria-label={`Option ${i + 1}`} />
              {options.length > 2 && o && (
                <button type="button" className="icon-btn sm" onClick={() => setOptions(options.filter((_, j) => j !== i))} aria-label={`Remove option ${i + 1}`}>
                  <Icon name="close" size={16} />
                </button>
              )}
            </div>
          ))}
        </div>
        <label className="setting-row">
          <span className="setting-text">
            <strong>Allow multiple answers</strong>
          </span>
          <input type="checkbox" role="switch" className="switch" checked={multiple} onChange={(e) => setMultiple(e.target.checked)} />
        </label>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" disabled={!ok || busy}>
            {busy ? 'Sending…' : 'Send poll'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------

export function ForwardDialog({ message, onClose }: { message: Message | Message[]; onClose: () => void }) {
  const messages = Array.isArray(message) ? message : [message]; // several: in chat order, one after another
  const conversations = useStore((s) => s.conversations);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return Object.values(conversations)
      .filter((c) => !term || c.title.toLowerCase().includes(term) || c.number?.includes(term))
      .sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0));
  }, [conversations, q]);

  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 5 ? p : [...p, id]));

  async function send() {
    setBusy(true);
    setError(null);
    try {
      for (const one of messages) {
        const r = await api.forward(one.id, picked);
        for (const m of r.messages) upsertMessages(m.conversationId, [m]);
      }
      if (picked.length === 1) setState({ activeId: picked[0] });
      onClose();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  const first = messages[0];
  const what =
    messages.length > 1
      ? `${messages.length} messages`
      : first.kind === 'sticker'
        ? 'Sticker'
        : first.body || (first.attachments.length ? `${first.attachments.length} attachment${first.attachments.length > 1 ? 's' : ''}` : '');

  return (
    <Dialog title={messages.length > 1 ? `Forward ${messages.length} messages` : 'Forward message'} onClose={onClose}>
      <div className="dialog-body">
        <p className="forward-what">{what}</p>
        <div className="search">
          <Icon name="search" size={18} />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search chats" aria-label="Search chats" />
        </div>
        <ul className="forward-list">
          {list.map((c) => (
            <li key={c.id}>
              <label className={`forward-row${picked.includes(c.id) ? ' on' : ''}`}>
                <input type="checkbox" checked={picked.includes(c.id)} onChange={() => toggle(c.id)} disabled={!picked.includes(c.id) && picked.length >= 5} />
                <Avatar name={c.title} seed={String(c.number ?? c.title)} group={c.kind === 'group'} size={36} src={c.avatar} />
                <span>{c.title}</span>
              </label>
            </li>
          ))}
        </ul>
        {error && <p className="form-error">{error}</p>}
        <div className="dialog-actions">
          <span className="muted">{picked.length ? `${picked.length} of 5 chosen` : 'Choose up to 5 chats'}</span>
          <button className="btn primary" onClick={() => void send()} disabled={!picked.length || busy}>
            <Icon name="forward" size={18} /> {busy ? 'Forwarding…' : 'Forward'}
          </button>
        </div>
      </div>
    </Dialog>
  );
}
