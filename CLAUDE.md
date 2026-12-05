# CLAUDE.md — Agent 信用分 + 受治理付款钱包（项目名：VouchGate）

> 本文件是给 Claude Code 的项目说明。每次开工先读完本文件，严格按这里的范围和优先级做事。
> 开发者是单人参赛，时间极紧：**一切以"周日 08:00 前能提交一个能跑的 demo"为最高优先级。**

---

## 0. 实施状态（2026-12-05 更新，以此为准）

- 项目名定为 **VouchGate**；ENS 主名 `vouchgate.eth`，子名 `buyer` / `good` / `new` / `sybil.vouchgate.eth`。
- **Bloxchain 落地方式已确定（与第 3 节"可能的落地方式"不同）**：官方 `BasicAccount` 禁用了"附带付款"（attached payments），
  guard 也只检查 (目标合约, 函数选择器)，不检查金额和收款人，所以白名单方案走不通。改为：
  - 自写小合约 **CreditGuard**（Hardhat 测试；Foundry 安装被服务器安全规则拦截，改用 Hardhat）存评分服务写入的分数；
  - Bloxchain 账户里 `TRUSTPAY_AGENT` 角色**只能**调用 CreditGuard：`pay`（≥70 且不超限额，Agent 签名 meta-tx，broadcaster 中继，即时放行）
    和 `payApproved`（40–69，Agent 只能发起时间锁请求，owner 或 `TRUSTPAY_APPROVER`（开发者 MetaMask）签名批准后执行）；
  - <40 / 未注册：CreditGuard revert，即链上拒绝；即使人工批准也拒绝。
- 已踩坑：时间锁必须 >1 天（用 2 天）；创建账户约 7700 万 gas；配置批处理用估算 gas 会内层静默失败（要 gasLimit=0 + 高 gas）。详见 FEEDBACK.md。
- ENS：自建 ENSv2 PermissionedResolver；ENSIP-25/26/31 记录；EAC 只授权评分服务写 `vouchgate.score` / `vouchgate.decision`。
- 评分数据：ERC-8004 反馈 + Blockscout 公共接口（付款、钱包历史、首笔资金来源）。
- 许可证：开发者决定**赛后再加 BUSL**，当前仓库不放 LICENSE。
- 进度：模块 A/B/C/D(本地)/E/G 已完成并在 Sepolia 上验证；待办：GitHub + Vercel 上线、视频、FEEDBACK 表单、模块 H（Tachi，需开发者在网页水龙头领 Signet 币）。
- 地址与交易：见 `deployments/sepolia.json` 和 README。

---

## 1. 比赛背景

- 活动：ETHGlobal **Agentic Markets**（线上异步黑客松，2026-12-03 ～ 12-10）
- **提交截止：2026-12-06（周日）09:00 太平洋时间**。内部目标：**08:00 前提交**，留 1 小时缓冲。
- 赛道：**Building from Scratch**
- 目标奖项（最多选 3 个赞助方，本项目选满 3 个；赞助奖在提交时才勾选）：
  1. **ENS — Best Integration of AI Agents with ENSv2**（$5,000，1–4 名）——主线
  2. **ParticleCS — Best Governed Agentic App with Bloxchain Protocol**（$1,750，1–3 名）——主线
  3. **Tachi — Best Agentic App on Bitcoin with Tachi**（$1,750，1–3 名）——**主线（ENS + Bloxchain）全部跑通后才做**；没做完就提交时不勾选，不影响前两个
  4. 同时争取 **决赛入围（前 10 名）**，不需要用任何赞助方技术
- 明确不做：Hedera（Bloxchain 不支持 Hedera，等于重做一套）、Uniswap。

---

## 2. 产品定位（一句话）

**让人放心把钱交给 Agent：Agent 付款前自动查对方信用，可信的小额自动放行，可疑的挂起或在链上直接拒绝。**

- 对用户来说，这是**一个产品**：一个安全的 Agent 钱包。评分服务是它的内部引擎，不单独作为产品宣传。
- 类比："Agent 界的支付宝风控 + 芝麻信用"。
- 未来愿景（只在 README 结尾和视频结尾提一句）：信用分公开在 ENS 上，任何钱包和平台都能读取，逐步成为 Agent 经济的信用基础设施。

