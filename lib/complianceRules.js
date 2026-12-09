// lib/complianceRules.js — 波十三 · 合规文案规则单一事实源（Phase D 产品化）
//
// 历史：承诺型话术 RULES 表原定义于 tests/complianceCopy.guard.test.mjs（波十一）。
// Phase D（docs/FUTURE_DIRECTION.md §5）要求把规则产品化为公开页（/contract 诚实契约页）——
// 页面要渲染规则清单，守卫测试要用同一套规则扫全站。两份副本 = 漂移风险，故抽到本文件：
//   - tests/complianceCopy.guard.test.mjs import 本文件（全站扫描 + 豁免自检）
//   - pages/contract.js import 本文件（渲染禁则清单）
//
// 自我豁免——全仓唯一窄道（守卫测试双侧自检锁死，不许扩大）：
// 本文件是「规则定义文件」本身，禁词必然以字面量出现在正则/文案里（如黑名单词「零风险」）。
// 扫描器只豁免本文件内 COMPLIANCE-RULES-BEGIN/END 标记区内的代码行；其他文件即使写同样
// 标记也不豁免；本文件标记区之外的代码行照常扫描。豁免理由：规则定义是审查对象本身
// （meta 内容），不是渲染给用户的营销文案。

// 禁词区标记（注释行；扫描器据此定位本文件的豁免区）。
export const REGION_BEGIN = /^\s*\/\/\s*COMPLIANCE-RULES-BEGIN\b/;
export const REGION_END = /^\s*\/\/\s*COMPLIANCE-RULES-END\b/;

// 规则定义文件的仓内相对路径（唯一允许区域豁免的文件；反斜杠归一后比较）。
export const RULES_FILE = "lib/complianceRules.js";

// 承诺型话术规则表。每条 = { id, re: 黑名单正则, why: 中文说明, whyEn: 英文说明,
// okIf?: 行级合法术语豁免, banned/bannedEn: 页面展示的禁则示例, honest/honestEn: 诚实替代表述 }。
// okIf 命中整行时该条规则跳过——用于精确豁免合法金融术语（break-even 保本止损、
// risk-free rate 公式、rf 标签、无风险利率等），而非一刀切放行。
// 注意：/(?<!归)零风险/ 用否定逆序断言排除「归零风险」（风险描述）。
// banned*/honest* 字段仅供 /contract 页面渲染（禁则 → 诚实替代），不参与扫描。
//
// COMPLIANCE-RULES-BEGIN（规则定义：禁词作为审查对象出现，非承诺）
export const COMPLIANCE_RULES = [
  {
    id: "zero-risk",
    re: /(?<!归)零风险/,
    why: "「零风险」承诺（排除「归零风险」风险描述）",
    whyEn: "Zero-risk claim",
    banned: "零风险",
    bannedEn: "Zero risk",
    honest: "市场有风险；练习盘一律用模拟资金，绝不承诺无损失可能",
    honestEn: "Markets carry risk; practice tools use simulated funds — no claim of loss-free trading",
  },
  {
    id: "zero-risk-en",
    re: /zero[\s-]?risk/i,
    why: "zero-risk 承诺",
    whyEn: "zero-risk claim (English)",
    banned: "zero-risk",
    bannedEn: "zero-risk",
    honest: "任何策略都有回撤与亏损可能",
    honestEn: "Every strategy carries drawdown and loss potential",
  },
  {
    id: "get-rich",
    re: /稳赚|包赚|稳赢|躺赚|躺着赚|暴富|一夜暴富|轻松赚/,
    why: "中文承诺/暴富话术",
    whyEn: "Get-rich-quick / sure-profit phrasing",
    banned: "稳赚不赔",
    bannedEn: "Get rich quick",
    honest: "历史表现不代表未来结果，可能亏损",
    honestEn: "Past performance does not guarantee future results; losses are possible",
  },
  {
    id: "guaranteed-return",
    re: /保本保息|保证收益|保证盈利|guaranteed\s+(profit|return|gain|income)/i,
    why: "保证收益类承诺",
    whyEn: "Guaranteed-return promises",
    banned: "保证收益",
    bannedEn: "Guaranteed return",
    honest: "收益不确定；我们只出示可验证的记录，不承诺回报",
    honestEn: "Returns are uncertain; we publish verifiable records instead of promises",
  },
  {
    id: "principal-guarantee",
    re: /保本(?!金)/, // 排除「保证金」合法术语
    why: "「保本」承诺（营销语境）",
    whyEn: "Principal-protection claim (marketing context)",
    // 合法术语豁免：保本止损/保本点/保本价（break-even 标准术语）、移成本/触发
    // （trailing-stop 机制描述）、移动止损语境、英文 break-even/breakeven。
    okIf: /保本止损|保本点|保本价|移成本|触发|移动止损|break-?even|breakeven/i,
    banned: "保本",
    bannedEn: "Principal guaranteed",
    honest: "「保本止损」只是策略机制名；任何真实交易都不承诺本金安全",
    honestEn: "\"Break-even stop\" is a strategy mechanic name; no real trade promises principal safety",
  },
  {
    id: "risk-free-marketing",
    re: /risk[\s-]?free/i,
    why: "risk-free 营销承诺（非利率术语）",
    whyEn: "risk-free marketing claim (not the rate term)",
    // 合法术语豁免：risk-free rate/return/adjusted/target、ex-risk-free、
    // 公式语境（− risk-free）、rf 标签（portfolio/risk 页的无风险利率输入）。
    okIf: /ex-risk-free|[−–-]\s*risk-free|\brf\s*:|risk[\s-]?free[\s-]*(rate|return|adjusted|target)/i,
    banned: "risk-free profits",
    bannedEn: "risk-free profits",
    honest: "risk-free rate 只是公式输入；没有任何投资是无损失的",
    honestEn: "The risk-free rate is a formula input only; no investment is loss-free",
  },
  {
    id: "risk-free-cn",
    re: /无风险/,
    why: "「无风险」承诺（非利率术语）",
    whyEn: "Risk-free claim (not the rate term)",
    // 合法术语豁免：无风险利率/收益/点（rf）、扣无风险、公式语境（− 无风险）。
    okIf: /无风险利率|无风险收益|无风险点|扣无风险|[−–-]\s*无风险/,
    banned: "无风险套利",
    bannedEn: "Risk-free arbitrage",
    honest: "无风险利率（rf）只是计算输入；套利同样有执行风险",
    honestEn: "The risk-free rate (rf) is a calculation input only; arbitrage still carries execution risk",
  },
];
// COMPLIANCE-RULES-END

