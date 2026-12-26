# 121：PostgreSQL 连接策略译文与技术校审

日期：2026-12-10。中文翻译与校订：xiongcc。

## 来源、授权与完整性

- 原文：[Plan, don't guess: Build a Postgres connection strategy](https://pgcraftsman.io/posts/postgres-connection-strategy/)，Scott Mead / PgCraftsman，2026-12-08。用户在本次对话明确确认已获得本文全文翻译授权。
- 保留全部八个技术章节、六条优化建议、两张表、五个 pre 和两个技术 SVG。作者的第一人称、团队问答、演讲经历与 PostgreSQL 17.10 / PgBouncer 1.26 压测数字归原作者；未改为本站实验或另写 Howto。
- 网页 prose 中五个 pre 逐字保留，含 pgbench 命令、日志和四个公式示例。行内公式保留运算符与含义，中文正文补明毫秒换秒及 67ms 的取整口径。
- 原图是两个内联 SVG，不是封面。以结构化 DOM 提取并翻译 18 + 16 个文字标注，保留全部原路径、图形和 viewBox；生成独立深浅色 SVG，在 figure 中署名。没有遗漏图或插入装饰性图片。
- 新增编号 121，技术译文系列，主主题查询性能，交叉运维；保留英文 H1 与旧 Hash 入口，展示标题与日期在 data/articles.json 维护。

原网页输入：`/tmp/howto121-original.html`，SHA-256：

```text
2071d6bf6c695659cf333b13096704028fade884d1b7b4b048d3224073939df9
```

五个代码 / 输出块 SHA-256：

```text
383b7cae58935e46a7571a62b756a5a558f4108ba3d5770c036c432549be6ab6
86286372baa0d72b9a581e3c20ee96415bd9c561e322c3ebd6b02b48a98e6e66
1f22f447949bf6eca763b75346cf311f75eabfa315360fca93a51a36d5d50536
b839d9e1decdb236258c3b9c55044438b010f0f71e74241e572054ca661899f9
12109a9a2e98396b75443e7bc6ee756212c737cf631452e64812b7a43593b42c
```

图像再生成：`node maintenance/121-figures.mjs /path/to/original.html`。脚本只变更源 SVG 的标注、字体和深浅色，未执行网页脚本，不访问外部媒体。原网页整体和无关导航、分享按钮不入库。

## 技术核对

### Little 定律的边界和平均值

核对 John D. C. Little 1961 原论文摘要与原始论文，以及 PostgreSQL / PgBouncer 文档。L、λ、W 必须对应同一系统边界和一致平均口径。平均在途数量并非配置最大连接数；总请求耗时不能直接当作借出连接到归还的占用时间。多次借用、无数据库访问的请求，需用借用速率或每请求总占用量建模。

原文开头“无需测试即可回答”保留为作者的容量算术判断。正文通过就近译注说明平均量与池容量余量，并在结尾保留作者要求压测验证的步骤；未把公式说成对任意到达分布或 SLO 都能给出准确容量。

配置上限代替平均 L 时，L/W 只是占用时间固定、连接全忙时的理想上界。W 会随并发争用变化，不能线性外推。333ms、3.3s 都是理想预算边界，实际不能由均值直接给出不排队概率。

原文在最后一节将 p95=293ms 乘 3000 得 879（约 880）；保留比较并明确译注：这既不是 Little 定律的均值计算，也不是并发的 p95，不能据此计算“95% 不排队”池容量。957/293≈3.266，取 3.3 正确，但单个分位比值不足以证明池饱和或定位瓶颈。

依据：[1961 原论文](https://doi.org/10.1287/opre.9.3.383)、[原论文公开副本](https://bpb-us-e1.wpmucdn.com/sites.mit.edu/dist/9/2055/files/2020/05/ContentServer.pdf)。未引入其他博客的二次定义作为技术结论依据。

### 各层槽位、CPU 与连接池

- PgBouncer transaction mode 在事务结束后释放服务器连接，default_pool_size 按用户 / 数据库组合计算，不是全局一个池；原文图 2 的这一条件完整保留。
- PostgreSQL max_connections 限制全部建立的连接，包含 idle；pg_stat_activity active 也不等于正在 CPU 上运行，它可能正在等待。图中“busy”是作者的建模示意，不是参数语义。正文就近解释。
- 16 核约束的是同时获得 CPU 的执行，不是系统只允许 16 个查询在途；I/O、锁等待、并行 worker 都改变关系。译文在对应段落明确 CPU 上执行，并补简短译注，未推荐“池大小永远等于核数”。
- 图示表达单请求逐层资源占用；SQL 多次执行、异步处理或并行查询可有更复杂关系，不推导绝对嵌套或各层固定数量比例。

依据：[PgBouncer 配置](https://www.pgbouncer.org/config.html#default_pool_size)、[PG17 max_connections](https://www.postgresql.org/docs/17/runtime-config-connection.html#GUC-MAX-CONNECTIONS)、[PG17 pg_stat_activity](https://www.postgresql.org/docs/17/monitoring-stats.html#PG-STAT-ACTIVITY-VIEW)。

### pgbench 统计与数值

原文使用固定 20 客户端、未限速的闭环运行。TPS × 平均客户端延迟接近 20，是客户端在途工作量，不保证 PG / PgBouncer 实际忙连接数为 20；-C 包括每个事务新建连接开销。正文补充该口径，不把闭环观察当作应用开放到达模型的实证证明。

原表日志原样保留。显示平均延迟已取整，四行乘积为 20.045034、20.050107、19.998195、19.985216；源表全部写 20.0，正文使用“约 20”并说明取整，不擅自修改作者记录。pgbench 命令使用 Unix socket，不能将该测试耗时归因于 TLS。

复核：3000×0.212=636；20/0.000093≈215053.8；50/150≈0.3333；500/150≈3.3333；150×0.02=3；200/3000≈66.6667ms；200/0.212≈943.4（约 940）；200/0.03≈6666.7（约 6700）；3000×0.03=90；3000×0.150=450；3000×0.001=3。原表 67ms 与 200 个连接分别来自同一未取整预算；不能用已经取整的 67ms 再反算并称精确等于 200，正文就表说明。

依据：[PG17 pgbench](https://www.postgresql.org/docs/17/pgbench.html)。没有为了复现作者笔记本的 TPS 而额外建立压测环境，没有虚构新日志。

### 事务空闲、握手与预处理

- 原文把新连接开销直接概括为 TLS、认证、后端创建；译为“使用 TLS 时还要握手”，避免声称 Unix socket 也需要 TLS。
- 原文对 idle in transaction 的锁 / Vacuum 影响过于概括；使用“可能保留锁或旧快照”，单独 BEGIN 并不必然已持有阻碍清理的旧快照。保留提交后再做慢操作与 idle_in_transaction_session_timeout 建议。
- 预处理复用解析等工作，不自动减少每次执行的网络往返。正文保留作者列举，译注区分 prepared、合并批处理和 pipeline，未把 pipeline 与 prepared 混为一种机制。

依据：[PG17 协议流程](https://www.postgresql.org/docs/17/protocol-flow.html)、[libpq pipeline](https://www.postgresql.org/docs/17/libpq-pipeline-mode.html)。

## 文字与读者复核

主读者为有基本 PostgreSQL 使用经验的 DBA 和后端工程师。正文应能让读者区分请求时间、连接占用时间与 CPU 时间，计算某一层的平均占用量，理解为什么先缩短连接占用可能比扩池更有效。

八节逐项对照，保留原作者的具体问答、公式与数据；不过度改写为教程，不加无关建表、样例输出或清理章节。必要译注用于实际会误导规划的统计边界，参考集中在文末；原图说明和改图署名保留。表格、公式、加粗都要检查渲染结果，不能仅看源码。

本站仅完成文档与公式核对、网站测试，不独立复现作者的 PostgreSQL / PgBouncer 压测，validation 保持 not-recorded。页面与计算测试不当作数据库实测。

## 网站验收

- `node maintenance/121-figures.mjs /tmp/howto121-original.html` 生成四个 SVG，分别翻译 18 / 16 个标注；对照原 SVG，path、rect、circle、ellipse、line 等全部图形属性完全一致，未重画或丢弃源图信息。
- 源网页 DOM 的五个 pre 与 Markdown 五个代码块全文相等；渲染和复制也逐块核对。两张表的行数、原数字和公式均保留，原表取整差异在正文与本记录说明。
- `node maintenance/build-catalog.mjs` 完成；121 条记录，首页最近收录首篇为 121，日期 2026-12-10。116 退出最近五篇，114 退出系列六篇预览，二者仍有完整专题、检索与静态 / 旧入口。对应测试检查完整系列检索和真实专题，不要求老文章永久留在有限预览位。
- `node --test maintenance/test-catalog.cjs maintenance/test-seo.cjs`：40 项通过。新增 121 的来源、别名、系列、日期、校订边界、五个原文代码块 SHA-256、两表与四个 SVG 检查；全站未解析强调标记回归继续通过。
- `/tmp/howto121-qa.cjs`：静态 `/articles/121/` 与旧 `#/docs/121`，390 / 768 / 1440，深浅色，共 12 组通过。标题与 canonical 正确，无页面级横向溢出；主要公式、问句和六个优化项正确生成 strong，正文无字面 `**`。
- 每组复制五个代码 / 输出块，文本均与原文一致；两图按主题加载相应文件且 naturalWidth=760，图片预览和原始尺寸工作正常。移动端可将 760px 原图局部平移阅读；桌面能完整容纳时原始尺寸切换按既有逻辑禁用。
- 390 下两张表都可容器内横向滚动，使用 CDP 触摸事件验证真实滑动，暗色交替行可读；768 / 1440 无需横向滚动。目录跳转“把这些计算用起来”后刷新仍定位正确，现场主题切换正常。
- 单独打开四个 SVG，18 / 16 个文字元素的 getBBox 均有尺寸且位于 viewBox 内，没有裁切。正文图、移动端图、表格与 p95 译注已截图并人工查看，颜色、标注和加粗可读；截图位于 `/tmp/howto121-qa`，不入库。没有做真机 Safari 检查。
- 组合检索技术译文 + 技术博客 + Scott Mead 唯一返回 121；根地址、`#/`、`#/README` 最近收录均正确。禁用 JavaScript 时保留完整正文、五个代码块、两表与两图。120 的两个模式名仍生成 strong。
- 浏览器无 pageerror 和本地资源错误；`git diff --check` 与目录生成物一致性检查通过。无全站 CSS / 运行时逻辑改动，不修改旧文章正文。
- 没有 commit 或 push。本地预览 `http://127.0.0.1:4177/articles/121/`；旧入口 `http://127.0.0.1:4177/#/docs/121`。
