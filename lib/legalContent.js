// lib/legalContent.js — 法律与合规内容（中英双语）
// 供 /terms、/privacy 与 /refund 通过 useLanguage 消费，避免在页面里重复硬编码。
// 每个章节：{ id, zh:{h,p}, en:{h,p}, link?:{zh,en,href} }

// ===== 注册主体 / 适用法律（可经 env 覆盖，无需改代码）=====
// 可用 env 覆盖（SSR / Edge 安全，构建期或请求期读取；缺失则回退默认值）：
//   NEXT_PUBLIC_GOVERNING_LAW  例 "Malaysia" / "Singapore" / "State of Delaware, USA"
//   NEXT_PUBLIC_JURISDICTION   例 "the courts of Malaysia" / "Singapore International Arbitration Centre (SIAC)"
//   NEXT_PUBLIC_CONTACT_EMAIL  例 "privacy@weacond.com"（建议域名邮箱，非 gmail 等免费邮箱）
// 决策（2026-12-10，波二十二）：业主确认为马来西亚人（SSM 独资路径）→ 默认法域改为
// 【马来西亚 / 马来西亚法院】。此前默认新加坡/SIAC 系业主所在地未知时的选择；无新加坡
// 主体而声称新加坡法管辖属不当陈述，马来西亚法域对独资业主最诚实、成本最低、可辩护。
// 若未来注册新加坡/美国主体，经 env 覆盖即可（无需改代码）。默认非空 → /terms·/privacy
// 显示真实管辖声明（launchReadiness 的 legal 项由此通过）。
const LC_ENV = (typeof process !== "undefined" ? process.env : {}) || {};
const lcEnv = (name, fallback) => {
  const v = LC_ENV[name];
  const t = typeof v === "string" ? v.trim() : "";
  return t || fallback;
};

export const PLATFORM_JURISDICTION = {
  name: "Weacond",
  // 默认马来西亚（业主所在地 + SSM 独资注册地；env 可覆盖为其他法域）
  governingLaw: lcEnv("NEXT_PUBLIC_GOVERNING_LAW", "Malaysia"),
  // 默认马来西亚法院（独资主体走法院比 SIAC 仲裁更经济；env 可覆盖）
  jurisdiction: lcEnv("NEXT_PUBLIC_JURISDICTION", "the courts of Malaysia"),
  // 联系邮箱（隐私政策 / 用户权利入口）；默认域名邮箱（上线请改为注册主体真实域名邮箱）
  contactEmail: lcEnv("NEXT_PUBLIC_CONTACT_EMAIL", "privacy@weacond.com"),
};

