import { createRepository } from "./repository.js";
import { validatePost } from "./content-model.js";
import { validateSettings } from "./settings-model.js";
import { escape as e, icon, button, field, notice, safeImage, status, originBadge } from "./ui.js";
import { getPostOrigin, normalizePostOrigin } from "../utils/post-origin.js";
import {
  overview,
  postsView,
  postTable,
  taxonomyView,
  mediaView,
  mediaCards,
  connectionView,
} from "./views.js";
import { settingsView, settingsPreview } from "./settings-view.js";
import { editorView, renderOutlineItems } from "./editor-view.js";
import { filterPosts, parseTags, collectAllKnownTags } from "./view-model.js";
import { postKey } from './bulk-model.js';
import { publishWhenReady, isDeletionPublication } from './publication.js';
import { SYSTEM_CATALOG, TOOL_CATALOG, MAX_PROFILE_TOOLS } from '../data/profile-catalog.js';
import { profileMatches, toggleProfileItem, moveProfileItem } from './profile-selection.js';
import { profileSelectedItems } from './profile-view.js';
import { loadEditorPost } from './editor-state.js';
import { recoveryView, historyView, directDeletionResult } from './recovery-view.js';
import { analyticsView, analyticsPostRows, formatPercent, getRangeCompletionRate } from './analytics-view.js';
import { mountAnalyticsInteractions } from './studio/analytics-interactions.js';
import { renderPublicationProof, alignProofToSource, mountEditorProofInteractions } from './studio/editor-proof.js';
import { readRecentWork, saveRecentWork } from './studio/recent-work.js';
import { estimateReadingStats, extractMarkdownHeadings, suggestSlugFromTitle } from '../utils/reading-time.js';
import { buildLoginPromptCopy, buildRecoveryKey, hasDraftContent, scanLocalDrafts } from './session-recovery.js';
import { buildCommandItems, filterCommandItems, renderCommandList } from './command-palette.js';
import { isAnalyticsIgnored, setAnalyticsIgnored } from '../lib/reading-tracker.js';

const config = JSON.parse(document.body.dataset.connection);
const direct = config.backend === 'api';
const legacyGit = !direct && !config.local;
const initialSettings = JSON.parse(document.body.dataset.settings);
const categories = JSON.parse(document.body.dataset.categories);
const repository = createRepository(config, { onProgress: reportOperation });
const main = document.getElementById("console-main");
const dialog = document.getElementById("console-dialog");
const commandDialog = document.getElementById("command-dialog");
const commandInput = document.getElementById("command-search-input");
const commandResults = document.getElementById("command-results");
let commandVisibleItems = [], commandActiveIndex = 0;
let data = {
  posts: [],
  media: [],
  settings: initialSettings,
  releases: [],
  connection: {},
};
let currentRoute = "",
  loadError = "",
  dirty = false,
  activePost = null,
  editingSettings = null,
  editor = null,
  editorMode = "rich",
  editorGeneration = 0,
  zenMode = false,
  splitPreviewTimer = 0,
  recovery = null,
  toastTimer,
  recoveryTimer,
  sourceEchoTimer;
let filters = { search: "", state: "all", category: "", tag: "", origin: "", sort: "newest" },
  mediaSearch = "",
  saving = false;

function getPreferredEditorMode() {
  try {
    const saved = localStorage.getItem("huaovo-editor-mode");
    if (saved && ["rich", "split", "markdown"].includes(saved)) return saved;
  } catch {}
  return "rich";
}
function setZenMode(enabled) {
  zenMode = Boolean(enabled);
  document.body.classList.toggle("editor-zen", zenMode);
  const btn = document.getElementById("btn-zen-toggle");
  if (btn) {
    btn.innerHTML = `${icon(zenMode ? "minimize" : "maximize")}<span>${zenMode ? "退出专注" : "专注模式"}</span>`;
  }
}
const selectedPosts = new Set(), selectedMedia = new Set();
const writeActions = new Set(['new-post', 'save-post', 'publish-post', 'save-settings', 'delete-post', 'delete-media', 'upload-media', 'delete-posts-batch', 'delete-media-batch', 'restore-trash', 'restore-version']);
let trashData = { posts: [], media: [] }, historyContext = null, backupValidation = null, viewRevision = 0;
let loginPromptDismissed = false, loginPromptPromise = null, pendingManualRecovery = false;
const backupEvents = [];
const analyticsState = {
  days: 30,
  sort: 'totalViews',
  search: '',
  origin: '',
  selectedDay: '',
  data: null,
  loading: false,
  error: '',
  requestId: 0,
};
let destroyAnalytics = () => {};
let destroyEditorProof = () => {};
let pendingProofLine = null;
let overviewPulse = null;
let overviewPulseRequestId = 0;
let focusedPostIndex = -1;

const analyticsViewState = () => ({ ...analyticsState, analyticsIgnored: isAnalyticsIgnored() });

function paintAnalytics(report) {
  destroyAnalytics();
  main.innerHTML = analyticsView(report, analyticsViewState());
  destroyAnalytics = report
    ? mountAnalyticsInteractions(main, {
        report,
        selectedDay: analyticsState.selectedDay,
        onSelectDay(day) {
          analyticsState.selectedDay = day;
        },
      })
    : () => {};
}

async function loadAnalytics(forceRefresh = false, revision = viewRevision) {
  if (!direct || !data.connection.authenticated) return;
  const matching = analyticsState.data && Number(analyticsState.data.rangeDays) === Number(analyticsState.days)
    ? analyticsState.data
    : null;
  if (!forceRefresh && matching) {
    paintAnalytics(matching);
    return;
  }
  const reqId = ++analyticsState.requestId;
  analyticsState.loading = true;
  analyticsState.error = '';
  paintAnalytics(matching);
  try {
    const report = await repository.getAnalytics(analyticsState.days);
    if (revision !== viewRevision || reqId !== analyticsState.requestId) return;
    analyticsState.data = report;
    analyticsState.error = '';
    const days = report?.daily || [];
    if (analyticsState.selectedDay && !days.some((item) => item.day === analyticsState.selectedDay)) {
      analyticsState.selectedDay = '';
    }
  } catch (error) {
    if (revision !== viewRevision || reqId !== analyticsState.requestId) return;
    analyticsState.error = error?.message || '读取访问统计失败';
  } finally {
    if (revision === viewRevision && reqId === analyticsState.requestId) {
      analyticsState.loading = false;
      const valid = analyticsState.data && Number(analyticsState.data.rangeDays) === Number(analyticsState.days)
        ? analyticsState.data
        : null;
      paintAnalytics(valid);
    }
  }
}

async function loadOverviewPulse(revision) {
  if (!direct || !data.connection.authenticated) return;
  const reqId = ++overviewPulseRequestId;
  try {
    const report = await repository.getAnalytics(7);
    if (revision !== viewRevision || reqId !== overviewPulseRequestId || currentRoute !== 'overview') return;
    const summary = report?.summary || {};
    const rate = getRangeCompletionRate(report);
    overviewPulse = {
      todayViews: Number(summary.todayViews || 0),
      todayVisitors: Number(summary.todayVisitors || 0),
      rangeViews: Number(summary.rangeViews || 0),
      completionLabel: rate == null ? '—' : formatPercent(rate),
    };
    const viewsEl = document.getElementById('pulse-today-views');
    const subEl = document.getElementById('pulse-today-sub');
    const rateEl = document.getElementById('pulse-completion-rate');
    const rateSubEl = document.getElementById('pulse-completion-sub');
    if (viewsEl) viewsEl.textContent = String(overviewPulse.todayViews);
    if (subEl) subEl.textContent = `今日访客 ${overviewPulse.todayVisitors} 人`;
    if (rateEl) rateEl.textContent = overviewPulse.completionLabel;
    if (rateSubEl) rateSubEl.textContent = `近 7 天共 ${overviewPulse.rangeViews} 次浏览`;
  } catch {
    // 静默降级，保留馆藏数据与短横线占位
  }
}
const copy = (value) => structuredClone(value);
const publicPath = (media) =>
  media.publicUrl || (media.path || "").replace(/^public/, "") || media.url;
const resolveImage = (value) =>
  data.media.find((media) => publicPath(media) === value)?.url || value;
const titles = {
  overview: "内容总览",
  posts: "文章管理",
  taxonomy: "分类与标签",
  media: "媒体资源",
  settings: "站点配置",
  connection: direct ? "内容服务" : "发布与连接",
  recovery: "恢复与备份",
  history: "历史版本",
  analytics: "访问统计",
};
const previewTasks = new Map();
const previewQueue = [];
let previewRequests = 0;
let mediaObserver;

function requestPreview(media) {
  const key = media.revision || media.path;
  if (previewTasks.has(key)) return previewTasks.get(key);
  const task = new Promise((resolve, reject) =>
    previewQueue.push({ media, resolve, reject }),
  );
  previewTasks.set(key, task);
  function pump() {
    while (previewRequests < 3 && previewQueue.length) {
      const job = previewQueue.shift();
      previewRequests++;
      repository
        .getMediaPreview(job.media)
        .then((result) => {
          const updated = result.media;
          const index = data.media.findIndex(
            (item) => item.path === updated.path,
          );
          if (index >= 0) data.media[index] = updated;
          job.resolve(updated);
        })
        .catch(job.reject)
        .finally(() => {
          previewRequests--;
          previewTasks.delete(job.media.revision || job.media.path);
          pump();
        });
    }
  }
  pump();
  return task;
}

function observeMedia(scope = main) {
  if (!repository.getMediaPreview) return;
  if (scope === main) mediaObserver?.disconnect();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const image = entry.target;
        observer.unobserve(image);
        const path = image.dataset.articleImageSrc || image.dataset.previewPath;
        const media = data.media.find((item) =>
          image.dataset.previewMedia
            ? item.name === image.dataset.previewMedia
            : publicPath(item) === path,
        );
        if (!media?.previewPending) continue;
        requestPreview(media)
          .then((updated) => {
            if (image.isConnected) image.src = safeImage(updated.url);
          })
          .catch((error) => {
            image.title = error.message;
            toast("部分图片预览未完成，仍可保存与发布内容。", true);
          });
      }
    },
    { rootMargin: "160px" },
  );
  scope
    .querySelectorAll(
      "img[data-preview-media],img[data-preview-path],img[data-article-image-src]",
    )
    .forEach((image) => observer.observe(image));
  if (scope === main) mediaObserver = observer;
  else
    dialog.addEventListener("close", () => observer.disconnect(), {
      once: true,
    });
}

document.querySelectorAll("[data-icon]").forEach((element) => {
  element.innerHTML = icon(
    element.dataset.icon === "theme"
      ? document.documentElement.dataset.theme === "dark"
        ? "sun"
        : "moon"
      : element.dataset.icon,
  );
});
function themeChanged() {
  document.querySelector("#console-theme").innerHTML = icon(
    document.documentElement.dataset.theme === "dark" ? "sun" : "moon",
  );
}
function syncAccentButtons() {
  const current = document.documentElement.dataset.accent || "cyberblue";
  document.querySelectorAll("[data-console-accent]").forEach((btn) => {
    btn.setAttribute("aria-pressed", String(btn.dataset.consoleAccent === current));
  });
}
function setConsoleAccent(accent) {
  if (!["cyberblue", "neoncyan", "violet", "lumine"].includes(accent)) return;
  document.documentElement.dataset.accent = accent;
  try {
    localStorage.setItem("blog-accent", accent);
  } catch {}
  syncAccentButtons();
  window.dispatchEvent(new CustomEvent("accent-changed", { detail: { accent } }));
}
function toggleConsoleTheme() {
  const theme =
    document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem("blog-theme", theme);
  } catch {}
  window.dispatchEvent(new CustomEvent("theme-changed", { detail: { theme } }));
}
document.getElementById("console-theme").addEventListener("click", toggleConsoleTheme);
document.getElementById("console-accent-switcher")?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-console-accent]");
  if (btn) setConsoleAccent(btn.dataset.consoleAccent);
});
window.addEventListener("theme-changed", themeChanged);
window.addEventListener("accent-changed", syncAccentButtons);
syncAccentButtons();
if (!/Mac|iPhone|iPad/i.test(navigator.userAgent)) {
  const kbd = document.getElementById("topbar-command-kbd");
  if (kbd) kbd.textContent = "Ctrl+K";
}

