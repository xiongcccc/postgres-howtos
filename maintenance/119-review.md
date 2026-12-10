# 119：数据库分支译文与技术校审

日期：2026-12-10。中文翻译与校订：xiongcc。

## 来源、授权与完整性

- [One Postgres branch after another](https://boringsql.com/posts/how-postgresql-branching/)，Radim Marek / boringSQL，2026-12-06。用户在本次对话明确确认已获得作者全文翻译授权；不把此前其他作者的授权或配套代码许可套用到正文。
- 保留原文全部技术章节、三种文件/实例方案、PR 生命周期、脱敏成本、托管服务和 Neon 架构比较。没有改成另一篇 Howto 或重新编排为本站原创实验。
- 原文正文没有图片、SVG、canvas 或表格；13 个 pre 包含 SQL、Python、Shell、配置、错误与恢复日志，以及 PGDATA 字符图和 Rust 枚举，均保留。13 个代码块与 HTML 提取文本逐一比对，仅忽略结尾换行，完全一致。导航、订阅表单、页脚不收录。
- 原始英文 H1 保留，展示中文标题由元数据提供。技术译文系列，主主题工程实践，交叉主题存储、复制与运维。新增为 119，不更改任何旧路由。
- 配套 [pg-branch-recipes](https://github.com/boringSQL/pg-branch-recipes) 为 BSD-2-Clause；许可全文连同原版权保存在 `119-code-LICENSE.txt`，文章文末链接。没有执行下载的 ZFS / root / 删除脚本，也没有移除本机 PostgreSQL 的任何安全检查。

核对输入 SHA-256：

```text
网页 HTML       0a5794c0e3fac7578af551a7f86d60bcb9b02d9d295d9cd5ddf1cc53669d5853
dbcommands.c    add6f7d37d8d621ebb793d1d28c8b36a3f015b0140011dc47a709a6e2f46c94b
copydir.c       06701209f0d3b8d100862afebb944a8333c49ed82e48857197863b6685d8b138
```

## 技术校订

### 数据库克隆与事务状态

`REL_18_STABLE/src/backend/commands/dbcommands.c` 在选择执行复制路径前调用 CountOtherDBBackends，并检查 prepared transactions；普通 idle 连接也阻止模板复制。关闭 ALLOW_CONNECTIONS 只阻止新连接，不终止已有会话。正文没有把改源码跳过检查当作解决办法。

pg_xact 保存提交等状态，不单独代表所有活动事务；MVCC 可见性还依赖快照与活动事务。源库后来提交使克隆行可见的例子指新快照，不承诺同一 REPEATABLE READ 快照也改变结果。用简短译注说明，不扩写为事务入门课。xmin/xmax 在原文是简化模型，未额外宣称 xmax 永远是单一删除事务而不能是 MultiXact。

### FILE_COPY 与检查点

CreateDatabaseUsingFileCopy() 源码先 RequestCheckpoint(...FLUSH_ALL)，遍历各表空间复制，再在提交前 RequestCheckpoint(...WAIT)。是复制前后两次检查点，不是两轮复制。正文明确修正，并保留原文对繁忙实例影响的判断。DROP DATABASE 的检查点也核对过。

copydir.c 的 Linux 路径使用 copy_file_range，macOS 使用 COPYFILE_CLONE_FORCE；是否实际共享数据块取决于操作系统、文件系统与配置。Linux 慢速回退不能推广成所有系统均静默复制。GNU cp --reflink=always 和 PostgreSQL 的 clone GUC 也不是同一个系统调用承诺。

VACUUM FREEZE 可以提前设置相关提示位、减少首次读取的 CoW 写入，不保证分支此后完全不产生页面修改。翻译采用“减少”，不把效果绝对化。关闭逻辑订阅后仍需等待 worker 退出并清除其他源库连接。

### 原子快照与暂停备库的边界

官方 [文件系统级备份](https://www.postgresql.org/docs/18/backup-file.html) 要求关闭服务器或取得一致性快照；在线非原子复制需要符合备份协议并保留完整恢复 WAL。[恢复控制函数](https://www.postgresql.org/docs/18/functions-admin.html#FUNCTIONS-RECOVERY-CONTROL) 说明暂停回放时 WAL 接收继续。

原作者 `level2-reflink-replica/branch-create.sh` 确认只是 pause、等待 paused、CHECKPOINT、cp、resume、清理连接配置、启动、promote。未看到保证文件/控制文件/WAL 一致性的完整在线备份流程，也未看到停止接收或阻止 WAL 与重启点变化的措施。不能把一次小规模启动成功当作任意负载下复制都可靠。正文在原样脚本之前明确指出这一限制，并提供 pg_basebackup、原子快照、停止备库复制三种可靠路线；不悄悄把原脚本换成另一套未注明来源的命令。

不会故意制造损坏以追求一个失败截图，机制核对和已证明的持续 WAL 接收足以否定“暂停即静态快照”这个假设；没有宣称已经复现作者方案的数据损坏事故。

### 启动隔离、时间线与恢复

- 数据、WAL、表空间须覆盖同一一致时点；pg_tblspc 绝对符号链接必须指向分支自己的表空间。只克隆一个 ZFS dataset 不等于自动克隆所有子 dataset。
- 副本 postmaster.pid 的移除只针对副本，不得针对运行中的源库。生产归档、定时任务、订阅必须在副本第一次启动时就隔离，不能只绑定 127.0.0.1 后认为不存在出站影响。
- archive_mode、shared_preload_libraries、max_logical_replication_workers 等启动参数先行覆盖；ALTER SYSTEM 后 reload 不能代替需要重启的配置。原文清理 SQL 保留，不把它描述为万能的启动隔离方案。
- pg_ctl promote 会切换时间线；时间线并不能代替归档目的地隔离，同一 timeline 的物理副本尤其可能使用相同段名。
- pg_basebackup 恢复的 unlogged 表为空，本地验证通过。克隆静止模板与崩溃恢复完整实例不是同一种路径，不能将 unlogged 清空推广为所有 CREATE DATABASE 克隆都会发生。
- Docker 镜像的数据路径、容器与宿主的监听地址分别说明；宿主机绑定 127.0.0.1 不是容器内 listen_addresses=localhost。ufw 风险与 Docker 文档一致。
- 原文 PITR 示例的 0/5A000028 是作者示意 LSN，不是现场可照抄的目标；保留作者未在 Hetzner 运行该示例的说明。本文未执行其 AWS 命令，未接触生产归档。
- 云服务状态按原文 2026-12-06 处理；实现概念与商业交付状态区分，不将产品公告当作已测能力。云服务未作为本地验证结果。

参考：[CREATE DATABASE](https://www.postgresql.org/docs/18/sql-createdatabase.html)、[file_copy_method](https://www.postgresql.org/docs/18/runtime-config-resource.html)、[pg_basebackup](https://www.postgresql.org/docs/18/app-pgbasebackup.html)、[PITR](https://www.postgresql.org/docs/18/continuous-archiving.html)、[Docker 网络与防火墙](https://docs.docker.com/engine/network/packet-filtering-firewalls/)。

## 本地实测

```sh
python3 maintenance/119-verify.py --pg-bin /opt/homebrew/opt/postgresql@18/bin
```

PostgreSQL 18.4 Homebrew，macOS；三个独立临时目录、Unix socket 55439 / 55440 / 55441、不监听 TCP。没有使用已有 5432 实例、真实生产数据或管理员 root 脚本。在线基础备份使用 --no-sync 仅缩短这个可丢弃实验的落盘等待，不作为生产备份建议；备份内容通过 pg_verifybackup。

实际结果：

```text
file_copy_method = clone：可用
源库 idle 会话：FILE_COPY / WAL_LOG 均被拒绝，SQLSTATE 55006
ALLOW_CONNECTIONS false：拒绝新连接，已有会话仍可 SELECT
test_a 删除 500 行后：test_a=500，test_b=1000，源模板=1000
DROP DATABASE WITH (FORCE)：存在 idle 连接时仍完成删除
在线基础备份：pg_verifybackup 通过，恢复日志包含 redo starts
源库备份时未提交 id=2，备份后提交：源库为 {1,2}，独立副本仍只有 {1}
副本再插入 id=3：源库 {1,2}，副本 {1,3}
unlogged：源库 3 行，恢复后的独立副本 0 行
备库确认 paused 后：接收 LSN 前进，回放 LSN 不变，新增 id=4 暂不可见
恢复回放后：备库追上并看到 id=4
```

这验证了模板隔离、受支持基础备份的独立事务可见性、unlogged 恢复语义和暂停回放边界。未复现原文 ZFS/XFS 空间数字、时延、云服务、PITR 归档、每 PR 生命周期或不安全逐文件复制方案；没有将这些范围标成已实测。脚本 finally 停止所有临时实例并删除目录。

## 读者与文字复核

主读者为熟悉 PostgreSQL 基础操作的 DBA、后端与 CI 维护者。译文应帮助读者区分同实例数据库克隆、完整实例分支与托管的历史分支；能判断选择静态模板还是独立实例，并理解数据新鲜度、脱敏、CoW 空间和外部副作用的成本。

保留原作者试验叙事而不冒充本站经历。13 个代码块均来自原文，本站验证不额外进入正文凑教程。没有新增封面、无关样例、惯例清理章节或每段免责声明；必要译注只针对可见性、检查点和操作安全。

主观编辑自评：忠实性 24/25、技术准确性 24/25、可读性 23/25、可核查性 24/25，合计 95/100。属于编辑判断，不冒充独立专家或真实读者评分。

## 网站验收

- `node maintenance/build-catalog.mjs` 完成，119 条记录；119 进入首页最近收录，日期 2026-12-10，114 仅退出首页最近五篇。技术译文系列共 7 篇，系列页展示六个入口，其余可通过“全部 7 篇”查找；116 的筛选检索和专题入口保留，不要求它永远出现在六个预览位中。
- `node --test maintenance/test-catalog.cjs maintenance/test-seo.cjs`：37 项通过。新增 119 的来源、系列、日期、别名检索、代码块、关键数字、校订边界和验证记录检查。
- `/tmp/howto119-qa.cjs`：静态 `/articles/119/` 与旧 `#/docs/119`，390 / 768 / 1440，深浅色，共 12 组。标题、canonical、正文正常；13 个代码块逐一核对浏览器可见文本，代码复制后也与原文一致（仅规范化显示层结尾换行）。
- 390 宽度下 12 个较宽代码块可容器内横向滚动；使用 CDP 触摸事件真实滑动备库脚本。768 宽度下 6 块需要滚动，1440 下都可完整展示。没有整页横向溢出，代码工具栏和复制按钮不挤压正文。
- 12 组均点击“暂停备库回放”目录并刷新，定位仍正确，对应安全译注可见；现场主题切换正常。页面没有 img，不增补与原文无关的装饰图片。
- 根地址、`#/`、`#/README` 最近收录均为 119 且日期正确；技术译文 + 技术博客 + 作者组合检索只返回 119。禁用 JavaScript 后静态正文、13 个代码块和可靠性译注仍完整可读。
- 118 静态页原有 5 张表、6 根数据条仍在，未改动其正文。没有 pageerror 或本地 HTTP 资源错误。
- 人工查看桌面浅色首屏、移动暗色首屏及备库脚本截图，文字和高亮可读。截图在 `/tmp/howto119-qa`，不加入仓库。未做真机 Safari 或真实 ZFS 主机检查。
- `git diff --check` 通过。本次没有改动全站 CSS 或浏览器脚本。生成文件统一由目录构建更新，未手改首页、侧栏、搜索或静态页面。
- 不自动提交或推送，保留此前未提交的 118 文章。本地预览 `http://127.0.0.1:4177/articles/119/`，旧入口 `http://127.0.0.1:4177/#/docs/119`。
