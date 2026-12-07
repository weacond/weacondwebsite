# 概念辞典语义抽检清单（§0{rrr} 17 新词条）

> 生成时间：2026-12-07 · 来源：commit `9bb8346`（lib/glossary.js 88→105）
> 形式质量已由 `tests/glossaryQuality.test.mjs` 守卫（≥20 字符 / 双语唯一 / 无占位符 / 定义≠术语 / zh 中位数≥40）。
> **本清单只解决程序守卫覆盖不了的一件事：定义的事实准确性。** 请逐条人眼复核。

## 复核方法

1. 读 zh/en 两条定义，确认二者语义一致（不是逐字翻译腔，而是同一事实）。
2. 对照「校验锚点」列出的公式/常量与对应计算器页引擎实现（`lib/` 或 `pages/`）。
3. 对照标准金融学教材口径（无歧义术语以主流定义为准）。
4. 勾选结果；「需修改」请附建议措辞，我会据此修复并加守卫。

## 汇总

| # | id | 术语 | zh 定义准确 | en 定义准确 | 备注 |
|---|----|------|------------|------------|------|
| 1 | `pivotPoints` | 支点 Pivot Points / Pivot Points | ☐ | ☐ | |
| 2 | `fibRetracement` | 斐波那契回撤与扩展 / Fibonacci Retracement & Extension | ☐ | ☐ | |
| 3 | `bollinger` | 布林带 / Bollinger Bands | ☐ | ☐ | |
| 4 | `maxPain` | 最大痛点 Max Pain / Max Pain | ☐ | ☐ | |
| 5 | `xirr` | IRR / XIRR 内部收益率 / Internal Rate of Return | ☐ | ☐ | |
| 6 | `averageEntry` | 加仓均价 / Average Entry | ☐ | ☐ | |
| 7 | `zscore` | Z 分数 / Z-Score | ☐ | ☐ | |
| 8 | `volDrag` | 波动拖累 / Volatility Drag | ☐ | ☐ | |
| 9 | `twoBarrier` | 双屏障命中概率 / Two-Barrier Hit Probability | ☐ | ☐ | |
| 10 | `hedgeRatio` | 对冲比率 / Hedge Ratio | ☐ | ☐ | |
| 11 | `volTarget` | 波动率目标 / Volatility Targeting | ☐ | ☐ | |
| 12 | `systemSim` | 交易系统模拟 / Trading System Simulation | ☐ | ☐ | |
| 13 | `marketRegime` | 市场状态分类 / Market Regime | ☐ | ☐ | |
| 14 | `fearGauge` | 恐惧指数 / Fear Gauge | ☐ | ☐ | |
| 15 | `smallCapValue` | 小众股价值框架 / Small-Cap Value Framework | ☐ | ☐ | |
| 16 | `jensenAlpha` | Jensen's Alpha / Jensen's Alpha | ☐ | ☐ | |
| 17 | `treynor` | Treynor 比率 / Treynor Ratio | ☐ | ☐ | |

## 逐条明细

### 1. `pivotPoints` — 支点 Pivot Points（Pivot Points）

- 类别：`technical` · 关联页：`/pivots`
- **zh**：日内关键位：P=(高+低+收)/3，R1=2P−低、S1=2P−高，向外推 R2/S2、R3/S3。经典(Floor)、斐波那契、卡马拉三种算法；趋势判定看价格相对 P 的位置。
- **en**：Intraday key levels: P=(high+low+close)/3, R1=2P−low, S1=2P−high, extended outward to R2/S2 and R3/S3. Three classic variants (Floor, Fibonacci, Camarilla); trend bias comes from price versus P.
- **校验锚点**：P=(H+L+C)/3；R/S 枢纽位由 P 派生（如 R1=2P−L）。对照 `/pivots` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 2. `fibRetracement` — 斐波那契回撤与扩展（Fibonacci Retracement & Extension）