function toggleLocalAnalyticsIgnore() {
  const next = !isAnalyticsIgnored();
  setAnalyticsIgnored(next);
  toast(next ? "已开启本机免统计，切换节点不会再误计为访客" : "已恢复本机前台访问统计");
  if (currentRoute === "analytics" && analyticsState.data) {
    const valid = Number(analyticsState.data.rangeDays) === Number(analyticsState.days) ? analyticsState.data : null;
    paintAnalytics(valid);
  } else if (["overview", "connection"].includes(currentRoute)) {
    render(currentRoute).catch(() => {});
  }
}

async function copyNoTrackLink() {
  const link = `${location.origin}/?notrack=1`;
  await navigator.clipboard.writeText(link);
  toast("已复制免统计直达链接，在手机或其他浏览器打开一次即生效");
}

function renderCommandResults() {
  if (!commandResults) return;
  const all = buildCommandItems({
    posts: data.posts,
    direct,
    theme: document.documentElement.dataset.theme || "dark",
    analyticsIgnored: isAnalyticsIgnored(),
  });
  commandVisibleItems = filterCommandItems(all, commandInput?.value || "");
  commandActiveIndex = Math.min(commandActiveIndex, Math.max(0, commandVisibleItems.length - 1));
  commandResults.innerHTML = renderCommandList(commandVisibleItems, commandActiveIndex);
}

function openCommandPalette() {
  if (!commandDialog || dialog.open) return;
  if (commandInput) commandInput.value = "";
  commandActiveIndex = 0;
  renderCommandResults();
  if (!commandDialog.open) commandDialog.showModal();
  requestAnimationFrame(() => commandInput?.focus());
}

async function executeCommandItem(item) {
  if (!item) return;
  if (commandDialog?.open) commandDialog.close();
  if (item.kind === "route") {
    await go(item.route);
  } else if (item.kind === "action" && item.action === "new-post") {
    await go("editor/new");
  } else if (item.kind === "command") {
    if (item.command === "toggle-theme") toggleConsoleTheme();
    else if (item.command === "toggle-analytics-ignore") toggleLocalAnalyticsIgnore();
    else if (item.command === "copy-notrack-link") {
      try { await copyNoTrackLink(); } catch (error) { showError(error); }
    }
  }
}

document.getElementById("topbar-command")?.addEventListener("click", openCommandPalette);
document.getElementById("command-close-btn")?.addEventListener("click", () => commandDialog?.close());
commandInput?.addEventListener("input", () => {
  commandActiveIndex = 0;
  renderCommandResults();
});
commandInput?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    commandDialog?.close();
    return;
  }
  if (!commandVisibleItems.length) return;
  if (event.key === "ArrowDown") {
    event.preventDefault();
    commandActiveIndex = (commandActiveIndex + 1) % commandVisibleItems.length;
    renderCommandResults();
    commandResults?.querySelector(".command-option.is-active")?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "ArrowUp") {
    event.preventDefault();
    commandActiveIndex = (commandActiveIndex - 1 + commandVisibleItems.length) % commandVisibleItems.length;
    renderCommandResults();
    commandResults?.querySelector(".command-option.is-active")?.scrollIntoView({ block: "nearest" });
  } else if (event.key === "Enter") {
    event.preventDefault();
    executeCommandItem(commandVisibleItems[commandActiveIndex]);
  }
});
commandResults?.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-command-index]");
  if (!btn) return;
  executeCommandItem(commandVisibleItems[Number(btn.dataset.commandIndex)]);
});
commandDialog?.addEventListener("click", (event) => {
  if (event.target === commandDialog) commandDialog.close();
});
const mobileNavQuery = window.matchMedia("(max-width: 760px)");
function openNav(open) {
  const mobile = mobileNavQuery.matches;
  document.body.classList.toggle("nav-visible", mobile && open);
  document.getElementById("nav-scrim").hidden = !(mobile && open);
  document
    .getElementById("nav-open")
    .setAttribute("aria-expanded", String(mobile && open));
  document.getElementById("console-nav").inert = mobile && !open;
  document.querySelector(".console-body").inert = mobile && open;
  if (mobile && open)
    document.querySelector(".console-nav a[aria-current]")?.focus();
}
mobileNavQuery.addEventListener("change", () => openNav(false));
openNav(false);
document.getElementById("console-nav").addEventListener("keydown", (event) => {
  if (event.key !== "Tab" || !mobileNavQuery.matches) return;
  const controls = [
    ...document
      .getElementById("console-nav")
      .querySelectorAll("a[href],button:not(:disabled)"),
  ].filter((element) => element.getClientRects().length);
  const first = controls[0],
    last = controls.at(-1);
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
});
document
  .getElementById("nav-open")
  .addEventListener("click", () => openNav(true));
document.getElementById("nav-close").addEventListener("click", () => {
  openNav(false);
  document.getElementById("nav-open").focus();
});
document
  .getElementById("nav-scrim")
  .addEventListener("click", () => openNav(false));
document.addEventListener("keydown", (event) => {
  if (
    event.key === "Escape" &&
    document.body.classList.contains("nav-visible")
  ) {
    openNav(false);
    document.getElementById("nav-open").focus();
  }
});
function toast(message, error = false) {
  const element = document.getElementById("console-toast");
  delete element.dataset.operation;
  clearTimeout(toastTimer);
  element.innerHTML =
    icon(error ? "alert" : "check") + `<span>${e(message)}</span>`;
  element.classList.toggle("error", error);
  element.hidden = false;
  toastTimer = setTimeout(
    () => {
      element.hidden = true;
    },
    error ? 9000 : 4500,
  );
}
function reportOperation(message) {
  const element = document.getElementById('console-toast');
  if (!element) return;
  clearTimeout(toastTimer);
  element.dataset.operation = 'true';
  element.classList.remove('error');
  element.innerHTML = icon('refresh') + `<span>${e(message)}</span>`;
  element.hidden = false;
}
function finishOperation() {
  const element = document.getElementById('console-toast');
  if (element.dataset.operation) { element.hidden = true; delete element.dataset.operation; }
}
function selectionItems(kind) {
  return kind === 'posts'
    ? filterPosts(data.posts, { ...filters, sort: filters.sort || 'newest' })
    : data.media.filter(item => item.name.toLowerCase().includes(mediaSearch.toLowerCase()));
}
function canWrite() {
  return !direct || (data.connection?.authenticated === true && data.connection?.writable === true);
}
function syncWriteAccess() {
  if (!direct) return;
  // 始终保留文章编辑器可编辑性，避免会话失效时丢失或锁死草稿输入
  main.querySelectorAll('#article-form').forEach(form => { form.inert = saving; });
  main.querySelectorAll('#settings-form').forEach(form => { form.inert = saving || !canWrite(); });
  main.querySelectorAll('[data-action]').forEach(control => {
    const action = control.dataset.action;
    if (!writeActions.has(action)) return;
    if (['new-post', 'save-post', 'publish-post'].includes(action)) {
      control.disabled = saving || control.dataset.locked === 'true';
    } else {
      control.disabled = saving || !canWrite() || control.dataset.locked === 'true';
    }
  });
}
function syncSelectionControls() {
  for (const kind of ['posts', 'media']) {
    const selected = kind === 'posts' ? selectedPosts : selectedMedia;
    const key = kind === 'posts' ? postKey : item => item.name;
    const items = selectionItems(kind).filter(item => !item.pendingDeletion), valid = new Set(items.map(key));
    for (const value of selected) if (!valid.has(value)) selected.delete(value);
    const all = main.querySelector(`[data-select-all="${kind}"]`);
    if (all) { all.checked = Boolean(items.length && selected.size === items.length); all.indeterminate = selected.size > 0 && selected.size < items.length; all.disabled = saving || !canWrite() || !items.length; }
    const count = document.getElementById(`${kind}-selection-count`);
    if (count) count.textContent = `已选择 ${selected.size} 项`;
    for (const action of [`clear-${kind}-selection`, `delete-${kind}-batch`]) {
      const button = main.querySelector(`[data-action="${action}"]`);
      if (button) button.disabled = saving || !canWrite() || !selected.size;
    }
    const selector = kind === 'posts' ? '[data-select-post]' : '[data-select-media]';
    main.querySelectorAll(selector).forEach(input => {
      const id = kind === 'posts' ? input.dataset.selectPost : input.dataset.selectMedia;
      input.checked = selected.has(id);
      input.disabled = saving || !canWrite() || input.dataset.locked === 'true';
      input.closest('.table-row,.media-item')?.classList.toggle('selected', input.checked);
    });
  }
}
async function deleteItems(kind, items) {
  if (!items.length) return;
  const articles = kind === 'posts';
  const names = items.map(item => articles ? `${item.data.title || item.slug}（${item.status === 'draft' ? '草稿' : '已发表'}）` : item.name);
  const summary = `<ul class="batch-summary">${names.slice(0, 8).map(name => `<li>${e(name)}</li>`).join('')}</ul>${names.length > 8 ? `<p class="field-hint">另有 ${names.length - 8} 项，共 ${names.length} 项。</p>` : ''}`;
  const detail = direct ? articles ? '所选文章版本将移入回收站。删除已发表版本后，前台立即更新；未选择的版本保留。' : '所选图片将移入回收站。仍被文章或配置引用的图片不能删除。' : config.local ? '所选内容将从本地工作区移除。' : articles ? '草稿会从工作区撤回，已发表版本保留。已发表文章将在检查通过后自动删除并发布，网站随后更新。' : '正在使用的图片会受到保护。已上线图片将在检查通过后自动删除并发布；待发布图片从工作区撤回。';
  if (!await ask(`删除 ${items.length} ${articles ? '篇内容' : '张图片'}？`, `<p class="dialog-copy">${detail}</p>${summary}`, direct ? '移入回收站' : config.local ? '确认删除' : '删除并发布', true)) return;
  const result = await (articles ? repository.deletePosts(items) : repository.deleteMediaBatch(items));
  await readWorkspace(result.refreshRequired ? undefined : result.state);
  const selected = articles ? selectedPosts : selectedMedia;
  selected.clear();
  for (const item of result.failed || []) selected.add(articles ? postKey(item) : item.name);
  await render(currentRoute);
  if (direct) {
    const outcome = directDeletionResult(result);
    if (outcome.error) showError(new Error(outcome.message));
    else toast(outcome.message);
    return;
  }
  let published = false, publicationError;
  for (const release of (legacyGit ? result.releases || [] : []).filter(isDeletionPublication)) {
    try {
      const publication = await publishWhenReady(repository, release, {onProgress:reportOperation});
      await readWorkspace(publication.state);
      published = true;
    } catch (error) {
      publicationError = error;
      await readWorkspace();
      break;
    }
  }
  await render(currentRoute);
  const completed = result.deleted.length;
  if (publicationError) showError(new Error(`删除变更已保存，发布尚未完成：${publicationError.message} 请前往“发布与连接”继续。`));
  else if (result.failed?.length) showError(new Error(`已处理 ${completed} 项，${result.failed.length} 项未完成：${result.failed[0].error}${result.refreshRequired ? ' 请刷新状态确认结果后重试。' : ' 失败内容已保留选择，可重试。'}`));
  else if (published) { toast(`已发布 ${completed} 项删除，网站正在自动更新`); publicationNotice('删除已发布，正在等待网站构建更新。'); }
  else toast(`已移除 ${completed} 项内容`);
}
function publicationNotice(message) {
  document.getElementById('publication-notice')?.remove();
  const element = document.createElement('div');
  element.id = 'publication-notice';
  element.innerHTML = notice(`${message}可以打开前台查看，完整部署记录在“发布与连接”中。`);
  main.prepend(element);
}
function showError(error) {
  const message = error?.message || "操作未完成，请重试。";
  toast(message, true);
  document.getElementById("operation-error")?.remove();
  const element = document.createElement("div");
  element.id = "operation-error";
  element.setAttribute('role', 'alert');
  element.innerHTML = notice(message, "error");
  main.prepend(element);
}
async function performLogin() {
  const inEditor = currentRoute.startsWith("editor/") && Boolean(activePost);
  const preservedPost = inEditor ? copy(gatherPost()) : null;
  const wasDirty = dirty;
  if (inEditor && (wasDirty || hasDraftContent(preservedPost))) {
    storeRecovery(true);
  }
  await repository.login();
  setAnalyticsIgnored(true);
  loginPromptDismissed = false;
  await readWorkspace();
  if (loadError) throw new Error(loadError);
  if (inEditor && preservedPost) {
    const matchedRemote = data.posts.find(
      (item) => item.slug === preservedPost.slug && item.status === preservedPost.status,
    );
    if (matchedRemote?.revision && !activePost.revision) {
      activePost.revision = matchedRemote.revision;
    }
    document.getElementById("operation-error")?.remove();
    document.querySelectorAll(".inline-login-notice").forEach((el) => el.remove());
    dirty = wasDirty;
    syncWriteAccess();
    syncSelectionControls();
  } else {
    await render(currentRoute);
  }
  toast(direct ? "管理员会话已连接（365 天长效保持）" : "GitHub 已连接");
}
function promptLogin({ reason = "welcome" } = {}) {
  if (!(direct || !config.local) || data.connection?.authenticated || !config.ready) {
    return Promise.resolve(Boolean(data.connection?.authenticated));
  }
  if (loginPromptPromise) return loginPromptPromise;
  if (activePost) storeRecovery(true);
  const info = buildLoginPromptCopy({
    route: currentRoute,
    activePost,
    dirty,
    localDrafts: listLocalDrafts(),
    reason,
  });
  loginPromptPromise = new Promise((resolve) => {
    let settled = false;
    const closePrompt = (result) => {
      if (settled) return;
      settled = true;
      loginPromptPromise = null;
      if (dialog.open) dialog.close();
      dialog.removeEventListener("cancel", onCancel);
      dialog.onclick = null;
      if (!result) loginPromptDismissed = true;
      resolve(result);
    };
    const onCancel = (event) => {
      event.preventDefault();
      closePrompt(false);
    };
    const draftBlock = info.hasPendingDraft
      ? `<div class="login-draft-protect">${icon("notebook")}<div><strong>草稿已安全保护</strong><p>${e(info.draftNotice)}</p></div></div>`
      : "";
    dialog.classList.remove("wide");
    dialog.setAttribute("role", "dialog");
    dialog.innerHTML = `<div class="dialog-header"><h2 id="dialog-title">${e(info.title)}</h2><button type="button" class="icon-button" data-login-dialog="cancel" aria-label="关闭登录提示">${icon("close")}</button></div><p class="dialog-copy">${e(info.description)}</p>${draftBlock}<div id="login-dialog-error"></div><div class="dialog-actions"><button type="button" class="button secondary" data-login-dialog="cancel">暂不登录</button><button type="button" class="button primary" data-login-dialog="confirm">${icon("github")}<span>使用 GitHub 登录</span></button></div>`;
    dialog.setAttribute("aria-labelledby", "dialog-title");
    dialog.addEventListener("cancel", onCancel);
    dialog.onclick = async (event) => {
      const btn = event.target.closest("[data-login-dialog]");
      if (!btn) return;
      if (btn.dataset.loginDialog === "cancel") {
        closePrompt(false);
        return;
      }
      if (btn.dataset.loginDialog === "confirm") {
        const confirmBtn = dialog.querySelector('[data-login-dialog="confirm"]');
        const cancelBtn = dialog.querySelector('[data-login-dialog="cancel"]:not(.icon-button)');
        const errorBox = document.getElementById("login-dialog-error");
        if (errorBox) errorBox.innerHTML = "";
        confirmBtn.disabled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        const label = confirmBtn.querySelector("span");
        if (label) label.textContent = "等待 GitHub 授权…";
        try {
          await performLogin();
          closePrompt(true);
        } catch (error) {
          if (errorBox) errorBox.innerHTML = notice(error?.message || "登录未完成，请重试。", "error");
          confirmBtn.disabled = false;
          if (cancelBtn) cancelBtn.disabled = false;
          if (label) label.textContent = "重新尝试登录";
        }
      }
    };
    if (dialog.open) dialog.close();
    dialog.showModal();
  });
  return loginPromptPromise;
}
function markDirty() {
  dirty = true;
  const editorState = document.getElementById("editor-save-state");
  if (editorState) {
    editorState.textContent = "有未保存的修改";
    editorState.classList.add("is-dirty");
  }
  document
    .getElementById("settings-save-state")
    ?.replaceChildren(document.createTextNode("有未保存的配置"));
  if (activePost) {
    clearTimeout(recoveryTimer);
    recoveryTimer = setTimeout(storeRecovery, 300);
  }
}
function recoveryKey() {
  return buildRecoveryKey(config.repo, currentRoute, activePost?.slug);
}
function storeRecovery(force = false) {
  if (!activePost || (!dirty && !force)) return;
  // 在用户显式点击“恢复内容”或“忽略”前，绝不覆写浏览器中待确认的本地草稿快照
  if (pendingManualRecovery) return;
  try {
    const snapshot = gatherPost();
    if (!dirty && !hasDraftContent(snapshot)) return;
    localStorage.setItem(
      recoveryKey(),
      JSON.stringify({ post: snapshot, savedAt: Date.now() }),
    );
    const editorState = document.getElementById("editor-save-state");
    if (editorState && (dirty || !canWrite())) {
      const timeStr = new Date().toTimeString().slice(0, 5);
      editorState.textContent = canWrite()
        ? `未保存 · 本地已暂存 ${timeStr}`
        : `未登录 · 浏览器已暂存 ${timeStr}`;
      editorState.classList.add("is-dirty");
    }
  } catch {}
}
function listLocalDrafts() {
  try {
    return scanLocalDrafts(localStorage, config.repo, data.posts);
  } catch {
    return [];
  }
}
function clearRecovery() {
  clearTimeout(recoveryTimer);
  try {
    localStorage.removeItem(recoveryKey());
  } catch {}
  recovery = null;
}
function setSaving(value) {
  saving = value;
  main.setAttribute("aria-busy", String(value));
  main.querySelectorAll("#article-form,#settings-form").forEach((form) => {
    form.inert = value;
  });
  if (value) {
    reportOperation('正在处理，请稍候…');
    document
      .getElementById("editor-save-state")
      ?.replaceChildren(document.createTextNode("正在保存…"));
    document
      .getElementById("settings-save-state")
      ?.replaceChildren(document.createTextNode("正在保存…"));
  }
  else finishOperation();
  syncWriteAccess();
  syncSelectionControls();
}

