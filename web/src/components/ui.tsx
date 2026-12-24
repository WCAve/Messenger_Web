/**
 * Shared pieces: Icon (all icons as SVG paths, by name), Avatar (lazy: only loads pictures that are
 * on screen, a few at a time, so they never block the app), NetworkBadge, StatusMark (ticks), and
 * useMenu (one pop-up menu open at a time).
 */
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';

let closeOpenMenu: (() => void) | null = null;

/**
 * A pop-up menu's open state. Only one menu is open at a time; it closes on a click outside `ref`
 * (put it on the element holding the button and the menu) and on Escape.
 */
export function useMenu<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpenState] = useState(false);
  const ref = useRef<T>(null);
  const close = useRef(() => setOpenState(false)).current;
  useEffect(() => {
    if (!open) return;
    if (closeOpenMenu && closeOpenMenu !== close) closeOpenMenu();
    closeOpenMenu = close;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      if (closeOpenMenu === close) closeOpenMenu = null;
    };
  }, [open, close]);
  const setOpen = (v: boolean | ((o: boolean) => boolean)) => setOpenState(v);
  return [open, setOpen, ref] as const;
}
import { hueFor, initials } from '../util';

const PATHS: Record<string, ReactNode> = {
  send: <path d="M3.4 20.4 21 12 3.4 3.6 3.3 10.1 15 12 3.3 13.9z" />,
  attach: (
    <path d="M16.5 6.5v10.6a4.5 4.5 0 0 1-9 0V5.6a3 3 0 0 1 6 0v10.3a1.5 1.5 0 0 1-3 0V6.5H9v9.4a3 3 0 0 0 6 0V5.6a4.5 4.5 0 0 0-9 0v11.5a6 6 0 0 0 12 0V6.5z" />
  ),
  plus: <path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z" />,
  back: <path d="M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z" />,
  close: <path d="M18.3 5.7 16.9 4.3 12 9.2 7.1 4.3 5.7 5.7 10.6 12l-4.9 4.9 1.4 1.4 4.9-4.9 4.9 4.9 1.4-1.4-4.9-4.9z" />,
  search: (
    <path d="M15.5 14h-.8l-.3-.3A6.5 6.5 0 1 0 14 15.5l.3.3v.8l5 5 1.5-1.5-5-5zm-6 0A4.5 4.5 0 1 1 14 9.5 4.5 4.5 0 0 1 9.5 14z" />
  ),
  reply: <path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z" />,
  expand: <path d="M21 11V3h-8l3.29 3.29-10 10L3 13v8h8l-3.29-3.29 10-10z" />,
  collapse: <path d="M22 3.41 16.71 8.7 20 12h-8V4l3.29 3.29L20.59 2zM3.41 22l5.29-5.29L12 20v-8H4l3.29 3.29L2 20.59z" />,
  smile: (
    <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm3.5-9a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm-7 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm3.5 6.5c2.3 0 4.3-1.5 5.1-3.5H6.9c.8 2 2.8 3.5 5.1 3.5z" />
  ),
  more: <path d="M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" />,
  trash: <path d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z" />,
  copy: <path d="M16 1H4a2 2 0 0 0-2 2v14h2V3h12zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11z" />,
  retry: <path d="M17.7 6.3A8 8 0 1 0 19.7 14h-2.1a6 6 0 1 1-1.4-6.2L13 11h7V4z" />,
  calendar: <path d="M19 4h-1V2h-2v2H8V2H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 16H5V10h14zm0-12H5V6h14zM7 12h5v5H7z" />,
  sticker: <path d="M20 12.3V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h7.3zM13 20v-4.5a2.5 2.5 0 0 1 2.5-2.5H20M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zm7 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM8 13.5c1 1.2 2.4 1.8 4 1.8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />,
  image: <path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm0 16H5V5h14zm-5.1-6.6L11 16l-2-2.5L6 17h12z" />,
  play: <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm-2 14.5v-9l6 4.5z" />,
  file: <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm4 18H6V4h7v5h5z" />,
  download: <path d="M19 9h-4V3H9v6H5l7 7zM5 18v2h14v-2z" />,
  refresh: <path d="M17.7 6.3A8 8 0 1 0 19.7 14h-2.1a6 6 0 1 1-1.4-6.2L13 11h7V4z" />,
  logout: <path d="M10 17v-3H3v-4h7V7l5 5zm2-15h7a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2h-7v-2h7V4h-7z" />,
  group: (
    <path d="M16 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm-8 0a3 3 0 1 0 0-6 3 3 0 0 0 0 6zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0c-.3 0-.6 0-1 .1 1.2.8 2 2 2 3.4V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z" />
  ),
  info: <path d="M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z" />,
  gif: <path d="M11.5 9H13v6h-1.5zM9 9H6c-.6 0-1 .5-1 1v4c0 .5.4 1 1 1h3c.6 0 1-.5 1-1v-2H8.5v1.5h-2v-3H10V10c0-.5-.4-1-1-1zm10 1.5V9h-4.5v6H16v-2h2v-1.5h-2v-1z" />,
  link: <path d="M3.9 12a3.1 3.1 0 0 1 3.1-3.1h4V7H7a5 5 0 0 0 0 10h4v-1.9H7A3.1 3.1 0 0 1 3.9 12zM8 13h8v-2H8zm9-6h-4v1.9h4a3.1 3.1 0 0 1 0 6.2h-4V17h4a5 5 0 0 0 0-10z" />,
  camera: (
    <path d="M12 9a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zm8-3h-3.2L15 4H9L7.2 6H4a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm-8 12a5.5 5.5 0 1 1 0-11 5.5 5.5 0 0 1 0 11z" />
  ),
  check: <path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z" />,
  pencil: <path d="M3 17.3V21h3.7L17.8 9.9l-3.7-3.7zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7z" />,
  gear: (
    <path d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7 7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7 7 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7 7 0 0 0 1.7 1L11 21h4l.4-2.9a7 7 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)" />
  ),
  timer: (
    <path d="M15 1H9v2h6zm-4 13h2V8h-2zm8-6.97 1.42-1.42a11 11 0 0 0-1.41-1.41l-1.42 1.42A8.96 8.96 0 0 0 12 4a9 9 0 1 0 9 9c0-2.12-.74-4.07-1.97-5.61zM12 20a7 7 0 1 1 0-14 7 7 0 0 1 0 14z" />
  ),
  pin: <path d="M16 9V4h1a1 1 0 0 0 0-2H7a1 1 0 0 0 0 2h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z" />,
  archive: <path d="M20.54 5.23 19.15 3.55A1.45 1.45 0 0 0 18 3H6c-.47 0-.88.21-1.16.55L3.46 5.23C3.17 5.57 3 6.02 3 6.5V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.5c0-.48-.17-.93-.46-1.27zM12 17.5 6.5 12H10v-2h4v2h3.5zM5.12 5l.81-1h12l.94 1z" />,
  unarchive: <path d="M20.55 5.22 19.16 3.54A1.5 1.5 0 0 0 18 3H6c-.47 0-.88.21-1.15.55L3.46 5.22C3.17 5.57 3 6.01 3 6.5V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.5c0-.49-.17-.93-.45-1.28zM12 9.5l5.5 5.5H14v2h-4v-2H6.5zM5.12 5l.82-1h12l.93 1z" />,
  mute: <path d="M20 18.69 7.84 6.14 5.27 3.49 4 4.76l2.8 2.8v.01c-.52.99-.8 2.16-.8 3.42v5l-2 2v1h13.73l2 2L21 19.72zM12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-7.32V11c0-3.08-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68c-.15.03-.29.08-.42.12-.1.03-.2.07-.3.11h-.01c-.01 0-.01 0-.02.01-.23.09-.46.2-.68.31 0 0-.01 0-.01.01z" />,
  forward: <path d="M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z" />,
  poll: <path d="M19 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM9 17H7v-7h2zm4 0h-2V7h2zm4 0h-2v-4h2z" />,
  prev: <path d="M15.4 7.4 10.8 12l4.6 4.6L14 18l-6-6 6-6z" />,
  next: <path d="M8.6 16.6 13.2 12 8.6 7.4 10 6l6 6-6 6z" />,
  chevron: <path d="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z" />,
  crop: <path d="M7 17V1H5v4H1v2h4v10a2 2 0 0 0 2 2h10v4h2v-4h4v-2zm10-2h2V7a2 2 0 0 0-2-2H9v2h8z" />,
  turn: <path d="M15.6 5.6 11 1v3.1a8 8 0 0 0 0 15.8v-2a6 6 0 0 1 0-11.8V10zM19.9 11a8 8 0 0 0-1.6-3.9l-1.4 1.4c.5.7.9 1.6 1 2.5zM13 17.9v2a8 8 0 0 0 3.9-1.6l-1.4-1.4c-.8.5-1.6.9-2.5 1zm3.9-2.4 1.4 1.4a8 8 0 0 0 1.6-3.9h-2c-.1.9-.5 1.7-1 2.5z" />,
  undo: <path d="M12.5 8c-2.6 0-5 1-6.900 2.600L2 7v9h9l-3.600-3.600A8 8 0 0 1 20 16l2.400-.800A10.500 10.500 0 0 0 12.500 8z" />,
  marker: <path d="m15 3 6 6-8 8H9l-2 2H2l4-4v-4zM2 21h20v2H2z" />,
  arrow: <path d="M4 18.600 5.400 20 17 8.400V15h2V5H9v2h6.600z" />,
  box: <path d="M3 5h18v14H3zm2 2v10h14V7z" />,
  circle: <path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 2a7 7 0 1 1 0 14 7 7 0 0 1 0-14z" />,
  text: <path d="M5 4v3h5.500v13h3V7H19V4z" />,
  hide: <path d="M3 3h6v6H3zm12 0h6v6h-6zM9 9h6v6H9zm-6 6h6v6H3zm12 0h6v6h-6z" />,
  up: <path d="M7.4 15.4 12 10.8l4.6 4.6L18 14l-6-6-6 6z" />,
  down: <path d="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z" />,
  block: <path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 2a8 8 0 0 1 6.3 12.9L7.1 5.7A8 8 0 0 1 12 4zM4 12c0-1.8.6-3.5 1.7-4.9l11.2 11.2A8 8 0 0 1 4 12z" />,
  unread: <path d="M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM20 10.9V18a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h7.1a5 5 0 0 0 6.9 6.9z" />,
  read: <path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm-9.6 12.2L6 11.8l1.4-1.4 3 3 6.2-6.2L18 8.6z" />,
  bell: <path d="M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6V11c0-3.1-1.6-5.6-4.5-6.3V4a1.5 1.5 0 0 0-3 0v.7C7.6 5.4 6 7.9 6 11v5l-2 2v1h16v-1z" />,
  'reply-private': <path d="M10 9V5l-7 7 7 7v-4.1c2.6 0 4.6.5 6.2 1.6M17 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zm0 1.5c-2 0-4.5 1-4.5 2.6V13h9v-.9c0-1.6-2.5-2.6-4.5-2.6z" />,
  mic: <path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1a7 7 0 0 0 6-6.9z" />,
  stop: <path d="M7 7h10v10H7z" />,
  format: <path d="M5 17v2h14v-2zm4.5-4.2h5l.9 2.2h2.1L12.75 4h-1.5L6.5 15h2.1zM12 5.98 13.87 11h-3.74z" />,
  user: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-3.3 0-8 1.7-8 4.5V21h16v-2.5c0-2.8-4.7-4.5-8-4.5z" />,
  chat: <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2zm3 6v2h10v-2zm0-3v2h10V7zm0 6v2h6v-2z" transform="translate(-1 0)" />,
  palette: (
    <path d="M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 22 9.8C22 5.9 17.5 3 12 3zM6.5 12a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3-4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm5 0a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3zm3 4a1.5 1.5 0 1 1 0-3 1.5 1.5 0 0 1 0 3z" />
  ),
  lock: <path d="M17 9V7a5 5 0 0 0-10 0v2H5v12h14V9zm-8-2a3 3 0 0 1 6 0v2H9zm3 10a2 2 0 1 1 0-4 2 2 0 0 1 0 4z" />,
  phone: (
    <path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z" />
  ),
  history: (
    <path d="M13 3a9 9 0 0 0-9 9H1l3.9 3.9L8.8 12H6a7 7 0 1 1 2.1 5l-1.4 1.4A9 9 0 1 0 13 3zm-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8z" />
  ),
};

