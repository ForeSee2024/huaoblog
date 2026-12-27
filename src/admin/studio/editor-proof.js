import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { renderMarkdownPreview } from '../../lib/markdown-preview.js';
import { estimateReadingStats } from '../../utils/reading-time.js';
import { originMeta } from '../../utils/post-origin.js';
import { escape as e, safeImage } from '../ui.js';

const identity = value => value;
const dateOf = value => value instanceof Date && Number.isFinite(value.valueOf())
  ? value.toISOString().slice(0, 10)
  : String(value || '').slice(0, 10);

// Shared with PostLayout at SSR time. Keep the public document independent of
// studio routes, media placeholders, a logged-in session and the browser DOM.
export function renderPublicationHeader(post, { resolveImage = identity, proof = false } = {}) {
  const { title, description, category, origin, coverImage, pubDate, updatedDate, extraMeta } = post.data;
  const meta = originMeta(origin);
  const published = dateOf(pubDate);
  const updated = dateOf(updatedDate);
  const { words, label } = estimateReadingStats(post.body || '');
  const cover = coverImage && safeImage(resolveImage(coverImage));
  const link = (url, text) => proof
    ? `<span>${e(text)}</span>`
    : `<a href="${e(url)}">${e(text)}</a>`;
  const line = [
    published && `<time datetime="${e(published)}">${e(published)}</time>`,
    updated && updated !== published && `<time datetime="${e(updated)}">更新于 ${e(updated)}</time>`,
    `<span>${e(label)}</span>`,
    words && `<span>${words.toLocaleString('zh-CN')} 字</span>`,
    extraMeta?.difficulty && `<span>${e(extraMeta.difficulty)}</span>`,
    extraMeta?.targetEvent && `<span>${e(extraMeta.targetEvent)}</span>`,
  ].filter(Boolean);
  return `<header class="post-intro">
    <div class="post-intro-content">
      <div class="post-byline">
        ${category ? link('/posts?cat=' + encodeURIComponent(category), category) : ''}
        ${link('/posts?origin=' + meta.key, meta.label)}
      </div>
      <h1 class="post-heading">${e(title || '未命名文章')}</h1>
      ${description ? `<p class="post-summary">${e(description)}</p>` : ''}
      <div class="post-meta">${line.join('')}</div>
    </div>
    ${cover ? `<img class="post-cover" ${proof ? `data-preview-path="${e(coverImage)}"` : 'fetchpriority="high"'} src="${e(cover)}" alt="" />` : ''}
  </header>`;
}

