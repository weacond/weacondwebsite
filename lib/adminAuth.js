// 审核后台鉴权（§8 状态流转）：ADMIN_EMAILS 白名单。
// 设计：fail-closed——名单空/缺失 → 无人是审核员（绝不「默认开放」），防误配把后台敞开。
// 纯函数、零依赖，便于单测；大小写/空白不敏感，逗号或空格分隔。

export function parseAdminEmails(raw) {
  if (typeof raw !== "string" || !raw.trim()) return [];
  // 逗号或空白分隔，统一小写 + 去空白 + 去空项
  return raw
    .split(/[,\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

// 该 email 是否在审核白名单。空名单/非字符串 email 一律 false（fail-closed）。
export function isReviewer(email, rawAdminEmails) {
  if (typeof email !== "string") return false;
  const e = email.trim().toLowerCase();
  if (!e) return false;
  return parseAdminEmails(rawAdminEmails).includes(e);
}