export function Icon({ name, size = 22, title }: { name: keyof typeof PATHS | string; size?: number; title?: string }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden={title ? undefined : true} role={title ? 'img' : undefined} fill="currentColor">
      {title && <title>{title}</title>}
      {PATHS[name]}
    </svg>
  );
}

/** Whether a picture really loads (a profile picture can be a known address with nothing behind it). */
export function useImageLoads(src: string | null | undefined): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    setOk(false);
    if (!src) return;
    let live = true;
    const img = new Image();
    img.onload = () => live && setOk(true);
    img.src = src;
    return () => {
      live = false;
    };
  }, [src]);
  return ok;
}

const failedAvatars = new Set<string>(); // URLs that 404'd this session: don't retry on every render

// Pictures load only once their avatar is (nearly) on screen, a few at a time: a chat list asking for
// dozens at once looks like a crawler to firewalls such as CrowdSec. Ones shown before go straight in.
const shownAvatars = new Set<string>();
const AVATAR_SLOTS = 4;
let avatarBusy = 0;
const avatarQueue: (() => void)[] = [];
function takeAvatarSlot(): Promise<void> {
  if (avatarBusy < AVATAR_SLOTS) {
    avatarBusy++;
    return Promise.resolve();
  }
  return new Promise((r) => avatarQueue.push(() => (avatarBusy++, r())));
}
function releaseAvatarSlot() {
  avatarBusy = Math.max(0, avatarBusy - 1);
  avatarQueue.shift()?.();
}
let avatarObserver: IntersectionObserver | null = null;
const avatarWatchers = new Map<Element, () => void>();
function watchAvatar(el: Element, onVisible: () => void) {
  if (typeof IntersectionObserver === 'undefined') return onVisible();
  avatarObserver ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const cb = avatarWatchers.get(e.target);
        avatarWatchers.delete(e.target);
        avatarObserver!.unobserve(e.target);
        cb?.();
      }
    },
    { rootMargin: '150px' },
  );
  avatarWatchers.set(el, onVisible);
  avatarObserver.observe(el);
}
function unwatchAvatar(el: Element) {
  avatarWatchers.delete(el);
  avatarObserver?.unobserve(el);
}

