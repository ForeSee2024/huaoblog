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
  `<div class="page-heading"><div>${eyebrow ? `<p class="eyebrow">${e(eyebrow)}</p>` : ""}<h1>${e(title)}</h1><p>${e(description)}</p></div><div class="heading-actions">${actions}</div></div>`;
const editAttrs = (post) =>
  `data-slug="${e(post.slug)}" data-status="${e(post.status)}"`;

function localDraftNoticeCard(localDrafts = []) {
  if (!localDrafts.length) return "";
  const lead = localDrafts[0];
  const savedTime = lead.savedAt ? new Date(lead.savedAt).toLocaleString("zh-CN", { hour12: false, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const extraCount = localDrafts.length > 1 ? `（另有 ${localDrafts.length - 1} 篇本地暂存）` : "";
  return `<div class="continue-draft-card local-recovery-card" role="region" aria-label="浏览器本地未保存草稿提醒"><div class="continue-draft-copy"><span class="card-kicker kicker-amber">${icon("notebook")}浏览器暂存 · 尚未同步</span><strong>${e(lead.title)}${e(extraCount)}</strong><p>${e(lead.description || `已在浏览器本地安全保留上次未提交的草稿${savedTime ? `（暂存时间 ${savedTime}）` : ""}，点击「继续编辑并保存」即可同步云端。`)}</p></div><button type="button" class="button primary" data-action="open-local-draft" data-route="${e(lead.route)}">${icon("edit")}继续编辑并保存</button></div>`;
}

function postThumbnail(post, compact = false) {
  const cover = safeImage(post.data?.coverImage || "");
  if (cover) {
    return `<span class="post-thumb ${compact ? "is-compact" : ""}"><img src="${e(cover)}" alt="" loading="lazy" width="${compact ? 54 : 64}" height="${compact ? 40 : 48}" /></span>`;
  }
  const isHuman = getPostOrigin(post) === "human";
  return `<span class="post-thumb is-fallback ${compact ? "is-compact" : ""} ${isHuman ? "is-human" : ""}" aria-hidden="true">${icon(isHuman ? "penLine" : "posts")}</span>`;
}

export function overview(data, local, { direct = false, localDrafts = [], analyticsIgnored = false } = {}) {
  const counts = summarizeWorkspace(data);
  const sorted = [...data.posts].sort((a, b) =>
    String(b.data.pubDate || "").localeCompare(String(a.data.pubDate || "")),
  );
  const latest = sorted.slice(0, 6);
  const recentDraft = sorted.find((post) => post.status === "draft");
  const handwrittenCount = data.posts.filter((post) => getPostOrigin(post) === "human").length;
  const metrics = [
    ["已发表文章", counts.published, `其中手写 ${handwrittenCount} 篇`, "posts", "#/posts"],
    ["待完成草稿", counts.drafts, counts.drafts ? "点击前往继续完善" : "当前无积压草稿", "edit", "#/posts"],
    ["媒体资源", counts.media, "封面与正文图片素材", "image", "#/media"],
    ["友情链接", counts.friends, "友链与外部连接", "globe", "#/settings/friends"],
  ];
  const draftBanner = recentDraft
    ? `<div class="continue-draft-card"><div class="continue-draft-copy"><span class="card-kicker">${icon("penLine")}继续上次写作</span><strong>${e(recentDraft.data.title || "未命名草稿")}</strong><p>${e(recentDraft.data.description || `上次日期：${date(recentDraft.data.pubDate)} · 点击继续编辑未发布的草稿`)}</p></div><button type="button" class="button primary" data-action="edit-post" ${editAttrs(recentDraft)}>${icon("edit")}继续写作</button></div>`
    : "";

  const authorLabel = data.settings?.identity?.author || data.settings?.identity?.brand || "站长";
  return `${pageHeading("内容总览", `欢迎回来，${authorLabel}。这里是你的内容创作与站点运营工作台。`, button("新建文章", "new-post", "penLine", "primary"))}
  ${localDraftNoticeCard(localDrafts)}
  <div class="metric-strip">${metrics.map(([label, value, hint, glyph, href]) => `<a class="metric" href="${href}"><div class="metric-top"><span class="metric-icon">${icon(glyph)}</span><span class="metric-label">${label}</span></div><strong>${value}</strong><small>${hint}</small></a>`).join("")}</div>
  ${draftBanner}
  <div class="overview-grid"><section class="studio-panel"><div class="section-bar"><h2>最近的文章</h2><a href="#/posts" class="button quiet">管理全部${icon("chevron")}</a></div><div class="recent-list">${latest.length ? latest.map((post) => `<div class="recent-row">${postThumbnail(post)}<div class="recent-copy"><button type="button" data-action="edit-post" ${editAttrs(post)}>${e(post.data.title || "未命名草稿")}</button><p>${e(post.data.description || "还没有填写摘要，继续完善这篇文章。")}</p><div class="row-meta"><span class="meta-pill">${e(post.data.category || "未设置分类")}</span><span class="meta-date">${e(date(post.data.pubDate))}</span>${originBadge(post)}${post.data.featured ? `<span class="badge published">精选</span>` : ""}</div></div><div class="recent-row-end">${status(post)}${post.status === "published" ? `<a class="icon-button" href="/posts/${encodeURIComponent(post.slug)}" target="_blank" rel="noopener noreferrer" title="在前台打开文章" aria-label="在前台查看 ${e(post.data.title)}">${icon("external")}</a>` : ""}</div></div>`).join("") : empty("开始你的第一篇文章", "把一次实践、一段思考，整理成可以再次阅读的记录。", "new-post", "新建文章")}</div>
  </section><aside class="overview-aside"><section class="side-section studio-panel"><h2>常用操作</h2><div class="quick-actions">${[
    ["new-post", "penLine", "开始写作", "分栏预览、专注模式与大纲跳转"],
    ...(direct ? [["go-analytics", "chart", "访问统计看板", "阅读趋势、来源渠道与防误判控制"]] : []),
    ["go-home", "home", "首页与导航", "调整引言文案、公告条与导航项"],
    ["upload-media", "upload", "上传媒体素材", "批量拖拽上传封面与正文图片"],
  ]
    .map(
      ([action, glyph, title, copy]) =>
        `<button type="button" class="quick-action" data-action="${action}"><span class="quick-action-icon">${icon(glyph)}</span><span><strong>${title}</strong><small>${copy}</small></span>${icon("chevron")}</button>`,
    )
    .join("")}</div></section>
  <section class="side-section studio-panel"><h2>我的站点</h2><div class="site-mini"><div class="site-mini-brand"><img src="${e(safeImage(data.settings.identity.avatar) || "/favicon.svg")}" width="36" height="36" alt="" /><div><strong>${e(data.settings.identity.brand)}</strong><small>${local ? "本地预览模式" : direct ? "实时直连内容库" : "静态站点工作区"}</small></div></div><p>${e(data.settings.identity.description)}</p><div class="site-mini-foot"><span class="track-pill ${analyticsIgnored ? "is-safe" : ""}">${icon(analyticsIgnored ? "shieldCheck" : "activity")}${analyticsIgnored ? "本机已免统计" : "本机计入统计"}</span><a class="text-link" href="/" target="_blank" rel="noopener noreferrer">查看前台${icon("external")}</a></div></div></section>
  <section class="side-section studio-panel"><h2>发布工作流</h2><p class="section-copy">${direct ? "草稿仅在后台可见。发布文章或保存配置后，前台立即更新；删除内容可从回收站随时找回。" : local ? "保存草稿后继续编辑，确认内容与预览后发布。站点配置保存后，本地前台会自动更新。" : "草稿与配置提交到 GitHub 分支，通过检查后合并；Cloudflare 随后构建站点。"}</p><a class="text-link" style="margin-top:14px" href="#/connection">查看${direct ? '内容服务状态' : '发布与连接'}${icon("chevron")}</a></section></aside></div>`;
}
export function bulkToolbar(kind, items, selected, key) {
  const available = items.filter(item => !item.pendingDeletion);
  const count = available.filter(item => selected.has(key(item))).length;
  return `<div class="bulk-toolbar ${count ? 'has-selection' : ''}"><label class="selection-label"><input type="checkbox" class="selection-checkbox" data-select-all="${kind}" aria-label="全选当前筛选结果" ${available.length && count === available.length ? 'checked' : ''} ${!available.length ? 'disabled data-locked="true"' : ''} /><span>全选当前结果${available.length > 100 ? '（最多100项）' : ''}</span></label><span class="selection-count" id="${kind}-selection-count" role="status">已选择 ${count} 项</span><div class="bulk-actions">${button('取消选择', `clear-${kind}-selection`, '', 'quiet', count ? '' : 'disabled')}${button('批量删除', `delete-${kind}-batch`, 'delete', 'danger', count ? '' : 'disabled')}</div></div>`;
}
export function postTable(posts, selected = new Set()) {
  if (!posts.length)
    return empty(
      "没有符合条件的文章",
      "试试切换筛选条件或搜索其他关键词，也可以立即创建新草稿。",
      "new-post",
      "新建文章",
    );
  return `<div class="table-header"><span></span><span>文章</span><span class="table-category">分类</span><span>文章日期</span><span>状态</span><span>操作</span></div>${posts.map((post) => `<div class="table-row ${selected.has(postKey(post)) ? 'selected' : ''}"><input type="checkbox" class="selection-checkbox" data-select-post="${e(postKey(post))}" aria-label="选择${post.status === 'draft' ? '草稿' : '文章'} ${e(post.data.title || post.slug)}" ${selected.has(postKey(post)) ? 'checked' : ''} ${post.pendingDeletion ? 'disabled data-locked="true"' : ''} /><div class="table-content"><div class="table-post-main">${postThumbnail(post, true)}<div class="table-post-copy"><div class="table-title-line"><button type="button" class="table-title" data-action="edit-post" ${editAttrs(post)} ${post.pendingDeletion ? 'disabled' : ''}>${e(post.data.title || "未命名草稿")}</button>${originBadge(post)}${post.data.featured ? '<span class="badge published">精选</span>' : ''}</div><p class="table-description">${e(post.data.description || post.slug)}</p></div></div></div><div class="table-category"><span class="meta-pill">${e(post.data.category || "未设置")}</span></div><div class="table-date">${e(date(post.data.pubDate))}</div><div class="table-state">${post.pendingDeletion ? '<span class="badge pending">待删除</span>' : status(post)}</div><div class="table-actions">${post.status === 'published' && !post.pendingDeletion ? `<a class="icon-button" href="/posts/${encodeURIComponent(post.slug)}" target="_blank" rel="noopener noreferrer" title="在前台查看" aria-label="在前台查看 ${e(post.data.title || post.slug)}">${icon("external")}</a><button type="button" class="icon-button" data-action="copy-post-url" data-slug="${e(post.slug)}" title="复制文章链接" aria-label="复制 ${e(post.data.title || post.slug)} 链接">${icon("link")}</button>` : ''}<button type="button" class="icon-button" data-action="edit-post" ${editAttrs(post)} ${post.pendingDeletion ? 'disabled' : ''} title="编辑" aria-label="编辑 ${e(post.data.title || "草稿")}">${icon("edit")}</button><button type="button" class="icon-button" data-action="delete-post" ${editAttrs(post)} ${post.pendingDeletion ? 'disabled' : ''} title="${post.status === "draft" ? "删除草稿" : "移入回收站"}" aria-label="${post.status === "draft" ? "删除草稿" : "移除文章"} ${e(post.data.title || "")}">${icon("delete")}</button></div></div>`).join("")}`;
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
  return `${pageHeading("文章管理", "管理已发表内容、草稿与创作来源，支持按分类与关键词实时筛选。", button("新建文章", "new-post", "penLine", "primary"))}
  ${localDraftNoticeCard(localDrafts)}
  <div class="filter-toolbar"><div class="tabs" role="tablist" aria-label="文章状态">${[
    ["all", "全部", data.posts.length],
    ["published", "已发表", counts.published],
    ["draft", "草稿", counts.drafts],
  ]
    .map(
      ([state, label, total]) =>
        `<button type="button" role="tab" aria-selected="${filters.state === state}" data-action="filter-state" data-state="${state}">${label}<small>${total}</small></button>`,
    )
    .join(
      "",
    )}</div><div class="filter-toolbar-right"><label class="search-field">${icon("search")}<input id="post-search" type="search" placeholder="搜索标题、摘要或标签…" aria-label="搜索文章" value="${e(filters.search)}" /></label>${knownCategories.length ? `<label class="analytics-sort-label"><span class="sr-only">文章分类</span><select id="post-category" aria-label="按分类筛选"><option value="">全部分类</option>${knownCategories.map((cat) => `<option value="${e(cat)}" ${cat === categoryValue ? "selected" : ""}>${e(cat)}</option>`).join("")}</select></label>` : ""}<label class="analytics-sort-label"><span class="sr-only">创作来源</span><select id="post-origin" aria-label="创作来源筛选">${originChoices.map(([val, text]) => `<option value="${val}" ${val === originValue ? "selected" : ""}>${e(text)}</option>`).join("")}</select></label><label class="analytics-sort-label"><span class="sr-only">文章排序</span><select id="post-sort" aria-label="文章排序">${sortChoices.map(([val, text]) => `<option value="${val}" ${val === sortValue ? "selected" : ""}>${text}</option>`).join("")}</select></label></div></div>
  ${filters.category || filters.tag ? `<div class="active-filter-banner">${notice(`正在筛选：${filters.category || `#${filters.tag}`}`)}${button("清除筛选", "reset-filter", "", "quiet")}</div>` : ""}<div id="posts-bulk">${bulkToolbar('posts', filtered, selected, postKey)}</div><div class="post-table" id="post-table">${postTable(filtered, selected)}</div><div class="table-footer"><span id="post-result-count">共 ${filtered.length} 篇内容</span><span>${data.connection?.mode === 'database' ? '草稿仅在后台可见，删除内容可从回收站恢复' : '草稿与待删除变更分别管理'}</span></div>`;
}
export function taxonomyView(data, categories) {
  const counts = collectTaxonomy(data.posts);
  return `${pageHeading("分类与标签", "分类建立知识体系，标签联系交叉主题。")}${notice("统计来自已发表文章。分类和标签在文章的发布设置中维护。")}
  <div class="taxonomy-grid"><section><div class="section-bar"><h2>知识体系分类</h2><small>${categories.length} 个分类</small></div>${categories.map((category) => `<div class="taxonomy-row"><div><strong>${e(category)}</strong><small>${counts.categories[category] || 0} 篇</small></div>${button("管理文章", "filter-category", "chevron", "quiet", `data-category="${e(category)}"`)}</div>`).join("")}</section><section><div class="section-bar"><h2>技术与研究标签</h2><small>${Object.keys(counts.tags).length} 个标签</small></div><div class="tag-cloud">${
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
  <div class="filter-toolbar"><span class="section-copy">${data.media.length} 项资源</span><label class="search-field">${icon("search")}<input id="media-search" type="search" placeholder="搜索文件名称…" aria-label="搜索媒体" value="${e(search)}" /></label></div><div id="media-bulk">${bulkToolbar('media', media, selected, item => item.name)}</div><div id="media-grid" class="media-grid">${mediaCards(media, selected)}</div><p class="upload-note">文章或站点仍在使用的图片受引用保护，不能直接删除。</p>`;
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