function ask(title, content, confirmLabel = "确认", danger = false) {
  return new Promise((resolve) => {
    dialog.classList.remove("wide");
    dialog.setAttribute('role', danger ? 'alertdialog' : 'dialog');
    dialog.innerHTML = `<div class="dialog-header"><h2 id="dialog-title">${e(title)}</h2><button type="button" class="icon-button" data-dialog="cancel" aria-label="关闭对话框">${icon("close")}</button></div>${content}<div class="dialog-actions"><button type="button" class="button secondary" data-dialog="cancel">取消</button><button type="button" class="button ${danger ? "danger" : "primary"}" data-dialog="confirm">${e(confirmLabel)}</button></div>`;
    dialog.setAttribute("aria-labelledby", "dialog-title");
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.removeEventListener("cancel", cancel);
      dialog.onclick = null;
      resolve(value);
    };
    const cancel = (event) => {
      event.preventDefault();
      finish(null);
    };
    dialog.addEventListener("cancel", cancel);
    dialog.onclick = (event) => {
      const target = event.target.closest("[data-dialog]");
      if (target?.dataset.dialog === "cancel") finish(null);
      if (target?.dataset.dialog === "confirm") {
        const form = dialog.querySelector("form");
        if (form && !form.reportValidity()) return;
        finish(form ? new FormData(form) : true);
      }
    };
    dialog.showModal();
    observeMedia(dialog);
  });
}
async function go(route) {
  location.hash = `#/${route}`;
}
async function readWorkspace(knownState) {
  try {
    const loaded = knownState || await repository.load();
    data = {
      ...data,
      ...loaded,
      settings: loaded.settings || initialSettings,
      posts: loaded.posts || [],
      media: loaded.media || [],
      releases: loaded.releases || [],
    };
    loadError =
      (direct || !config.local) && !data.connection.authenticated
        ? config.ready
          ? direct ? '使用 GitHub 登录后，管理文章、图片和站点配置。' : "使用 GitHub 登录后，读取你的文章与待发布变更。"
          : "请在部署环境配置内容仓库、授权服务和站点地址。"
        : "";
    const chipEl = document.getElementById("connection-chip");
    const isConnected = config.local || data.connection.authenticated;
    chipEl.classList.toggle("is-online", Boolean(isConnected));
    chipEl.classList.toggle("is-offline", !isConnected);
    chipEl.innerHTML =
      `<span class="status-dot"></span>${direct ? e(data.connection.user?.login || (data.connection.authenticated ? '内容已连接' : '等待登录')) : config.local ? "本地已连接" : e(data.connection.user?.login || (data.connection.authenticated ? "GitHub 已连接" : "等待登录"))}`;
    document.getElementById("console-footer-state").textContent = direct
      ? data.connection.authenticated ? '内容已同步' : '等待管理员登录'
      : config.local
      ? "本地内容已同步"
      : data.connection.authenticated
        ? "GitHub 内容已同步"
        : "等待 GitHub 授权";
  } catch (error) {
    loadError = error.message || "工作区连接失败。";
    if (direct && [401, 403].includes(error.status)) {
      data = { ...data, posts: [], media: [], settings: initialSettings, releases: [], connection: { mode: 'database', authenticated: false, writable: false } };
      selectedPosts.clear(); selectedMedia.clear();
      overviewPulse = null;
      overviewPulseRequestId += 1;
    }
    document.getElementById("connection-chip").innerHTML =
      icon("alert") + "等待连接";
  }
  document.getElementById("nav-post-count").textContent = String(
    data.posts.length,
  );
  if (!saving) finishOperation();
}
async function render(route) {
  const revision = ++viewRevision;
  const navWasOpen = document.body.classList.contains("nav-visible");
  destroyAnalytics();
  destroyEditorProof();
  clearTimeout(sourceEchoTimer);
  sourceEchoTimer = undefined;
  focusedPostIndex = -1;
  editorGeneration++;
  if (editor) {
    await editor.destroy();
    editor = null;
  }
  if (revision !== viewRevision) return;
  const previous = currentRoute;
  currentRoute = route;
  const segments = route.split("/");
  const page = segments[0];
  document.getElementById("operation-error")?.remove();
  document.getElementById("workspace-title").textContent =
    titles[page] || "文章编辑";
  document.querySelectorAll("[data-route]").forEach((link) => {
    const id = link.dataset.route;
    const selected =
      id === route ||
      (id === "posts" && page === "editor") ||
      (id === "settings/general" &&
        page === "settings" &&
        segments[1] === "footer") ||
      (id === "settings/about" &&
        page === "settings" &&
        segments[1] === "friends");
    selected
      ? link.setAttribute("aria-current", "page")
      : link.removeAttribute("aria-current");
  });
  openNav(false);
  if (page !== "editor") {
    activePost = null;
    pendingProofLine = null;
    if (zenMode) setZenMode(false);
  }
  const topbarNewPost = document.getElementById("topbar-new-post");
  if (topbarNewPost) topbarNewPost.hidden = page === "editor";
  if (page !== "settings") editingSettings = null;
  if (page === "overview") {
    main.innerHTML =
      (loadError ? `<div class="inline-login-notice">${notice(loadError, "error")}</div>` : "") +
      overview(data, config.local, {
        direct,
        localDrafts: listLocalDrafts(),
        analyticsIgnored: isAnalyticsIgnored(),
        recentWork: readRecentWork(localStorage, config.repo || 'default'),
        pulse: overviewPulse,
      });
    loadOverviewPulse(revision);
  }
  else if (page === "posts") main.innerHTML = postsView(data, filters, selectedPosts, { localDrafts: listLocalDrafts(), categories });
  else if (page === "taxonomy") main.innerHTML = taxonomyView(data, categories);
  else if (page === "media") {
    main.innerHTML = mediaView(data, mediaSearch, selectedMedia);
    bindMediaDropzone();
  }
  else if (page === "connection")
    main.innerHTML = connectionView(data, config, loadError, { analyticsIgnored: isAnalyticsIgnored() });
  else if (page === "analytics") {
    if (!direct) {
      await go("overview");
      return;
    }
    if (!data.connection.authenticated) {
      paintAnalytics(null);
      if (!config.ready && loadError) {
        main.innerHTML = analyticsView(null, {
          ...analyticsViewState(),
          loading: false,
          error: loadError || "内容服务尚未就绪。",
        });
      }
    } else {
      await loadAnalytics(true, revision);
      if (revision !== viewRevision) return;
    }
  }
  else if (page === 'recovery' && direct) {
    if (data.connection.authenticated) trashData = await repository.getTrash();
    else trashData = { posts: [], media: [] };
    if (revision !== viewRevision) return;
    main.innerHTML = recoveryView(trashData, { writable: canWrite(), backupValidation, backupEvents });
  } else if (page === 'history' && direct) {
    const kind = segments[1], id = segments[2];
    const result = await repository.getHistory(kind, id);
    let current = kind === 'settings' ? data.settings : data.posts.find(item => item.slug === id);
    if (!current && kind === 'post') {
      trashData = await repository.getTrash();
      current = trashData.posts.find(item => item.slug === id);
    }
    if (revision !== viewRevision) return;
    historyContext = { kind, id, versions: result.versions || [], expectedRevision: current?.revision, writable: canWrite() };
    main.innerHTML = historyView(historyContext);
  }
  else if (page === "settings") {
    if (!editingSettings || !previous.startsWith("settings/"))
      editingSettings = copy(validateSettings(data.settings));
    main.innerHTML = settingsView(
      editingSettings,
      segments[1] || "general",
      config.local,
      resolveImage,
      { direct },
    );
  } else if (page === "editor") {
    activePost = null;
    pendingManualRecovery = false;
    recovery = null;
    let autoLoadedDraft = false;
    const slug = segments[1],
      version = segments[2] || "draft";
    if (slug === "new") {
      const now = new Date();
      const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      activePost = {
        slug: `${localDate}-note-${crypto.randomUUID().slice(0, 8)}`,
        status: "draft",
        data: {
          title: "",
          description: "",
          pubDate: localDate,
          category: categories[0],
          tags: [],
          featured: false,
          origin: "human",
        },
        body: "",
      };
      try {
        const savedNew = JSON.parse(localStorage.getItem(buildRecoveryKey(config.repo, "editor/new")) || "null");
        if (savedNew?.post && hasDraftContent(savedNew.post)) {
          const restored = copy(savedNew.post);
          delete restored.revision;
          restored.status = "draft";
          activePost = restored;
          autoLoadedDraft = true;
          dirty = true;
        }
      } catch {}
    } else {
      main.innerHTML = '<div class="loading-state" role="status"><span class="loading-spinner"></span><p>正在读取完整正文…</p></div>';
      const post = await loadEditorPost(repository, data.posts, slug, version);
      if (revision !== viewRevision) return;
      if (post) {
        activePost = post;
      } else {
        try {
          const savedExisting = JSON.parse(localStorage.getItem(buildRecoveryKey(config.repo, route, slug)) || "null");
          if (savedExisting?.post && hasDraftContent(savedExisting.post)) {
            activePost = copy(savedExisting.post);
            autoLoadedDraft = true;
            dirty = true;
          }
        } catch {}
      }
    }
    if (!activePost) {
      main.innerHTML =
        notice("没有找到这篇文章，请刷新内容列表。", "error") +
        button("返回文章", "go-posts");
      return;
    }
    editorMode = getPreferredEditorMode();
    main.innerHTML = editorView(
      activePost,
      categories,
      config.local,
      resolveImage,
      { direct, knownTags: collectAllKnownTags(data.posts), zen: zenMode, mode: editorMode },
    );
    mountEditorProof();
    await mountEditor();
    if (revision !== viewRevision) return;
    if (activePost.slug) {
      const prevRecent = readRecentWork(localStorage, config.repo || 'default');
      const headings = extractMarkdownHeadings(activePost.body || "");
      const preservedSection =
        prevRecent && prevRecent.slug === activePost.slug && prevRecent.section
          ? prevRecent.section
          : (headings[0]?.text || "");
      saveRecentWork(localStorage, config.repo || 'default', {
        slug: activePost.slug,
        status: activePost.status,
        title: activePost.data?.title || activePost.slug,
        section: preservedSection,
      });
    }
    const bannerEl = document.getElementById("recovery-banner");
    if (autoLoadedDraft && bannerEl) {
      bannerEl.innerHTML = `<span>已自动为你保留并载入浏览器中尚未保存的草稿，登录后点击「保存草稿」即可同步至云端。</span><div>${button("清空并新建空白稿", "discard-recovery", "", "quiet")}</div>`;
      bannerEl.hidden = false;
    } else {
      try {
        const cached = JSON.parse(localStorage.getItem(recoveryKey()) || "null");
        if (
          cached?.post &&
          hasDraftContent(cached.post) &&
          JSON.stringify(cached.post) !== JSON.stringify(activePost)
        ) {
          recovery = cached.post;
          pendingManualRecovery = true;
          bannerEl.hidden = false;
        }
      } catch {}
    }
    updateCharacterCount();
    resizeTitle();
  } else {
    await go("overview");
    return;
  }
  main
    .querySelectorAll("form")
    .forEach((form) =>
      form.addEventListener("submit", (event) => event.preventDefault()),
    );
  if (dirty) {
    document
      .getElementById("editor-save-state")
      ?.replaceChildren(document.createTextNode("有未保存的修改"));
    document
      .getElementById("settings-save-state")
      ?.replaceChildren(document.createTextNode("有未保存的配置"));
  }
  document.title = `${titles[page] || "文章编辑"} · ${data.settings.identity.brand}`;
  main.querySelectorAll('#article-form,#settings-form').forEach(form => {
    form.inert = saving;
  });
  if (direct && loadError && !['overview', 'connection', 'analytics'].includes(page)) {
    const access = document.createElement('div');
    access.className = 'inline-login-notice';
    access.innerHTML = notice(loadError, 'error') + (config.ready && !data.connection.authenticated ? button('使用 GitHub 登录', 'login', 'github', 'primary') : '');
    main.prepend(access);
  }
  syncWriteAccess();
  syncSelectionControls();
  observeMedia();
  if (previous !== route && typeof window.scrollTo === "function") {
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  if (navWasOpen) main.focus();
}
function gatherPost() {
  if (!activePost) return null;
  const form = main.querySelector("#article-form");
  if (!form) return activePost;
  const values = new FormData(form);
  const value = (name) => String(values.get(name) ?? "");
  activePost.data = {
    ...activePost.data,
    title: value("title"),
    description: value("description"),
    pubDate: value("pubDate"),
    category: value("category"),
    tags: parseTags(value("tags")),
    series: value("series"),
    featured: values.has("featured"),
    origin: values.has("origin") ? (normalizePostOrigin(value("origin")) || "ai") : getPostOrigin(activePost),
    coverImage: value("coverImage"),
    extraMeta: {
      ...(activePost.data.extraMeta || {}),
      targetEvent: value("extraMeta.targetEvent"),
      difficulty: value("extraMeta.difficulty"),
      paperDoi: value("extraMeta.paperDoi"),
      repoUrl: value("extraMeta.repoUrl"),
    },
  };
  if (!activePost.revision) activePost.slug = value("slug");
  const sourceEl = document.getElementById("markdown-source");
  activePost.body =
    (editorMode === "markdown" || editorMode === "split") && sourceEl
      ? sourceEl.value
      : editor
        ? editor.getMarkdown()
        : activePost.body;
  return activePost;
}
function setPath(object, path, value) {
  const keys = path.split(".");
  let current = object;
  for (const key of keys.slice(0, -1)) current = current[key];
  current[keys.at(-1)] = value;
}
function gatherSettings() {
  const form = main.querySelector("#settings-form");
  if (!form) return editingSettings;
  for (const control of form.querySelectorAll("[name]"))
    setPath(
      editingSettings,
      control.name,
      control.type === "checkbox"
        ? control.checked
        : control.type === "number"
          ? Number(control.value)
          : control.value,
    );
  return editingSettings;
}
function filterProfileCatalog(kind, query) {
  const picker = main.querySelector(`[data-profile-picker="${kind}"]`);
  if (!picker) return;
  const catalog = kind === 'systems' ? SYSTEM_CATALOG : TOOL_CATALOG;
  const entries = new Map(catalog.map(item => [item.id,item]));
  let count = 0;
  for (const card of picker.querySelectorAll('[data-profile-card]')) {
    card.hidden = !profileMatches(entries.get(card.dataset.profileCard),query);
    if (!card.hidden) count++;
  }
  for (const group of picker.querySelectorAll('[data-profile-group]')) {
    group.hidden = ![...group.querySelectorAll('[data-profile-card]')].some(card => !card.hidden);
    if (query.trim() && !group.hidden) group.open = true;
  }
  picker.querySelector('[data-profile-no-results]').hidden = count > 0;
}
function updateProfileControls(kind) {
  const picker = main.querySelector(`[data-profile-picker="${kind}"]`);
  if (!picker) return;
  const items = kind === 'systems' ? editingSettings.about.operatingSystems : editingSettings.about.tools;
  const selected = new Set(kind === 'systems' ? items : items.map(item=>item.icon));
  for (const input of picker.querySelectorAll('[data-profile-item]')) {
    input.checked = selected.has(input.dataset.profileItem);
    input.closest('[data-profile-card]').classList.toggle('selected',input.checked);
  }
  for (const group of picker.querySelectorAll('[data-profile-group]')) {
    const inputs = [...group.querySelectorAll('[data-profile-item]')];
    group.querySelector('[data-profile-group-count]').textContent = `${inputs.filter(input=>input.checked).length} 已选 / ${inputs.length}`;
  }
  picker.querySelector('[data-profile-total]').textContent = String(items.length);
  picker.querySelector('.profile-selected-list').innerHTML = profileSelectedItems(editingSettings.about,kind);
  const custom = picker.querySelector('[data-action="add-about-tool"]');
  if (custom) custom.disabled = items.length >= MAX_PROFILE_TOOLS;
  updateSettingsPreview();
}
function updateSettingsPreview() {
  const preview = document.getElementById('settings-preview');
  if (preview) preview.innerHTML = settingsPreview(editingSettings,resolveImage,currentRoute.split('/')[1]);
  observeMedia();
}
function updateCharacterCount() {
  const body = activePost?.body || "";
  const stats = estimateReadingStats(body);
  const headings = extractMarkdownHeadings(body);
  const summaryText = `${stats.words.toLocaleString()} 字 · ${stats.label}${headings.length ? ` · ${headings.length} 节` : ""}`;
  document
    .getElementById("article-character-count")
    ?.replaceChildren(document.createTextNode(summaryText));

  const titleHint = document.getElementById("title-length-hint");
  if (titleHint) titleHint.textContent = `标题 ${(activePost?.data?.title || "").length}/100`;
  const descHint = document.getElementById("desc-length-hint");
  if (descHint) descHint.textContent = `摘要 ${(activePost?.data?.description || "").length}/260`;

  const outline = document.getElementById("editor-outline-panel");
  if (outline) outline.innerHTML = renderOutlineItems(body);
}
function resizeTitle() {
  for (const id of ["article-title", "article-description"]) {
    const el = document.getElementById(id);
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }
}
function jumpToMarkdownLine(lineNum) {
  const sourceEl = document.getElementById("markdown-source");
  if (!sourceEl) return false;
  const targetLine = Math.max(1, Number(lineNum) || 1);
  const lines = sourceEl.value.split("\n");
  let offset = 0;
  for (let i = 0; i < Math.min(targetLine - 1, lines.length); i++) offset += lines[i].length + 1;
  sourceEl.focus();
  sourceEl.setSelectionRange(offset, offset + (lines[targetLine - 1]?.length || 0));
  const approxRatio = (targetLine - 1) / Math.max(1, lines.length);
  sourceEl.scrollTop = Math.max(0, approxRatio * sourceEl.scrollHeight - 80);
  sourceEl.classList.remove("source-echo-flash");
  void sourceEl.offsetWidth;
  sourceEl.classList.add("source-echo-flash");
  clearTimeout(sourceEchoTimer);
  sourceEchoTimer = setTimeout(() => sourceEl.classList.remove("source-echo-flash"), 620);
  return true;
}

function mountEditorProof() {
  destroyEditorProof();
  destroyEditorProof = mountEditorProofInteractions(main, {
    async onJumpToSourceLine(line) {
      if (editorMode === "preview") {
        await changeMode("markdown");
      }
      jumpToMarkdownLine(line);
    },
    onToggleInspector() {
      requestAnimationFrame(resizeTitle);
    },
  });
}

async function refreshSplitPreview() {
  const pane = document.getElementById("split-preview-pane");
  if (!pane || !activePost) return;
  const scroller = document.getElementById("split-preview-scroll");
  const prevTop = scroller?.scrollTop ?? 0;
  pane.innerHTML = renderPublicationProof(activePost, { resolveImage });
  if (scroller) scroller.scrollTop = prevTop;
  observeMedia(pane);
}
function scheduleSplitPreview() {
  if (editorMode !== "split") return;
  clearTimeout(splitPreviewTimer);
  splitPreviewTimer = setTimeout(refreshSplitPreview, 100);
}
function refreshLiveProof() {
  if (!activePost) return;
  if (editorMode === "split") {
    scheduleSplitPreview();
  } else if (editorMode === "preview") {
    const host = document.getElementById("editor-canvas");
    if (!host) return;
    const prevY = window.scrollY;
    host.innerHTML = renderPublicationProof(activePost, { resolveImage });
    observeMedia(host);
    window.scrollTo({ top: prevY, behavior: "instant" });
  }
}

async function uploadInlineImagesToTextarea(source, files) {
  if (!canWrite()) {
    showError(new Error("请先以管理员身份登录，再上传图片。"));
    return;
  }
  const owner = activePost;
  const generation = editorGeneration;
  const isCurrent = () =>
    activePost === owner &&
    editorGeneration === generation &&
    source.isConnected;

  for (const file of files) {
    if (!isCurrent()) return;
    const alt = file.name.replace(/\.[^.]+$/, "").replace(/[\[\]\n]/g, "") || "图片";
    const token = Math.random().toString(36).slice(2, 8);
    const placeholder = `\n![正在上传 ${alt}…](#uploading-${token})\n`;
    source.setRangeText(placeholder, source.selectionStart, source.selectionEnd, "end");
    owner.body = source.value;
    markDirty();
    updateCharacterCount();
    try {
      toast(`正在上传 ${file.name}…`);
      const result = await repository.uploadMedia(file);
      if (result.media) {
        const idx = data.media.findIndex((item) => item.name === result.media.name);
        if (idx < 0) data.media.unshift(result.media);
        else data.media[idx] = result.media;
      }
      if (!isCurrent()) return;
      const finalMarkdown = `\n![${alt}](${publicPath(result.media)})\n`;
      source.value = source.value.replace(placeholder, finalMarkdown);
      owner.body = source.value;
      markDirty();
      updateCharacterCount();
      scheduleSplitPreview();
      toast("图片已上传并插入正文");
    } catch (error) {
      if (isCurrent()) {
        source.value = source.value.replace(placeholder, "");
        owner.body = source.value;
        updateCharacterCount();
        scheduleSplitPreview();
      }
      showError(error);
    }
  }
}
function bindMarkdownSourceEnhancements(source) {
  if (!source) return;
  source.addEventListener("keydown", (event) => {
    if (event.key !== "Tab") return;
    event.preventDefault();
    const start = source.selectionStart;
    const end = source.selectionEnd;
    const val = source.value;
    if (start === end && !event.shiftKey) {
      source.setRangeText("  ", start, end, "end");
    } else {
      const lineStart = val.lastIndexOf("\n", start - 1) + 1;
      const lineEndIdx = val.indexOf("\n", end);
      const lineEnd = lineEndIdx === -1 ? val.length : lineEndIdx;
      const block = val.slice(lineStart, lineEnd);
      const updated = block
        .split("\n")
        .map((line) => (event.shiftKey ? line.replace(/^ {1,2}/, "") : `  ${line}`))
        .join("\n");
      source.setRangeText(updated, lineStart, lineEnd, "select");
    }
    activePost.body = source.value;
    markDirty();
    updateCharacterCount();
    scheduleSplitPreview();
  });

  source.addEventListener("paste", (event) => {
    const images = Array.from(event.clipboardData?.files || []).filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    event.preventDefault();
    uploadInlineImagesToTextarea(source, images);
  });

  source.addEventListener("dragover", (event) => {
    if (Array.from(event.dataTransfer?.types || []).includes("Files")) {
      event.preventDefault();
      source.classList.add("is-dragover");
    }
  });
  source.addEventListener("dragleave", () => source.classList.remove("is-dragover"));
  source.addEventListener("drop", (event) => {
    source.classList.remove("is-dragover");
    const images = Array.from(event.dataTransfer?.files || []).filter((f) => f.type.startsWith("image/"));
    if (!images.length) return;
    event.preventDefault();
    uploadInlineImagesToTextarea(source, images);
  });
}
async function mountEditor() {
  const host = document.getElementById("editor-canvas"),
    generation = ++editorGeneration;
  if (!host) return;
  if (editorMode === "markdown") {
    host.innerHTML = `<label class="sr-only" for="markdown-source">Markdown 正文</label><textarea id="markdown-source" class="markdown-source" spellcheck="false" placeholder="使用 Markdown 编写正文，支持 Tab 缩进与直接粘贴/拖入图片自动上传…">${e(activePost.body)}</textarea>`;
    bindMarkdownSourceEnhancements(document.getElementById("markdown-source"));
    return;
  }
  if (editorMode === "split") {
    host.innerHTML = `<div class="editor-split-pane"><div class="editor-split-left"><label class="sr-only" for="markdown-source">Markdown 正文</label><textarea id="markdown-source" class="markdown-source split-markdown-source" spellcheck="false" placeholder="在左侧编写 Markdown，右侧实时同步正式校样预览…">${e(activePost.body)}</textarea></div><div class="editor-split-right" id="split-preview-scroll"><div id="split-preview-pane"></div></div></div>`;
    const source = document.getElementById("markdown-source");
    const previewScroll = document.getElementById("split-preview-scroll");
    bindMarkdownSourceEnhancements(source);
    source?.addEventListener("scroll", () => {
      if (!previewScroll) return;
      const maxSource = source.scrollHeight - source.clientHeight;
      const maxPreview = previewScroll.scrollHeight - previewScroll.clientHeight;
      if (maxSource > 0 && maxPreview > 0) {
        previewScroll.scrollTop = (source.scrollTop / maxSource) * maxPreview;
      }
    }, { passive: true });
    await refreshSplitPreview();
    if (pendingProofLine != null) {
      alignProofToSource(host, pendingProofLine);
      pendingProofLine = null;
    }
    return;
  }
  if (editorMode === "preview") {
    if (generation !== editorGeneration || !host.isConnected) return;
    host.innerHTML = renderPublicationProof(activePost, { resolveImage });
    observeMedia(host);
    if (pendingProofLine != null) {
      alignProofToSource(host, pendingProofLine);
      pendingProofLine = null;
    }
    return;
  }
  host.innerHTML = "";
  const { createArticleEditor } = await import("./article-editor.js");
  if (generation !== editorGeneration || !host.isConnected) return;
  const instance = await createArticleEditor(host, {
    value: activePost.body,
    resolveImage,
    onChange: (markdown) => {
      if (generation !== editorGeneration) return;
      activePost.body = markdown;
      markDirty();
      updateCharacterCount();
    },
    onUpload: async (file) => {
      const result = await repository.uploadMedia(file);
      if (result.media) data.media.push(result.media);
      toast("图片已上传");
      return publicPath(result.media);
    },
  });
  if (generation !== editorGeneration) {
    await instance.destroy();
    return;
  }
  editor = instance;
  observeMedia();
}
async function changeMode(mode) {
  const prevSource = document.getElementById("markdown-source");
  if (prevSource && (mode === "preview" || mode === "split")) {
    pendingProofLine = prevSource.value.slice(0, prevSource.selectionStart).split("\n").length;
  } else {
    pendingProofLine = null;
  }
  gatherPost();
  editorGeneration++;
  if (editor) {
    await editor.destroy();
    editor = null;
  }
  editorMode = mode;
  if (["rich", "split", "markdown"].includes(mode)) {
    try { localStorage.setItem("huaovo-editor-mode", mode); } catch {}
  }
  let activeTabId = "";
  main.querySelectorAll("[data-mode]").forEach((tab) => {
    const active = tab.dataset.mode === mode;
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    if (active && tab.id) activeTabId = tab.id;
  });
  const canvas = document.getElementById("editor-canvas");
  if (canvas && activeTabId) canvas.setAttribute("aria-labelledby", activeTabId);
  await mountEditor();
  observeMedia();
}
async function insertMarkdown(markdown) {
  if (editorMode === "preview") await changeMode(getPreferredEditorMode());
  if (editorMode === "markdown" || editorMode === "split") {
    const source = document.getElementById("markdown-source");
    if (source) {
      source.setRangeText(
        markdown,
        source.selectionStart,
        source.selectionEnd,
        "end",
      );
      activePost.body = source.value;
      source.focus();
      scheduleSplitPreview();
    }
  } else await editor?.insertMarkdown(markdown);
  markDirty();
  updateCharacterCount();
  observeMedia();
}
async function format(command) {
  if (editorMode === "preview") return;
  if (editorMode === "rich") {
    if (command === "inline-code") {
      await insertMarkdown("`code`");
      return;
    }
    editor?.command(command);
    return;
  }
  const source = document.getElementById("markdown-source");
  if (!source) return;
  const selected = source.value.slice(
    source.selectionStart,
    source.selectionEnd,
  );
  const formats = {
    bold: `**${selected || "粗体文字"}**`,
    italic: `*${selected || "强调文字"}*`,
    heading: `\n## ${selected || "小标题"}\n`,
    "inline-code": `\`${selected || "code"}\``,
    quote: `\n> ${selected || "引用文字"}\n`,
    list: `\n- ${selected || "列表条目"}\n`,
    ordered: `\n1. ${selected || "列表条目"}\n`,
    code: "\n```javascript\n" + (selected || "// 在这里填写代码") + "\n```\n",
  };
  await insertMarkdown(formats[command] || "");
}

async function chooseUpload(accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif', multiple = false) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = Boolean(multiple);
    input.hidden = true;
    input.addEventListener(
      "change",
      () => {
        const files = input.files ? Array.from(input.files) : [];
        input.remove();
        resolve(multiple ? files : (files[0] || null));
      },
      { once: true },
    );
    input.addEventListener(
      "cancel",
      () => {
        input.remove();
        resolve(multiple ? [] : null);
      },
      { once: true },
    );
    document.body.append(input);
    input.click();
  });
}
async function upload(providedFiles = null) {
  const files = providedFiles
    ? Array.from(providedFiles).filter((f) => f.type.startsWith("image/"))
    : await chooseUpload('image/png,image/jpeg,image/webp,image/gif,image/avif', true);
  if (!files || !files.length) return null;
  let lastMedia = null;
  for (let i = 0; i < files.length; i += 1) {
    const file = files[i];
    toast(files.length > 1 ? `正在上传图片 (${i + 1}/${files.length})…` : "正在上传图片…");
    const result = await repository.uploadMedia(file);
    if (result.state) await readWorkspace(result.state);
    if (result.media) {
      lastMedia = result.media;
      const index = data.media.findIndex(
        (media) => media.name === result.media.name,
      );
      if (index < 0) data.media.unshift(result.media);
      else data.media[index] = result.media;
    }
    if (
      legacyGit && result.release &&
      !data.releases.some((release) => release.id === result.release.id)
    )
      data.releases.push(result.release);
  }
  toast(files.length > 1 ? `已上传 ${files.length} 张图片到媒体库` : "图片已保存到媒体库");
  return lastMedia;
}
function bindMediaDropzone() {
  const zone = document.getElementById("media-dropzone");
  if (!zone) return;
  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    zone.classList.add("is-dragover");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("is-dragover"));
  zone.addEventListener("drop", async (event) => {
    event.preventDefault();
    zone.classList.remove("is-dragover");
    if (saving || (direct && !canWrite())) return;
    const files = Array.from(event.dataTransfer?.files || []).filter((f) => f.type.startsWith("image/"));
    if (!files.length) return;
    setSaving(true);
    try {
      if (await upload(files)) await render(currentRoute);
    } catch (error) {
      showError(error);
    } finally {
      setSaving(false);
    }
  });
}
function chooseMedia(title) {
  return new Promise((resolve) => {
    dialog.classList.add("wide");
    dialog.setAttribute('role', 'dialog');
    const items = data.media.filter(media => !media.pendingDeletion);
    dialog.innerHTML = `<div class="dialog-header"><h2 id="dialog-title">${e(title)}</h2><button type="button" class="icon-button" data-picker="close" aria-label="关闭媒体选择">${icon("close")}</button></div><div class="dialog-media-toolbar"><button type="button" class="button primary" data-picker="upload">${icon("upload")}上传新图片</button><label class="search-field">${icon("search")}<input id="dialog-media-search" type="search" placeholder="筛选图片文件名…" autocomplete="off" /></label></div><div class="dialog-media-grid" id="dialog-media-grid">${items.length ? items.map((media) => `<button type="button" class="dialog-media-item" data-picker="select" data-name="${e(media.name)}"><img data-preview-media="${e(media.name)}" src="${e(safeImage(media.url))}" alt="" /><span>${e(media.name)}</span></button>`).join("") : '<p class="section-copy" style="grid-column:1/-1;padding:24px 0">媒体库暂无图片，点击左上角“上传新图片”即可使用。</p>'}</div>`;
    dialog.setAttribute("aria-labelledby", "dialog-title");
    const searchEl = dialog.querySelector("#dialog-media-search");
    searchEl?.addEventListener("input", () => {
      const q = searchEl.value.trim().toLowerCase();
      dialog.querySelectorAll(".dialog-media-item").forEach((card) => {
        card.hidden = Boolean(q) && !String(card.dataset.name || "").toLowerCase().includes(q);
      });
    });
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.onclick = null;
      dialog.removeEventListener("cancel", cancel);
      resolve(value);
    };
    const cancel = (event) => {
      event.preventDefault();
      finish(null);
    };
    dialog.addEventListener("cancel", cancel);
    dialog.onclick = async (event) => {
      const target = event.target.closest("[data-picker]");
      if (!target) return;
      if (target.dataset.picker === "close") finish(null);
      if (target.dataset.picker === "select")
        finish(data.media.find((media) => media.name === target.dataset.name));
      if (target.dataset.picker === "upload") {
        try {
          target.disabled = true;
          const selectedFile = await chooseUpload();
          if (selectedFile) {
            const media = await upload([selectedFile]);
            if (media) finish(media);
          }
        } catch (error) {
          toast(error.message, true);
        } finally {
          target.disabled = false;
        }
      }
    };
    dialog.showModal();
    observeMedia(dialog);
  });
}
async function saveArticle(publish = false) {
  const post = gatherPost();
  validatePost(post, { publish });
  if (
    publish &&
    !(await ask(
      direct || config.local ? "发布这篇文章？" : "提交这篇文章发布？",
      `<p class="dialog-copy">${direct ? '发布后，前台立即显示这个版本。此前保存的版本仍可从历史记录恢复。' : config.local ? "文章将显示在本地前台，发布后仍可继续编辑。" : "将创建待发布变更。检查通过并合并后，Cloudflare 构建站点。"}</p><strong>${e(post.data.title)}</strong>`,
      direct || config.local ? "确认发布" : "提交发布",
    ))
  )
    return;
  const result = await repository.savePost(post, { publish });
  clearRecovery();
  dirty = false;
  await readWorkspace(result.state);
  activePost = result.post || post;
  const saved = copy(activePost);
  history.replaceState(null, "", `#/editor/${saved.slug}/${saved.status}`);
  await render(`editor/${saved.slug}/${saved.status}`);
  toast(
    publish
      ? direct
        ? '文章已发布，前台已更新'
        : config.local
        ? "文章已发布到本地前台"
        : "文章已提交，前往“发布与连接”检查并发布"
      : "草稿已保存",
  );
}
function settingsFormIsValid() {
  const form = document.getElementById("settings-form");
  if (!form) return false;
  for (const control of form.querySelectorAll('[name]:invalid')) {
    for (let parent = control.parentElement; parent && parent !== form; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS') parent.open = true;
    }
  }
  return form.reportValidity();
}
async function saveConfiguration() {
  const settings = validateSettings(gatherSettings());
  const result = await repository.saveSettings(settings);
  dirty = false;
  await readWorkspace(result.state);
  editingSettings = copy(result.settings || data.settings);
  await render(currentRoute);
  if (legacyGit && result.release?.state === 'review') {
    try {
      const publication = await publishWhenReady(repository,result.release,{onProgress:reportOperation});
      await readWorkspace(publication.state);
      editingSettings = copy(data.settings);
      await render(currentRoute);
      toast('配置已发布，网站正在自动更新');
      publicationNotice('配置已发布，正在等待网站构建更新。');
    } catch (error) {
      await readWorkspace();
      editingSettings = copy(data.settings);
      await render(currentRoute);
      throw new Error(`配置已保存，发布尚未完成：${error.message} 请前往“发布与连接”继续。`);
    }
  } else toast(direct ? '配置已发布，前台已更新' : config.local ? "配置已保存，前台已更新" : "配置已保存");
}