### 核心差异化

现有的 ERC-8004 信誉注册表**不验证反馈是否对应真实交易**，刷分成本很低。
本项目的评分**只认付过真钱的评价**，并通过 5 条规则识别刷单（见第 4 节）。
**Demo 里最出彩的一幕**：一个"刷单 Agent"原始好评很多，但信用分很低，付款时被链上拒绝，并附上每条规则的扣分明细。

---

## 3. 系统架构（四个模块）

```
             ┌─────────────────────┐
  Agent ───► │ MCP 服务 / SDK       │  工具：check_credit(ensName), pay(ensName, amount)
             └─────────┬───────────┘
                       │ 读信用分
             ┌─────────▼───────────┐        ┌──────────────────────┐
             │ 评分服务 (后端)      │ ─────► │ ENS 文本记录 (Sepolia)│ 写入分数/8004 编号/服务地址
             │ 索引 8004 反馈 +     │        └──────────────────────┘
             │ 链上付款记录 → 打分  │
             └─────────┬───────────┘
                       │
             ┌─────────▼───────────┐
             │ Bloxchain 受治理账户 │  链上强制执行：放行 / 挂起待审 / 拒绝
             └─────────┬───────────┘
                       │
             ┌─────────▼───────────┐
  人 ──────► │ 网页控制台 (Vercel)  │  设预算规则、审批挂起付款、查信用卡片和明细
             └─────────────────────┘
```

| 模块 | 职责 | 优先级 |
|---|---|---|
| A. Bloxchain 受治理账户 | Sepolia 上部署至少一个 governed Account；Agent 角色只能在规则内付款；需要演示**一次链上允许 + 一次链上拒绝**；大额或低分走"审核后结算"挂起流程 | P0 |
| B. ENS 身份 | Sepolia 上注册主名，每个 Agent 一个子名（如 `buyer.<主名>.eth`）；文本记录写入信用分、8004 agentId、服务地址（参考 ENSIP-25/26）；名字必须能正常解析 | P0 |
| C. 评分服务 | 读取 8004 反馈 + 链上付款记录，按第 4 节的 5 条规则算分，输出分数和明细，并写回 ENS 文本记录 | P0 |
| D. 网页控制台 | 输入 ENS 名查看信用卡片和扣分明细；演示三笔付款（放行 / 挂起 / 拒绝）；审批挂起付款；部署到 Vercel 作为在线 demo | P0 |
| E. MCP 服务 | 最简版两个工具：`check_credit`、`pay`；demo 中让 Claude 调用它去付款 | P1（时间紧可退化为命令行脚本） |
| F. x402 | 用 x402 发起付款 | P2（周六有空再加，前期用 ERC-20 转账模拟） |
| G. 付款后自动写回 8004 反馈（带付款交易哈希） | 形成"付款 → 评价 → 评分"闭环 | P1 |
| H. Tachi CreditGuard | 用 Solidity 写一个小合约部署到 Tachi 的 Bitcoin Signet：合约存评分服务写入的信用分，付款时分数够就放行、不够就链上拒绝；评分服务复用，只是多写一条链 | P1（主线跑通后做，预计 4–5 小时） |

### 关键设计原则

- **链上逻辑尽量简单**：重计算全部放在评分服务（链下），链上只做"读分数/读名单 → 按规则放行、挂起、拒绝"。
- **待确认（开工第一件事）**：先读 Bloxchain 文档和 SDK，确认规则怎么表达（角色、白名单、额度、审核后结算）。
  可能的落地方式（按文档选一种最简单的）：
  1. 评分服务把"高分可信地址"维护成 Bloxchain 账户里的允许目标 / 白名单，Agent 角色只能向名单内地址付小额，其余交易链上被拒；
  2. 大额或名单外交易走需要人工审批的挂起流程；
  3. 如果需要扩展 Account 合约才能读分数，**先别扩展**（官方说明扩展是可选的，不影响拿奖），优先用现成能力。
- 中心化评分服务是已知局限，在 README 中主动说明，并写上"未来让评分可验证、去中心化"的路线图。

---

## 4. 评分规则（5 条全部实现）

输入：目标 Agent 的收款地址 `payee`。
数据来源：ERC-8004 Reputation Registry 中对该 Agent 的反馈（每条带评价方地址 `client`），以及 Sepolia 上 `client → payee` 的付款记录。