// Both renderers emit sanitized, serialized HAST. Wrap only complete pre/code
// pairs, leaving highlight spans, whitespace and KaTeX output untouched.
export function decoratePublicationCode(html) {
  return html.replace(/<pre>(<code\b([^>]*)>[\s\S]*?<\/code>)<\/pre>/g, (_, code, attrs) => {
    const language = attrs.match(/\blanguage-([\w+#.-]+)/i)?.[1] || 'text';
    return `<div class="code-block-wrapper">
      <div class="code-block-header"><span class="code-block-lang">${e(language)}</span>
        <button type="button" class="code-copy-btn" data-code-copy aria-live="polite">复制代码</button>
      </div>
      <pre tabindex="0" aria-label="${e(language)} 代码">${code}</pre>
    </div>`;
  });
}

// Use Markdown positions, never the rendered heading text. This also handles
// Setext headings, lists, block quotes, duplicate headings and fenced blocks.
const parser = unified().use(remarkParse).use(remarkGfm).use(remarkMath);
function sourceHeadings(markdown) {
  const rows = [];
  function visit(node) {
    if (node.type === 'heading' && node.depth <= 3) {
      rows.push({ depth: node.depth, line: node.position.start.line });
    }
    node.children?.forEach(visit);
  }
  visit(parser.parse(markdown));
  return rows;
}

// Relative paths in a draft resolve against the article, not /admin/.
// The preview renderer has already removed disallowed Markdown URL schemes.
function proofImage(path, slug, resolveImage) {
  const resolved = resolveImage(path);
  const safe = safeImage(resolved);
  if (safe || !resolved || resolved !== path || !slug) return safe;
  if (/^(?:[a-z][\w+.-]*:|\/\/|#)|[\\\u0000-\u001f]/i.test(path)) return '';
  const base = new URL('/posts/' + encodeURIComponent(slug), 'https://preview.invalid');
  const url = new URL(path, base);
  return url.origin === base.origin ? url.pathname + url.search + url.hash : '';
}

export function renderPublicationProof(post, { resolveImage = identity } = {}) {
  const markdown = post.body || '';
  const html = renderMarkdownPreview(markdown, path => proofImage(path, post.slug, resolveImage), true);
  const headings = /<h[123]>/.test(html) ? sourceHeadings(markdown) : [];
  let index = 0;
  const annotated = html.replace(/<h([123])>/g, (tag, depth) => {
    const i = index++;
    const target = headings[i];
    if (!target || target.depth !== Number(depth)) return tag;
    return `<h${depth} data-heading-index="${i}" data-source-line="${target.line}"><button type="button" class="section-anchor" data-proof-jump aria-label="返回 Markdown 第 ${target.line} 行" title="返回 Markdown 第 ${target.line} 行">↩</button>`;
  });
  return `<div class="article-preview publication" data-publication-proof>
    ${renderPublicationHeader(post, { resolveImage, proof: true })}
    <article class="article-prose post-body-surface">${decoratePublicationCode(annotated)}</article>
  </div>`;
}

export function alignProofToSource(root, sourceLine) {
  const proof = root.matches('[data-publication-proof]') ? root : root.querySelector('[data-publication-proof]');
  if (!proof || !Number.isInteger(sourceLine) || sourceLine < 1) return false;
  let target = proof;
  for (const heading of proof.querySelectorAll('[data-source-line]')) {
    if (Number(heading.dataset.sourceLine) > sourceLine) break;
    target = heading;
  }
  const scroller = proof.closest('#split-preview-scroll');
  if (scroller) {
    const delta = target.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    scroller.scrollTop = Math.max(0, scroller.scrollTop + delta - 16);
  } else {
    const toolbar = proof.closest('#article-form')?.querySelector('.editor-toolbar');
    const inset = toolbar ? (parseFloat(getComputedStyle(toolbar).top) || 0) + toolbar.offsetHeight : 0;
    window.scrollTo({ top: window.scrollY + target.getBoundingClientRect().top - inset - 16, behavior: 'instant' });
  }
  return true;
}

// Delegate to the stable form. Updating the proof or outline never remounts
// the listener, and hiding the inspector never disables its form controls.
export function mountEditorProofInteractions(root, { onJumpToSourceLine, onToggleInspector } = {}) {
  const form = root.matches('#article-form') ? root : root.querySelector('#article-form');
  if (!form) return () => {};
  const drawer = form.querySelector('#editor-inspector');
  const toggles = [...form.querySelectorAll('[data-inspector-toggle]')];
  const panels = new Map();
  for (const panel of drawer?.querySelectorAll('[data-inspector-panel]') || []) {
    const key = panel.dataset.inspectorPanel;
    panel.id ||= `editor-inspector-${key}`;
    panels.set(key, panel);
  }
  for (const toggle of toggles) {
    const panel = panels.get(toggle.dataset.inspectorToggle);
    if (panel) toggle.setAttribute('aria-controls', panel.id);
  }
  const controller = new AbortController();
  const { signal } = controller;
  const timers = new Map();
  let active = null;
  let opener = null;

  function markChapter(line) {
    if (active !== 'outline' || !line) return;
    const list = drawer?.querySelector('#editor-outline-panel');
    if (!list) return;
    const rows = [...list.querySelectorAll('[data-action="jump-outline"]')];
    const row = rows.filter(item => Number(item.dataset.line) <= line).at(-1);
    const previous = list.querySelector('[aria-current]');
    if (previous && previous !== row) previous.removeAttribute('aria-current');
    if (row && previous !== row) row.setAttribute('aria-current', 'location');
  }

  function markCursor() {
    if (active !== 'outline') return;
    const source = form.querySelector('#markdown-source');
    if (source) markChapter(source.value.slice(0, source.selectionStart).split('\n').length);
  }

  function showPanel(panel, focus = true) {
    if (!drawer) return;
    const next = panels.has(panel) ? panel : null;
    const changed = active !== next;
    active = next;
    drawer.hidden = !active;
    form.dataset.inspector = active || '';
    for (const [key, item] of panels) item.hidden = key !== active;
    for (const toggle of toggles) {
      const current = active !== null && toggle.dataset.inspectorToggle === active;
      toggle.setAttribute('aria-expanded', String(current));
      if (current) opener = toggle;
    }
    if (changed && active) drawer.scrollTop = 0;
    markCursor();
    if (focus) {
      const destination = active ? drawer.querySelector('[data-inspector-close]') : opener;
      destination?.focus({ preventScroll: true });
    }
    if (changed) onToggleInspector?.(active);
  }
  showPanel(null, false);

  document.addEventListener('selectionchange', () => {
    if (document.activeElement?.id === 'markdown-source') markCursor();
  }, { signal });

  form.addEventListener('invalid', event => {
    if (drawer?.contains(event.target)) {
      showPanel('properties', false);
      const details = event.target.closest('details');
      if (details) details.open = true;
    }
  }, { capture: true, signal });

  function overlay() {
    return active && drawer && getComputedStyle(drawer).position === 'fixed';
  }
  document.addEventListener('focusin', event => {
    if (overlay() && !drawer.contains(event.target) &&
        !event.target.closest('[data-inspector-toggle], dialog')) showPanel(null, false);
  }, { signal });

  form.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape' && active) {
      event.preventDefault();
      event.stopPropagation();
      showPanel(null);
      return;
    }
    // The Markdown textarea uses Tab for indentation. Leave it without a mouse.
    if (event.key === 'Escape' && event.target.id === 'markdown-source') {
      const current = form.querySelector('[data-action="editor-mode"][aria-selected="true"]');
      if (current) {
        event.preventDefault();
        event.stopPropagation();
        current.focus();
      }
      return;
    }
    const tab = event.target.closest('[data-action="editor-mode"]');
    if (!tab || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = [...form.querySelectorAll('[data-action="editor-mode"]')];
    const offset = event.key === 'ArrowRight' ? 1 : -1;
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (tabs.indexOf(tab) + offset + tabs.length) % tabs.length;
    event.preventDefault();
    tabs[index].focus();
    tabs[index].click();
  }, { signal });

  form.addEventListener('click', async event => {
    const trigger = event.target.closest('[data-inspector-toggle]');
    if (trigger) {
      const panel = trigger.dataset.inspectorToggle;
      showPanel(panel === active ? null : panel);
      return;
    }
    if (event.target.closest('[data-inspector-close]')) {
      showPanel(null);
      return;
    }
    const outline = event.target.closest('[data-action="jump-outline"]');
    if (outline) {
      markChapter(Number(outline.dataset.line));
      if (overlay()) showPanel(null, false);
      return; // console.js owns navigation in the active editor mode.
    }
    const proof = event.target.closest('[data-publication-proof]');
    if (!proof) return;
    // The studio uses location.hash for routing. A link inside a proof must
    // never navigate the editing tab away from its current draft.
    if (event.target.closest('a')) {
      event.preventDefault();
      return;
    }
    const heading = event.target.closest('[data-source-line]');
    if (heading && (event.target.closest('[data-proof-jump]') || window.getSelection()?.isCollapsed !== false)) {
      markChapter(Number(heading.dataset.sourceLine));
      await onJumpToSourceLine?.(Number(heading.dataset.sourceLine), Number(heading.dataset.headingIndex));
      return;
    }
    const copy = event.target.closest('[data-code-copy]');
    if (!copy) return;
    try {
      await navigator.clipboard.writeText(copy.closest('.code-block-wrapper').querySelector('code').textContent);
      copy.textContent = '已复制';
    } catch {
      copy.textContent = '复制失败';
    }
    if (signal.aborted || !copy.isConnected) return;
    clearTimeout(timers.get(copy));
    timers.set(copy, setTimeout(() => {
      copy.textContent = '复制代码';
      timers.delete(copy);
    }, 1800));
  }, { signal });

  return () => {
    controller.abort();
    timers.forEach(id => clearTimeout(id));
    timers.clear();
  };
}