async function restoreTrashItem(target) {
  const kind = target.dataset.kind;
  const item = kind === 'post'
    ? trashData.posts.find(post => post.slug === target.dataset.slug && post.status === target.dataset.status)
    : trashData.media.find(media => media.name === target.dataset.name);
  if (!item) throw new Error('回收站内容已变化，请刷新后重试。');
  const title = kind === 'post' ? item.data?.title || item.slug : item.name;
  const detail = kind === 'post' && item.status === 'published' ? '恢复后，这篇文章将立即回到前台。' : kind === 'post' ? '恢复后，草稿可在后台继续编辑。' : '恢复后，图片会重新显示在媒体库。';
  if (!await ask('恢复这项内容？', `<p class="dialog-copy">${detail}</p><strong>${e(title)}</strong>`, '恢复内容')) return;
  const result = await repository.restoreTrash(kind, item);
  await readWorkspace(result.state);
  await render('recovery');
  toast('内容已恢复');
}
async function restoreHistoryVersion(selectedRevision) {
  const context = historyContext;
  if (!context?.expectedRevision || !context.versions.some(version => version.revision === selectedRevision)) throw new Error('历史记录或当前版本已变化，请刷新后重试。');
  if (!await ask('恢复到这个历史版本？', `<p class="dialog-copy">${context.kind === 'post' ? '将还原该时刻的已发表版本和草稿，前台随公开版本立即更新。' : '将还原该时刻的公开配置和未发布配置，公开配置立即生效。'}当前版本会保留在历史记录中。</p>`, '恢复此版本', true)) return;
  const result = await repository.restoreRevision(context.kind, context.id, selectedRevision, context.expectedRevision);
  await readWorkspace(result.state);
  await render(currentRoute);
  toast('历史版本已恢复，前台已更新');
}
async function backupOperation(action) {
  const label = action === 'export-backup' ? '导出' : '校验';
  let file;
  if (action === 'validate-backup') {
    file = await chooseUpload('.tar,application/x-tar');
    if (!file) return;
    backupValidation = null;
  }
  try {
    let message;
    if (action === 'export-backup') {
      reportOperation('正在生成包含图片文件的完整备份…');
      const backup = await repository.exportBackup();
      const url = URL.createObjectURL(backup.blob), link = document.createElement('a');
      link.href = url; link.download = backup.filename;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      message = `完整备份已生成并开始下载：${backup.filename}`;
    } else {
      reportOperation('正在校验备份内容与文件哈希…');
      backupValidation = await repository.validateBackup(file);
      message = backupValidation.message || (backupValidation.importable ? '备份预检通过，可导入空数据库。' : `预检已完成，当前不可导入${backupValidation.reason ? `：${backupValidation.reason}` : '，请查看预检详情'}。`);
    }
    backupEvents.unshift({ action: label, status: 'completed', message, createdAt: new Date().toISOString() });
    backupEvents.splice(20);
    await render('recovery');
    toast(message, action === 'validate-backup' && !backupValidation.importable);
  } catch (error) {
    backupEvents.unshift({ action: label, status: 'failed', message: error.message || '操作未完成', createdAt: new Date().toISOString() });
    backupEvents.splice(20);
    await render('recovery');
    throw error;
  }
}