// ===== 服务条款 / Terms of Service =====
export const TERMS_SECTIONS = [
  {
    id: "service",
    zh: { h: "1. 服务说明", p: "Weacond（以下简称\"平台\"）提供金融数据分析、教育内容和策略工具。所有内容和信号仅供教育和研究用途，不构成投资建议、财务建议或交易建议。" },
    en: { h: "1. Service Description", p: "Weacond (the \"Platform\") provides financial data analysis, educational content, and strategy tools. All content and signals are for educational and research purposes only and do not constitute investment, financial, or trading advice." },
  },
  {
    id: "disclaimer",
    zh: { h: "2. 免责声明", p: "用户理解并同意：(a) 平台不提供个性化投资咨询；(b) 历史回测结果不代表未来表现；(c) 信号和策略有风险，可能导致亏损；(d) 投资有风险，入市需谨慎。使用平台即表示您已阅读并同意此免责声明。" },
    en: { h: "2. Disclaimer", p: "Users acknowledge and agree that: (a) the Platform does not provide personalized investment advice; (b) past backtest results do not indicate future performance; (c) signals and strategies carry risk and may result in losses; (d) investing involves risk. By using the Platform, you acknowledge that you have read and agreed to this disclaimer." },
  },
  {
    id: "account",
    zh: { h: "3. 账户与注册", p: "用户需提供真实、准确的注册信息。每个用户只能拥有一个账户。平台保留在发现欺诈行为时关闭账户的权利。" },
    en: { h: "3. Accounts & Registration", p: "Users must provide truthful and accurate registration information. Each user may hold only one account. The Platform reserves the right to suspend accounts upon discovery of fraudulent activity." },
  },
  {
    id: "subscription",
    zh: { h: "4. 订阅与退款", p: "订阅按月/年计费，自动续费。7 天内无条件退款（年付首次及活动除外）。退款处理时间不超过 24 小时。年付不可部分退款。" },
    en: { h: "4. Subscriptions & Refunds", p: "Subscriptions are billed monthly or annually and renew automatically. A no-questions-asked refund is available within 7 days (excluding the first annual payment and promotional offers). Refunds are processed within 24 hours. Annual plans are not eligible for partial refunds." },
    // 波二十二：条款 §4 数据驱动地链向独立退款政策页（terms 页渲染 s.link）
    link: { zh: "退款政策（完整细则）", en: "Refund Policy (full details)", href: "/refund" },
  },
  {
    id: "api",
    zh: { h: "5. API 使用条款", p: "API 使用受速率限制约束。禁止：(a) 反向工程；(b) 用于违法目的；(c) 超出套餐配额的使用。平台保留在滥用时终止 API 访问的权利。API 数据不得二次分发。" },
    en: { h: "5. API Usage", p: "API usage is subject to rate limits. The following are prohibited: (a) reverse engineering; (b) use for unlawful purposes; (c) exceeding your plan's quota. The Platform reserves the right to terminate API access upon abuse. API data may not be redistributed." },
  },
  {
    id: "creators",
    zh: { h: "6. 创作者与策略市场", p: "上架策略须：(a) 保证原创性；(b) 披露回测假设；(c) 标注风险等级；(d) 同意平台分润条款（默认 50%/30%/20%）。抄袭或违规将被下线并保留仲裁权。" },
    en: { h: "6. Creators & Strategy Marketplace", p: "Listed strategies must: (a) be original; (b) disclose backtest assumptions; (c) carry a risk rating; (d) agree to the Platform's revenue-share terms (default 50%/30%/20%). Plagiarism or violations will be delisted, and the Platform reserves arbitration rights." },
  },
  {
    id: "data-privacy",
    zh: { h: "7. 数据与隐私", p: "平台采用数据最小化原则，敏感数据加密存储。" },
    en: { h: "7. Data & Privacy", p: "The Platform follows a data-minimization principle; sensitive data is encrypted at rest. For full details, see our:" },
    link: { zh: "隐私政策", en: "Privacy Policy", href: "/privacy" },
  },
  {
    id: "ip",
    zh: { h: "8. 知识产权", p: "平台所有内容、代码、设计归 Weacond 所有。用户不得复制、修改或分发。开源组件遵循其各自许可证（Apache 2.0 / MIT）。" },
    en: { h: "8. Intellectual Property", p: "All content, code, and design of the Platform are owned by Weacond. Users may not copy, modify, or distribute them. Open-source components are governed by their respective licenses (Apache 2.0 / MIT)." },
  },
  {
    id: "liability",
    zh: { h: "9. 责任限制", p: "平台按\"现状\"提供，不做任何保证。在任何情况下，平台对因使用本服务导致的直接、间接、附带损害不承担责任，包括投资损失。总责任上限为最近 12 个月支付金额。" },
    en: { h: "9. Limitation of Liability", p: "The Platform is provided \"as is\" without warranties of any kind. In no event shall the Platform be liable for any direct, indirect, or consequential damages arising from use of the service, including investment losses. Total liability is capped at the amount paid in the preceding 12 months." },
  },
  {
    id: "dispute",
    zh: { h: "10. 争议解决", p: "因本服务产生的争议，双方同意通过友好协商解决。协商不成，提交平台所在地有管辖权的法院。适用法律为平台注册地法律。" },
    en: { h: "10. Dispute Resolution", p: "Disputes arising from this service shall first be resolved through good-faith negotiation. If unresolved, they shall be submitted to a court of competent jurisdiction where the Platform is located. The governing law is that of the Platform's registered jurisdiction." },
  },
  {
    id: "compliance",
    zh: { h: "11. 金融合规", p: "平台不提供代客理财、代下单服务。复制交易功能在上线前须完成牌照申请。KYC/AML 在涉及托管/大额/自动交易时启用。" },
    en: { h: "11. Financial Compliance", p: "The Platform does not offer discretionary account management or order execution on behalf of clients. Copy-trading features require a license before launch. KYC/AML is enabled for custody, large-value, or automated trading." },
    // 波十三加固：合规章节数据驱动地链向诚实契约页（terms 页渲染 s.link）
    link: { zh: "诚实契约（文案机器审查）", en: "Honesty Contract (machine review of our copy)", href: "/contract" },
  },
  {
    id: "governing-law",
    zh: {
      h: "12. 适用法律与争议解决",
      p: PLATFORM_JURISDICTION.governingLaw
        ? `本服务条款受 ${PLATFORM_JURISDICTION.governingLaw} 法律管辖；任何争议提交 ${PLATFORM_JURISDICTION.jurisdiction || PLATFORM_JURISDICTION.governingLaw} 专属管辖。`
        : "本服务条款的适用法律与争议管辖由平台注册主体在上线前确定（建议新加坡 / 美国 / 马来西亚）。主体注册完成前，相关争议条款以最终公布版本为准。",
    },
    en: {
      h: "12. Governing Law & Dispute Resolution",
      p: PLATFORM_JURISDICTION.governingLaw
        ? `These Terms are governed by the laws of ${PLATFORM_JURISDICTION.governingLaw}; any dispute shall be subject to the exclusive jurisdiction of ${PLATFORM_JURISDICTION.jurisdiction || PLATFORM_JURISDICTION.governingLaw}.`
        : "The governing law and dispute jurisdiction for these Terms will be set by the Platform's registered entity before launch (suggested: Singapore / USA / Malaysia). Until then, the published version controls.",
    },
  },
  {
    id: "changes",
    zh: { h: "13. 条款变更与通知", p: `平台可不时更新本条款；重大变更将通过站内公告或注册邮箱（${PLATFORM_JURISDICTION.contactEmail}）提前通知。继续使用即视为接受更新后的条款。` },
    en: { h: "13. Changes & Notices", p: `The Platform may update these Terms from time to time; material changes will be announced on-site or by email (${PLATFORM_JURISDICTION.contactEmail}) in advance. Continued use constitutes acceptance of the updated Terms.` },
  },
  {
    id: "termination",
    zh: { h: "14. 终止", p: "用户可随时终止账户；平台可在用户违约或违反本条款时终止服务。终止后的数据处理见隐私政策「数据保留 / 删除」条款。" },
    en: { h: "14. Termination", p: "Users may terminate their account at any time; the Platform may terminate service for breach of these Terms. Data handling after termination is governed by the Privacy Policy's retention/deletion clauses." },
  },
  {
    id: "data-sourcing",
    zh: { h: "15. 数据源与二次分发", p: "平台使用的行情 / 基本面 / 宏观数据来自第三方供应商，受其各自服务条款约束。用户不得将平台数据用于超出授权范围的二次分发；商业化使用须另行取得数据源许可。" },
    en: { h: "15. Data Sourcing & Redistribution", p: "Market, fundamental, and macro data are sourced from third-party providers under their own terms. Users may not redistribute Platform data beyond the scope of their license; commercial reuse requires a separate data-source license." },
  },
];
// ===== 隐私政策 / Privacy Policy =====
export const PRIVACY_SECTIONS = [
  {
    id: "collection",
    zh: { h: "1. 数据收集", p: "Weacond 收集以下数据：(a) 注册信息（邮箱、用户名）；(b) 使用数据（页面访问、功能使用）；(c) 支付信息（通过 Stripe，Weacond 不存储信用卡号）；(d) 本地 AI 数据（完全在设备本地，不上传）。" },
    en: { h: "1. Data Collection", p: "Weacond collects the following: (a) registration data (email, username); (b) usage data (page views, feature use); (c) payment data (processed via Stripe; Weacond does not store card numbers); (d) local AI data (fully on-device, never uploaded)." },
  },
  {
    id: "usage",
    zh: { h: "2. 数据使用", p: "数据仅用于：(a) 提供服务；(b) 改善用户体验；(c) 发送通知和账单；(d) 安全与反欺诈。我们不出售用户数据。" },
    en: { h: "2. Data Usage", p: "Data is used only to: (a) provide the service; (b) improve user experience; (c) send notifications and billing; (d) ensure security and anti-fraud. We do not sell user data." },
  },
  {
    id: "local-ai",
    zh: { h: "3. 本地 AI 隐私", p: "Weacond 的本地 AI 功能（WebGPU + Qwen）在用户设备本地运行。交易数据、策略参数、持仓信息永不上传服务器。这是我们的核心设计原则。" },
    en: { h: "3. Local AI Privacy", p: "Weacond's local AI (WebGPU + Qwen) runs on your device. Trading data, strategy parameters, and holdings are never uploaded to a server. This is a core design principle." },
  },
  {
    id: "third-party",
    zh: { h: "4. 第三方服务", p: "我们使用以下第三方：Supabase（用户数据）、Stripe（支付）、Cloudflare R2（文件存储）。这些服务可能在不同地区处理数据，但受其各自隐私政策保护。" },
    en: { h: "4. Third-Party Services", p: "We use the following third parties: Supabase (user data), Stripe (payments), Cloudflare R2 (file storage). These services may process data in different regions, each governed by its own privacy policy." },
  },
  {
    id: "retention",
    zh: { h: "5. 数据保留", p: "用户数据在账户存续期间保留。账户关闭后 30 天内删除。审计日志保留 7 年以满足监管要求。" },
    en: { h: "5. Data Retention", p: "User data is retained for the life of the account and deleted within 30 days after closure. Audit logs are retained for 7 years to meet regulatory requirements." },
  },
  {
    id: "rights",
    zh: { h: "6. 用户权利", p: "用户可：(a) 查看自己的数据；(b) 请求更正；(c) 请求删除；(d) 导出数据；(e) 撤销同意。通过 weacond@gmail.com 联系。" },
    en: { h: "6. User Rights", p: "Users may: (a) access their data; (b) request correction; (c) request deletion; (d) export their data; (e) withdraw consent. Contact us at weacond@gmail.com." },
  },
  {
    id: "security",
    zh: { h: "7. 数据安全保障", p: "敏感数据加密存储（AES-256）。传输使用 HTTPS/TLS。访问控制基于角色（RBAC）。定期进行安全审计。计划取得 SOC 2 / ISO 27001 认证。" },
    en: { h: "7. Data Security", p: "Sensitive data is encrypted at rest (AES-256). In transit, HTTPS/TLS is used. Access control is role-based (RBAC). Regular security audits are conducted. SOC 2 / ISO 27001 certification is planned." },
  },
  {
    id: "cookies",
    zh: { h: "8. Cookie 与追踪", p: "我们使用必要的会话 Cookie 和可选的分析 Cookie。用户可在浏览器中管理 Cookie 设置。" },
    en: { h: "8. Cookies & Tracking", p: "We use necessary session cookies and optional analytics cookies. Users can manage cookie settings in their browser." },
  },
  {
    id: "cross-border",
    zh: { h: "9. 跨境数据传输与 GDPR", p: "用户数据可能在多个司法管辖区处理（含 Cloudflare / Supabase / Stripe 所在区域）。若用户位于欧盟 / 英国，平台在可行范围内提供标准合同条款（SCC）与数据主体权利（访问、更正、删除、可携带、反对、撤回同意）。" },
    en: { h: "9. Cross-Border Transfer & GDPR", p: "User data may be processed across jurisdictions (including regions hosting Cloudflare / Supabase / Stripe). For users in the EEA/UK, the Platform offers, where feasible, Standard Contractual Clauses (SCC) and data-subject rights (access, correction, deletion, portability, objection, withdrawal of consent)." },
  },
  {
    id: "deletion",
    zh: { h: "10. 数据删除程序", p: `用户可通过 ${PLATFORM_JURISDICTION.contactEmail} 请求删除个人数据。平台在收到请求后 30 天内处理；账户关闭后 30 天内删除可识别数据，审计日志按监管要求保留（最长 7 年）。法定义务要求保留的除外。` },
    en: { h: "10. Data Deletion Procedure", p: `Users may request deletion of personal data via ${PLATFORM_JURISDICTION.contactEmail}. The Platform acts within 30 days of a request; identifiable data is deleted within 30 days of account closure, while audit logs are retained as required by regulation (up to 7 years). Retention mandated by law is excepted.` },
  },
];

