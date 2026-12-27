-- 短期无 Cookie 换节点归并提示表（仅存单向加盐哈希，滚动保留 1 天，绝不存明文 IP 或浏览器指纹）
CREATE TABLE IF NOT EXISTS analytics_env_hints (
  day TEXT NOT NULL,
  env_hash TEXT NOT NULL,
  visitor_hash TEXT NOT NULL,
  client_hash TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT '',
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (day, env_hash)
);
CREATE INDEX IF NOT EXISTS analytics_env_hints_seen ON analytics_env_hints (last_seen_at);