1. **金额加权，小额几乎不计分**
   - 低于最低门槛 `MIN_AMOUNT` 的付款权重为 0。
   - 高于门槛的部分按 `log(1 + amount / MIN_AMOUNT)` 计分。
   - 目标：100 笔粉尘级付款总分接近 0。
2. **按不同付款方计数，不按笔数计数**
   - 同一付款方的多笔付款合并，边际递减（例如第 n 笔乘以 `1/n`，或对总额取对数）。
3. **付款方信誉加权（TraceRank 简化版）**
   - 维护一份手动种子名单 `SEED_TRUSTED`。
   - 付款方信誉 `payerRep` 由以下信号组成：钱包年龄、历史交易数、交互过的不同地址数、是否给高分服务付过款、是否有注册较久的 ENS 名或 8004 身份、是否在种子名单里或被种子付过款。
   - 新建钱包、只有一两笔交易的钱包，`payerRep ≈ 0`。
4. **资金来源追查（简化版：只往上追一层）**
   - 取付款钱包的**第一笔入账来源**（启动资金）。注意：纯买家钱包从不"收款"，但一定有"充值"，查的是充值来源。
   - 若付款方的资金来源 == 收款方（或其所有者）的资金来源 → 判定自买自卖，该付款剔除。
   - 若资金来源地址呈"扇形分发"（短时间内给大量新钱包各转一小笔）→ 这些付款方全部降权。
5. **时间衰减**
   - 每笔贡献乘以 `exp(-Δt / HALF_LIFE)`，越近期权重越高。

**输出**：`score`（0–100）+ `breakdown`（每条规则贡献或扣除了多少，以及被剔除的付款方列表和原因）。
`breakdown` 必须在网页上可视化，这是给评委看的重点。

所有参数（`MIN_AMOUNT`、`HALF_LIFE`、各信号权重、分数阈值）集中放在一个配置文件里。

### 钱包放行规则（示例阈值，可调）

| 条件 | 结果 |
|---|---|
| score ≥ 70 且 金额 ≤ 单笔限额 | 链上自动放行 |
| 40 ≤ score < 70，或金额超过单笔限额 | 挂起，等人工审批 |
| score < 40，或未注册 / 无法解析 | 链上拒绝 |

---

## 5. Demo 场景（需要自己在 Sepolia 上搭数据）

测试网上真实历史很少，必须用脚本造出以下场景：

1. **"优质服务 Agent"**：多个有历史、资金来源分散的"真实客户"钱包给它付过正常金额 → 高分 → 付款自动放行。
2. **"新服务 Agent"**：刚注册，几乎没有记录 → 中分 → 付款挂起，在控制台点击审批后结算。
3. **"刷单 Agent"**：一个地址给 100 个新钱包各转一小笔，这些钱包再给它小额付款并写好评 → 原始好评多但信用分低 → 付款被链上拒绝，明细显示规则 1/2/3/4 如何识别出刷单。

脚本要求：一键执行（例如 `pnpm seed:demo`），可重复运行，私钥从 `.env` 读取。

---

## 6. 两个奖项的硬性要求清单（提交前逐条打勾）

### ENS
- [ ] ENS 必须明显改善 Agent 的身份或可发现性，不能只是装饰
- [ ] Agent 名字注册在 **Sepolia**（或主网，主网加分）并能正常解析
- [ ] demo 必须真实可用，**不能写死数据**
- [ ] 提交时附**能在线访问的 demo 链接**（只交视频不合格）
- [ ] 尽量使用 ENSv2 特性：子名管理 Agent 群组、Enhanced Access Control（把特定记录的编辑权委托给 Agent / 评分服务）、Agent 文本记录（ENSIP-26）、关联 8004 注册（ENSIP-25）、收款偏好（ENSIP-31）