/** Small mark on an avatar saying which network the chat is on. */
export function NetworkBadge({ network }: { network: 'signal' | 'whatsapp' }) {
  return (
    <span className={`net-badge net-${network}`} title={network === 'whatsapp' ? 'WhatsApp' : 'Signal'} aria-label={network === 'whatsapp' ? 'WhatsApp' : 'Signal'}>
      {network === 'whatsapp' ? 'W' : 'S'}
    </span>
  );
}

export function Avatar({
  name,
  seed,
  group,
  size = 44,
  src,
  network,
}: {
  name: string;
  seed: string;
  group?: boolean;
  size?: number;
  src?: string | null;
  network?: 'signal' | 'whatsapp';
}) {
  const hue = hueFor(seed);
  const [failed, setFailed] = useState(() => !src || failedAvatars.has(src));
  const [ready, setReady] = useState(() => !!src && shownAvatars.has(src));
  const box = useRef<HTMLSpanElement>(null);
  const slot = useRef(false);
  const release = () => {
    if (slot.current) {
      slot.current = false;
      releaseAvatarSlot();
    }
  };
  useEffect(() => {
    setFailed(!src || failedAvatars.has(src));
    const known = !!src && shownAvatars.has(src);
    setReady(known);
    if (!src || known || failedAvatars.has(src) || !box.current) return;
    const el = box.current;
    let cancelled = false;
    watchAvatar(el, () => {
      void takeAvatarSlot().then(() => {
        if (cancelled) return releaseAvatarSlot();
        slot.current = true;
        setReady(true);
      });
    });
    return () => {
      cancelled = true;
      unwatchAvatar(el);
      release();
    };
  }, [src]);
  return (
    <span ref={box} className="avatar" style={{ width: size, height: size, ['--hue' as string]: hue, fontSize: size * 0.38 }} aria-hidden>
      {!failed && src && ready ? (
        <img
          src={src}
          alt=""
          onLoad={() => {
            shownAvatars.add(src);
            release();
          }}
          onError={() => {
            failedAvatars.add(src);
            release();
            setFailed(true);
          }}
        />
      ) : group ? (
        <Icon name="group" size={size * 0.5} />
      ) : (
        initials(name)
      )}
      {network && <NetworkBadge network={network} />}
    </span>
  );
}