// ===== 退款政策 / Refund Policy =====
// 波二十二（2026-12-10）新增：Stripe 直连收款上线前补齐独立退款政策页（/refund）。
// 口径与服务条款 §4 一致（7 天无条件退款、年付首次及活动除外、24 小时内处理），
// 并补充操作细则：申请渠道、银行入账时间、数字商品、拒付处理。
export const REFUND_SECTIONS = [
  {
    id: "scope",
    zh: { h: "1. 适用范围", p: "本政策适用于通过平台购买的所有付费产品：(a) 订阅计划（月付 / 年付）；(b) 电子书等数字商品；(c) 策略市场相关付费（如适用）。免费产品与免费试用不涉及退款。" },
    en: { h: "1. Scope", p: "This policy covers all paid products purchased through the Platform: (a) subscription plans (monthly / annual); (b) digital products such as ebooks; (c) marketplace-related payments (where applicable). Free products and free trials are not subject to refunds." },
  },
  {
    id: "request",
    zh: { h: "2. 如何申请退款", p: `请通过 ${PLATFORM_JURISDICTION.contactEmail} 或站内「联系我们」页面提交退款请求，附上订单号 / 收据编号与付款时使用的邮箱。我们会在 24 小时内确认受理。` },
    en: { h: "2. How to Request a Refund", p: `Email ${PLATFORM_JURISDICTION.contactEmail} or use our Contact page with your order / receipt reference and the email used for payment. We acknowledge refund requests within 24 hours.` },
  },
  {
    id: "processing",
    zh: { h: "3. 处理时间", p: "符合本政策的退款将在受理后通过原支付渠道（Stripe）发起，平台侧处理不超过 24 小时；银行或卡组织入账通常需要 5–10 个工作日，实际到账时间以发卡行为准。" },
    en: { h: "3. Processing Time", p: "Eligible refunds are initiated through the original payment channel (Stripe) after approval, with platform-side processing within 24 hours; your bank or card network may take 5–10 business days to post the refund, depending on your issuer." },
  },
  {
    id: "window",
    zh: { h: "4. 退款窗口与例外", p: "订阅计划：购买后 7 天内可无条件退款（年付首次付款及促销 / 活动订单除外，详见服务条款第 4 条）。年付订阅不支持部分退款；取消订阅后，当前计费周期内仍可使用至到期。" },
    en: { h: "4. Refund Window & Exceptions", p: "Subscriptions: a no-questions-asked refund is available within 7 days of purchase (excluding the first annual payment and promotional orders; see Terms of Service §4). Annual subscriptions are not eligible for partial refunds; after cancellation you keep access until the end of the current billing period." },
  },
  {
    id: "digital",
    zh: { h: "5. 电子书等数字商品", p: "数字商品同样适用 7 天退款窗口。超过 7 天后，如出现文件无法访问、下载损坏或与页面描述重大不符等技术 / 质量问题，我们仍将协助解决或退款。数字商品经正常交付并被充分使用后，不再支持无理由退款。" },
    en: { h: "5. Digital Products (Ebooks)", p: "Digital products are also covered by the 7-day refund window. Beyond 7 days, we will still resolve or refund technical or quality issues such as inaccessible files, corrupted downloads, or material misdescription. Once a digital product has been properly delivered and substantially used, refunds are not available on a no-questions-asked basis." },
  },
  {
    id: "chargeback",
    zh: { h: "6. 争议与拒付", p: "对扣款有异议时，请先通过上述渠道联系我们——多数问题可在 24–48 小时内解决。绕过平台直接向发卡行发起拒付（chargeback）可能导致账户被关闭，并产生支付通道争议处理费用。" },
    en: { h: "6. Disputes & Chargebacks", p: "If you dispute a charge, please contact us through the channels above first — most issues are resolved within 24–48 hours. Filing a chargeback with your card issuer instead of contacting us may result in account closure and payment-processor dispute fees." },
  },
];