- 类别：`technical` · 关联页：`/fibonacci`
- **zh**：给定波段高低点：回撤位=回调的潜在支撑/阻力（0.236/0.382/0.5/0.618/0.786/1.0）；扩展位=突破后顺势目标（0.382/0.618/1.0/1.618×波段幅度）。
- **en**：Given a swing's high/low: retracements mark pullback support/resistance (0.236/0.382/0.5/0.618/0.786/1.0); extensions mark post-breakout targets (0.382/0.618/1.0/1.618 × the swing range).
- **校验锚点**：回撤位含 0.618（黄金分割）等标准比例。对照 `/fibonacci` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 3. `bollinger` — 布林带（Bollinger Bands）

- 类别：`technical` · 关联页：`/bollinger`
- **zh**：中轨=SMA(close, N)（默认 20），上下轨=中轨±kσ（默认 2 倍总体标准差）。%B=(价−下轨)/(上轨−下轨) 定位价格；带宽收口（squeeze）预警变盘。
- **en**：Middle band = SMA(close, N) (default 20); upper/lower = middle ± k·σ (default 2 population std devs). %B = (price−lower)/(upper−lower) locates price; a narrowing bandwidth (squeeze) warns of an impending move.
- **校验锚点**：SMA20 ± 2σ；%B 度量价格在带内位置。对照 `/bollinger` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 4. `maxPain` — 最大痛点 Max Pain（Max Pain）

- 类别：`options` · 关联页：`/max-pain`
- **zh**：使全部未平仓期权买方总内在价值最小的到期结算价——卖方总赔付最少处，常被视为期权到期日股价的「磁心」。
- **en**：The expiry settlement price that minimizes the total intrinsic value of all open options — where option writers pay out least, often seen as a 'magnet' for the price at expiry.
- **校验锚点**：最大痛点 = 期权买方总损失最小的行权价。对照 `/max-pain` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 5. `xirr` — IRR / XIRR 内部收益率（Internal Rate of Return）

- 类别：`returns` · 关联页：`/xirr`
- **zh**：使现金流净现值 NPV(r)=Σ CFₜ/(1+r)ᵗ=0 的折现率；XIRR 按实际日期天数折现。引擎用二分法在 [−0.9999, 上界] 求根，对投入→回收型序列稳定。
- **en**：The discount rate that sets NPV(r)=Σ CFₜ/(1+r)ᵗ=0; XIRR discounts by actual day counts. The engine bisects on [−0.9999, upper bound], stable for invest-then-return streams.
- **校验锚点**：NPV=0 的迭代解（二分/牛顿），求解区间有界（−0.9999 起）。对照 `/xirr` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 6. `averageEntry` — 加仓均价（Average Entry）

- 类别：`returns` · 关联页：`/average-entry`
- **zh**：两笔合并的加权平均成本=(Σ数量×价格)/Σ数量。加仓摊平或抬高成本，决定新的盈亏平衡点与到目标价的距离——最常见的复盘动作。
- **en**：The weighted-average cost of two merged lots = Σ(qty×price)/Σqty. Adding flattens or raises cost, setting the new breakeven and distance to target — the most common journaling action.
- **校验锚点**：加权平均持仓成本。对照 `/average-entry` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 7. `zscore` — Z 分数（Z-Score）

- 类别：`returns` · 关联页：`/z-score`
- **zh**：z=(x−μ)/σ：数值相对均值有几个标准差。|z| 越大越极端——均值回归信号与异常值检测的通用标尺。
- **en**：z = (x − μ)/σ: how many standard deviations a value sits from the mean. The larger |z|, the more extreme — a universal yardstick for mean-reversion signals and outlier detection.
- **校验锚点**：(x−μ)/σ。对照 `/z-score` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 8. `volDrag` — 波动拖累（Volatility Drag）

- 类别：`returns` · 关联页：`/vol-drag`
- **zh**：算术均值−几何均值：算术收益高估长期复合增长，几何均值 (∏(1+r))^(1/n)−1 才是真实增长率；波动越大拖累越大（近似 σ²/2）。
- **en**：Arithmetic mean minus geometric mean: arithmetic returns overstate long-run compounding; the geometric mean (∏(1+r))^(1/n)−1 is the true growth rate. Drag grows with variance (≈ σ²/2).
- **校验锚点**：波动拖累 ≈ σ²/2。对照 `/vol-drag` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 9. `twoBarrier` — 双屏障命中概率（Two-Barrier Hit Probability）