### ParticleCS / Bloxchain
- [ ] 使用最新公开版 `@bloxchain/contracts` 和 `@bloxchain/sdk`，以及**当前官方部署地址**
- [ ] 部署在官方支持的网络（用 Sepolia），至少一个 governed Account
- [ ] 公开 GitHub 仓库，README 写清：安装方法、架构、区块浏览器 / 交易链接
- [ ] **2–4 分钟**演示视频，展示**一次链上允许 + 一次链上拒绝**
- [ ] 仓库根目录放 **`FEEDBACK.md`**（对 Bloxchain 的使用反馈）
- [ ] 填写 Bloxchain Builder Feedback Form（https://forms.gle/DKkTisEkeEeh7nay7），附仓库链接和 FEEDBACK.md 链接
- [ ] 在提交说明中注明已填写表单

### Tachi（主线完成后才做）
- [ ] 用 Tachi 在 **Bitcoin Signet** 上部署智能合约（可用 Remix IDE on Tachi 或 EVM SDK）
- [ ] 演示一个能跑通的端到端流程：Agent 发起付款 → 合约按信用分**放行一次、拒绝一次**
- [ ] 测试币从 Tachi Signet Faucet 领取；交易链接用 Tachi Signet Explorer
- [ ] README 中单独一节说明 Tachi 部分，附合约地址和交易链接

### ETHGlobal 通用
- [ ] 在 ETHGlobal 后台创建项目，选择上述两个赞助奖
- [ ] 项目介绍、截图、仓库链接、在线 demo 链接、视频链接齐全

---

## 7. 链与合约

- 网络：**Ethereum Sepolia（chainId 11155111）**，所有模块都在这条链上
- ERC-8004（测试网统一地址，使用前在链上浏览器核对一次）：
  - Identity Registry：`0x8004A818BFB912233c491871b3d84c89A494BD9e`
  - Reputation Registry：`0x8004B663056A597Dffe9eCcC1965A193B7388713`
- Bloxchain：从官方文件读取 Sepolia 地址（不要用归档的旧版 catalog）
  https://github.com/PracticalParticle/Bloxchain-Protocol/blob/main/official-deployed-addresses.json
- ENSv2：Sepolia 合约地址以 ENS 官方 Deployments 页面为准（见文档链接）。如果某项 ENSv2 功能在 Sepolia 上不可用，先记录下来再决定替代方案，不要卡住进度。
- 付款代币：优先用 Sepolia 上的测试 USDC；拿不到就部署一个 mock ERC-20。
- 测试 ETH：ETHGlobal 水龙头每天 0.1 ETH。
- Tachi（第二条链，仅模块 H 使用）：Bitcoin Signet 上的 EVM 环境
  - 文档：https://docs.tachibtc.com/evm
  - Remix IDE on Tachi：https://remix.tachibtc.com/
  - Tachi MCP：https://mcp-signet.tachibtc.com/
  - Signet 水龙头：https://faucet.tachibtc.com/signet
  - Signet 浏览器：https://signet.tachibtcscan.com/
  - npm 包：https://www.npmjs.com/org/tachibtc
  - 链 ID、RPC 地址以文档为准，不要凭记忆填写

---

## 8. 文档链接（遇到不确定先读文档，不要凭记忆写接口）

- Bloxchain 开发文档：https://docs.bloxchain.app/developers
- Bloxchain GitHub：https://github.com/PracticalParticle/Bloxchain-Protocol
- `@bloxchain/sdk`：https://www.npmjs.com/package/@bloxchain/sdk
- `@bloxchain/contracts`：https://www.npmjs.com/package/@bloxchain/contracts
- ENSv2 概览：https://docs.ens.domains/ensv2/overview
- ENSIP-25（AI Agent 注册表与 ENS 名验证）：https://docs.ens.domains/ensip/25
- ENSIP-26（Agent 文本记录）：https://docs.ens.domains/ensip/26
- ENSIP-28（ENS 名拥有的账户）：https://docs.ens.domains/ensip/28
- ENSIP-31（收款偏好）：https://docs.ens.domains/ensip/31
- ENS Agent CLI：https://github.com/ensdomains/ens-cli
- ENS Building with AI：https://docs.ens.domains/building-with-ai/
- ERC-8004 规范：https://eips.ethereum.org/EIPS/eip-8004
- ERC-8004 合约：https://github.com/erc-8004/erc-8004-contracts
- TraceRank 论文（付款即背书的信誉排序）：https://arxiv.org/abs/2510.27554
- MCP TypeScript SDK：https://github.com/modelcontextprotocol/typescript-sdk

---

## 9. 技术栈建议

