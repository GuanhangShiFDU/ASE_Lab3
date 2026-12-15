# Lab5 网约车平台的微服务可观测性

2026 高级软件工程 · 第 22 小组 · 最终联调 #71350634。[组内分工与启动步骤](README.md) · [课程要求](https://openmsg.yuque.com/openmsg/gp3cfs/coumm34x3mglx65f)

## 服务与接入概览

观测入口为乘客查询已接单订单的 `GET /order-query/orders/{id}`。Nginx 将请求转为 Order Query 的 `GET /orders/{id}`。Order Query 从读模型取订单，再通过 HTTP 请求 Driver 的 `GET /internal/drivers/{driverId}` 补充司机资料。Driver 不可用时，订单内容仍可读取，司机资料状态变为 `UNAVAILABLE`。[网关配置](frontend/nginx.conf) · [Order Query 入口](services/order-query/src/server.mjs) · [Driver 查询与容错实现](services/order-query/src/driver-lookup.mjs)

| 观测信号 | 自动采集 | 业务补充 |
| --- | --- | --- |
| 日志 | OpenTelemetry SDK 批量导出日志，并从活跃 Span 上下文取得关联 ID | 在订单详情、司机资料查询、重试和熔断处记录 JSON 事件和业务结果 |
| 指标 | Node HTTP 响应耗时直方图，含计数、状态码和时长。Node 运行时插桩采集事件循环利用率 | 增加带路由模板的详情耗时直方图与四类业务结果计数 |
| 追踪 | Node HTTP 记录入站 Span，Undici 记录出站 `fetch`，使用 W3C Trace Context 传播 | 给详情服务端 Span 标注 `/orders/{id}` 与 `app.order_query.result` |

Lab5 在 [Lab3 基础 Compose](compose.yaml) 和 [Lab4 网关叠加](compose.lab4.yaml) 上加载 [Lab5 可观测性叠加](compose.lab5.yaml)。[Node 预加载入口](services/shared/telemetry.mjs)在两个服务加载前初始化 SDK。[Collector](observability/collector.yaml)接收 OTLP HTTP，将日志发到 [Loki](observability/loki.yaml)、Trace 发到 [Tempo](observability/tempo.yaml)，并暴露指标供 [Prometheus](observability/prometheus.yaml)抓取。[Grafana 数据源](observability/grafana/datasources.yaml)随 Compose 配置。

## 一、日志采集与检索

[事件日志实现](services/shared/event-logger.mjs)输出单行 JSON。业务事件含 `time`、`level`、`service`、`instance`、`event`、`trace_id` 和 `span_id`，依事件附带结果、路由、响应码或失败原因。凭据与请求体不进入日志。Loki 以 `service_name` 作索引标签，Trace ID、Span ID、级别和事件作为结构化元数据检索。

在 Grafana **Explore → Loki** 选故障时间窗。最终联调中的下列 LogQL 返回 `driver_lookup_retry`、`driver_lookup_failed` 和 `order_query_detail` 三条 `WARN`。前两条的 `reason=network`，第三条的 `result=degraded`。三条 `span_id` 均为 `ee4ae2bc40e8c2b7`，与 Tempo 的 Order Query SERVER Span 一致。复跑时从脚本生成的 JSON 复制新的 `traces.outage.traceId`。[日志字段、等级和查询示例](docs/lab5-structured-logs.md) · [最终实测](docs/evidence/lab5-final/incident.json)

```logql
{service_name="order-query"} | trace_id="ada227611830ab1a53ffaf5a3b0c624b" | severity_text="WARN"
```

## 二、指标采集与可视化

[黄金指标仪表盘](observability/grafana/dashboards/lab5-golden-signals.json)由 [Grafana 配置](observability/grafana/golden-signals-provider.yaml)自动加载。采集端和 Prometheus 的周期均为 5 秒。Order Query 使用路由模板 `/orders/{id}` 聚合请求，业务结果分为 `complete`、`not_assigned`、`degraded` 和 `error`。[指标实现](services/order-query/src/server.mjs) · [完整 PromQL](docs/lab5-golden-signals.md)