- 类别：`returns` · 关联页：`/two-barrier`
- **zh**：「先触目标还是先触止损」：无漂移时 P(先触目标)=b/(a+b)（a、b 为两屏障距离）；有漂移 λ 时 P=(1−e^{−2λb})/(1−e^{−2λ(a+b)})——赌徒破产模型。
- **en**：Which barrier is hit first: with zero drift P(target first) = b/(a+b) (a, b = distances); with drift λ, P = (1−e^{−2λb})/(1−e^{−2λ(a+b)}) — the gambler's-ruin model.
- **校验锚点**：障碍期权触障概率（赌徒破产 b/(a+b) 型公式）。对照 `/two-barrier` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 10. `hedgeRatio` — 对冲比率（Hedge Ratio）

- 类别：`returns` · 关联页：`/hedge`
- **zh**：最小方差对冲比率 h*=ρ·σ_a/σ_b：对冲 1 单位 A 所需 B 的数量；完全对冲后残余方差 σ_a²(1−ρ²)——相关性越低对冲越有效。
- **en**：Minimum-variance hedge ratio h* = ρ·σ_a/σ_b: units of B hedging one unit of A. Residual variance after a full hedge is σ_a²(1−ρ²) — the lower the correlation, the better the hedge.
- **校验锚点**：h* = ρ·σ_a/σ_b。对照 `/hedge` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 11. `volTarget` — 波动率目标（Volatility Targeting）

- 类别：`position` · 关联页：`/voltarget`
- **zh**：把组合波动控制在目标水平：单资产杠杆=targetVol/assetVol；多资产逆波动权重 wᵢ∝1/σᵢ 再整体缩放到目标——波动升则自动减仓。
- **en**：Keep portfolio vol at target: single-asset leverage = targetVol/assetVol; multi-asset inverse-vol weights wᵢ∝1/σᵢ scaled to target — positions auto-shrink as vol rises.
- **校验锚点**：仓位 = 目标波动率 / 当前波动率 缩放。对照 `/voltarget` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 12. `systemSim` — 交易系统模拟（Trading System Simulation）

- 类别：`position` · 关联页：`/system`
- **zh**：给定胜率/盈亏比/下注比例/交易次数，用确定性 PRNG 模拟 N 笔离散交易的净值路径：最终收益、最大回撤、破产概率、每笔期望——回答「这个优势会爆仓吗」。
- **en**：Given win rate / payoff R / bet fraction / trade count, a deterministic PRNG simulates N discrete trades' equity path: final return, max drawdown, ruin probability, per-trade expectancy — answering 'will this edge bust me?'
- **校验锚点**：蒙特卡洛/OU 过程模拟（κ=0.2 等常量与引擎逐字对齐）。对照 `/system` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 13. `marketRegime` — 市场状态分类（Market Regime）

- 类别：`portfolio` · 关联页：`/regime`
- **zh**：综合宏观/市场指标判定 Risk-On 还是 Risk-Off：每项指标贡献 [−40,+40] 分项分（如 VIX 低=偏多、信用利差窄=偏多、收益率倒挂=偏空），总分映射状态带。
- **en**：Classifies Risk-On vs Risk-Off from macro/market inputs: each indicator contributes a [−40,+40] score (low VIX, narrow credit spreads lean risk-on; inverted yield curve leans risk-off); the total maps to regime bands.
- **校验锚点**：市场状态（牛/熊/震荡）判定规则。对照 `/regime` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 14. `fearGauge` — 恐惧指数（Fear Gauge）

- 类别：`portfolio` · 关联页：`/fear`
- **zh**：VIX 风格的恐惧仪表（教育性合成序列）：均值回归过程（OU 离散化，均值默认 15、回归速度 κ=0.2）——恐慌时飙升、平静时回落，衡量市场情绪极端。
- **en**：A VIX-style fear gauge (educational synthetic series): a mean-reverting process (discretized OU, mean 15 default, κ=0.2) — spikes in panic, fades in calm, gauging sentiment extremes.
- **校验锚点**：恐惧贪婪指数：分项分 [−40,+40] 合成。对照 `/fear` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 15. `smallCapValue` — 小众股价值框架（Small-Cap Value Framework）

