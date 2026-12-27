import { escape as e, icon } from './ui.js';
import { getPostOrigin, ORIGIN_DISPLAY } from '../utils/post-origin.js';

/** 构建后台全局命令面板条目（导航、快捷操作、文章直达、外观与统计防护）。 */
export function buildCommandItems({
  posts = [],
  direct = false,
  theme = 'dark',
  analyticsIgnored = false,
} = {}) {
  const navItems = [
    { id: 'action:new-post', group: '快速创作', title: '新建文章', subtitle: '打开空白编辑画布开始写作', glyph: 'penLine', keywords: 'new write post xinjian xiezuo', kind: 'action', action: 'new-post' },
    { id: 'route:overview', group: '工作台导航', title: '内容总览', subtitle: '查看工作台核心指标与近期内容', glyph: 'overview', keywords: 'overview home dashboard zonglan', kind: 'route', route: 'overview' },
    { id: 'route:posts', group: '工作台导航', title: '文章管理', subtitle: `管理全部 ${posts.length} 篇已发表文章与草稿`, glyph: 'posts', keywords: 'posts articles list wenzhang', kind: 'route', route: 'posts' },
    ...(direct ? [{ id: 'route:analytics', group: '工作台导航', title: '访问统计', subtitle: '查看阅读趋势、来源渠道与完读深度', glyph: 'chart', keywords: 'analytics stats views tongji', kind: 'route', route: 'analytics' }] : []),
    { id: 'route:taxonomy', group: '工作台导航', title: '分类与标签', subtitle: '整理知识体系分类、标签与连载系列', glyph: 'tags', keywords: 'taxonomy category tag fenlei biaoqian', kind: 'route', route: 'taxonomy' },
    { id: 'route:media', group: '工作台导航', title: '媒体资源', subtitle: '上传、检索或清理封面与正文图片', glyph: 'image', keywords: 'media image upload tupian', kind: 'route', route: 'media' },
    { id: 'route:settings/general', group: '站点配置', title: '站点信息与配置', subtitle: '维护品牌名称、首页文案与导航链接', glyph: 'settings', keywords: 'settings general config peizhi', kind: 'route', route: 'settings/general' },
    { id: 'route:settings/appearance', group: '站点配置', title: '外观与默认主题', subtitle: '调整前台默认明暗模式与主题色', glyph: 'palette', keywords: 'appearance theme color waiguan zhuti', kind: 'route', route: 'settings/appearance' },
    { id: 'route:settings/about', group: '站点配置', title: '关于与友链管理', subtitle: '维护个人简介、技术栈与友情链接', glyph: 'globe', keywords: 'about friends guanyu youlian', kind: 'route', route: 'settings/about' },
    { id: 'route:connection', group: '站点配置', title: direct ? '内容与连接状态' : '发布与连接', subtitle: '检查管理员会话与服务连接状态', glyph: 'cloud', keywords: 'connection auth session lianjie', kind: 'route', route: 'connection' },
    ...(direct ? [{ id: 'route:recovery', group: '站点配置', title: '恢复与备份', subtitle: '找回回收站内容或导出完整备份', glyph: 'clock', keywords: 'recovery trash backup huishouzhan beifen', kind: 'route', route: 'recovery' }] : []),
  ];

  const utilItems = [
    {
      id: 'util:toggle-theme',
      group: '偏好与防护',
      title: theme === 'dark' ? '切换为浅色工作台' : '切换为深色工作台',
      subtitle: '即时切换当前后台明暗视觉风格',
      glyph: theme === 'dark' ? 'sun' : 'moon',
      keywords: 'theme dark light qiehuan mingan',
      kind: 'command',
      command: 'toggle-theme',
    },
    {
      id: 'util:toggle-ignore',
      group: '偏好与防护',
      title: analyticsIgnored ? '恢复计入本机前台访问' : '开启本机访问免统计',
      subtitle: analyticsIgnored ? '当前设备访问前台已被自动忽略，换节点也不会误计' : '排除当前浏览器的前台访问，换代理节点不计入访客',
      glyph: analyticsIgnored ? 'shieldOff' : 'shieldCheck',
      keywords: 'analytics ignore notrack proxy node miantongji',
      kind: 'command',
      command: 'toggle-analytics-ignore',
    },
    {
      id: 'util:copy-notrack',
      group: '偏好与防护',
      title: '复制免统计直达链接',
      subtitle: '在手机或其他浏览器打开一次即可永久排除统计',
      glyph: 'link',
      keywords: 'copy notrack link phone device',
      kind: 'command',
      command: 'copy-notrack-link',
    },
  ];

  const postItems = [...posts]
    .sort((a, b) => String(b.data?.pubDate || '').localeCompare(String(a.data?.pubDate || '')))
    .map(post => {
      const origin = ORIGIN_DISPLAY[getPostOrigin(post)]?.adminLabel || '';
      const statusLabel = post.status === 'published' ? '已发表' : '草稿';
      return {
        id: `post:${post.status}:${post.slug}`,
        group: '打开文章编辑',
        title: post.data?.title || '未命名草稿',
        subtitle: `${statusLabel} · ${post.data?.category || '未分类'} · ${origin}`,
        glyph: post.status === 'draft' ? 'edit' : 'posts',
        keywords: `${post.data?.title || ''} ${post.data?.description || ''} ${post.slug} ${(post.data?.tags || []).join(' ')} ${post.data?.category || ''}`,
        kind: 'route',
        route: `editor/${post.slug}/${post.status}`,
      };
    });

  return [...navItems, ...utilItems, ...postItems];
}

/** 过滤命令面板条目，无关键词时精选高频动作与最近 5 篇文章。 */
export function filterCommandItems(items, query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) {
    const nonPosts = items.filter(item => !item.id.startsWith('post:'));
    const topPosts = items.filter(item => item.id.startsWith('post:')).slice(0, 5);
    return [...nonPosts, ...topPosts];
  }
  const tokens = q.split(/\s+/).filter(Boolean);
  return items.filter(item => {
    const haystack = `${item.title} ${item.subtitle} ${item.group} ${item.keywords || ''}`.toLowerCase();
    return tokens.every(token => haystack.includes(token));
  }).slice(0, 18);
}

/** 渲染命令面板分组结果列表。 */
export function renderCommandList(items, activeIndex = 0) {
  if (!items.length) {
    return `<div class="command-empty">${icon('search')}<p>没有找到匹配的页面、文章或操作</p></div>`;
  }
  const groups = [];
  const byGroup = new Map();
  items.forEach((item, index) => {
    if (!byGroup.has(item.group)) {
      const bucket = { name: item.group, entries: [] };
      byGroup.set(item.group, bucket);
      groups.push(bucket);
    }
    byGroup.get(item.group).entries.push({ item, index });
  });
  return groups.map(group => `
    <div class="command-group">
      <div class="command-group-title">${e(group.name)}</div>
      ${group.entries.map(({ item, index }) => `
        <button
          type="button"
          class="command-option ${index === activeIndex ? 'is-active' : ''}"
          role="option"
          aria-selected="${index === activeIndex}"
          data-command-index="${index}"
        >
          <span class="command-option-icon">${icon(item.glyph)}</span>
          <span class="command-option-copy">
            <strong>${e(item.title)}</strong>
            <small>${e(item.subtitle)}</small>
          </span>
          <span class="command-option-enter" aria-hidden="true">↵</span>
        </button>
      `).join('')}
    </div>
  `).join('');
}
