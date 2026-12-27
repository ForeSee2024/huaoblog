import { analyticsDaySummary } from '../analytics-view.js';

// selectedDay is a pin, not the last hovered value. Empty means follow today.
// The host owns the report and route state. Never re-render it on pointer move.
export function mountAnalyticsInteractions(root, { report, selectedDay = '', onSelectDay } = {}) {
  const trend = root.matches('[data-analytics-trend]') ? root : root.querySelector('[data-analytics-trend]');
  const plot = trend?.querySelector('[data-analytics-plot]');
  const detail = trend?.querySelector('#analytics-day-detail');
  const days = report?.daily || [];
  if (!plot || !detail || !days.length) return () => {};

  const buttons = [...plot.querySelectorAll('[data-day]')];
  if (buttons.length !== days.length || buttons.some((b, i) => b.dataset.day !== days[i].day)) return () => {};
  const steps = trend.querySelectorAll('[data-analytics-step]');
  const label = trend.querySelector('[data-analytics-pin]');
  const controller = new AbortController();
  const { signal } = controller;
  const last = days.length - 1;
  let pinned = days.findIndex(item => item.day === selectedDay);
  let current = -1;
  const home = () => pinned < 0 ? last : pinned;

  function show(index, preview = false) {
    if (current === index && detail.getAttribute('aria-live') === (preview ? 'off' : 'polite')) return;
    current = index;
    plot.style.setProperty('--cursor', `${(index + .5) * 100 / days.length}%`);
    detail.setAttribute('aria-live', preview ? 'off' : 'polite');
    detail.innerHTML = analyticsDaySummary(days[index]);
  }

  function updatePin() {
    for (const [i, button] of buttons.entries()) {
      button.setAttribute('aria-pressed', String(i === pinned));
      button.tabIndex = i === home() ? 0 : -1;
    }
    for (const step of steps) {
      const next = home() + Number(step.dataset.analyticsStep);
      step.disabled = next < 0 || next > last;
    }
    if (label) label.textContent = pinned < 0 ? '点击固定日期' : '已固定 · 再次点击解除';
    show(home());
  }

  function commit(index, moveFocus = false) {
    const changed = pinned !== index;
    pinned = index;
    updatePin();
    if (moveFocus) buttons[home()].focus({ preventScroll: true });
    if (changed) onSelectDay?.(days[pinned]?.day || '');
  }

  updatePin();
  plot.addEventListener('pointerover', event => {
    if (pinned >= 0 || event.pointerType === 'touch') return;
    const index = buttons.indexOf(event.target.closest('[data-day]'));
    if (index >= 0) show(index, true);
  }, { signal });
  for (const type of ['pointerleave', 'pointercancel']) {
    plot.addEventListener(type, () => show(home()), { signal });
  }
  // Native buttons provide tap, Enter and Space without a synthetic double commit.
  trend.addEventListener('click', event => {
    const step = event.target.closest('[data-analytics-step]');
    if (step) {
      const next = home() + Number(step.dataset.analyticsStep);
      if (next >= 0 && next <= last) commit(next);
      return;
    }
    const index = buttons.indexOf(event.target.closest('[data-day]'));
    if (index >= 0) commit(index === pinned ? -1 : index, event.detail === 0);
  }, { signal });
  trend.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Escape') {
      if (pinned < 0) return;
      event.preventDefault();
      event.stopPropagation();
      commit(-1, true);
      return;
    }
    const index = buttons.indexOf(event.target);
    if (index < 0) return;
    const next = { ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last };
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    commit(next[event.key], true);
  }, { signal });

  return () => controller.abort();
}