// ===== 页面级标签（标题 / 更新日期） =====
export const TERMS_META = {
  zh: { title: "服务条款", intro: "最后更新：2026 年 12 月", description: "Weacond 服务条款：教育性与市场数据工具的使用许可、责任限制、免责声明与争议管辖。" },
  en: { title: "Terms of Service", intro: "Last updated: December 2026", description: "Weacond Terms of Service: licensing, liability limits, disclaimers and dispute jurisdiction for our educational and market-data tools." },
};
export const PRIVACY_META = {
  zh: { title: "隐私政策", intro: "最后更新：2026 年 12 月", description: "Weacond 隐私政策：我们如何收集、使用与存储你的数据，及你的数据主体权利。" },
  en: { title: "Privacy Policy", intro: "Last updated: December 2026", description: "Weacond Privacy Policy: how we collect, use and store your data, and your data-subject rights." },
};
export const REFUND_META = {
  zh: { title: "退款政策", intro: "最后更新：2026 年 12 月", description: "Weacond 退款政策：适用范围、申请方式、处理时间、退款窗口与例外、数字商品与拒付处理。" },
  en: { title: "Refund Policy", intro: "Last updated: December 2026", description: "Weacond Refund Policy: scope, how to request a refund, processing times, refund windows and exceptions, digital products and chargeback handling." },
};
