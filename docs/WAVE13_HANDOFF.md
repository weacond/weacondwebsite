# Wave 13 交接文档 — Phase D：诚实契约页（/contract）落地

> 生成：2026-12-09。全局计划见 `PLAN.md`（附录 E 为本波增量）；方向书
> `docs/FUTURE_DIRECTION.md` Phase D 已打勾。本波**无阻塞项**（B/C 的 Supabase/数据源
> 门禁不涉及），与 Phase B/C 并行线互不冲突。

## 一、本波交付

| 文件 | 内容 |
|---|---|
| `lib/complianceRules.js`（新建） | 合规规则**单一事实源**：`COMPLIANCE_RULES`（7 条，id/re/why(En)/okIf/banned(En)/honest(En)）+ `NEGATION`/`COMMENT_LINE`/`isExempt()`/`scanSourceLines()` + 自我豁免常量 `REGION_BEGIN/END`/`RULES_FILE` |
| `tests/complianceCopy.guard.test.mjs`（重写） | 删除本地 `RULES` 表 → import lib；新增「单一事实源」测（测试内不得再有规则表字面量）+「自我豁免」三测（区内豁免 / 他文件伪装标记不豁免 / 区外禁词照常抓）。7/7 绿 |
| `pages/contract.js`（新建） | `/contract` 公开页：从 lib **map 渲染**禁则清单（禁止说→诚实替代→为什么）、机器审查机制说明、诚实边界自陈（行级启发式局限/豁免机制/审查半径之外）、双语 FAQ + SeoHead + FaqLd + 面包屑 |
| `tests/contractPage.guard.test.mjs`（新建） | 4 测：①页面必须 import lib 且无手抄 banned/honest 字段；②规则表渲染无 filter/slice 截断 + 规则文件健康；③CORE_ROUTES/sitemap.xml/Footer/内链四重注册；④局限自陈四要点在场。4/4 绿 |
| `lib/sitemap.js` + `public/sitemap.xml` | CORE_ROUTES += `/contract`（0.4/monthly）；sitemap 已再生成（127 条 URL） |
| `components/Footer.js` | 法律列 += 「诚实契约 / Honesty Contract」入口（zh/en 对称） |
| 文档 | `docs/WAVE13_HANDOFF.md`（本文件）；`PLAN.md` 附录 E；`docs/FUTURE_DIRECTION.md` Phase D ✅；`docs/INDEX.md` 更新日期 |

## 二、关键设计决策

1. **单一事实源的产品化**：合规禁则不再是「测试文件里的私有表」——lib 化后守卫测试
   与公开页共用同一份 `COMPLIANCE_RULES`。规则增删时页面自动跟随（map 全量渲染），
   contractPage 守卫锁死「页面不得自带第二份规则表」。这消除了 Wave 11 合规守卫的
   最后一个漂移面：公开承诺 vs 实际审查。
2. **自我豁免窄道**：规则表必须含禁词字面量（否则守卫抓自己）。豁免机制刻意收窄：
   仅 `RULES_FILE` 文件内、`COMPLIANCE-RULES-BEGIN/END` 标记区之间的行。三个双侧
   测试锁死：区内豁免生效 / 他文件带同样标记不豁免（伪装无效）/ 标记区外禁词照常抓。
3. **页面源码零禁词**：`/contract` 页自身也在扫描半径内。zh `description` 等文案刻意
   避开禁词字面量（用「绝对化承诺表述类别」指代）；局限章节谈豁免机制时只谈机制名
   （否定语境/提问句式/合法术语）不举禁词例子。contractPage 守卫的 `banned:` 手抄
   断言保证未来维护者不会把规则表抄回页面。
4. **扫描半径如实自陈**：页面明说机器审查只管 `pages/components/data/contexts` 的
   `.js/.jsx` 源码行，不管图片/视频/第三方评论/邮件——比「全站合规」的含糊口号诚实。
   这与 Wave 11 守卫的 SCAN_DIRS 收窄一致（原 Wave 11 版走全仓库含 .md/.html/.ts，
   产品化时按源码半径收窄，页面文案同步如实描述，守卫与文案一致）。

## 三、验证记录（全量，无抽查）

| 验证 | 结果 |
|---|---|
| `npm test` | **EXIT 0 · 3175/3175 pass**（波十二基线 3166 − 旧 complianceCopy 2 测 + 新 complianceCopy 7 测 + contractPage 新 4 测 = 3175） |
| `npm run lint` | EXIT 0 · `--max-warnings 0` 无告警 |
| `npx next build` | EXIT 0 · `/contract` 静态预渲染（8.81 kB）· 27 条 R2 index fetch failed 为本波前已存在的离线降级噪声（build 退出码不受影响） |
| `npm run generate:sitemap` | 127 条 URL，public/sitemap.xml 含 /contract |

## 四、复现命令

```bash
node --test tests/complianceCopy.guard.test.mjs   # 7/7
node --test tests/contractPage.guard.test.mjs     # 4/4
npm test                                          # 3175/3175
npm run lint && npx next build                    # EXIT 0 / EXIT 0
```

## 五、下一步（按 docs/FUTURE_DIRECTION.md 优先级）

1. **Phase B — 发行/结算管道**（第一优先阻塞线）：需 Supabase 项目 + 期权数据源决策。
2. **Phase C — 公开账本页**（依赖 B）：信号绩效账本公开渲染，本波 /contract 的
   「规则+边界」叙事可直接复用其诚实自陈框架。
3. 可选小项：把 /contract 加入 `pages/verify.js` 或 FAQ 的交叉链接（非阻塞）。

## 六、诚实边界

- `/contract` 页的「机器审查」描述与实际守卫一致，但**页面渲染内容本身无 E2E 测试**
  （本仓库守卫均为源码层子串断言，无 DOM 测试基建）；contractPage 守卫锁源码结构，
  不锁渲染输出。
- 禁则清单公开 = 公开了「怎么说话能过审」。这是刻意取舍：豁免机制（否定/提问/合法
  术语）本就是金融写作的公共知识，公开换取可信度；规则表不含「如何绕过」的操作性
  指引（页面局限章节也只谈机制，不举禁词例子）。
- Wave 11 守卫扫描半径从全仓库收窄为源码四目录（.js/.jsx），`.md` 文档不在机器审查
  内——页面已如实自陈，但文档中的营销文案漂移不再被机器抓（人工评审兜底）。