| 面板 | 主要口径 |
| --- | --- |
| 流量 | 详情响应直方图 `_count` 的每秒速率，按路由汇总 |
| 延迟 | 详情直方图 `_sum` 除以 `_count` 的速率计算均值，通过累计桶计算 P95 |
| HTTP 失败率 | 详情 HTTP 5xx 除以全部已发出详情响应 |
| 业务失败率 | `degraded` 与 `error` 除以全部已分类业务请求 |
| 饱和度 | 按实例查看 `nodejs_eventloop_utilization_ratio`，表示 Node 事件循环繁忙时间的比例 |
| 业务结果 | 按 `result` 查看详情请求速率 |

最终联调从 Prometheus 读取如下 1 分钟窗口的时间序列，步长为 5 秒。P95 从直方图桶估算，熔断快速降级时耗时可回落，业务失败率仍能反映司机资料缺失。[时间序列和查询](docs/evidence/lab5-final/prometheus-window.json)

![最终联调的业务失败率与 P95](docs/evidence/lab5-final/prometheus-window.png)

## 三、分布式追踪

OpenTelemetry 对 Node HTTP 和 Undici 自动插桩，网关透传 `traceparent`。正常详情的 Span 顺序为 **Order Query SERVER → Order Query CLIENT → Driver SERVER**，三者共享 Trace ID。Order Query 的 CLIENT Span 给 Driver 传递自己的 Span ID，Driver SERVER 在同一 Trace 中以它为父级。服务资源字段 `service.name` 和 `service.instance.id` 标记服务与副本。[追踪接入和复现](docs/lab5-distributed-tracing.md)

| 本轮 Trace | 关键 Span | 结果 |
| --- | --- | --- |
| `bd6cdcd7637c814de238b23787d92e4c` | Query SERVER `d2ccb6c6ccf72dcc` → Query CLIENT `36a45851ee125028` → Driver SERVER `8da5e14ec76e30a4` | 三个 Span 均为 HTTP 200，Query 结果为 `complete` |
| `ada227611830ab1a53ffaf5a3b0c624b` | Query SERVER `ee4ae2bc40e8c2b7`，子 Span `a4f40814c130b44a` 与 `30c108aa9502eac9` | 初次调用和重试均为 `ERROR`、`ENOTFOUND`，Query 返回 HTTP 200 和 `degraded` |