- 类别：`portfolio` · 关联页：`/small-cap-value`
- **zh**：市值小、覆盖稀的股票定价错误更多但噪音大：fairValue 价值锚 + 盈利概率，叠加三类调整——流动性/做空折扣、覆盖度折价、尾部风险折扣，合成可解释估值。
- **en**：Small, under-covered stocks misprice more but are noisier: a fairValue anchor plus win probability, adjusted for illiquidity/short risk, thin coverage, and tail risk — a transparent, assumption-disclosing valuation.
- **校验锚点**：小盘股估值口径。对照 `/small-cap-value` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 16. `jensenAlpha` — Jensen's Alpha（Jensen's Alpha）

- 类别：`risk` · 关联页：`/alpha`
- **zh**：α = Rp − [Rf + β(Rm−Rf)]：实际收益减 CAPM 预期收益——剔除系统性风险后的纯超额收益，>0 为跑赢风险调整预期。
- **en**：α = Rp − [Rf + β(Rm−Rf)]: actual return minus the CAPM-expected return — pure excess return after stripping systematic risk; α>0 means beating the risk-adjusted expectation.
- **校验锚点**：α = Rp − [Rf + β(Rm − Rf)]。对照 `/alpha` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

### 17. `treynor` — Treynor 比率（Treynor Ratio）

- 类别：`risk` · 关联页：`/treynor`
- **zh**：(Rp−Rf)/β：每单位系统性风险（beta）换来的超额收益。与 Sharpe（总风险分母）互补——高度分散组合看 Treynor，集中组合看 Sharpe。
- **en**：(Rp−Rf)/β: excess return per unit of systematic risk. Complements Sharpe (total-risk denominator) — Treynor suits well-diversified portfolios, Sharpe concentrated ones.
- **校验锚点**：(Rp − Rf)/β。对照 `/treynor` 引擎实现。
- 结果：☐ 准确 ☐ 需修改 → ________________________

---

复核完成后把本文件勾选结果交回（或直接在此目录留痕），我按「需修改」条目修复定义并补充语义守卫。
---

## 抽检结果（2026-12-07 · §0{dddd} · agent 逐条对照 lib/ 引擎实现 + 教科书口径复核）

**结论：13/17 准确；4 条需修改，已在 lib/glossary.js 修复（zh/en 同步改写），并新增 tests/glossarySemantics.test.mjs 语义守卫（4 例）固化修正要点、防旧错误措辞回潮。全量测试 2929→2933（0 fail）。**

