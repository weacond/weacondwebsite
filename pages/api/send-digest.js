// pages/api/send-digest.js — 邮件发送 / 预览端点（Edge，恒 200，graceful 降级）
//
// 手册 §4「邮件自动化」：把每日简报 / 欢迎信渲染并（若已配 provider）发送。
//   - POST { to, template: "digest"|"welcome"|"onboarding"|"loyalty", name, lang, [day], [reward], [npsUrl] }
//   - 未配 EMAIL_SEND_URL/EMAIL_SEND_TOKEN 时，返回渲染好的邮件「预览」(sent:false)，
//     不报错、不泄露配置；配了则转发到通用 relay（provider 无关）。
// 单一事实源：复用 lib/email.js + lib/digest.js。

import { buildDigestEmail, buildWelcomeEmail } from "../../lib/email.js";
import { buildOnboardingEmail } from "../../lib/onboarding.js";
import { buildLoyaltyEmail } from "../../lib/loyalty.js";
import { buildDailyDigestLive } from "../../lib/digest.js";
import { makeLimiter, getClientIp, rateLimitResponse } from "../../lib/rateLimit.js";
import { isHoneypot, makeRecipientCooldown } from "../../lib/emailRelayGuard.js";

// 惰性限流器：邮件中继被滥用 / 配额放大防护，默认 10/min（简报/营销信发送频次低），
// 可经 DIGEST_RATE_LIMIT_PER_MIN 调整。模式与 /api/checkout 一致。
let _limiter;
function getDigestLimiter() {
  if (!_limiter) _limiter = makeLimiter(Number(process.env.DIGEST_RATE_LIMIT_PER_MIN) || 10);
  return _limiter;
}

// 每收件人冷却器（per-isolate）：同一 to 在窗口内只发一次，防「反复发给同一受害者」+ 配额放大。
// 窗口可经 DIGEST_RECIPIENT_COOLDOWN_MS 调整，默认 60s。模式与上面 limiter 一致（惰性、per-isolate）。
let _cooldown;
function getRecipientCooldown() {
  if (!_cooldown) {
    const windowMs = Number(process.env.DIGEST_RECIPIENT_COOLDOWN_MS) > 0 ? Number(process.env.DIGEST_RECIPIENT_COOLDOWN_MS) : 60000;
    _cooldown = makeRecipientCooldown(windowMs);
  }
  return _cooldown;
}

export const config = { runtime: "edge" };
import { toEdge, readJsonBody } from "../../lib/edge-res.js";
export default toEdge(handler);
// 修复 Cloudflare edge 下 res.status().json() 的 500：包一层 toEdge，业务逻辑不变。见 lib/edge-res.js。

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

async function handler(req, res) {
  // 限流（按客户端 IP，per-isolate）：防邮件中继被滥用 / 配额放大
  const rl = getDigestLimiter()(getClientIp(req));
  if (!rl.ok) return rateLimitResponse(res, rl);

  try {
    const body = await readJsonBody(req);
    const to = String(body.to || "").trim();
    const lang = body.lang === "en" ? "en" : "zh";
    const template =
      body.template === "welcome"
        ? "welcome"
        : body.template === "onboarding"
        ? "onboarding"
        : body.template === "loyalty"
        ? "loyalty"
        : "digest";
    const isEmail = EMAIL_RE.test(to);

    // 渲染邮件内容（与前端 /digest 同一事实源）
    let email;
    if (template === "welcome") {
      email = buildWelcomeEmail(body.name || "", { lang });
    } else if (template === "onboarding") {
      const day = Number.isFinite(Number(body.day)) ? Number(body.day) : 0;
      email = buildOnboardingEmail(day, {
        lang,
        name: body.name || "",
        plan: body.plan || "free",
      });
    } else if (template === "loyalty") {
      email = buildLoyaltyEmail({
        lang,
        name: body.name || "",
        plan: body.plan || "free",
        reward: body.reward,
        npsUrl: body.npsUrl,
      });
    } else {
      // §0{hhhh}：简报技术面用真实行情重算（buildDailyDigestLive，失败优雅回退演示版）。
      // 无 ALPHA_VANTAGE_API_KEY → 零触网，直接 estimated；邮件端点绝不因行情失败而挂。
      email = buildDigestEmail(
        await buildDailyDigestLive({ generatedAt: new Date().toISOString() }),
        { lang }
      );
    }

    // 投递：配了 EMAIL_SEND_URL + TOKEN 才真正发；否则返回预览（诚实降级）。
    // 反滥用纵深防御（仅对「真要发」生效，graceful、不泄露 PII、不触网）：
    //   ① 蜜罐：隐藏字段被填 → 判定 bot，跳过发送；
    //   ② 每收件人冷却：仅当「真要发」时才查并记录窗口（预览不消费窗口，避免把首次真发堵死）。
    const sendUrl = process.env.EMAIL_SEND_URL;
    const sendToken = process.env.EMAIL_SEND_TOKEN;
    let delivery;
    if (!isEmail) {
      delivery = { sent: false, reason: "invalid_email", preview: true };
    } else if (isHoneypot(body)) {
      delivery = { sent: false, reason: "honeypot", preview: true };
    } else if (sendUrl && sendToken) {
      const cd = getRecipientCooldown()(to);
      if (!cd.ok) {
        delivery = { sent: false, reason: "recipient_cooldown", retryAfterMs: cd.retryAfterMs, preview: true };
      } else {
        try {
          const r = await fetch(sendUrl, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: "Bearer " + sendToken,
            },
            body: JSON.stringify({
              to,
              subject: email.subject,
              text: email.text,
              html: email.html,
            }),
          });
          delivery = { sent: r.ok, status: r.status, preview: false };
        } catch (_e) {
          delivery = { sent: false, reason: "send_failed", preview: true };
        }
      }
    } else {
      delivery = { sent: false, reason: "provider_not_configured", preview: true };
    }

    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Robots", "noindex, nofollow");
    res.status(200).json({ ok: true, template, delivery, email });
  } catch (_e) {
    res.setHeader("Cache-Control", "no-store");
    res.status(200).json({ ok: false, error: "digest_send_failed" });
  }
}
