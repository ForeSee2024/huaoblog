import {
  escape as e,
  icon,
  button,
  empty,
  status,
  originBadge,
  date,
  size,
  safeImage,
  notice,
} from "./ui.js";
import { getPostOrigin, ORIGIN_DISPLAY } from "../utils/post-origin.js";
import {
  filterPosts,
  collectTaxonomy,
  summarizeWorkspace,
} from "./view-model.js";
import { postKey } from './bulk-model.js';

export const pageHeading = (title, description, actions = "", eyebrow = "") =>
  `<div class="page-heading"><div>${eyebrow ? `<p class="eyebrow">${e(eyebrow)}</p>` : ""}<h1>${e(title)}</h1>${description ? `<p>${e(description)}</p>` : ""}</div><div class="heading-actions">${actions}</div></div>`;

const editAttrs = (post) =>
  `data-slug="${e(post.slug)}" data-status="${e(post.status)}"`;

function formatShortTime(ts) {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleString("zh-CN", {
      hour12: false,
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function localDraftNoticeCard(localDrafts = []) {
  if (!localDrafts.length) return "";
  const lead = localDrafts[0];
  const savedTime = formatShortTime(lead.savedAt);
  const extraCount = localDrafts.length > 1 ? `（另有 ${localDrafts.length - 1} 篇本地暂存）` : "";
  return `<div class="notice" role="region" aria-label="浏览器本地未保存草稿提醒">
    ${icon("notebook")}
    <div style="flex:1;min-width:0">
      <strong>浏览器暂存 · ${e(lead.title)}${e(extraCount)}</strong>
      <p style="margin-top:4px;font-size:var(--fs-caption);color:var(--text-muted)">${e(lead.description || `已在本地安全保留未提交的草稿${savedTime ? `（${savedTime}）` : ""}，点击即可继续编辑并同步。`)}</p>
    </div>
    <button type="button" class="button primary" data-action="open-local-draft" data-route="${e(lead.route)}">${icon("edit")}继续编辑</button>
  </div>`;
}

function renderWritingDesk({
  localDrafts = [],
  recentWork = null,
  posts = [],
  counts,
  data,
  local,
  direct,
  analyticsIgnored,
}) {
  const leadLocal = localDrafts[0];
  const matchedRecent = recentWork
    ? posts.find((post) => post.slug === recentWork.slug && post.status === recentWork.status)
      || posts.find((post) => post.slug === recentWork.slug)
    : null;
  const fallbackDraft = [...posts]
    .filter((post) => post.status === "draft")
    .sort((a, b) => String(b.data.pubDate || "").localeCompare(String(a.data.pubDate || "")))[0] || null;

  let deskHtml = "";
  let deskState = "ready";
  let deskCornerIcon = "penLine";
  let deskCornerLabel = "就绪";
  if (leadLocal) {
    deskState = "warn";
    deskCornerIcon = "notebook";
    deskCornerLabel = "本地暂存";
    const savedTime = formatShortTime(leadLocal.savedAt);
    const extraCount = localDrafts.length > 1 ? ` · 另有 ${localDrafts.length - 1} 篇本地暂存` : "";
    deskHtml = `<div>
      <span class="desk-kicker is-warn">${icon("notebook")}浏览器本地暂存 · 尚未同步</span>
      <h1 class="desk-title">${e(leadLocal.title || "未命名草稿")}</h1>
      <p class="desk-excerpt">${e(leadLocal.description || "上次编辑内容已自动保留在浏览器本地，点击即可继续完成并同步云端。")}</p>
      <div class="desk-meta-row">
        ${savedTime ? `<span>暂存于 ${e(savedTime)}</span>` : ""}
        ${extraCount ? `<span>${e(extraCount.slice(3))}</span>` : ""}
      </div>
      <div class="desk-actions">
        <button type="button" class="button primary" data-action="open-local-draft" data-route="${e(leadLocal.route)}">${icon("edit")}继续编辑并保存</button>
        ${counts.drafts > 0 ? `<a class="button quiet" href="#/posts">查看全部草稿 (${counts.drafts})</a>` : ""}
      </div>
    </div>`;
  } else if (matchedRecent) {
    deskState = "draft";
    deskCornerIcon = "edit";
    deskCornerLabel = matchedRecent.status === "draft" ? "草稿续写" : "近期修订";
    const editedTime = formatShortTime(recentWork.updatedAt);
    const cat = matchedRecent.data.category || "未分类";
    deskHtml = `<div>
      <span class="desk-kicker">${icon("penLine")}继续上次写作</span>
      <h1 class="desk-title">${e(matchedRecent.data.title || "未命名草稿")}</h1>
      <p class="desk-excerpt">${e(matchedRecent.data.description || "继续完善上次停下的章节与思考。")}</p>
      <div class="desk-meta-row">
        ${status(matchedRecent)}
        ${originBadge(matchedRecent)}
        <span class="cat-inline" data-category="${e(cat)}"><span class="category-dot" aria-hidden="true"></span>${e(cat)}</span>
        ${recentWork.section ? `<span>上次章节：${e(recentWork.section)}</span>` : ""}
        ${editedTime ? `<span>最近打开 ${e(editedTime)}</span>` : ""}
      </div>
      <div class="desk-actions">
        <button type="button" class="button primary" data-action="edit-post" ${editAttrs(matchedRecent)}>${icon("edit")}继续编辑</button>
        <a class="button quiet" href="#/posts">全部稿件</a>
      </div>
    </div>`;
  } else if (fallbackDraft) {
    deskState = "draft";
    deskCornerIcon = "edit";
    deskCornerLabel = "待完成草稿";
    const cat = fallbackDraft.data.category || "未分类";
    deskHtml = `<div>
      <span class="desk-kicker">${icon("edit")}待完成草稿</span>
      <h1 class="desk-title">${e(fallbackDraft.data.title || "未命名草稿")}</h1>
      <p class="desk-excerpt">${e(fallbackDraft.data.description || "草稿仅在后台可见，确认内容与校样后再发布到前台。")}</p>
      <div class="desk-meta-row">
        ${status(fallbackDraft)}
        ${originBadge(fallbackDraft)}
        <span class="cat-inline" data-category="${e(cat)}"><span class="category-dot" aria-hidden="true"></span>${e(cat)}</span>
        <span>日期 ${e(date(fallbackDraft.data.pubDate))}</span>
      </div>
      <div class="desk-actions">
        <button type="button" class="button primary" data-action="edit-post" ${editAttrs(fallbackDraft)}>${icon("edit")}打开草稿</button>
        <a class="button quiet" href="#/posts">${counts.drafts > 1 ? `查看其他草稿 (${counts.drafts - 1})` : "查看全部稿件"}</a>
      </div>
    </div>`;
  } else {
    deskState = "ready";
    deskCornerIcon = "penLine";
    deskCornerLabel = "新建创作";
    deskHtml = `<div>
      <span class="desk-kicker">${icon("penLine")}创作台就绪</span>
      <h1 class="desk-title">记录下一次系统实践与实验观察</h1>
      <p class="desk-excerpt">当前没有未完成的草稿。直接开启一篇新稿件，或从下方挑选已发表文章继续修订。</p>
      <div class="desk-actions">
        <button type="button" class="button primary" data-action="new-post">${icon("penLine")}开始新稿件</button>
        <a class="button quiet" href="#/posts">浏览全部稿件</a>
      </div>
    </div>`;
  }

  const connected = local || data.connection?.authenticated;
  const statusRail = `<aside class="desk-status-rail" aria-label="站点与统计防护状态">
    <div class="desk-status-item">
      <span class="desk-status-label">内容服务</span>
      <span class="desk-status-value ${connected ? "is-ok" : "is-warn"}">${icon(connected ? "check" : "alert")}${connected ? (direct ? "直连内容库已就绪" : local ? "本地预览工作区" : "GitHub 仓库已连接") : "等待管理员登录"}</span>
    </div>
    <div class="desk-status-item">
      <span class="desk-status-label">访问统计防护</span>
      <span class="desk-status-value ${analyticsIgnored ? "is-ok" : "is-warn"}">${icon(analyticsIgnored ? "shieldCheck" : "shieldOff")}${analyticsIgnored ? "本机已免统计" : "本机当前计入统计"}</span>
    </div>
    <div class="desk-status-actions">
      <button type="button" class="text-link" data-action="toggle-analytics-ignore">${analyticsIgnored ? "恢复计入" : "开启免统计"}</button>
      ${direct ? `<a class="text-link" href="#/analytics">阅读趋势 ↗</a>` : ""}
      <a class="text-link" href="/" target="_blank" rel="noopener noreferrer">查看前台 ↗</a>
    </div>
  </aside>`;

  const cornerRibbon = `<span class="desk-corner is-${deskState}" aria-hidden="true">${icon(deskCornerIcon)}<span>${deskCornerLabel}</span></span>`;

  return `<section class="studio-desk is-${deskState}" aria-label="当前创作焦点">${cornerRibbon}${deskHtml}${statusRail}</section>`;
}

export function overview(
  data,
  local,
  { direct = false, localDrafts = [], analyticsIgnored = false, recentWork = null, pulse = null } = {},
) {
  const counts = summarizeWorkspace(data);
  const sorted = [...data.posts].sort((a, b) =>
    String(b.data.pubDate || "").localeCompare(String(a.data.pubDate || "")),
  );
  const latest = sorted.slice(0, 8);
  // 严格过滤已发表文章中的手写篇数，不把草稿混入已发表统计
  const publishedHandwritten = data.posts.filter(
    (post) => post.status === "published" && getPostOrigin(post) === "human",
  ).length;

  const todayViews = pulse ? `${pulse.todayViews}` : "—";
  const todaySub = pulse ? `今日访客 ${pulse.todayVisitors} 人` : direct ? "点击查看访问统计" : "仅直连模式统计";
  const rateVal = pulse ? pulse.completionLabel : "—";
  const rateSub = pulse ? `近 7 天共 ${pulse.rangeViews} 次浏览` : "近 7 天加权完读率";

  const pulseStrip = `<section class="studio-pulse-strip" id="studio-pulse-strip" aria-label="今日脉搏与馆藏">
    ${direct
      ? `<a class="pulse-cell" data-pulse-tone="views" href="#/analytics"><span class="pulse-cell-label">今日浏览</span><strong class="pulse-cell-value" id="pulse-today-views">${todayViews}</strong><span class="pulse-cell-sub" id="pulse-today-sub">${todaySub}</span></a>
         <a class="pulse-cell" data-pulse-tone="rate" href="#/analytics"><span class="pulse-cell-label">7 天完读率</span><strong class="pulse-cell-value" id="pulse-completion-rate">${rateVal}</strong><span class="pulse-cell-sub" id="pulse-completion-sub">${rateSub}</span></a>`
      : `<a class="pulse-cell" data-pulse-tone="views" href="#/media"><span class="pulse-cell-label">媒体资源</span><strong class="pulse-cell-value">${counts.media}</strong><span class="pulse-cell-sub">封面与正文图片</span></a>
         <a class="pulse-cell" data-pulse-tone="rate" href="#/settings/friends"><span class="pulse-cell-label">友情链接</span><strong class="pulse-cell-value">${counts.friends}</strong><span class="pulse-cell-sub">外部站点名录</span></a>`}
    <a class="pulse-cell" data-pulse-tone="posts" href="#/posts"><span class="pulse-cell-label">已发表文章</span><strong class="pulse-cell-value">${counts.published}</strong><span class="pulse-cell-sub">其中手写 ${publishedHandwritten} 篇</span></a>
    <a class="pulse-cell" data-pulse-tone="drafts" href="#/posts"><span class="pulse-cell-label">待完成草稿</span><strong class="pulse-cell-value">${counts.drafts}</strong><span class="pulse-cell-sub">${counts.drafts ? "仅后台可见" : "当前无积压"}</span></a>
  </section>`;

  const desk = renderWritingDesk({
    localDrafts,
    recentWork,
    posts: data.posts,
    counts,
    data,
    local,
    direct,
    analyticsIgnored,
  });

  const rows = latest.length
    ? latest
        .map((post) => {
          const cover = safeImage(post.data?.coverImage || "");
          return `<div class="manuscript-row">
            <div class="manuscript-main">
              ${cover ? `<span class="manuscript-thumb"><img src="${e(cover)}" alt="" loading="lazy" /></span>` : ""}
              <div class="manuscript-copy">
                <button type="button" class="manuscript-title-btn" data-action="edit-post" ${editAttrs(post)}>${e(post.data.title || "未命名草稿")}</button>
                <p class="manuscript-desc">${e(post.data.description || "暂无摘要。")}</p>
                <div class="manuscript-meta">
                  <span class="manuscript-date">${e(date(post.data.pubDate))}</span>
                  <span class="cat-inline" data-category="${e(post.data.category || "")}"><span class="category-dot" aria-hidden="true"></span>${e(post.data.category || "未设置分类")}</span>
                  ${originBadge(post)}
                  ${post.data.featured ? `<span class="badge published">精选</span>` : ""}
                </div>
              </div>
            </div>
            <div class="manuscript-end">
              ${status(post)}
              ${post.status === "published" ? `<a class="icon-button" href="/posts/${encodeURIComponent(post.slug)}" target="_blank" rel="noopener noreferrer" title="在前台打开文章" aria-label="在前台查看 ${e(post.data.title)}">${icon("external")}</a>` : ""}
            </div>
          </div>`;
        })
        .join("")
    : empty("还没有稿件", "点击左侧「新建文章」开启第一篇技术记录。", "new-post", "新建文章");

  const utilities = `<aside class="overview-utility-col" aria-label="快速入口">
    <section class="utility-group">
      <h2>工作区直达</h2>
      <div class="utility-links">
        ${direct ? `<button type="button" class="utility-link-btn" data-action="go-analytics"><span><strong>访问统计与阅读深度</strong><small>双轨时间轴、来源渠道与防误判规则</small></span>${icon("chevron")}</button>` : ""}
        <button type="button" class="utility-link-btn" data-action="upload-media"><span><strong>上传媒体资源</strong><small>支持批量拖拽上传图片素材（共 ${counts.media} 项）</small></span>${icon("chevron")}</button>
        <button type="button" class="utility-link-btn" data-action="go-home"><span><strong>首页与导航配置</strong><small>维护刊头引言、近期聚焦与导航顺序</small></span>${icon("chevron")}</button>
        <button type="button" class="utility-link-btn" data-action="copy-notrack-link"><span><strong>复制他机免统计链接</strong><small>在手机或其他浏览器打开一次即可免计入</small></span>${icon("link")}</button>
      </div>
    </section>
  </aside>`;

  return `${desk}${pulseStrip}<div class="studio-overview-body"><section><div class="section-bar"><h2>近期稿件</h2><a href="#/posts" class="text-link">全部稿件 (${data.posts.length}) ↗</a></div><div class="manuscript-list">${rows}</div></section>${utilities}</div>`;
}

export function bulkToolbar(kind, items, selected, key) {
  const available = items.filter((item) => !item.pendingDeletion);
  const count = available.filter((item) => selected.has(key(item))).length;
  return `<div class="bulk-toolbar ${count ? 'has-selection' : ''}"><label class="selection-label"><input type="checkbox" class="selection-checkbox" data-select-all="${kind}" aria-label="全选当前筛选结果" ${available.length && count === available.length ? 'checked' : ''} ${!available.length ? 'disabled data-locked="true"' : ''} /><span>全选当前结果${available.length > 100 ? '（最多100项）' : ''}</span></label><span class="selection-count" id="${kind}-selection-count" role="status">已选择 ${count} 项</span><div class="bulk-actions">${button('取消选择', `clear-${kind}-selection`, '', 'quiet', count ? '' : 'disabled')}${button('批量删除', `delete-${kind}-batch`, 'delete', 'danger', count ? '' : 'disabled')}</div></div>`;
}

export function postTable(posts, selected = new Set()) {
  if (!posts.length) {
    return empty(
      "没有符合条件的稿件",
      "尝试切换筛选条件或搜索其他关键词，也可以立即创建新草稿。",
      "new-post",
      "新建文章",
    );
  }
  return `<div class="table-header"><span></span><span>稿件</span><span class="table-category">分类</span><span>日期</span><span>状态</span><span>操作</span></div>${posts
    .map((post, idx) => {
      const cover = safeImage(post.data?.coverImage || "");
      return `<div class="table-row ${selected.has(postKey(post)) ? 'selected' : ''}" data-post-row="${idx}" data-slug="${e(post.slug)}" data-status="${e(post.status)}" data-post-key="${e(postKey(post))}">
        <input type="checkbox" class="selection-checkbox" data-select-post="${e(postKey(post))}" aria-label="选择${post.status === 'draft' ? '草稿' : '文章'} ${e(post.data.title || post.slug)}" ${selected.has(postKey(post)) ? 'checked' : ''} ${post.pendingDeletion ? 'disabled data-locked="true"' : ''} />
        <div class="table-content">
          <div class="table-post-main">
            ${cover ? `<span class="table-thumb"><img src="${e(cover)}" alt="" loading="lazy" /></span>` : ""}
            <div class="table-post-copy">
              <div class="table-title-line">
                <button type="button" class="table-title" data-action="edit-post" ${editAttrs(post)} ${post.pendingDeletion ? 'disabled' : ''}>${e(post.data.title || "未命名草稿")}</button>
                ${originBadge(post)}
                ${post.data.featured ? '<span class="badge published">精选</span>' : ''}
              </div>
              <p class="table-description">${e(post.data.description || post.slug)}</p>
            </div>
          </div>
        </div>
        <div class="table-category" data-category="${e(post.data.category || "")}"><span class="category-dot" aria-hidden="true"></span><span>${e(post.data.category || "未设置")}</span></div>
        <div class="table-date">${e(date(post.data.pubDate))}</div>
        <div class="table-state">${post.pendingDeletion ? '<span class="badge pending">待删除</span>' : status(post)}</div>
        <div class="table-actions">
          ${post.status === 'published' && !post.pendingDeletion ? `<a class="icon-button" href="/posts/${encodeURIComponent(post.slug)}" target="_blank" rel="noopener noreferrer" title="在前台查看" aria-label="在前台查看 ${e(post.data.title || post.slug)}">${icon("external")}</a><button type="button" class="icon-button" data-action="copy-post-url" data-slug="${e(post.slug)}" title="复制文章链接" aria-label="复制 ${e(post.data.title || post.slug)} 链接">${icon("link")}</button>` : ''}
          <button type="button" class="icon-button" data-action="edit-post" ${editAttrs(post)} ${post.pendingDeletion ? 'disabled' : ''} title="编辑" aria-label="编辑 ${e(post.data.title || "草稿")}">${icon("edit")}</button>
          <button type="button" class="icon-button" data-action="delete-post" ${editAttrs(post)} ${post.pendingDeletion ? 'disabled' : ''} title="${post.status === "draft" ? "删除草稿" : "移入回收站"}" aria-label="${post.status === "draft" ? "删除草稿" : "移除文章"} ${e(post.data.title || "")}">${icon("delete")}</button>
        </div>
      </div>`;
    })
    .join("")}`;
}

export function postsView(data, filters, selected = new Set(), { localDrafts = [], categories = [] } = {}) {
  const counts = summarizeWorkspace(data);
  const sortValue = filters.sort || "newest";
  const originValue = filters.origin || "";
  const categoryValue = filters.category || "";
  const originCounts = data.posts.reduce(
    (acc, post) => {
      acc[getPostOrigin(post)] += 1;
      return acc;
    },
    { human: 0, ai: 0 },
  );
  const knownCategories = [...new Set([...categories, ...data.posts.map((p) => p.data?.category).filter(Boolean)])];
  const filtered = filterPosts(data.posts, { ...filters, sort: sortValue });
  const originChoices = [
    ["", `全部来源 (${data.posts.length})`],
    ["human", `${ORIGIN_DISPLAY.human.adminLabel} (${originCounts.human})`],
    ["ai", `${ORIGIN_DISPLAY.ai.adminLabel} (${originCounts.ai})`],
  ];
  const sortChoices = [
    ["newest", "按日期最新"],
    ["oldest", "按日期最早"],
    ["title", "按标题名称"],
  ];
  return `${pageHeading("文章管理", "支持 ↑/↓ 键盘浏览、Enter 打开编辑、Space 勾选批量处理。")}
  ${localDraftNoticeCard(localDrafts)}
  <div class="filter-toolbar">
    <div class="tabs" role="tablist" aria-label="文章状态">${[
      ["all", "全部", data.posts.length],
      ["published", "已发表", counts.published],
      ["draft", "草稿", counts.drafts],
    ]
      .map(
        ([state, label, total]) =>
          `<button type="button" role="tab" aria-selected="${filters.state === state}" data-action="filter-state" data-state="${state}">${label}<small>${total}</small></button>`,
      )
      .join("")}</div>
    <div class="filter-toolbar-right">
      <label class="search-field">${icon("search")}<input id="post-search" type="search" placeholder="搜索标题、摘要或标签…" aria-label="搜索文章" value="${e(filters.search)}" /></label>
      ${knownCategories.length ? `<label class="analytics-sort-label"><span class="sr-only">文章分类</span><select id="post-category" aria-label="按分类筛选"><option value="">全部分类</option>${knownCategories.map((cat) => `<option value="${e(cat)}" ${cat === categoryValue ? "selected" : ""}>${e(cat)}</option>`).join("")}</select></label>` : ""}
      <label class="analytics-sort-label"><span class="sr-only">创作来源</span><select id="post-origin" aria-label="创作来源筛选">${originChoices.map(([val, text]) => `<option value="${val}" ${val === originValue ? "selected" : ""}>${e(text)}</option>`).join("")}</select></label>
      <label class="analytics-sort-label"><span class="sr-only">文章排序</span><select id="post-sort" aria-label="文章排序">${sortChoices.map(([val, text]) => `<option value="${val}" ${val === sortValue ? "selected" : ""}>${text}</option>`).join("")}</select></label>
    </div>
  </div>
  ${filters.category || filters.tag ? `<div class="active-filter-banner">${notice(`正在筛选：${filters.category || `#${filters.tag}`}`)}${button("清除筛选", "reset-filter", "", "quiet")}</div>` : ""}
  <div id="posts-bulk">${bulkToolbar('posts', filtered, selected, postKey)}</div>
  <div class="post-table" id="post-table">${postTable(filtered, selected)}</div>
  <div class="table-footer"><span id="post-result-count">共 ${filtered.length} 篇内容</span><span>${data.connection?.mode === 'database' ? '草稿仅在后台可见，删除内容可从回收站恢复' : '草稿与待删除变更分别管理'}</span></div>`;
}

export function taxonomyView(data, categories) {
  const counts = collectTaxonomy(data.posts);
  return `${pageHeading("分类与标签", "分类建立知识体系，标签联系交叉主题。")}${notice("统计来自已发表文章。分类和标签在文章的发布设置中维护。")}
  <div class="taxonomy-grid"><section><div class="section-bar"><h2>知识体系分类</h2><small>${categories.length} 个分类</small></div>${categories.map((category) => `<div class="taxonomy-row" data-category="${e(category)}"><div class="cat-inline"><span class="category-dot" aria-hidden="true"></span><strong>${e(category)}</strong><small>${counts.categories[category] || 0} 篇</small></div>${button("管理文章", "filter-category", "chevron", "quiet", `data-category="${e(category)}"`)}</div>`).join("")}</section><section><div class="section-bar"><h2>技术与研究标签</h2><small>${Object.keys(counts.tags).length} 个标签</small></div><div class="tag-cloud">${
    Object.entries(counts.tags)
      .map(
        ([tag, total]) =>
          `<button type="button" data-action="filter-tag" data-tag="${e(tag)}">${e(tag)} <small>· ${total}</small></button>`,
      )
      .join("") ||
    '<p class="section-copy">发布文章后，这里会自动显示标签。</p>'
  }</div><div class="section-bar" style="margin-top:32px"><h2>连载系列</h2></div>${
    Object.entries(counts.series)
      .map(
        ([name, total]) =>
          `<div class="taxonomy-row"><strong>${e(name)}</strong><small>${total} 篇</small></div>`,
      )
      .join("") ||
    '<p class="section-copy" style="margin-top:16px">在文章中填写系列名称，可以把连续的探索集中展示。</p>'
  }</section></div>`;
}

export function mediaView(data, search = "", selected = new Set()) {
  const media = data.media.filter((item) =>
    item.name.toLowerCase().includes(search.toLowerCase()),
  );
  return `${pageHeading("媒体资源", "管理文章封面、正文图片和站点素材。", button("上传图片", "upload-media", "upload", "primary"))}
  <div class="media-dropzone" id="media-dropzone" data-action="upload-media" role="button" tabindex="0" aria-label="点击或拖拽图片上传">
    ${icon("upload")}
    <div><strong>拖拽一张或多张图片到这里上传</strong><small>也可点击直接选择本地图片 · 支持 JPG、PNG、WebP、GIF、AVIF（单张 ≤ 10 MB）</small></div>
  </div>
  <div class="filter-toolbar"><span class="section-copy">${data.media.length} 项资源</span><label class="search-field">${icon("search")}<input id="media-search" type="search" placeholder="搜索文件名称…" aria-label="搜索媒体" value="${e(search)}" /></label></div><div id="media-bulk">${bulkToolbar('media', media, selected, (item) => item.name)}</div><div id="media-grid" class="media-grid">${mediaCards(media, selected)}</div><p class="upload-note">文章或站点仍在使用的图片受引用保护，不能直接删除。</p>`;
}

export function mediaCards(media, selected = new Set()) {
  return media.length
    ? media
        .map(
          (item) =>
            `<article class="media-item ${selected.has(item.name) ? 'selected' : ''}"><label class="media-selection"><input type="checkbox" class="selection-checkbox" data-select-media="${e(item.name)}" aria-label="选择图片 ${e(item.name)}" ${selected.has(item.name) ? 'checked' : ''} ${item.pendingDeletion ? 'disabled data-locked="true"' : ''} /></label><div class="media-image"><img data-preview-media="${e(item.name)}" src="${e(safeImage(item.url))}" loading="lazy" alt="${e(item.name)}" /></div><div class="media-details"><strong title="${e(item.name)}">${e(item.name)}</strong><small>${size(item.size)} ${item.pendingDeletion ? '· 待删除' : ''}</small></div><div class="media-actions"><button type="button" class="icon-button" data-action="copy-media" data-name="${e(item.name)}" title="复制图片地址" aria-label="复制 ${e(item.name)} 的地址">${icon("copy")}</button><button type="button" class="icon-button" data-action="delete-media" data-name="${e(item.name)}" ${item.pendingDeletion ? 'disabled' : ''} title="删除图片" aria-label="删除图片 ${e(item.name)}">${icon("delete")}</button></div></article>`,
        )
        .join("")
    : empty(
        "媒体库还是空的",
        "上传你的第一张图片，之后可以在文章或站点配置中选择它。",
        "upload-media",
        "上传图片",
        "image",
      );
}

export function connectionView(data, config, loadError = "", options = {}) {
  if (config.backend === 'api') return directConnectionView(data, config, loadError, options);
  const repoUrl = config.repo ? `https://github.com/${config.repo}` : "";
  return `${pageHeading("发布与连接", "检查内容发布进度，以及 GitHub 与 Cloudflare 的连接配置。", button("刷新状态", "refresh", "refresh", "secondary"))}${loadError ? notice(loadError, "error") : ""}
  <div class="connection-grid"><section class="settings-section"><div class="connection-detail">${icon(config.local ? "folder" : "github")}<div><h2>${config.local ? "本地内容工作区" : "GitHub 内容仓库"}</h2><p>${config.local ? "内容保存在当前项目，本地预览自动更新" : config.repo || "尚未配置内容仓库"}</p></div></div><dl class="config-list"><div><dt>当前模式</dt><dd>${config.local ? "本地编辑" : "生产管理"}</dd></div><div><dt>内容状态</dt><dd>${loadError ? "连接未完成" : "已连接"}</dd></div><div><dt>生产分支</dt><dd><code>${e(config.branch)}</code></dd></div><div><dt>GitHub 仓库</dt><dd>${repoUrl ? `<a class="text-link" href="${e(repoUrl)}" target="_blank" rel="noopener noreferrer">${e(config.repo)}${icon("external")}</a>` : "未配置 CMS_REPO"}</dd></div><div><dt>授权服务</dt><dd>${config.ready && !config.local ? e(config.authUrl) : "上线时配置 CMS_AUTH_URL"}</dd></div></dl><div style="margin-top:20px">${!config.local && config.ready ? button(data.connection?.authenticated ? "退出登录" : "使用 GitHub 登录", data.connection?.authenticated ? "logout" : "login", data.connection?.authenticated ? "logout" : "github", "primary") : config.local ? '<p class="section-copy">本地工作区无需登录。生产环境通过 GitHub 授权，凭据不写入站点配置。</p>' : notice("配置 CMS_REPO、CMS_AUTH_URL、SITE_URL 并重新构建后，即可使用 GitHub 登录。")}</div></section>
  <section class="settings-section"><div class="connection-detail">${icon("cloud")}<div><h2>Cloudflare Pages</h2><p>${config.local ? "等待生产部署配置" : "由仓库提交触发构建"}</p></div></div><dl class="config-list"><div><dt>站点地址</dt><dd>${e(config.siteUrl || "未配置 SITE_URL")}</dd></div><div><dt>构建命令</dt><dd><code>npm run check && npm test && npm run build</code></dd></div><div><dt>输出目录</dt><dd><code>dist</code></dd></div><div><dt>Node 版本</dt><dd><code>24</code></dd></div><div><dt>实时部署状态</dt><dd>在 Cloudflare 控制台确认</dd></div></dl><a class="text-link" style="margin-top:20px" href="https://dash.cloudflare.com/" target="_blank" rel="noopener noreferrer">打开 Cloudflare 控制台${icon("external")}</a><p class="field-hint">域名与密钥在部署服务中配置；这里显示内容和连接状态。</p></section></div>
  <section><div class="section-bar"><h2>待发布变更</h2><small>${data.releases.length} 项</small></div>${data.releases.length ? data.releases.map((release) => `<div class="release-row"><div><h3>${e(release.title)}</h3><p>${e(release.branch)} · ${release.state === "merged" ? "已合并，等待部署确认" : release.state === "draft" ? "草稿分支" : "等待检查与合并"}</p></div><div class="release-actions"><a class="button secondary" href="${e(release.url)}" target="_blank" rel="noopener noreferrer">查看变更${icon("external")}</a>${release.state === "review" ? button("检查并发布", "publish-release", "cloud", "primary", `data-id="${e(release.id)}"`) : ""}</div></div>`).join("") : empty("当前没有待发布变更", config.local ? "本地点击发布会更新当前前台；部署后，待审核的 GitHub 变更会显示在这里。" : "保存文章或配置后，可以在这里检查并发布变更。", "", "", "check")}</section>`;
}

function directConnectionView(data, config, loadError, { analyticsIgnored = false } = {}) {
  const connection = data.connection || {}, authenticated = connection.authenticated === true;
  const login = config.ready ? button(authenticated ? '退出登录' : '使用 GitHub 登录', authenticated ? 'logout' : 'login', authenticated ? 'logout' : 'github', 'primary') : notice('请检查授权服务与站点地址配置。', 'error');
  return `${pageHeading('内容服务', '发布文章、删除内容和保存配置后，前台立即更新。', button('刷新状态', 'refresh', 'refresh'))}${loadError ? notice(loadError, 'error') : ''}<div class="connection-grid"><section class="settings-section"><div class="connection-detail">${icon('folder')}<div><h2>内容数据库</h2><p>${e(connection.label || (authenticated ? '管理会话已连接' : '等待管理员登录'))}</p></div></div><dl class="config-list"><div><dt>内容状态</dt><dd>${authenticated ? connection.writable ? '可编辑' : '只读' : '尚未登录'}</dd></div><div><dt>管理员</dt><dd>${e(connection.user?.login || (authenticated ? '本站管理员' : '等待 GitHub 授权'))}</dd></div><div><dt>站点地址</dt><dd>${e(config.siteUrl)}</dd></div><div><dt>本机访问统计</dt><dd>${analyticsIgnored ? '已排除本设备（换节点不计入）' : '正在计入访问统计'}</dd></div></dl><div class="connection-actions">${login}${button(analyticsIgnored ? '恢复本机统计' : '排除本机统计', 'toggle-analytics-ignore', analyticsIgnored ? 'shieldOff' : 'shieldCheck', 'secondary')}</div><p class="field-hint">管理会话保存在本站安全 Cookie 中，有效期 365 天并在使用后台时自动续期，主动退出后失效。</p></section><section class="settings-section"><div class="connection-detail">${icon('clock')}<div><h2>恢复与备份</h2><p>保留修改前的版本和已删除内容。</p></div></div><p class="section-copy">在文章和站点配置中查看历史版本；在回收站找回内容，或下载包含图片文件的完整备份。</p><div class="connection-actions"><a class="button secondary" href="#/recovery">打开恢复与备份${icon('chevron')}</a>${button('复制手机/他机免统计链接', 'copy-notrack-link', 'link', 'quiet')}</div></section></div>`;
}