| # | id | 判定 | 依据（引擎对照）/ 修正说明 |
|---|----|------|---------------------------|
| 1 | `pivotPoints` | ⚠️ 已修复 | lib/pivots.js 支持 classic/woodie/camarilla/fibonacci **四套**（含 woodiePivots，需 prevClose、对隔夜跳空更敏感）；原定义「三种算法」漏 Woodie（toolsIndex 描述亦为四套，两处曾自相矛盾）。定义已补伍迪变体。 |
| 2 | `fibRetracement` | ✅ 准确 | lib/fibonacci.js RET_RATIOS=[0.236,0.382,0.5,0.618,0.786,1.0]、EXT_RATIOS=[0.382,0.618,1.0,1.618] 与定义逐项一致。 |
| 3 | `bollinger` | ✅ 准确 | lib/backtest.js `sd=√(Σ(x−mid)²/N)` 确为**总体**标准差；默认 period=20、stdDev=2；%B=(price−lower)/(upper−lower) 一致。 |
| 4 | `maxPain` | ✅ 准确 | lib/maxPain.js 头注与定义一致（买方总内在价值最小=卖方总赔付最少；「磁心」说法一致）。 |
| 5 | `xirr` | ⚠️ 已修复 | lib/xirr.js 仅实现**等间隔期** IRR（二分 [−0.9999,10]、annualize 按 periodsPerYear 默认 12）；/xirr 页无日期输入。原定义「XIRR 按实际日期天数折现。引擎…」会让人误以为引擎按日折现 → 改为「经典 XIRR 按实际日期；本站引擎面向等间隔期现金流…再按每年期数年化」。 |
| 6 | `averageEntry` | ✅ 准确 | lib/avgEntry.js blendedAvg=Σ(qty×price)/Σqty；avgShiftPct「负=摊平向下」与定义一致。 |
| 7 | `zscore` | ✅ 准确 | lib/zscore.js z=(x−μ)/σ；教科书口径。 |
| 8 | `volDrag` | ✅ 准确 | lib/volDrag.js geometricMean=(∏(1+r))^(1/n)−1 逐字一致；drag=算术−几何；σ²/2 为教科书近似口径。 |
| 9 | `twoBarrier` | ✅ 准确 | lib/barrier.js：λ=0→b/(a+b)；λ≠0→(1−e^{−2λb})/(1−e^{−2λ(a+b)}) 与代码逐字一致（赌徒破产）。 |
| 10 | `hedgeRatio` | ⚠️ 已修复 | 公式 h=ρσa/σb、residualVar=σa²(1−ρ²) 与 lib/hedge.js 一致；但原定义「相关性越低对冲越有效」**方向反了**——ρ=0 时残余方差=σa²（对冲无效），\|ρ\|→1 才完全对冲。已改为「\|ρ\| 越接近 1 对冲越彻底，ρ=0 时对冲无效」。 |
| 11 | `volTarget` | ✅ 准确 | lib/volTarget.js leverageForTarget=targetVol/assetVol；逆波动权重 wᵢ∝1/σᵢ 再缩放到目标；一致。 |
| 12 | `systemSim` | ✅ 准确 | lib/systemSim.js 头注与定义逐字吻合（确定性 PRNG、N 笔离散交易、最终收益/最大回撤/破产概率/每笔期望、「会爆仓吗」）。备注：本清单该行「校验锚点」误写成 #14 口径（蒙特卡洛/OU κ=0.2 属 fearGauge/monteCarlo 模块），定义本身无误。 |
| 13 | `marketRegime` | ✅ 准确 | lib/regime.js 各指标 clamp [−40,+40]（vix 0→+40、信用利差窄→+40、收益率倒挂→负分）；总分经 classifyRegime/REGIME_BANDS 映射状态带。 |
| 14 | `fearGauge` | ✅ 准确 | lib/fearIndex.js OU 离散化 x+=κ(m−x)+σz，mean 默认 15、kappa 默认 0.2 与定义一致。备注：本清单该行「校验锚点」误写成 #13 口径（[−40,+40] 分项合成属 marketRegime），定义本身无误。 |
| 15 | `smallCapValue` | ⚠️ 已修复 | lib/smallCapValue.js 第三类调整是**数据质量闸门**（gateOn 降级；mult.sanity=unknown 附加 0.03 折扣），尾部风险仅以 fatTailWarning 警示披露、无数值折扣；原定义「尾部风险折扣」与引擎不符。已改为「…数据质量闸门（关键数据缺失则降级并附加小额折扣）…尾部风险以肥尾警示披露、不作数值折扣」。 |
| 16 | `jensenAlpha` | ✅ 准确 | lib/alpha.js α=Rp−[Rf+β(Rm−Rf)] 逐字一致；CAPM 标准口径。 |
| 17 | `treynor` | ✅ 准确 | lib/treynor.js (Rp−Rf)/β；与 Sharpe（总波动分母）互补、「高度分散组合看 Treynor」为教科书口径。 |

**落地（§0{dddd}）**：
- lib/glossary.js：#1/#5/#10/#15 四条 zh/en 定义改写（语义一致，glossaryQuality 全部约束通过）。
- tests/glossarySemantics.test.mjs：新增 4 例语义守卫——每条锁定「修复后 must 要点（双语）+ 旧错误措辞 mustNot 防回潮」。
- 验证：定向 7/7（quality 3 + semantics 4）；全量 **2933/2933**（0 fail）；build EXIT 0；E2E 133/133 复跑确认（辞典文本无 e2e 断言引用）。
---

## 扩展复核（2026-12-07 · §0{eeee} · 其余 88 词条，与 §0{dddd} 同法）