function syncQuickTagChips() {
  const activeSet = new Set(activePost?.data?.tags || []);
  document.querySelectorAll("#editor-quick-tags .quick-tag-chip").forEach((chip) => {
    const active = activeSet.has(chip.dataset.tag);
    chip.classList.toggle("active", active);
    chip.setAttribute("aria-pressed", String(active));
  });
}

async function promptMathFormula() {
  let katexLib = null;
  const content = `<form>${field("LaTeX 公式", "formula", "E = mc^2", { type: "textarea", required: true, rows: 3 })}${field(
    "显示方式",
    "mode",
    "block",
    {
      choices: [
        ["block", "独立公式块 ($$ ... $$)"],
        ["inline", "行内公式 ($ ... $)"],
      ],
    },
  )}<div class="math-preview-wrap"><small>实时排版预览</small><div id="math-live-preview" class="math-live-preview">正在加载公式引擎…</div></div></form>`;

  const pendingAsk = ask("插入数学公式", content, "插入公式");
  const formulaInput = dialog.querySelector('[name="formula"]');
  const modeSelect = dialog.querySelector('[name="mode"]');
  const previewBox = dialog.querySelector("#math-live-preview");

  const renderMath = async () => {
    if (!previewBox || !dialog.open) return;
    const raw = String(formulaInput?.value || "").trim();
    if (!raw) {
      previewBox.textContent = "输入 LaTeX 表达式即可实时预览…";
      return;
    }
    try {
      if (!katexLib) {
        const mod = await import("katex");
        katexLib = mod.default || mod;
      }
      if (!dialog.open) return;
      previewBox.innerHTML = katexLib.renderToString(raw, {
        displayMode: modeSelect?.value !== "inline",
        throwOnError: false,
        trust: false,
      });
    } catch {
      previewBox.textContent = raw;
    }
  };
  formulaInput?.addEventListener("input", renderMath);
  modeSelect?.addEventListener("change", renderMath);
  renderMath();

  return pendingAsk;
}

