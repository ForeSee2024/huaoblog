const COLLECT_URL = '/api/v1/analytics/collect';
const VISITOR_ID_KEY = 'huaovo-vid';
export const ANALYTICS_IGNORE_KEY = 'huaovo-analytics-ignore';
export const ANALYTICS_IGNORE_COOKIE = 'huaovo_no_track';
const VALID_VISITOR_ID = /^[a-zA-Z0-9_-]{12,64}$/;

function readCookieFlag(cookieString, name) {
  return String(cookieString || '')
    .split(';')
    .map(part => part.trim())
    .some(part => part === `${name}=1`);
}

function writeIgnoreCookie(enabled, hostname = '', protocol = '') {
  if (typeof document === 'undefined') return;
  const maxAge = enabled ? 365 * 86400 : 0;
  const secure = protocol === 'https:' ? '; Secure' : '';
  const rootDomain = /(?:^|\.)huaoblog\.cn$/i.test(hostname) ? '; Domain=huaoblog.cn' : '';
  document.cookie = `${ANALYTICS_IGNORE_COOKIE}=${enabled ? '1' : ''}; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}${rootDomain}`;
}

export function isAnalyticsIgnored(storage = globalThis.localStorage, cookieString = globalThis.document?.cookie || '') {
  try {
    if (storage?.getItem?.(ANALYTICS_IGNORE_KEY) === '1') return true;
  } catch {}
  return readCookieFlag(cookieString, ANALYTICS_IGNORE_COOKIE);
}

export function setAnalyticsIgnored(enabled, storage = globalThis.localStorage, loc = globalThis.location) {
  const flag = Boolean(enabled);
  try {
    if (flag) storage?.setItem?.(ANALYTICS_IGNORE_KEY, '1');
    else storage?.removeItem?.(ANALYTICS_IGNORE_KEY);
  } catch {}
  writeIgnoreCookie(flag, loc?.hostname || '', loc?.protocol || '');
  return flag;
}

export function syncIgnoreFlagFromUrl(loc = globalThis.location, hist = globalThis.history, storage = globalThis.localStorage) {
  if (!loc?.search) return null;
  try {
    const url = new URL(loc.href);
    const param = url.searchParams.get('notrack');
    if (param !== '1' && param !== '0') return null;
    const enabled = param === '1';
    setAnalyticsIgnored(enabled, storage, loc);
    url.searchParams.delete('notrack');
    hist?.replaceState?.(null, '', url.pathname + url.search + url.hash);
    return enabled;
  } catch {
    return null;
  }
}

