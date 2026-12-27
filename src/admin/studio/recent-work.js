// 按工作区隔离记录最近实际编辑的稿件与章节位置，避免按文章 pubDate 误推旧草稿
const PREFIX = 'huaovo-studio-recent:';

export function recentWorkKey(scope = 'default') {
  return `${PREFIX}${String(scope || 'default').replace(/[^a-zA-Z0-9._/-]/g, '_')}`;
}

export function readRecentWork(storage, scope = 'default') {
  if (!storage) return null;
  try {
    const raw = storage.getItem(recentWorkKey(scope));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.slug) return null;
    return {
      slug: String(parsed.slug),
      status: parsed.status === 'published' ? 'published' : 'draft',
      title: String(parsed.title || ''),
      section: String(parsed.section || ''),
      updatedAt: Number(parsed.updatedAt) || 0,
    };
  } catch {
    return null;
  }
}

export function saveRecentWork(storage, scope = 'default', entry = {}) {
  if (!storage || !entry?.slug) return;
  try {
    const payload = {
      slug: String(entry.slug),
      status: entry.status === 'published' ? 'published' : 'draft',
      title: String(entry.title || '').slice(0, 120),
      section: String(entry.section || '').slice(0, 120),
      updatedAt: Number(entry.updatedAt) || Date.now(),
    };
    storage.setItem(recentWorkKey(scope), JSON.stringify(payload));
  } catch {}
}

export function clearRecentWork(storage, scope = 'default') {
  if (!storage) return;
  try {
    storage.removeItem(recentWorkKey(scope));
  } catch {}
}
