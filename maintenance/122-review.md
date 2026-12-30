# 122 · ClientWrite 校订记录

2026-12-30，中文翻译与校订：xiongcc。

- Shridhar Khanal / Stormatics，2026-12-28，[Why statement_timeout Can't Stop a Query Stuck in ClientWrite](https://stormatics.tech/blogs/postgresql-clientwrite-statement-timeout)。已确认中文翻译授权。
- 核对正文、六步演示、两张表、四项操作和日志。保留原作者视角，不收录活动广告。将终端命令、SQL、输出分别排版。原文按等待事件选择全部会话，正文就近限定独立容器，验证脚本仅操作测试进程。
- 原文两种布局为同一张图，沿用 Stormatics 署名，使用 picture 选择[横版](https://i0.wp.com/stormatics.tech/wp-content/uploads/2026/12/postgresql-clientwrite-statement-timeout.png?fit=1600%2C1080&ssl=1)与[竖版](https://i0.wp.com/stormatics.tech/wp-content/uploads/2026/12/postgresql-clientwrite-statement-timeout-mobile.png?fit=1200%2C2199&ssl=1)。按实际 JPEG 格式归档。

## 技术核对

- [ProcessClientWriteInterrupt](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/backend/tcop/postgres.c#L515-L550) 在写阻塞时检查 ProcDiePending，允许处理中断时抑制发往客户端的错误消息，避免再次阻塞或破坏部分发送的协议消息。[超时回调](https://github.com/postgres/postgres/blob/REL_18_STABLE/src/backend/utils/init/postinit.c#L1293-L1308) 区分 SIGINT 和 TransactionTimeoutPending。延迟处理限于持续阻塞的写路径，不适用于所有瞬时 ClientWrite 采样。
- [信号函数](https://www.postgresql.org/docs/18/functions-admin.html#FUNCTIONS-ADMIN-SIGNAL)：取消返回真仅确认信号已发送；终止传入正等待值才会等待进程退出。不要把原文观测的两秒当作上限。
- [Linux TCP_USER_TIMEOUT](https://man7.org/linux/man-pages/man7/tcp.7.html) 包括数据未确认和零窗口导致数据不能发出。[PostgreSQL](https://www.postgresql.org/docs/18/runtime-config-connection.html#GUC-TCP-USER-TIMEOUT) 对 Unix 域套接字忽略该参数。[PgBouncer query_timeout](https://www.pgbouncer.org/config.html#query_timeout) 按查询时长计算，非专门的写入等待计时器。两项网络实验均为原作者结果。

## 本地复核

```bash
node maintenance/122-verify.cjs /opt/homebrew/opt/postgresql@16/bin
node maintenance/122-verify.cjs /opt/homebrew/opt/postgresql@18/bin
```

macOS 上独立初始化 PostgreSQL 16.14 和 18.4，仅在私有临时目录监听 Unix 域套接字。为分辨取消与超时的错误来源，每种情形单独启动 psql；返回约 32 MiB 数据，暂停读取。PID 来自专用 application_name。超时缩短至 1.5 秒，不对比原文 Docker 环境的耗时。

| 操作 | psql 暂停时 | 恢复读取后 |
| --- | --- | --- |
| statement_timeout | 约 3 秒仍为 active / Client / ClientWrite | ERROR: canceling statement due to statement timeout |
| pg_cancel_backend | t，仍在 ClientWrite | ERROR: canceling statement due to user request |
| pg_terminate_backend(pid, 3000) | t，目标 PID 已消失 | psql 报连接关闭 |
| transaction_timeout（仅 18.4） | 约 3 秒仍在 ClientWrite | FATAL: terminating connection due to transaction timeout |

读者判断：单次 ClientWrite 不能推断客户端故障；持续等待先查接收方和网络，区分取消语句和终止会话，确认目标再操作。