- 语言：TypeScript 全栈，pnpm monorepo
  - `packages/scoring`：评分引擎（纯函数 + 单元测试）
  - `packages/indexer`：读取 8004 事件和付款记录（viem）
  - `packages/wallet`：Bloxchain 账户封装（@bloxchain/sdk）
  - `apps/web`：Next.js 网页控制台（部署到 Vercel）
  - `apps/mcp`：MCP 服务
  - `scripts/`：部署脚本、demo 数据生成脚本
- 链交互：viem
- 如果需要自写合约：Foundry（必须写测试）→ 实际用 Hardhat（Foundry 安装被拦截），测试在 `contracts/test`

---

## 10. Claude Code 工作规则

1. **先规划再写代码**：每个模块开工前先读相关文档，给出方案，等开发者确认后再实现。
2. **纵向切片**：每次打通一条完整链路（例如"Agent 发起付款 → 被链上拒绝"），通了就 git commit，不要各层同时铺开写一半。
3. **不确定就查文档或问**：不要编造合约地址、函数名或 SDK 接口。
4. **私钥安全**：只用新建的测试钱包；私钥只放 `.env`，`.env` 必须在 `.gitignore` 里；不要把私钥打印到日志或写进代码；永远不要使用主网主钱包。
5. **评分引擎写成纯函数并配单元测试**，尤其要测"刷单场景得分低"。
6. **每完成一个切片，更新 README 的进度和交易链接**（评委要看 explorer 链接）。
7. **时间盒**：任何一个问题卡住超过 45 分钟，停下来，报告卡点并给出降级方案。
8. 许可证：~~仓库根目录放 `LICENSE`，使用 Business Source License 1.1~~ → 开发者决定赛后再加，当前不放。

---

## 11. 时间表（太平洋时间）

| 时间 | 目标 | 完成标准 |
|---|---|---|
| 周五上午 | 读 Bloxchain / ENS / 8004 文档，确认架构，初始化仓库 | 架构方案确认；monorepo 能跑 |
| 周五下午 | 模块 A：Bloxchain 账户部署到 Sepolia | 有一笔链上允许、一笔链上拒绝的交易哈希 |
| 周五晚上 | 模块 B：ENS 主名 + 3 个 Agent 子名 + 文本记录 | 名字能解析，文本记录可读 |
| 周六上午 | 模块 C：评分引擎（规则 1–3）+ 8004 注册 + demo 数据脚本 | 三个场景分数符合预期 |
| 周六下午 | 规则 4–5；评分写回 ENS；把分数接入钱包规则 | 刷单 Agent 付款被拒 |
| 周六晚上 | 模块 D：网页控制台，部署 Vercel | 在线 demo 可访问 |
| 周六深夜（主线全部跑通才做） | 模块 H：Tachi CreditGuard 部署到 Bitcoin Signet；再有余力做 MCP（E）和反馈写回（G） | Tachi 上有一笔放行、一笔拒绝的交易链接 |
| 周日 00:00–06:00 | 修 bug，录 2–4 分钟视频，写 README、FEEDBACK.md，填表 | 第 6 节清单全部打勾 |
| **周日 08:00 前** | **在 ETHGlobal 后台提交** | 提交成功截图 |

降级顺序（时间不够时按顺序砍）：x402 → 反馈写回 → Tachi（提交时不勾选该奖）→ MCP（改命令行脚本）→ 规则 5 → 规则 4 简化为只标红扇形分发。
**永远不砍**：Bloxchain 允许/拒绝演示、ENS 可解析名字、在线 demo、视频、FEEDBACK.md。

---

## 12. 视频脚本骨架（2–4 分钟）

1. 痛点（20 秒）：Agent 要花钱，但你不敢把钱包交给它；现有 Agent 评价能被刷。
2. 产品（20 秒）：一个安全 Agent 钱包，付款前自动查信用。
3. 演示（2 分钟）：三笔付款——优质 Agent 自动放行、新 Agent 挂起后审批、刷单 Agent 被链上拒绝，并展开扣分明细。
4. 技术（30 秒）：ENS 子名与文本记录、8004、Bloxchain 链上规则、5 条防刷规则。
5. 愿景（10 秒）：信用分公开在 ENS 上，未来任何钱包都能用。