export function getVisitorIdState(storage, randomId = () => globalThis.crypto?.randomUUID?.()) {
  try {
    const existing = storage?.getItem?.(VISITOR_ID_KEY);
    if (existing && VALID_VISITOR_ID.test(existing)) return { id: existing, isNew: false };
    const generated = String(randomId() || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    const id = VALID_VISITOR_ID.test(generated)
      ? generated
      : `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
    storage?.setItem?.(VISITOR_ID_KEY, id);
    return { id, isNew: true };
  } catch {
    const generated = String(randomId() || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    return { id: VALID_VISITOR_ID.test(generated) ? generated : '', isNew: true };
  }
}

export function getOrCreateVisitorId(storage, randomId = () => globalThis.crypto?.randomUUID?.()) {
  return getVisitorIdState(storage, randomId).id;
}

export function buildEnvSignature(win = globalThis.window, nav = globalThis.navigator) {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const lang = String(nav?.language || '').slice(0, 24);
    const sw = Math.round(Number(win?.screen?.width) || 0);
    const sh = Math.round(Number(win?.screen?.height) || 0);
    const dpr = Math.round((Number(win?.devicePixelRatio) || 1) * 10) / 10;
    const parts = [tz, lang, sw && sh ? `${sw}x${sh}` : '', dpr ? String(dpr) : ''].filter(Boolean);
    return parts.join('|').slice(0, 120);
  } catch {
    return '';
  }
}

export function extractReferrer(rawReferrer, currentOrigin = '') {
  if (!rawReferrer) return '';
  try {
    const parsed = new URL(String(rawReferrer));
    if (!['http:', 'https:'].includes(parsed.protocol)) return '';
    if (currentOrigin && parsed.origin === currentOrigin) return 'internal';
    return parsed.hostname.replace(/^www\./i, '').toLowerCase().slice(0, 120);
  } catch {
    return '';
  }
}

export function createEngagementTracker({
  targetType,
  targetKey,
  visitorId = '',
  isNewVisitor = false,
  envSig = '',
  referrer = '',
  now = () => Date.now(),
  isVisible = () => true,
  hasReachedEnd = () => false,
  send,
  idleLimitMs = 60_000,
  minReadForCompletionMs = 5_000,
}) {
  let activeSince = null;
  let accumulatedMs = 0;
  let lastInteractionAt = now();
  let reportedSeconds = 0;
  let reportedCompleted = false;
  let viewSent = false;

  function flushClock(timestamp = now()) {
    if (activeSince === null) return;
    const effectiveEnd = Math.min(timestamp, lastInteractionAt + idleLimitMs);
    if (effectiveEnd > activeSince) accumulatedMs += effectiveEnd - activeSince;
    activeSince = timestamp - lastInteractionAt < idleLimitMs && isVisible() ? timestamp : null;
  }

  function flushReport({ preferBeacon = false, timestamp = now() } = {}) {
    if (targetType !== 'post') return false;
    flushClock(timestamp);
    const totalSeconds = Math.floor(accumulatedMs / 1000);
    const delta = Math.max(0, totalSeconds - reportedSeconds);
    const completed = !reportedCompleted && hasReachedEnd() && accumulatedMs >= minReadForCompletionMs;
    if (delta < 2 && !completed) return false;
    reportedSeconds += delta;
    if (completed) reportedCompleted = true;
    send({
      type: 'engage',
      targetType: 'post',
      targetKey,
      ...(visitorId ? { visitorId } : {}),
      ...(envSig ? { envSig } : {}),
      durationDelta: delta,
      completed,
    }, { preferBeacon });
    return true;
  }

  return {
    start() {
      if (!viewSent) {
        viewSent = true;
        send({
          type: 'view',
          targetType,
          targetKey,
          ...(visitorId ? { visitorId } : {}),
          ...(isNewVisitor ? { isNewVisitor: true } : {}),
          ...(envSig ? { envSig } : {}),
          ...(referrer ? { referrer } : {}),
        }, { preferBeacon: false });
      }
      if (targetType === 'post' && isVisible()) {
        const timestamp = now();
        lastInteractionAt = timestamp;
        activeSince = timestamp;
      }
    },
    onInteraction(timestamp = now()) {
      if (targetType !== 'post') return;
      flushClock(timestamp);
      lastInteractionAt = timestamp;
      if (isVisible()) activeSince = timestamp;
      if (!reportedCompleted && hasReachedEnd() && accumulatedMs >= minReadForCompletionMs) {
        flushReport({ preferBeacon: false, timestamp });
      }
    },
    onVisibilityChange(timestamp = now()) {
      if (targetType !== 'post') return;
      flushClock(timestamp);
      if (isVisible()) {
        lastInteractionAt = timestamp;
        activeSince = timestamp;
      } else {
        activeSince = null;
        flushReport({ preferBeacon: true, timestamp });
      }
    },
    tick(timestamp = now()) {
      if (targetType !== 'post') return;
      flushClock(timestamp);
      const totalSeconds = Math.floor(accumulatedMs / 1000);
      if ((!reportedCompleted && hasReachedEnd() && accumulatedMs >= minReadForCompletionMs) || totalSeconds - reportedSeconds >= 15) {
        flushReport({ preferBeacon: false, timestamp });
      }
    },
    onUnload(timestamp = now()) {
      if (targetType !== 'post') return;
      flushClock(timestamp);
      activeSince = null;
      flushReport({ preferBeacon: true, timestamp });
    },
    snapshot() {
      return { accumulatedMs, reportedSeconds, reportedCompleted, active: activeSince !== null };
    },
  };
}

export function startReadingTracker() {
  if (typeof window === 'undefined' || typeof document === 'undefined' || navigator.webdriver) return;
  syncIgnoreFlagFromUrl(window.location, window.history, window.localStorage);
  if (isAnalyticsIgnored(window.localStorage, document.cookie)) return;
  const { analyticsType, analyticsKey } = document.body?.dataset || {};
  if (!analyticsType || !analyticsKey) return;

  function send(payload, { preferBeacon } = {}) {
    const body = JSON.stringify(payload);
    if (preferBeacon && typeof navigator.sendBeacon === 'function') {
      try {
        if (navigator.sendBeacon(COLLECT_URL, new Blob([body], { type: 'application/json' }))) return;
      } catch {
        // Fallback to keepalive fetch when Beacon fails.
      }
    }
    fetch(COLLECT_URL, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body,
    }).catch(() => {});
  }

  const { id: visitorId, isNew: isNewVisitor } = getVisitorIdState(window.localStorage);
  const envSig = buildEnvSignature(window, navigator);
  const referrer = extractReferrer(document.referrer, window.location.origin);

  const tracker = createEngagementTracker({
    targetType: analyticsType,
    targetKey: analyticsKey,
    visitorId,
    isNewVisitor,
    envSig,
    referrer,
    isVisible: () => document.visibilityState === 'visible',
    hasReachedEnd: () => {
      const article = document.querySelector('article.article-prose');
      if (!article) return false;
      const rect = article.getBoundingClientRect();
      return rect.height > 0 && rect.bottom <= window.innerHeight + 80;
    },
    send,
  });

  tracker.start();
  if (analyticsType !== 'post') return;

  let lastTouch = 0;
  const interact = () => {
    const current = Date.now();
    if (current - lastTouch < 500) return;
    lastTouch = current;
    tracker.onInteraction(current);
  };
  const onVisibility = () => tracker.onVisibilityChange(Date.now());
  const timer = window.setInterval(() => tracker.tick(Date.now()), 10_000);
  const onPageHide = () => {
    window.clearInterval(timer);
    tracker.onUnload(Date.now());
  };

  for (const eventName of ['scroll', 'pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(eventName, interact, { passive: true });
  }
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide, { once: true });
}