// 否定/疑问豁免：诚实 FAQ（「不能保证盈利」）与问句标题不是承诺。
export const NEGATION = /不能|不会|无法|不保证|并非|没有任何|无系统|no\s+system|cannot|can'?t|never|does\s+not|不要相信|切勿|不构成/i;

// 注释行不渲染、不构成营销承诺，跳过（行级 //、*、/* 开头；块注释中间行以 * 开头）。
export const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;

// 取匹配点 ±80 字符上下文；含否定词或问句标记 → 豁免。
export function isExempt(line, matchStart, matchEnd) {
  const ctx = line.slice(Math.max(0, matchStart - 80), matchEnd + 80);
  if (NEGATION.test(ctx)) return true;
  // 问句：含「吗」或以 ？/? 收尾的字符串字面量（FAQ 标题）
  if (/吗[？?]?/.test(ctx) || /[？?]["'`\s,，)）]/.test(ctx)) return true;
  return false;
}

// 行级扫描（守卫测试与任何未来 CI 共用）：返回违规字符串数组，
// 格式 `${rel}:${行号} [${why}] ${行内容前 90 字符}`（与波十一守卫原格式一致）。
// 区域豁免窄道：仅当 relPath === RULES_FILE 且位于 BEGIN/END 标记区内时跳过代码行。
export function scanSourceLines(lines, relPath) {
  const rel = String(relPath || "").replace(/\\/g, "/");
  const isRulesFile = rel === RULES_FILE;
  const violations = [];
  let inRegion = false;
  lines.forEach((line, i) => {
    if (isRulesFile) {
      if (REGION_BEGIN.test(line)) { inRegion = true; return; }
      if (REGION_END.test(line)) { inRegion = false; return; }
      if (inRegion) return; // 规则定义区：禁词是审查对象，不是承诺
    }
    if (COMMENT_LINE.test(line)) return;
    for (const { re, why, okIf } of COMPLIANCE_RULES) {
      if (okIf && okIf.test(line)) continue; // 行级合法术语豁免
      const m = re.exec(line);
      if (!m) continue;
      if (isExempt(line, m.index, m.index + m[0].length)) continue; // 否定/疑问豁免
      violations.push(`${rel}:${i + 1} [${why}] ${line.trim().slice(0, 90)}`);
    }
  });
  return violations;
}