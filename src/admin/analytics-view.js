import { escape as e, icon, button, empty, notice, originBadge } from './ui.js';
import { pageHeading } from './views.js';

export function formatDuration(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  if (!value) return '—';
  if (value < 60) return `${value} 秒`;
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  if (minutes < 60) return rest ? `${minutes} 分 ${rest} 秒` : `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const remainMinutes = minutes % 60;
  return remainMinutes ? `${hours} 小时 ${remainMinutes} 分` : `${hours} 小时`;
}

export function formatPercent(rate) {
  const clamped = Math.max(0, Math.min(1, Number(rate) || 0));
  return `${Math.round(clamped * 100)}%`;
}

export function filterAndSortAnalyticsPosts(posts = [], { search = '', origin = '', sort = 'totalViews' } = {}) {
  const query = String(search || '').trim().toLowerCase();
  const filtered = posts.filter(item => {
    if (origin && item.origin !== origin) return false;
    if (!query) return true;
    return (
      String(item.title || '').toLowerCase().includes(query)
      || String(item.slug || '').toLowerCase().includes(query)
      || String(item.category || '').toLowerCase().includes(query)
    );
  });

  const sorters = {
    totalViews: (a, b) => (b.totalViews - a.totalViews) || (b.totalVisitors - a.totalVisitors) || String(b.pubDate).localeCompare(String(a.pubDate)),
    rangeViews: (a, b) => (b.rangeViews - a.rangeViews) || (b.rangeVisitors - a.rangeVisitors) || (b.totalViews - a.totalViews),
    completionRate: (a, b) => (b.completionRate - a.completionRate) || (b.completedReads - a.completedReads) || (b.totalVisitors - a.totalVisitors),
    avgReadSeconds: (a, b) => (b.avgReadSeconds - a.avgReadSeconds) || (b.totalViews - a.totalViews),
  };
  return filtered.sort(Object.hasOwn(sorters, sort) ? sorters[sort] : sorters.totalViews);
}

// Match the server's lifetime denominator, but only for the requested dates.
// One visitor can read several articles on a day. Site UV is not this divisor.
export function getRangeCompletionRate(report) {
  let visitors = 0;
  let completed = 0;
  for (const post of report?.posts || []) {
    const { rangeVisitors: count, rangeCompletedReads: reads } = post;
    if (!Number.isFinite(count) || count < 0 || !Number.isFinite(reads) || reads < 0) return null;
    visitors += count;
    completed += reads;
  }
  return visitors ? Math.min(1, completed / visitors) : null;
}

const count = value => Number.isFinite(value) && value >= 0 ? value.toLocaleString('zh-CN') : '—';
const rateText = rate => Number.isFinite(rate) ? formatPercent(rate) : '—';
const amount = value => Number.isFinite(value) && value > 0 ? value : 0;
const ratio = value => Math.min(1, amount(value));
const round = value => Number(value.toFixed(5));

function dayValues(item, spoken = false) {
  const duration = formatDuration(item.avgReadSeconds);
  return [
    `浏览${spoken ? ' PV' : ''} ${count(item.views)} 次`,
    `访客${spoken ? ' UV' : ''} ${count(item.visitors)} 人`,
    `完读 ${count(item.completedReads)} 次`,
    spoken && duration === '—' ? '暂无平均停留数据' : `平均停留 ${duration}`,
  ];
}

export function analyticsDaySummary(item) {
  if (!item) return '';
  return `<strong>${e(item.day)}</strong>${dayValues(item).map(value => `<span>${e(value)}</span>`).join('')}`;
}

function dailyChart(daily = [], selectedDay = '') {
  if (!daily.length) return '<p class="analytics-note">所选时段暂无逐日数据。</p>';
  const n = daily.length;
  const selected = daily.findIndex(item => item.day === selectedDay);
  const current = selected < 0 ? n - 1 : selected;
  const traffic = Math.max(...daily.map(item => Math.max(amount(item.views), amount(item.visitors))));
  const seconds = Math.max(...daily.map(item => amount(item.avgReadSeconds)));
  // One coordinate system for both tracks. Only the Y scale changes.
  const x = i => i * 10 + 5;
  const height = (value, peak) => peak ? round(amount(value) / peak * 100) : 0;
  // Gradients share each bar's own bounding box. Keep the SVG heights and
  // baseline exact even when a bar is shorter than its corner radius.
  const pvPaint = `<defs>
    <linearGradient id="studio-pv-fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="var(--pv-ink)"/>
      <stop offset="1" stop-color="var(--pv-base)"/>
    </linearGradient>
  </defs>`;
  const pv = daily.map((item, i) => {
    const h = height(item.views, traffic);
    return `<rect class="analytics-pv" fill="url(#studio-pv-fill)" rx=".65" ry="2.4" x="${x(i) - 3.5}" y="${round(100 - h)}" width="7" height="${h}"/>`;
  }).join('');
  const uvY = item => round(100 - height(item.visitors, traffic));
  const uv = n === 1 ? `3,${uvY(daily[0])} 7,${uvY(daily[0])}`
    : daily.map((item, i) => `${x(i)},${uvY(item)}`).join(' ');
  const duration = daily.map((item, i) => {
    const h = height(item.avgReadSeconds, seconds);
    return `<rect class="analytics-duration" rx=".45" ry="2" x="${x(i) - 2}" y="${round(100 - h)}" width="4" height="${h}"/>`;
  }).join('');
  function track(key, peak, marks) {
    return `<div class="analytics-track" data-analytics-track="${key}" aria-hidden="true">
      <span class="analytics-y-max">${peak || ''}</span><span class="analytics-y-min">0</span>
      <svg class="analytics-trend-svg" viewBox="0 0 ${n * 10} 100" preserveAspectRatio="none">${marks}</svg>
    </div>`;
  }
  // A thin outline keeps the UV line distinct even where it crosses PV.
  const line = traffic ? `<polyline class="analytics-uv-edge" vector-effect="non-scaling-stroke" points="${uv}"/>
    <polyline class="analytics-uv" vector-effect="non-scaling-stroke" points="${uv}"/>` : '';
  const points = daily.map((item, i) => {
    const label = [item.day, ...dayValues(item, true)].join('，');
    return `<button type="button" data-action="analytics-day" data-day="${e(item.day)}" aria-label="${e(label)}"
      style="--uv-position:${uvY(item) / 100}" aria-pressed="${i === selected}" tabindex="${i === current ? 0 : -1}"></button>`;
  }).join('');
  const ticks = [...new Set([0, Math.floor((n - 1) / 2), n - 1])].map(i =>
    `<time datetime="${e(daily[i].day)}" style="left:${round((i + .5) / n * 100)}%">${e(daily[i].day.slice(5))}</time>`).join('');
  return `<div class="analytics-trend" data-analytics-trend>
    <div class="analytics-legend">
      <span>浏览 PV</span><span>访客 UV</span><span>平均停留（秒）</span>
      <small data-analytics-pin>${selected < 0 ? '点击固定日期' : '已固定 · 再次点击解除'}</small>
    </div>
    <div class="analytics-readout">
      <button type="button" data-analytics-step="-1" aria-label="前一天" ${current === 0 ? 'disabled' : ''}>←</button>
      <div class="analytics-day-detail" id="analytics-day-detail" aria-live="polite" aria-atomic="true">${analyticsDaySummary(daily[current])}</div>
      <button type="button" data-analytics-step="1" aria-label="后一天" ${current === n - 1 ? 'disabled' : ''}>→</button>
    </div>
    <div class="analytics-plot" data-analytics-plot data-has-traffic="${traffic > 0}" style="--days:${n};--cursor:${round((current + .5) / n * 100)}%">
      ${track('traffic', traffic, pvPaint + pv + line)}
      ${track('duration', seconds, duration)}
      <span data-analytics-cursor aria-hidden="true"><svg viewBox="0 0 12 8" width="12" height="8"><path d="M1 1 6 6 11 1" stroke="currentColor" stroke-width="1.5" fill="none"/></svg></span>
      <div class="analytics-targets" role="group" aria-label="按日查看，左右方向键切换，Home 和 End 到首尾，Esc 取消固定">${points}</div>
      <div class="analytics-axis" aria-hidden="true">${ticks}</div>
    </div>
  </div>`;
}

function hourlyChart(hourly = []) {
  const byHour = new Map(hourly.map(item => [Number(item.hour), item]));
  const hours = Array.from({ length: 24 }, (_, i) => ({
    hour: String(i).padStart(2, '0'), views: amount(byHour.get(i)?.views), visitors: amount(byHour.get(i)?.visitors),
  }));
  const peak = Math.max(...hours.map(item => item.views));
  return `<div class="analytics-hours">
    <h3>24 小时活跃时段分布 <small>北京时间 · 按浏览量着色</small></h3>
    <div class="analytics-heat" aria-hidden="true">${hours.map(item => {
      const intensity = peak ? round(item.views / peak * 100) : 0;
      return `<span style="--heat:${intensity}%" data-active="${item.views > 0}" title="${item.hour} 时 · ${item.views} 次浏览 · ${item.visitors} 人次"><i></i>${item.hour}</span>`;
    }).join('')}</div>
    <details><summary>${peak ? `高峰 ${hours.filter(item => item.views === peak).map(item => item.hour).join('、')} 时 · ${count(peak)} 次浏览` : '暂无时段记录'} · 查看逐时数据</summary>
      <ul>${hours.map(item => `<li>${item.hour} 时　${count(item.views)} 次 / ${count(item.visitors)} 人次</li>`).join('')}</ul>
    </details>
  </div>`;
}

function dimensions(dims) {
  return `<div class="analytics-dimensions">${[
    ['来源域名', 'referrers'], ['地区', 'countries'], ['设备', 'devices'],
    ['操作系统', 'os'], ['浏览器', 'browsers'],
  ].map(([label, key]) => `<div data-dimension="${key}"><h3>${label}</h3>
    ${dims[key]?.length ? `<ol>${dims[key].map(item => `<li>
      <span>${e(item.label)}</span><b>${rateText(item.ratio)}</b>
      <small>${count(item.visitors)} 人次 · ${count(item.views)} 次浏览</small>
      <i aria-hidden="true" style="width:${round(100 * ratio(item.ratio))}%"></i>
    </li>`).join('')}</ol>` : '<p class="analytics-note">暂无记录</p>'}
  </div>`).join('')}</div>`;
}

function meter(rate) {
  if (!Number.isFinite(rate)) return '—';
  return `<span class="analytics-meter" aria-hidden="true"><i style="width:${round(ratio(rate) * 100)}%"></i></span>${formatPercent(rate)}`;
}

function originComparison(items = []) {
  return `<section class="analytics-section">
    <h2>不同创作形式阅读表现</h2>
    <p class="analytics-note">仅统计当前已发表文章的累计数据。逐篇汇总访客，同一读者阅读多篇会分别计入。</p>
    <div class="analytics-origins">${items.map(item => `<div>
      <h3>${originBadge({ origin: item.key })} <small>${count(item.postsCount)} 篇</small></h3>
      <dl><div><dt>累计浏览</dt><dd>${count(item.totalViews)}</dd></div>
      <div><dt>访客人次</dt><dd>${count(item.totalVisitors)}</dd></div>
      <div><dt>平均停留</dt><dd>${formatDuration(item.avgReadSeconds)}</dd></div>
      <div><dt>完读率</dt><dd>${meter(item.totalVisitors ? item.completionRate : null)}</dd></div></dl>
    </div>`).join('') || '<p class="analytics-note">暂无创作形式数据。</p>'}</div>
  </section>`;
}

function periodCells(views, visitors, seconds, reads, rate) {
  return `<td>${count(views)}<small>${count(visitors)} 人次</small></td>
    <td>${formatDuration(seconds)}<small>${count(reads)} 次完读</small></td>
    <td>${meter(visitors ? rate : null)}</td>`;
}

export function analyticsPostRows(posts = [], options = {}) {
  const ordered = filterAndSortAnalyticsPosts(posts, options);
  if (!ordered.length) return empty('没有匹配的文章记录', '调整筛选条件，或等待文章产生阅读数据。', '', '', 'chart');
  const cols = '<th scope="col">浏览 / 访客</th><th scope="col">停留 / 完读</th><th scope="col">完读率</th>';
  return `<table aria-label="文章近期和累计阅读明细">
    <colgroup span="1"></colgroup><colgroup span="3"></colgroup><colgroup span="3"></colgroup>
    <thead><tr><th scope="col" rowspan="2">文章 · ${ordered.length} 篇</th>
      <th scope="colgroup" colspan="3">近期</th><th scope="colgroup" colspan="3">累计</th></tr>
      <tr>${cols}${cols}</tr></thead>
    <tbody>${ordered.map(post => {
      const title = post.status === 'published'
        ? `<button type="button" data-action="edit-post" data-slug="${e(post.slug)}" data-status="published">${e(post.title)}</button>`
        : e(post.title);
      const state = post.status === 'published' ? '' : post.status === 'archived' ? '已进回收站' : '已清除';
      return `<tr><th scope="row">${title}<small><span class="analytics-category" data-category="${e(post.category || '')}">${e(post.category || '未分类')}</span> ${e(String(post.pubDate || '').slice(0, 10))}
        ${post.origin ? originBadge(post) : ''} ${state}</small></th>
        ${periodCells(post.rangeViews, post.rangeVisitors, post.rangeAvgReadSeconds, post.rangeCompletedReads, post.rangeCompletionRate)}
        ${periodCells(post.totalViews, post.totalVisitors, post.avgReadSeconds, post.completedReads, post.completionRate)}
      </tr>`;
    }).join('')}</tbody></table>`;
}

function guard(ignored) {
  return `<div class="analytics-guard">
    <strong>${icon(ignored ? 'shieldCheck' : 'shieldOff')}${ignored ? '本设备已排除统计' : '本设备未开启免统计'}</strong>
    ${button(ignored ? '恢复计入本机' : '开启本机免统计', 'toggle-analytics-ignore', '', 'secondary')}
    ${button('复制他机免统计链接', 'copy-notrack-link', 'link', 'quiet')}
    <details><summary>访客识别与防误判规则</summary>
      <p>优先使用第一方访客标识。单日地区与设备画像按首次有效记录归属。缺少标识时，服务端在 45 分钟内尝试归并环境特征相符的访问。</p>
      <p>同一目标的浏览计数有 30 分钟冷却期，单篇每日有效停留最多 30 分钟。免统计仅对已设置的浏览器生效，清除 Cookie 后需重新确认。</p>
    </details>
  </div>`;
}

function metrics(report, days) {
  const s = report.summary || {};
  const known = amount(s.newVisitors) + amount(s.returningVisitors);
  const data = [
    ['今日浏览 (PV)', count(s.todayViews), `今日访客 ${count(s.todayVisitors)} 人`],
    [`近 ${days} 天浏览`, count(s.rangeViews), `访客 ${count(s.rangeVisitors)} 人·天`],
    [`近 ${days} 天文章完读率`, rateText(getRangeCompletionRate(report)), '按文章访客人次加权'],
    ['全站累计浏览', count(s.totalViews), `访客 ${count(s.totalVisitors)} 人·天`],
  ];
  return `<dl class="analytics-metrics">${data.map(([label, value, hint]) =>
    `<div><dt>${label}</dt><dd>${value}<small>${hint}</small></dd></div>`).join('')}</dl>
    <p class="analytics-note">累计文章阅读　平均停留 ${formatDuration(s.avgReadSeconds)} · 完读 ${count(s.totalCompletedReads)} 次 · 完读率 ${rateText(s.postVisitors === 0 ? null : s.completionRate)}</p>
    ${known ? `<p class="analytics-note">近 ${days} 天　新访 ${count(s.newVisitors)} · 回访 ${count(s.returningVisitors)} · 已识别访客中回访占 ${rateText(s.returnRate)}</p>` : ''}`;
}

function postDetails(posts, days, state) {
  const choices = (list, value) => list.map(([key, label]) =>
    `<option value="${key}"${value === key ? ' selected' : ''}>${label}</option>`).join('');
  return `<section class="analytics-section">
    <h2>文章阅读明细</h2>
    <p class="analytics-note">近期指近 ${days} 天。访客按文章逐日去重，完读率为完读次数除以访客人次。缺少样本显示「—」。</p>
    <div class="analytics-filters">
      <input type="search" id="analytics-post-search" aria-label="筛选文章阅读统计" value="${e(state.search || '')}" placeholder="搜索文章标题、路径或分类" />
      <select id="analytics-post-origin" aria-label="文章创作形式筛选">${choices([
        ['', '全部形式'], ['human', '手写'], ['ai', '整理'],
      ], state.origin)}</select>
      <select id="analytics-post-sort" aria-label="文章统计排序">${choices([
        ['totalViews', '累计浏览量'], ['rangeViews', '近期浏览量'],
        ['completionRate', '累计完读率'], ['avgReadSeconds', '累计平均停留'],
      ], state.sort)}</select>
    </div>
    <div id="analytics-post-table" class="analytics-table" tabindex="0" role="region" aria-label="文章明细，可横向滚动">${analyticsPostRows(posts, state)}</div>
  </section>`;
}

function pageDetails(pages = [], days) {
  if (!pages.length) return '';
  return `<section class="analytics-section">
    <h2>主要页面浏览分布</h2>
    <div class="analytics-table" tabindex="0" role="region" aria-label="主要页面浏览与访客，可横向滚动">
      <table><thead><tr><th scope="col">页面</th><th scope="col">近 ${days} 天浏览 / 访客</th><th scope="col">累计浏览 / 访客</th></tr></thead>
      <tbody>${pages.map(page => `<tr><th scope="row">${e(page.label)}<small>${e(page.path)}</small></th>
        <td>${count(page.rangeViews)}<small>${count(page.rangeVisitors)} 人·天</small></td>
        <td>${count(page.totalViews)}<small>${count(page.totalVisitors)} 人·天</small></td></tr>`).join('')}</tbody></table>
    </div>
  </section>`;
}

export function analyticsView(report, state = {}) {
  const ranges = [7, 30, 90];
  const requested = Number(state.days ?? report?.rangeDays);
  const days = ranges.includes(requested) ? requested : 30;
  const controls = ranges.map(n =>
    `<button type="button" aria-pressed="${days === n}" data-action="analytics-range" data-days="${n}">近 ${n} 天</button>`).join('');
  const actions = `<div class="analytics-range" role="group" aria-label="统计时间范围">${controls}</div>${button('刷新数据', 'refresh-analytics', 'refresh', 'quiet', state.loading ? 'disabled' : '')}`;
  const heading = pageHeading('访问统计', '按北京时间逐日汇总，访客在每日内去重。', actions);
  // A failed range change must never relabel a cached 30-day report as 7 days.
  const mismatch = report?.rangeDays != null && Number(report.rangeDays) !== days;
  if (!report || mismatch) {
    if (state.loading) return `${heading}<div class="loading-state" role="status">正在汇总访问与阅读数据…</div>`;
    if (state.error || mismatch) return heading + notice(state.error || '所选日期范围的数据尚未载入。', 'error');
    return heading + empty('请先登录管理员账号', '登录后即可查看访问统计与文章阅读深度。', 'login', '使用 GitHub 登录', 'chart');
  }

  const dims = report.dimensions || {};
  return `${heading}
  <div class="studio-analytics" aria-busy="${Boolean(state.loading)}">
    ${state.error ? notice(state.error, 'error') : ''}
    ${guard(state.analyticsIgnored)}
    ${metrics(report, days)}
    <section class="analytics-section">
      <h2>访问与阅读趋势 <small>近 ${days} 天</small></h2>
      ${dailyChart(report.daily, state.selectedDay)}
      ${report.summary?.rangeViews === 0 ? '<p class="analytics-note">这段时间暂无浏览记录。</p>' : ''}
      ${hourlyChart(dims.hourly)}
    </section>
    <section class="analytics-section">
      <h2>受众与来源 <small>近 ${days} 天</small></h2>
      <p class="analytics-note">各维度分别排序，显示访客占比与浏览次数。</p>
      ${dimensions(dims)}
    </section>
    ${originComparison(report.originBreakdown)}
    ${postDetails(report.posts || [], days, state)}
    ${pageDetails(report.pages, days)}
  </div>`;
}
