# 120：ColdFront 译文与技术校审

日期：2026-12-10。中文翻译与校订：xiongcc。

## 来源、授权与完整性

- [原文](https://www.pgedge.com/blog/pgedge-coldfront-a-cold-tier-you-can-write-to-in-postgres)：pgEdge ColdFront 1.0: a cold tier you can write to in Postgres (yes, really)，Jimmy Angelakos / pgEdge，2026-12-08。用户在本次对话明确确认已获得本文全文翻译授权。
- 按技术译文收录，保留作者第一人称、研发经历、全部 14 个技术章节层级及三个问答，没有改为本站原创 Howto。新增“技术校订参考”集中列出核对依据。
- 英文 H1 保留，展示中文标题、主题、来源、别名和日期由元数据提供。编号 120，主主题存储，交叉主题 SQL、复制与性能，不改旧路由。
- 原网页 `.post-content` 内有 3 个 SQL 块、62 个段落，没有 img、SVG、canvas、table 或字符图。3 个代码块与原网页 DOM 文本逐字一致，含英文注释、缩进及引号。导航、订阅区、广告图与页脚不收录，没有遗漏技术配图。

核对输入：

```text
原文 HTML SHA-256：24ea4a368dacf868988a58e2d024a7bdab1b02f6015d0694227fa7ce3c7bd5ca
ColdFront tag：v1.0.0
固定提交：3af4b3b1b629d21d295d49d6b39ff5ab0395c6ad
SQL 1 SHA-256：7277fd868558777d39c3a6225db088802ba53c0598b1b8b8a5cf723f87e784aa
SQL 2 SHA-256：88727a3284dfe1ec2a7263e0ecf1b8bdfc44b01c78fc9684a56f792d0ed3c6e2
SQL 3 SHA-256：245ade597a38f02e705cdc86278f02d61d40b001f64e2f8d658ec158dc26c1bb
```

HTML 保存在 `/tmp/howto120-original.html`；源码只读克隆至 `/tmp/howto120-coldfront`，没有执行部署脚本，也不把整个网站 HTML、广告额外入库。

## 技术校订

### 模式、组件与路由

核对固定 tag 的 README、`docs/architecture_tiered.md`、`docs/architecture_decoupled.md`、`internal/view/view.go` 及扩展源码。

- 社区 PostgreSQL 16、17、18 不需内核补丁；DuckDB / pg_duckdb / duckdb-iceberg 依赖项目补丁的事实保留在原文补丁章节，不能混成整个软件栈都无需补丁。
- 统一视图实际使用 `UNION ALL`，归档水位划分冷热两支，不去重；正文就近简短译注。问答仍沿用原文 UNION 统称，由前述译注解释。
- decoupled 不存该业务表的堆数据，仍保存视图、registry 和协调状态；未译成 PostgreSQL 完全没有任何状态。
- `post_parse_analyze` 改写相关语句，`ProcessUtility` 处理相应 DDL；raw_query 的描述明确限定为冷层写入，纯热层写入仍可由 PostgreSQL 执行。
- MERGE 的视图支持需 PostgreSQL 17+，仍受 ON 条件与跨层限制；本文是功能介绍，不把支持 MERGE 扩大为所有语法兼容。完整 caveats 集中链接，不逐项堆警告。
- 接入已有 Iceberg 表默认只读，p_writable 可开启写入，release 保留底层数据；外部引擎不参与 bakery，相关冲突说明保留。
- 原文简化了首次 bootstrap 和各分区迁移的切换时序；架构文档表明先统一入口，再各分区捕获变更与切换水位。保留原文整体流程，不把架构叙述变成可照抄的迁移操作协议。

### 事务、回滚与崩溃原子性

`docs/caveats.md` 说明冷层在事务第一次冷读后固定 Iceberg 快照；热层遵循 PostgreSQL 隔离级别，READ COMMITTED 下两层后续可见性不等价。

扩展 `src/coldfront.c` 的事务回调和 caveats 一致：pg_duckdb 在 XACT_EVENT_PRE_COMMIT 提交 Iceberg，ColdFront 在 COMMIT 释放 claim；前者到 PG commit record 之间崩溃，可能保留冷写但丢失 PG 写。

混合 PG 和冷写默认受 duckdb.unsafe_allow_mixed_transactions 限制，一些自身跨层的语句会 LOCAL 开启。正文保留普通 ROLLBACK 说明，以一个就近译注交代隔离与提交窗口，不推导跨存储崩溃原子性，没有附无关事务实验。

### DELETE 与历史副本

`docs/compaction.md` 与 caveats 说明 UPDATE / DELETE / MERGE 使用 position-delete 文件；compaction 重写数据文件，历史快照继续固定旧文件，snapshot expiry 才能释放只被旧快照引用的文件，orphan removal 另行处理无引用文件。备份、对象版本及保留策略也独立。

原文用 GDPR 说明可写冷层价值，正文保留归属，并就近说明一条 DELETE 不会抹除历史快照和备份；不提供未经核实的法律合规结论。

### 提交协调、依赖补丁与形式化模型

- claim / ack 经 Spock 复制，票号、应答屏障与节点内咨询锁用于协调同一 Iceberg 表的提交，不是所有表的全部读写都串行。
- 项目文档明确为 Lamport 1978 分布式互斥加 Ricart–Agrawala 1981 延迟应答。原文以面包店取号类比，译文用“类似的排队机制”衔接，未说是原封不动的共享内存面包店算法。
- 追加先 stage Parquet，再于 PRE_COMMIT 取得 claim，补丁在其内重取父快照；UPDATE / DELETE / MERGE 因 position-delete 与 compaction 的交互，仍先 claim。未补丁回退同步顺序，外部写入的冲突例外保留。
- `docs/formal/Bakery.tla` 的 NodeLive / AlivePeersHaveAcked 与文件头假设正确存活检测；实现看 pg_stat_replication.reply_time 与 peer_alive_window_ms。模型 crashed 标记不涵盖仍可访问 catalog 的分区节点。正文用一个简短译注说明假设，不将有界模型检查扩为任意网络分区的完备证明。
- 原文 TLA+ 章节的竞态注入、补丁检查和多组配置均保留；没有宣称本站运行了 TLC、崩溃/分区验证或多节点压测。

### 向量布局与原作者测试数字

质心、cluster id、行组、谓词下推及 compactor 排序作用，核对 `docs/architecture_vectors.md` 与 `docs/usage_vectors.md`。

原文 1000 万行、1024 维、1000 簇、20 个探测簇、约 94% 召回和约 38 倍保留为这篇博客的数字。v1.0.0 的 usage_vectors.md 另一张表为 93.2%、592 ms 和全扫 32 s（约 54 倍）；输入、构建与批次不应混用，不擅自替换原文数字，不宣称本站复现。TPC-DS 99 条指查询执行覆盖，不当作性能排名或正式审计。

## 验证范围与读者复核

主读者为了解表、分区和事务的 DBA / 后端工程师。读完应能解释统一视图如何访问冷热层，文件上传与 catalog 提交如何拆开，多节点怎样协调同一表提交，以及行组布局为何能减少向量读取。

逐节对照原文，保留研发者语气与不同详略。没有套路化开场、总结、清理章节，未为凑流程加实验；不将作者经历改成本站亲历。catalog、claim、IVF、行组、咨询锁就近解释，参考集中在文末。四个译注分别说明 UNION ALL、历史删除、事务、故障模型的实质差异。

本机没有 Docker，未独立部署 ColdFront、Lakekeeper、对象存储和 Spock，也未执行 SQL 功能测试或安装庞大依赖。元数据保持 not-recorded，记录文档/源码核对；渲染和代码保真测试不计作数据库实测。

## 网站验收

- `node maintenance/build-catalog.mjs` 完成，120 条记录，统一更新首页、侧栏、专题、系列、全文索引与静态页面。首页最近收录首篇为 120，日期 2026-12-10；115 退出首页最近五篇与系列六篇预览，但完整筛选、专题、静态目录和旧路由保留。对应测试改为检查真实专题与完整系列检索，不要求老文章永久留在有限预览位。
- `node --test maintenance/test-catalog.cjs maintenance/test-seo.cjs`：38 项通过。新增 120 的来源、分类、日期、搜索、代码 SHA-256、事务/历史数据/故障模型校订与未实测状态检查。
- `/tmp/howto120-qa.cjs`：静态 `/articles/120/` 和旧 `#/docs/120`，390 / 768 / 1440 宽，深浅色，共 12 组通过。标题、canonical、四个译注及元数据均正常，无整页横向溢出。
- 3 个 SQL 块的浏览器文本及逐块复制结果均与原文一致。390 宽三个块均支持局部横向滚动，实际派发 CDP 触摸滑动验证；768 和 1440 无需滚动。目录跳到“难点：多个写入者如何正确提交？”后刷新，定位不偏移；现场切换主题正常。
- 根地址、`#/`、`#/README` 最近收录均为 120，日期正确；技术译文 + 技术博客 + Jimmy Angelakos 组合检索唯一返回 120。禁用 JavaScript 仍有完整正文、3 个 SQL 块和四个译注。
- 119 仍有 13 个代码块，118 仍有 5 张表和 6 根数据条。无 pageerror 或本地 HTTP 资源错误。
- 人工查看桌面浅色首屏、移动暗色首屏及暗色事务译注截图，文字、目录和代码颜色可读，无重叠。截图位于 `/tmp/howto120-qa`，不加入仓库；没有做真机 Safari 验证。
- `git diff --check` 通过，没有修改全站 CSS 或浏览器脚本；所有生成物均经构建更新。没有 commit 或 push，不影响线上。
- 本地预览：`http://127.0.0.1:4177/articles/120/`，旧入口 `http://127.0.0.1:4177/#/docs/120`。

## 行内格式补检与修复

用户指出两种模式段落直接显示了原始 `**`。初轮验收虽然检查了代码、主题、锚点与首屏，但没有验证这两个段落的强调语义，因此漏检；此前“12 组通过”不能代表行内格式已被检查。

在固定版本 Marked 中复现：`**分层模式（tiered）**前面` 渲染为带字面星号的段落，而 `**分层模式**（tiered）前面` 正确生成 strong。中文括号/冒号位于强调结尾，后面紧接正文时也会出现同类边界问题。修复采用移动强调范围，不改解析器、不全局替换正文。

- 全部 120 个静态文章的正文 DOM 扫描，发现 120 的两处与旧文 33、59、64、76、88、99 的九处，共七篇十一处。仅修复相应 Markdown 边界，代码与文件名中的星号保持原样。
- 对六篇旧文分别与 HEAD 比对：移除加粗标记后的正文完全一致，所有代码块完全一致；120 三个原文 SQL 的 SHA-256 检查继续通过。
- 新增 `test-seo.cjs` 回归检查所有文章渲染后的正文，排除 pre / code 等字面上下文，对未解析的成对强调标记报错；使用已复现的坏例、正确例、文件通配符及代码符号验证检查器自身。另明确要求 120 的两个模式名生成 strong 元素。
- `node --test maintenance/test-catalog.cjs maintenance/test-seo.cjs`：39 项通过；构建和 `git diff --check` 通过。
- 扩展 `/tmp/howto120-qa.cjs`，在原 12 组深浅色/尺寸/新旧路由矩阵中检查模式名 strong 和正文不含字面 `**`；六篇旧文的新旧入口也逐个核对对应 strong。全部通过，无页面错误与本地资源错误，复制、滚动、目录及刷新仍正常。
- 另外截取修复后的“两种模式”段落：桌面浅色与移动暗色，截图位于 `/tmp/howto120-qa/fixed-emphasis-*.png`。编辑标准的发布前检查加入行内格式 DOM 验收，后续不再仅凭 Markdown 或首屏确认格式。
- 没有提交或推送。