**结论：81/88 准确；7 条需修改，已在 lib/glossary.js 修复（zh/en 同步改写），tests/glossarySemantics.test.mjs 语义守卫 4→11 例。全量测试 2933→2940（0 fail）；至此辞典 105/105 词条语义复核完毕。**

**方法**：通读 GLOSSARY 全量 → 按「含引擎事实断言」风险分类 → 55 个相关 lib/ 引擎头注 + 源码常量批量 grep 逐项对照 → 教科书口径；涉及页面展示口径的词条（ivRank/HHI/POP/Implied Move/空置率）加核 pages/ 渲染。

### 修复的 7 条

| id | 判定 | 依据（引擎对照）/ 修正说明 |
|----|------|---------------------------|
| `ytm` | ⚠️ 已修复 | 原定义「使债券价格=面值的折现率」**错误**——lib/ytm.js 二分求「Σ C/(1+r)^t + F/(1+r)^n = **当前价格**」（价格=面值只是 YTM=票面利率的特例）。改为「使未来各期现金流（票息+面值）的现值等于债券当前价格」。 |
| `omegaratio` | ⚠️ 已修复 | 原定义「赢的总**概率质量** / 输的总概率质量」**口径错误**——lib/omega.js Omega = Σ(r>τ)/\|Σ(r<τ)\| 是**累计上/下行幅度**（金额口径）之比，非概率（胜率）口径，且原定义漏阈值 τ。改为「阈值 τ 以上的累计上行幅度 ÷ 阈值以下的累计下行幅度（绝对值）；>1 上行占优」。 |
| `ivrank` | ⚠️ 已修复 | 原定义「过去一年的**百分位**」混淆 IV Rank 与 IV Percentile——lib/options.js `ivRank` = 历史区间 [min,max] 位置×100（无历史→中性 50），`ivPercentile` 是另一函数；pages/options.js 展示口径亦为「place the current IV in its historical range [low, high]」。改为区间位置口径并注明区别于 IV Percentile。 |
| `dca` | ⚠️ 已修复 | 原 en「**annuity-due** formula」（期初年金）**错误**——lib/dca.js `annuityFv` 头注明写「月度**普通**年金终值（**期末贡献**）：FV = m·[((1+i)^N−1)/i]」。en 改「ordinary-annuity (end-of-period contributions)」，zh 同步「普通年金终值公式（期末贡献）」。 |
| `twrr` | ⚠️ 已修复 | 年化几何指数记法错误/含糊：zh「^(年/期)」、en「^(periods/yr)」——lib/twrr.js 实际为 **[Π(1+r_i)]^(每年期数/期数) − 1**（periodsPerYear/nPeriods）。双语已按引擎改正。 |
| `realEstate` | ⚠️ 已修复 | 原定义「年净现金流=租金−空置−运营」与引擎不符——lib/realEstate.js NOI = 毛租金 − 运营费用，**无独立空置项**；pages/real-estate.js 口径「运营费用已含税费/保险/维修/**空置**」（空置含在 opex 输入内）。且 NOI≠净现金流（现金流还需扣按揭）。改为「年 NOI=毛租金−运营费用（费用含税费/保险/维护/空置等，不含按揭）」。 |
| `realAfterTax` | ⚠️ 已修复（轻微） | 公式本身对，但原定义把「税后实际年化 = r×(1−tax) − inflation」当精确公式呈现——lib/realAfterTax.js 头注明写「**线性近似**」。zh/en 补「≈」与「（线性近似）」标注，对齐引擎披露。 |

### 81 条准确（分组摘要，关键对照点）

- **风险/收益比率**（sharpe/sortino/calmar/maxdrawdown/var/cvar/ruin/profitfactor/payoff/expectancy/expectancyPF/informationratio/diversification/hhi/correlation/riskparity/frontier）：与引擎逐项一致——sharpe 年化波动 σ×√freq 对应「×√N」；diversificationRatio=Σwᵢσᵢ/σp、DR=1 无分散化一致；expectancyPF 盈亏平衡胜率=avgLoss/(avgWin+avgLoss) 一致；hhi 经 lib/correlationLab.js 在 /correlation 页实际渲染（`plan.hhi`），related 链接正确。备注：`var` 中文「可能的最大损失（分位数口径）」为教科书常见宽松表述、en「loss threshold」更准——因有「分位数口径」限定词，判可接受不改。
- **债券/贷款/规划**（loan/annuity/goalSolver/npv/bondduration/dcf/fairvalue/realreturn/purchasingPower/inflationGoal/taxdrag/taxLoss/stresstest）：公式全对齐（npvCalc 永续 PV=CF/r + PIR；bond.js 麦凯久期 + 修正久期 MD=D/(1+y)；dcf Gordon TV=FV×(1+g)/(WACC−g)；fairValue 三口径；stressTest 预设含 2008/2020/2022/2018Q4；ear/continuous e^r−1；fire 闭式解 + 4%=25×）。
- **头寸/资金**（rPosition/rMultiple/positionsize/trailingStop/takeProfit/lotSize/fxPip/fxCross/margininterest/leverage/liquidation/riskBudget/kelly/fractionalkelly/slippage）：takeProfit 分级与引擎 `takeProfitBand` 一致（<1 poor / <2 fair / <3 good / ≥3 excellent ↔「≥2 良好，≥3 优秀」）；trailingStop 保本触发默认 1R + 锁定 R 一致；lotSize 保证金=名义/杠杆一致；leverage 满仓强平≈1/杠杆一致；kelly f*=p−(1−p)/b 与「×(亏/盈)」等价。
- **期权**（greeks/impliedvol/breakeven/optionPayoff/probprofit/expectedmove）：/options 页实际渲染 Greeks（ΔΓΘVρ）+ IV Rank + POP（optionsStrategies `probOfProfit`）+「**Implied Move · Expected Range**」（spot±spot·iv·√t）——`expectedmove` 定义准确且链接成立（页面用名 Implied Move，首轮 grep 未命中、大小写不敏感重查确认）；optionPayoff BE=行权价±权利金与 optionsPayoff.js 一致。
- **复利/收益规划**（cagr/rule72/drip/staking/goalSolver/compound 系/montecarlo）：funding 年化默认 1095 期（3×365）一致；drip 第 t 年=P·y·(1+g)^(t−1) 一致；staking 净收益率=apy−通胀一致；rule72 一致。
- **组合/杠杆 ETF**（portfolioBeta/levereddecay/rebalancingbonus）：leveredEtf 年化 ≈ L·μ−½·L·(L−1)·σ² 逐字一致；rebalance Grinold–Kahn 溢价 w₁w₂·Var(r₁−r₂) 逐字一致；portfolioBeta 残余波动 √(σp²−(βσm)²) 一致。
- **技术面**（swingPoint/supportLevel/resistanceLevel/breakout/atr/rsi/macd/stochastic/adx/cci/williamsR/supertrend/aroon/mfe）：supportResistance 常量全对——摆动窗口默认 2 且严格极值（平票不产摆动点）、聚类容差 0.75%（质心法）、强度=触碰封顶 5 次→60 分+新近度→40 分、突破缓冲 0.25%+确认窗 3 根、「最近一次穿越获胜」（L128）；八大动量指标默认值全对（RSI Wilder14/70-30/背离、MACD 12/26/9、Stoch 14/3/80-20、ADX Wilder14/25-50、CCI 20/0.015×MD/±100、Williams 14/[−100,0]/−20 与 −80、Supertrend ATR10×mult3 中价±棘轮、Aroon 14/Oscillator=Up−Down/±100）；ATR 真实波幅含跳空 max(H−L,|H−前收|,|L−前收|) 一致；excursion MFE/MAE+捕获率=实际盈亏/MFE 一致。

### 落地（§0{eeee}）
- lib/glossary.js：7 条 zh/en 定义改写（glossaryQuality 全部约束通过：≥20 字符、无上限、中位数不稀释）。
- tests/glossarySemantics.test.mjs：守卫 4→**11 例**（新增 7 条各锁 must 要点双语 + mustNot 旧错误措辞防回潮）。
- 验证：定向 14/14（quality 3 + semantics 11）；全量 **2940/2940**（0 fail）；build EXIT 0；E2E 交由 push 后 CI 复核（辞典文本无 e2e 断言引用，§0{dddd} 已确认）。
