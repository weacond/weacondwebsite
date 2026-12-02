// lib/emailRelayGuard.js — 公共邮件中继的反滥用纵深防御（蜜罐 + 每收件人冷却）。
//
// 背景：/api/send-digest 是公共订阅端点（任何人可填邮箱收简报）。未配
//   EMAIL_SEND_URL/TOKEN 时只回预览（安全）；一旦配好 relay，它就变成
//   「可向任意第三方邮箱发品牌邮件」的开放中继——攻击者换 IP 即可绕过 per-IP 限流，
//   把站点品牌邮件 spam 到任意地址并放大 relay 配额。故在 provider 配好之前先备好防御。
//
// 两层（均零摩擦、对人类用户无感；graceful、不泄露 PII、不触网）：
//   ① 蜜罐：表单埋一个人类永不填的隐藏字段；填了即判定为 bot → 跳过发送。
//      （检测侧只看「是否填了」，绝不读其它字段，零 PII）
//   ② 每收件人冷却：同一 to 在 windowMs 内只发一次（per-isolate 内存，仿 lib/rateLimit 的
//      诚实降级）——防「对同一受害者反复发」+ 配额放大；now 可注入以便确定性测试。
//
// 设计：纯函数 + 工厂，零依赖、Edge 安全、SSR 安全。
//   isHoneypot(body, field?) / makeRecipientCooldown(windowMs, now?)。
// 单一事实源：send-digest 端点的反滥用唯一入口。

// 蜜罐字段名（默认 "website"——人类不会手填；自动填表 bot 常把它也填了）。
export const HONEYPOT_FIELD = "website";

// 蜜罐触发：隐藏字段被填（非空、非纯空白）即判定为 bot。
// 仅看该字段是否非空，绝不读取其它字段（零 PII、零泄露）。
export function isHoneypot(body, field = HONEYPOT_FIELD) {
  const v = body && Object.prototype.hasOwnProperty.call(body, field) ? body[field] : undefined;
  if (v === undefined || v === null) return false;
  return String(v).trim().length > 0;
}

// 每收件人冷却（per-isolate 内存 Map，仿 lib/rateLimit 的令牌桶 gc 思路；
// 这是无状态运行时的务实降级，非全局——扩缩容会重置，与全局限流同理）。
// check(to) → { ok, retryAfterMs }：ok=false 表示在冷却窗口内、应跳过发送。
export function makeRecipientCooldown(windowMs = 60000, now = Date.now) {
  const lastSent = new Map(); // to(小写归一) → 上次发送时间戳
  const MAX_ENTRIES = 20000; // 简单 gc，Edge isolate 短命够用
  return function check(to) {
    const key = String(to || "").trim().toLowerCase();
    if (!key) return { ok: false, retryAfterMs: 0 }; // 空收件人，交给邮箱校验拦
    const t = now();
    const last = lastSent.get(key);
    if (last !== undefined) {
      const delta = t - last;
      if (delta < windowMs) return { ok: false, retryAfterMs: windowMs - delta };
    }
    lastSent.set(key, t);
    if (lastSent.size >= MAX_ENTRIES) lastSent.clear();
    return { ok: true, retryAfterMs: 0 };
  };
}