main.addEventListener("input", (event) => {
  if (saving) return;
  if (event.target.dataset.profileSearch) { filterProfileCatalog(event.target.dataset.profileSearch,event.target.value); return; }
  if (event.target.hasAttribute('data-profile-item')) return;
  if (event.target.closest("#article-form")) {
    gatherPost();
    markDirty();
    updateCharacterCount();
    if (event.target.id === "article-title" || event.target.id === "article-description") {
      resizeTitle();
    }
    if (editorMode === "split" || editorMode === "preview") {
      refreshLiveProof();
    }
    if (event.target.name === "tags") {
      syncQuickTagChips();
    }
  }
  if (event.target.closest("#settings-form")) {
    gatherSettings();
    markDirty();
    document.getElementById("settings-preview").innerHTML = settingsPreview(
      editingSettings,
      resolveImage,
      currentRoute.split("/")[1],
    );
    observeMedia();
  }
  if (event.target.id === "post-search") {
    selectedPosts.clear();
    focusedPostIndex = -1;
    filters.search = event.target.value;
    const filtered = filterPosts(data.posts, { ...filters, sort: filters.sort || "newest" });
    document.getElementById("post-table").innerHTML = postTable(
      filtered, selectedPosts,
    );
    document.getElementById("post-result-count").textContent =
      `共 ${filtered.length} 篇内容`;
    syncSelectionControls();
  }
  if (event.target.id === "media-search") {
    selectedMedia.clear();
    mediaSearch = event.target.value;
    document.getElementById("media-grid").innerHTML = mediaCards(
      data.media.filter((media) =>
        media.name.toLowerCase().includes(mediaSearch.toLowerCase()),
      ),
      selectedMedia,
    );
    syncSelectionControls();
    observeMedia();
  }
  if (event.target.id === "analytics-post-search") {
    analyticsState.search = event.target.value;
    renderAnalyticsTable();
  }
});
function renderAnalyticsTable() {
  const table = document.getElementById("analytics-post-table");
  if (table && analyticsState.data) {
    table.innerHTML = analyticsPostRows(analyticsState.data.posts, {
      search: analyticsState.search,
      origin: analyticsState.origin,
      sort: analyticsState.sort,
    });
  }
}
main.addEventListener("change", (event) => {
  if (saving) return;
  const target = event.target;
  if (target.dataset.profileSearch) return;
  if (target.id === "post-category") {
    selectedPosts.clear();
    focusedPostIndex = -1;
    filters.category = target.value || "";
    const filtered = filterPosts(data.posts, { ...filters, sort: filters.sort || "newest" });
    document.getElementById("post-table").innerHTML = postTable(filtered, selectedPosts);
    document.getElementById("post-result-count").textContent = `共 ${filtered.length} 篇内容`;
    syncSelectionControls();
    return;
  }
  if (target.id === "post-origin") {
    selectedPosts.clear();
    focusedPostIndex = -1;
    filters.origin = target.value || "";
    const filtered = filterPosts(data.posts, { ...filters, sort: filters.sort || "newest" });
    document.getElementById("post-table").innerHTML = postTable(filtered, selectedPosts);
    document.getElementById("post-result-count").textContent = `共 ${filtered.length} 篇内容`;
    syncSelectionControls();
    return;
  }
  if (target.id === "post-sort") {
    selectedPosts.clear();
    focusedPostIndex = -1;
    filters.sort = target.value || "newest";
    const filtered = filterPosts(data.posts, { ...filters, sort: filters.sort });
    document.getElementById("post-table").innerHTML = postTable(filtered, selectedPosts);
    document.getElementById("post-result-count").textContent = `共 ${filtered.length} 篇内容`;
    syncSelectionControls();
    return;
  }
  if (target.id === "analytics-post-origin") {
    analyticsState.origin = target.value || "";
    renderAnalyticsTable();
    return;
  }
  if (target.id === "analytics-post-sort") {
    analyticsState.sort = target.value || "totalViews";
    renderAnalyticsTable();
    return;
  }
  if (target.hasAttribute('data-profile-item')) {
    gatherSettings();
    try {
      editingSettings.about = toggleProfileItem(editingSettings.about,target.dataset.profileKind,target.dataset.profileItem,target.checked);
      markDirty();
      updateProfileControls(target.dataset.profileKind);
    } catch (error) { target.checked = !target.checked; showError(error); }
    return;
  }
  if (target.matches('[data-select-post],[data-select-media],[data-select-all]')) {
    const kind = target.dataset.selectAll || (target.hasAttribute('data-select-post') ? 'posts' : 'media');
    const selected = kind === 'posts' ? selectedPosts : selectedMedia, key = kind === 'posts' ? postKey : item => item.name;
    if (target.dataset.selectAll) {
      selected.clear();
      if (target.checked) {
        const items = selectionItems(kind).filter(item => !item.pendingDeletion);
        items.slice(0, 100).forEach(item => selected.add(key(item)));
        if (items.length > 100) toast('本次选择前 100 项，可筛选后继续分批处理');
      }
    } else {
      const value = kind === 'posts' ? target.dataset.selectPost : target.dataset.selectMedia;
      if (target.checked && selected.size >= 100) toast('每批最多选择 100 项', true);
      else if (target.checked) selected.add(value);
      else selected.delete(value);
    }
    syncSelectionControls();
    return;
  }
  if (event.target.closest("#settings-form")) {
    gatherSettings();
    markDirty();
    document.getElementById("settings-preview").innerHTML = settingsPreview(
      editingSettings,
      resolveImage,
      currentRoute.split("/")[1],
    );
    observeMedia();
  }
  if (event.target.closest("#article-form")) {
    gatherPost();
    markDirty();
    if (target.name === "origin") {
      const statusBox = document.getElementById("article-status");
      if (statusBox && activePost) statusBox.innerHTML = `${status(activePost)}${originBadge(activePost)}`;
    }
    refreshLiveProof();
  }
});
main.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target || saving) return;
  const action = target.dataset.action;
  if (direct && writeActions.has(action) && !canWrite()) {
    if (activePost) storeRecovery(true);
    if (action === 'new-post') {
      await go('editor/new');
      return;
    }
    const authenticated = await promptLogin({ reason: 'action' });
    if (!authenticated || !['save-post', 'publish-post'].includes(action)) return;
  }
  if (action === 'save-settings' && !settingsFormIsValid()) return;
  const mutation = [
    "save-post",
    "publish-post",
    "save-settings",
    "delete-post",
    "delete-media",
    "publish-release",
    "upload-media",
    "delete-posts-batch", "delete-media-batch", "refresh", "login", "logout",
    'restore-trash', 'restore-version', 'export-backup', 'validate-backup',
  ].includes(action);
  if (mutation) {
    setSaving(true);
    target.disabled = true;
  }
  try {
    if (action === "new-post") await go("editor/new");
    else if (action === "go-home") await go("settings/home");
    else if (action === "go-posts") await go("posts");
    else if (action === "go-analytics") await go("analytics");
    else if (action === "analytics-range") {
      const days = Number(target.dataset.days);
      if ([7, 30, 90].includes(days) && days !== analyticsState.days) {
        analyticsState.days = days;
        analyticsState.selectedDay = "";
        await loadAnalytics(true, viewRevision);
      }
    } else if (action === "toggle-analytics-ignore") {
      toggleLocalAnalyticsIgnore();
    } else if (action === "copy-notrack-link") {
      await copyNoTrackLink();
    } else if (action === "jump-outline") {
      const lineNum = Math.max(1, Number(target.dataset.line) || 1);
      const headingText = target.dataset.text || "";
      if (editorMode === "preview") {
        alignProofToSource(main, lineNum);
      } else if (editorMode === "markdown" || editorMode === "split") {
        jumpToMarkdownLine(lineNum);
        if (editorMode === "split") alignProofToSource(main, lineNum);
      } else {
        const headings = [...main.querySelectorAll("#editor-canvas h1, #editor-canvas h2, #editor-canvas h3")];
        const hit = headings.find((el) => el.textContent?.trim() === headingText);
        hit?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      if (activePost?.slug) {
        saveRecentWork(localStorage, config.repo || 'default', {
          slug: activePost.slug,
          status: activePost.status,
          title: activePost.data?.title || activePost.slug,
          section: headingText,
        });
      }
    } else if (action === "refresh-analytics") {
      if (!analyticsState.loading) await loadAnalytics(true, viewRevision);
    }
    else if (action === "edit-post")
      await go(`editor/${target.dataset.slug}/${target.dataset.status}`);
    else if (action === "filter-state") {
      selectedPosts.clear();
      filters.state = target.dataset.state;
      await render("posts");
    } else if (action === "reset-filter") {
      selectedPosts.clear();
      filters = { search: "", state: "all", category: "", tag: "", origin: "", sort: filters.sort || "newest" };
      await render("posts");
    } else if (action === "filter-category") {
      selectedPosts.clear();
      filters = {
        search: "",
        state: "all",
        category: target.dataset.category,
        tag: "",
        origin: "",
        sort: filters.sort || "newest",
      };
      await go("posts");
    } else if (action === "filter-tag") {
      selectedPosts.clear();
      filters = {
        search: "",
        state: "all",
        category: "",
        tag: target.dataset.tag,
        origin: "",
        sort: filters.sort || "newest",
      };
      await go("posts");
    } else if (action === "toggle-zen") {
      setZenMode(!zenMode);
    } else if (action === "suggest-slug") {
      if (activePost && !activePost.revision) {
        gatherPost();
        const nextSlug = suggestSlugFromTitle(activePost.data.title, activePost.data.pubDate);
        const slugInput = main.querySelector('[name="slug"]');
        if (slugInput) slugInput.value = nextSlug;
        activePost.slug = nextSlug;
        markDirty();
        toast("已根据文章标题生成路径");
      }
    } else if (action === "toggle-editor-tag") {
      const tag = target.dataset.tag;
      const tagInput = main.querySelector('[name="tags"]');
      if (tag && tagInput && activePost) {
        const current = parseTags(tagInput.value);
        let updated;
        if (current.includes(tag)) {
          updated = current.filter((item) => item !== tag);
        } else {
          if (current.length >= 20) {
            toast("最多可设置 20 个标签", true);
            return;
          }
          updated = [...current, tag];
        }
        tagInput.value = updated.join(", ");
        gatherPost();
        syncQuickTagChips();
        markDirty();
      }
    } else if (action === "insert-table") {
      await insertMarkdown("\n| 列标题 1 | 列标题 2 | 列标题 3 |\n| --- | --- | --- |\n| 内容 A | 内容 B | 内容 C |\n");
    } else if (action === "insert-divider") {
      await insertMarkdown("\n---\n");
    } else if (action === "copy-post-url") {
      const slug = target.dataset.slug || "";
      if (slug) {
        await navigator.clipboard.writeText(`${location.origin}/posts/${encodeURIComponent(slug)}`);
        toast("文章线上链接已复制");
      }
    } else if (action === "editor-mode") await changeMode(target.dataset.mode);
    else if (action === "format") await format(target.dataset.command);
    else if (action === "save-post") await saveArticle();
    else if (action === "publish-post") await saveArticle(true);
    else if (action === "save-settings") await saveConfiguration();
    else if (action === 'post-history' && direct) await go(`history/post/${target.dataset.slug}`);
    else if (action === 'settings-history' && direct) await go('history/settings/site');
    else if (action === 'restore-trash' && direct) await restoreTrashItem(target);
    else if (action === 'restore-version' && direct) await restoreHistoryVersion(target.dataset.revision);
    else if (['export-backup', 'validate-backup'].includes(action) && direct) await backupOperation(action);
    else if (action === "upload-media") {
      if (await upload()) await render(currentRoute);
    } else if (action === "copy-media") {
      const media = data.media.find(
        (media) => media.name === target.dataset.name,
      );
      await navigator.clipboard.writeText(publicPath(media));
      toast("图片地址已复制");
    } else if (action === 'clear-posts-selection' || action === 'clear-media-selection') {
      (action === 'clear-posts-selection' ? selectedPosts : selectedMedia).clear();
      syncSelectionControls();
    } else if (action === 'delete-posts-batch') {
      await deleteItems('posts', selectionItems('posts').filter(post => selectedPosts.has(postKey(post))));
    } else if (action === 'delete-media-batch') {
      await deleteItems('media', selectionItems('media').filter(media => selectedMedia.has(media.name)));
    } else if (action === "delete-media") {
      const media = data.media.find(
        (media) => media.name === target.dataset.name,
      );
      await deleteItems('media', [media]);
    } else if (action === "delete-post") {
      const post = data.posts.find(
        (post) =>
          post.slug === target.dataset.slug &&
          post.status === target.dataset.status,
      );
      await deleteItems('posts', [post]);
    } else if (["pick-cover", "insert-image", "pick-avatar", "pick-about-cover"].includes(action)) {
      const media = await chooseMedia(
        action === "pick-cover"
          ? "选择文章封面"
          : action === "pick-about-cover"
            ? "选择个人简介封面"
          : action === "pick-avatar"
            ? "选择头像"
            : "插入正文图片",
      );
      if (media) {
        const path = publicPath(media);
        if (action === "insert-image") {
          const alt = await ask(
            "图片说明",
            `<form>${field("图片替代文字", "alt", media.name, { hint: "帮助屏幕阅读器和图片加载失败时理解内容。" })}</form>`,
            "插入图片",
          );
          if (alt)
            await insertMarkdown(
              `\n![${String(alt.get("alt")).replace(/[\[\]\n]/g, "")}](${path})\n`,
            );
        } else if (action === "pick-cover") {
          activePost.data.coverImage = path;
          document.querySelector('[name="coverImage"]').value = path;
          document.getElementById("cover-picker").innerHTML =
            `<img src="${e(safeImage(media.url))}" alt="文章封面" />`;
          document.querySelector('[data-action="clear-cover"]').hidden = false;
          markDirty();
          refreshLiveProof();
        } else {
          const settingPath = action === "pick-about-cover" ? "about.coverImage" : "identity.avatar";
          setPath(editingSettings, settingPath, path);
          document.querySelector(`[name="${settingPath}"]`).value = path;
          document.getElementById("settings-preview").innerHTML =
            settingsPreview(editingSettings, resolveImage, currentRoute.split("/")[1]);
          observeMedia();
          markDirty();
        }
      }
    } else if (action === "clear-cover") {
      activePost.data.coverImage = "";
      document.querySelector('[name="coverImage"]').value = "";
      document.getElementById("cover-picker").innerHTML =
        icon("image") + "<span>从媒体库选择或上传</span>";
      target.hidden = true;
      markDirty();
      refreshLiveProof();
    } else if (action === "insert-math") {
      const result = await promptMathFormula();
      if (result)
        await insertMarkdown(
          result.get("mode") === "inline"
            ? `$${result.get("formula")}$`
            : `\n$$\n${result.get("formula")}\n$$\n`,
        );
    } else if (action === "insert-link") {
      const result = await ask(
        "插入链接",
        `<form>${field("显示文字", "label", "", { required: true })}${field("链接网址", "url", "https://", { required: true, type: "url" })}</form>`,
        "插入链接",
      );
      if (result) {
        const url = String(result.get("url"));
        if (!/^https?:\/\//i.test(url))
          throw new Error("链接需要使用 HTTP 或 HTTPS。");
        await insertMarkdown(
          `[${String(result.get("label")).replace(/[\[\]\n]/g, "")}](${url.replace(/[()\s]/g, (character) => encodeURIComponent(character))})`,
        );
      }
    } else if (action === "open-local-draft") {
      const targetRoute = target.dataset.route || "editor/new";
      await go(targetRoute);
    } else if (action === "restore-recovery") {
      pendingManualRecovery = false;
      activePost = { ...recovery, revision: activePost.revision };
      const restored = copy(activePost);
      editorGeneration++;
      if (editor) {
        await editor.destroy();
        editor = null;
      }
      editorMode = getPreferredEditorMode();
      main.innerHTML = editorView(
        restored,
        categories,
        config.local,
        resolveImage,
        { direct, knownTags: collectAllKnownTags(data.posts), zen: zenMode, mode: editorMode },
      );
      mountEditorProof();
      await mountEditor();
      updateCharacterCount();
      resizeTitle();
      markDirty();
      toast("已恢复编辑内容，请保存草稿");
    } else if (action === "discard-recovery") {
      if (currentRoute === "editor/new") {
        const confirmed = await ask(
          "清空本地暂存并新建空白稿？",
          '<p class="dialog-copy">该操作会清除浏览器中暂存的未保存草稿，不可恢复。</p>',
          "确认清空",
          true,
        );
        if (!confirmed) return;
        pendingManualRecovery = false;
        clearRecovery();
        dirty = false;
        await render("editor/new");
        return;
      }
      pendingManualRecovery = false;
      clearRecovery();
      document.getElementById("recovery-banner").hidden = true;
    } else if (action === "refresh") {
      await readWorkspace();
      await render(currentRoute);
      toast(loadError || "工作区状态已刷新", Boolean(loadError));
    } else if (action === "login") {
      await performLogin();
    } else if (action === "logout") {
      await repository.logout();
      trashData = { posts: [], media: [] };
      historyContext = null;
      backupValidation = null;
      backupEvents.length = 0;
      analyticsState.requestId += 1;
      analyticsState.data = null;
      analyticsState.loading = false;
      analyticsState.error = '';
      analyticsState.origin = '';
      analyticsState.selectedDay = '';
      overviewPulse = null;
      overviewPulseRequestId += 1;
      destroyAnalytics();
      data = {
        posts: [],
        media: [],
        settings: initialSettings,
        releases: [],
        connection: {},
      };
      await readWorkspace();
      await render(currentRoute);
      toast("已退出登录");
    } else if (action === "publish-release" && legacyGit) {
      const release = data.releases.find(
        (release) => String(release.id) === target.dataset.id,
      );
      if (
        await ask(
          "检查并发布这项变更？",
          '<p class="dialog-copy">检查通过后合并到生产分支，Cloudflare 随后构建站点。</p>',
          "检查并发布",
        )
      ) {
        const result = await publishWhenReady(repository,release,{onProgress:reportOperation});
        await readWorkspace(result.state);
        await render(currentRoute);
        toast("变更已合并，请在 Cloudflare 确认部署");
      }
    } else if (action === 'move-profile-item' || action === 'remove-profile-item' || action === 'add-about-tool') {
      gatherSettings();
      const kind = action === 'add-about-tool' ? 'tools' : target.dataset.kind;
      const index = Number(target.dataset.index);
      const field = kind === 'systems' ? 'operatingSystems' : 'tools';
      if (action === 'move-profile-item') editingSettings.about = moveProfileItem(editingSettings.about,kind,index,target.dataset.direction);
      else if (action === 'add-about-tool') {
        if (editingSettings.about.tools.length >= MAX_PROFILE_TOOLS) throw new Error(`技能与工具最多 ${MAX_PROFILE_TOOLS} 项。`);
        editingSettings.about.tools.push({name:'',icon:'code',description:''});
      } else editingSettings.about[field].splice(index,1);
      markDirty();
      updateProfileControls(kind);
      const next = action === 'move-profile-item' ? index + (target.dataset.direction === 'up' ? -1 : 1) : action === 'add-about-tool' ? editingSettings.about.tools.length - 1 : Math.min(index,editingSettings.about[field].length-1);
      const focus = action === 'add-about-tool'
        ? main.querySelector(`[name="about.tools.${next}.name"]`)
        : action === 'move-profile-item'
          ? main.querySelector(`[data-action="move-profile-item"][data-kind="${kind}"][data-index="${next}"][data-direction="${target.dataset.direction}"]:not(:disabled)`)
            || main.querySelector(`[data-action="move-profile-item"][data-kind="${kind}"][data-index="${next}"]:not(:disabled)`)
          : main.querySelector(`[data-action="remove-profile-item"][data-kind="${kind}"][data-index="${next}"]`)
            || main.querySelector(`[data-profile-search="${kind}"]`);
      focus?.focus();
    } else if (action === "select-accent") {
      editingSettings.appearance.accent = target.dataset.accent;
      markDirty();
      await render(currentRoute);
    } else if (
      [
        "add-social",
        "remove-social",
        "add-friend",
        "remove-friend",
        "move-nav",
      ].includes(action)
    ) {
      gatherSettings();
      const index = Number(target.dataset.index);
      if (action === "add-social")
        editingSettings.identity.socialLinks.push({
          label: "",
          url: "",
          icon: "link",
        });
      if (action === "remove-social")
        editingSettings.identity.socialLinks.splice(index, 1);
      if (action === "add-friend")
        editingSettings.friends.push({
          name: "",
          url: "",
          description: "",
          avatar: "",
        });
      if (action === "remove-friend") editingSettings.friends.splice(index, 1);
      if (action === "move-nav") {
        const next = index + Number(target.dataset.direction);
        if (next >= 0 && next < editingSettings.navigation.length)
          [
            editingSettings.navigation[index],
            editingSettings.navigation[next],
          ] = [
            editingSettings.navigation[next],
            editingSettings.navigation[index],
          ];
      }
      markDirty();
      await render(currentRoute);
    }
  } catch (error) {
    if (error?.status === 401 || error?.code === 'authentication') {
      if (activePost) storeRecovery(true);
      data.connection = { ...data.connection, authenticated: false, writable: false };
      overviewPulse = null;
      overviewPulseRequestId += 1;
      loadError = error.message || '登录会话已失效，请重新登录。';
      syncWriteAccess();
      const authenticated = await promptLogin({ reason: 'expired' });
      if (authenticated && ['save-post', 'publish-post'].includes(action)) {
        try {
          await saveArticle(action === 'publish-post');
          return;
        } catch (retryError) {
          showError(retryError);
          return;
        }
      }
      return;
    }
    showError(error);
  } finally {
    if (mutation) {
      setSaving(false);
      target.disabled = false;
      syncWriteAccess();
      syncSelectionControls();
      if (dirty) {
        document
          .getElementById("editor-save-state")
          ?.replaceChildren(document.createTextNode("有未保存的修改"));
        document
          .getElementById("settings-save-state")
          ?.replaceChildren(document.createTextNode("有未保存的配置"));
      }
    }
  }
});
window.addEventListener("beforeunload", (event) => {
  if (dirty) {
    storeRecovery();
    event.preventDefault();
  }
});
let routeRevision = 0;
window.addEventListener("hashchange", async () => {
  const route = location.hash.replace(/^#\/?/, "") || "overview";
  if (route === currentRoute) return;
  const revision = ++routeRevision;
  if (saving) {
    history.replaceState(null, "", `#/${currentRoute}`);
    return;
  }
  if (
    dirty &&
    !(currentRoute.startsWith("settings/") && route.startsWith("settings/"))
  ) {
    const confirmed = await ask(
      "离开当前工作区？",
      '<p class="dialog-copy">尚有未保存的修改。离开后可从浏览器恢复文章，但站点配置需要重新编辑。</p>',
      "放弃修改",
    );
    if (!confirmed) {
      history.replaceState(null, "", `#/${currentRoute}`);
      return;
    }
    storeRecovery();
    dirty = false;
  }
  if (revision !== routeRevision) return;
  try {
    await render(route);
  } catch (error) {
    showError(error);
  }
});
document.addEventListener("keydown", (event) => {
  if (event.altKey && event.key.toLowerCase() === "z" && activePost && !dialog.open) {
    event.preventDefault();
    setZenMode(!zenMode);
    return;
  }
  if (
    event.key === "Escape" &&
    zenMode &&
    !dialog.open &&
    !document.body.classList.contains("nav-visible")
  ) {
    setZenMode(false);
    return;
  }
  if (
    (event.metaKey || event.ctrlKey) &&
    event.key.toLowerCase() === "s" &&
    (activePost || editingSettings)
  ) {
    event.preventDefault();
    if (saving) return;
    if (!canWrite()) {
      if (activePost) storeRecovery(true);
      promptLogin({ reason: "action" }).then((ok) => {
        if (!ok || (!activePost && !settingsFormIsValid())) return;
        setSaving(true);
        (activePost ? saveArticle() : saveConfiguration())
          .catch(showError)
          .finally(() => {
            setSaving(false);
          });
      });
      return;
    }
    if (!activePost && !settingsFormIsValid()) return;
    setSaving(true);
    (activePost ? saveArticle() : saveConfiguration())
      .catch(async (error) => {
        if (error?.status === 401 || error?.code === "authentication") {
          if (activePost) storeRecovery(true);
          data.connection = { ...data.connection, authenticated: false, writable: false };
          if (await promptLogin({ reason: "expired" }) && activePost) {
            await saveArticle().catch(showError);
          }
          return;
        }
        showError(error);
      })
      .finally(() => {
        setSaving(false);
      });
    return;
  }
  if ((event.metaKey || event.ctrlKey) && document.activeElement?.id === "markdown-source") {
    const k = event.key.toLowerCase();
    if (k === "b") {
      event.preventDefault();
      format("bold");
      return;
    }
    if (k === "i") {
      event.preventDefault();
      format("italic");
      return;
    }
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    if (dialog.open) return;
    if (activePost && document.activeElement?.closest("#editor-canvas")) {
      main.querySelector('[data-action="insert-link"]')?.click();
      return;
    }
    if (commandDialog?.open) commandDialog.close();
    else openCommandPalette();
    return;
  }

  // 文章管理页键盘清单导航（避开输入控件、IME 组合状态、修饰键与模态框）
  if (
    currentRoute === "posts" &&
    !event.isComposing &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.altKey &&
    !dialog.open &&
    !commandDialog?.open
  ) {
    const activeEl = document.activeElement;
    const inInteractive = activeEl && (
      activeEl.matches('input, textarea, select, button, a, summary, [role="button"], [role="tab"]') ||
      activeEl.isContentEditable
    );
    if (!inInteractive) {
      const rows = [...main.querySelectorAll("#post-table [data-post-row]")];
      if (!rows.length) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        focusedPostIndex = focusedPostIndex < 0
          ? (event.key === "ArrowDown" ? 0 : rows.length - 1)
          : (focusedPostIndex + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
        rows.forEach((row, idx) => row.classList.toggle("is-focused", idx === focusedPostIndex));
        rows[focusedPostIndex]?.scrollIntoView({ block: "nearest" });
      } else if (event.key === "Enter" && focusedPostIndex >= 0 && rows[focusedPostIndex]) {
        event.preventDefault();
        const row = rows[focusedPostIndex];
        go(`editor/${row.dataset.slug}/${row.dataset.status}`);
      } else if (event.key === " " && focusedPostIndex >= 0 && rows[focusedPostIndex]) {
        event.preventDefault();
        const box = rows[focusedPostIndex].querySelector("[data-select-post]");
        if (box && !box.disabled) {
          box.checked = !box.checked;
          box.dispatchEvent(new Event("change", { bubbles: true }));
        }
      } else if (event.key === "Escape" && (selectedPosts.size > 0 || focusedPostIndex >= 0)) {
        event.preventDefault();
        selectedPosts.clear();
        focusedPostIndex = -1;
        rows.forEach((row) => row.classList.remove("is-focused"));
        syncSelectionControls();
      }
    }
  }
});
async function initialize() {
  document.getElementById("connection-chip")?.addEventListener("click", () => {
    if (!saving && !canWrite() && config.ready) {
      promptLogin({ reason: "welcome" });
    }
  });
  await readWorkspace();
  try {
    await render(location.hash.replace(/^#\/?/, "") || "overview");
  } catch (error) {
    showError(error);
  }
  if ((direct || !config.local) && !data.connection?.authenticated && config.ready && !loginPromptDismissed) {
    promptLogin({ reason: "welcome" });
  }
}
initialize();