停机期间的失败调用没有抵达 Driver。可按 [实验中的 TraceQL](docs/lab5-incident.md#排障路径)从异常窗找到带失败 CLIENT Span 的详情，再用同一 Trace ID 查 Loki。[最终实测 Span 和日志字段](docs/evidence/lab5-final/incident.json)

## 四、SLO 与告警

订单详情的 SLO 为**滚动 24 小时内至少 99% 的已分类请求返回正确业务结果**。SLI 分子为 `complete` 和 `not_assigned`，分母再加上 `degraded` 和 `error`。Driver 超时重试后仍无法返回资料的请求计入 `degraded`，即使 HTTP 为 200。鉴权失败、未找到订单及未进入分类统计点的网关超时在 SLI 范围外。无分类流量时查询返回空。[SLI PromQL 与统计边界](docs/lab5-slo-alerting.md)

[Grafana 规则](observability/grafana/slo-alerting.yaml)每 10 秒评估一次。最近 1 分钟估算至少 5 次已分类查询，业务失败比例连续 20 秒高于 20% 后进入 Firing。规则关联黄金指标的业务失败率面板。低流量时告警查询返回 0，缺少指标样本与查询异常分别显示 No Data 与 Error。24 小时 SLO 评价长期质量，1 分钟规则用于发现短时故障。[告警操作与恢复条件](docs/lab5-slo-alerting.md)

## 五、故障实验与排查

使用 [故障实验脚本](scripts/lab5-incident.mjs)在隔离环境完成乘客登录、真实叫车、司机接单，并对同一订单持续发详情请求。实验停止 Driver，观察业务状态、日志、指标和告警，然后恢复 Driver 并继续查询，让故障样本退出 1 分钟窗口。[实验步骤和排障查询](docs/lab5-incident.md)

本次最终验收订单为 `7b7d5d61-f369-421a-a913-e8f09f9e2fc4`。下表采样时间为 2026-12-15 北京时间，Grafana 的评估时间和关联样本保存在 [本轮证据](docs/evidence/lab5-final/incident.json)。

| 采样时间 | 详情响应 | 1 分钟业务失败比例 | 1 分钟 P95 | Grafana |
| --- | --- | ---: | ---: | --- |
| 22:33:46 | 200 `AVAILABLE` | 0% | 9.59 ms | Normal |
| 22:34:00 | 200 `UNAVAILABLE` | 46.80% | 134.35 ms | Pending |
| 22:34:20 | 200 `UNAVAILABLE` | 76.86% | 21.03 ms | Firing |
| 22:35:21 | 200 `AVAILABLE` | 0% | 9.48 ms | Normal |

**现象。** 22:33:46 停止 Driver 后，订单详情仍可读，司机资料改为 `null`。四阶段采样的 HTTP 5xx 增量均为 0。

**证据。** Grafana 在 22:34:00 进入 Pending，20 秒后进入 Firing。以故障 Trace ID 关联 Loki 的重试与失败日志，可以定位到两个带 `ENOTFOUND` 的 CLIENT Span。

**判断。** 依赖中断后，Query 的重试、熔断和降级逻辑保留了订单详情。HTTP 5xx 曲线在本次实验中维持 0，业务失败比例捕获了司机资料不可用造成的影响。

**恢复。** 22:34:20 重启 Driver，22:34:23 首次读到司机资料。保持查询，22:35:21 的业务失败比例回到 0，请求速率仍为 3.04 次/秒。告警解除时 `complete` 已由触发阶段的 25 增至 194。

## 最终验收与提交

2026-12-15 从干净工作区 `e8c7adf3b74cb706bde2fca8bff1d9f917c41d18` 启动并验收。GitHub 与 CodeArts 的 `master` 在验收开始时都指向该基线。环境为 macOS 26.6.2、Docker 29.4.3、Compose 5.1.4，业务容器使用 Node 24，宿主机用 Node 26 运行演练脚本。Lab5 项目为 `ase-lab5-incident-final-71350634`，使用新数据卷，网关 `127.0.0.1:19760`，Grafana `127.0.0.1:19765`。

| 验收项 | 实测结果 |
| --- | --- |
| 应用与数据库 | 四个服务健康检查通过，四个数据库账号隔离检查通过 |
| Lab4 网关与业务 | 使用基础与 Lab4 配置的独立项目。Order Query 经 1→2→1 扩缩容，同一订单 36 次详情请求均为 HTTP 200。双副本各处理 6 次，缩容后保留实例处理 12 次。订单完成并进入乘客历史，司机释放。[实跑摘要](docs/evidence/lab5-final/lab4-regression.txt) |
| 自动化回归 | 28/28。Order 单元 8、前端 3、Order MySQL 组件 6、Query 容错 6、契约消费者 2、Driver 契约提供者 3。[测试命令](README.md#测试) |
| Lab5 可复现性 | [观测冒烟脚本](scripts/smoke-observability.mjs)向 Collector 发送三种测试信号，并从 Grafana 数据源读回 Loki 日志、Prometheus 样本与 Tempo Trace。真实订单的业务数据、告警和恢复记录在上表。 |

最终交付填写报告 PR 合并后双端同步一致的 `master` 完整 SHA。上面的 SHA 标识本次联调实际运行的代码。[同步说明](README.md#codearts-同步与提交) · [CodeArts lab3 仓库](https://devcloud.cn-north-4.huaweicloud.com/codehub/project/c1aa0a224dba4c2591226b87a5af9407/codehub/3123171/home?ref=master)