/**
 * Delivery state of an outgoing message, drawn like Signal: one outlined circle = sent, two outlined
 * circles = delivered, two filled circles = read. Filled vs outlined stays readable at a glance.
 */
export function StatusMark({ status }: { status: string | null }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  if (status === 'pending')
    return (
      <svg className="status pending" width="16" height="16" viewBox="0 0 16 16" aria-label="Sending">
        <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2.2 1.6" />
      </svg>
    );
  if (status === 'failed')
    return (
      <svg className="status failed" width="16" height="16" viewBox="0 0 16 16" aria-label="Not sent">
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path d="M8 4v5M8 11.2v.6" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  const check = (cx: number) => `M${cx - 2.5} 8.1l1.7 1.7 3.3-3.5`;
  const line = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  if (status !== 'delivered' && status !== 'read') {
    return (
      <svg className="status sent" width="16" height="16" viewBox="0 0 16 16" aria-label="Sent">
        <circle cx="8" cy="8" r="5.6" {...line} />
        <path d={check(8)} {...line} />
      </svg>
    );
  }
  const read = status === 'read';
  const cut = { fill: 'none', stroke: 'black', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <svg className={`status ${status}`} width="21" height="16" viewBox="0 0 21 16" aria-label={read ? 'Read' : 'Delivered'}>
      <defs>
        {/* the back circle disappears where the front one overlaps it */}
        <mask id={`b${uid}`} maskUnits="userSpaceOnUse" x="0" y="0" width="21" height="16">
          <rect width="21" height="16" fill="white" />
          <circle cx="13.5" cy="8" r="7.2" fill="black" />
          {read && <path d={check(7.5)} {...cut} />}
        </mask>
        {read && (
          <mask id={`f${uid}`} maskUnits="userSpaceOnUse" x="0" y="0" width="21" height="16">
            <rect width="21" height="16" fill="white" />
            <path d={check(13.5)} {...cut} />
          </mask>
        )}
      </defs>
      <g mask={`url(#b${uid})`}>
        {read ? (
          <circle cx="7.5" cy="8" r="6.1" fill="currentColor" />
        ) : (
          <>
            <circle cx="7.5" cy="8" r="5.6" {...line} />
            <path d={check(7.5)} {...line} />
          </>
        )}
      </g>
      {read ? (
        <circle cx="13.5" cy="8" r="6.1" fill="currentColor" mask={`url(#f${uid})`} />
      ) : (
        <>
          <circle cx="13.5" cy="8" r="5.6" {...line} />
          <path d={check(13.5)} {...line} />
        </>
      )}
    </svg>
  );
}
