# Lab5 黄金信号与 Grafana 仪表盘 · #71350631

仪表盘聚焦乘客查已分配司机的订单详情。网关路径为 `GET /order-query/orders/{id}`，Order Query 服务内的模板为 `GET /orders/{id}`。服务每 5 秒向现有 OpenTelemetry Collector 发送指标，Prometheus 每 5 秒抓取一次。Grafana 从仓库内的配置自动加载仪表盘。

## 指标与统计口径

| 指标 | 统计范围与含义 |
| --- | --- |
| `http_server_request_duration_seconds` | Node HTTP 自动插桩。`_count`、`_sum`、`_bucket` 分别是请求观测数、总耗时和累计耗时桶，带 HTTP 方法、响应码等属性。保留作为按服务查看的指标，`/health` 已排除。 |
| `lab5_order_query_detail_duration_seconds` | 目标路由的响应耗时直方图。Node HTTP 插桩的原生直方图无法从本项目手工标注的 Span 读取路由模板，因此在已有详情观察点补充计时，从匹配路由到响应 `finish`。按 `http_route`、`http_request_method`、`http_response_status_code` 维度区分，授权失败等正常完成的 HTTP 响应也计入。 |
| `lab5_order_query_detail_results_total` | 已分类的业务结果。`complete` 为资料读取成功，`not_assigned` 为订单尚未分配司机，`degraded` 为保留订单信息但司机资料不可用，`error` 为读模型失败。每个业务请求最多计入一次。鉴权失败、无权限或订单不存在的 HTTP 响应只进入 HTTP 指标。 |
| `nodejs_eventloop_utilization_ratio` | Node 运行时自动采集的事件循环利用率。按实例显示采集周期内的忙碌时间比例，范围为 0 到 1。 |

HTTP 失败比例统计 `5xx` 占所有详情 HTTP 响应的比例。业务失败比例统计 `degraded` 或 `error` 占所有四种已分类结果的比例，`not_assigned` 进入分母。Driver 停机时，已有容错会返回 HTTP 200 与 `UNAVAILABLE`，因此业务失败比例会上升，HTTP 5xx 比例仍可为 0。面板在相应统计范围没有流量时留空。标签只使用路由模板、HTTP 状态、服务及实例标识和业务枚举。

## PromQL 和告警接入

Grafana 面板使用 `$__rate_interval`。以下示例可直接在 Grafana Explore 的 Prometheus 数据源运行，采用 2 分钟窗口。请求速率单位为次/秒，延迟单位为秒。P95 按所有实例汇总后的耗时桶估算。基于 `rate` 的查询需要足够的抓取样本。

```promql
# 目标路由请求速率
sum(rate(lab5_order_query_detail_duration_seconds_count{http_route="/orders/{id}"}[2m]))

# 平均耗时
sum(rate(lab5_order_query_detail_duration_seconds_sum{http_route="/orders/{id}"}[2m]))
/ (sum(rate(lab5_order_query_detail_duration_seconds_count{http_route="/orders/{id}"}[2m])) > 0)

# P95 耗时
histogram_quantile(0.95, sum by (le) (rate(lab5_order_query_detail_duration_seconds_bucket{http_route="/orders/{id}"}[2m])))

# 业务结果速率
sum by (result) (rate(lab5_order_query_detail_results_total{http_route="/orders/{id}"}[2m]))

# 业务失败比例，统计窗口可按 SLO 要求调整
sum(rate(lab5_order_query_detail_results_total{http_route="/orders/{id}",result=~"degraded|error"}[2m]))
/ (sum(rate(lab5_order_query_detail_results_total{http_route="/orders/{id}"}[2m])) > 0)

# 事件循环利用率
nodejs_eventloop_utilization_ratio{job="order-query"}

# 自动插桩的整个服务的 HTTP 状态码分布
sum by (http_response_status_code) (rate(http_server_request_duration_seconds_count{job="order-query"}[2m]))
```

HTTP 5xx 比例使用详情直方图 `_count`。分子按 `http_response_status_code=~"5.."` 过滤，分母为全部详情响应。面板在有正常流量但尚无 5xx 序列时显示 0。完整表达式与各面板设置在 [仪表盘 JSON](../observability/grafana/dashboards/lab5-golden-signals.json)。

## 本地复核

1. 按[追踪文档](lab5-distributed-tracing.md#复现步骤)启动独立 Compose 环境。打开 Grafana，在 **Dashboards → Lab5** 选择 **Lab5 · Order Query 黄金指标**。也可在 **Dashboards → New → Import** 导入仓库内的仪表盘 JSON，使用 UID 为 `prometheus` 的数据源。
2. 让司机上线接单，并在乘客侧先查一次 `/order-query/orders/{id}`。等约 10 秒让首个样本到达。继续查询同一订单，使用仪表盘最近 5–10 分钟窗口查看请求速率、延迟与 `complete`。可在浏览器 Network 面板复制已授权的 GET 请求，在本机终端重复运行，或在页面上触发重新读取。请求中包含会话令牌，仅在本机使用。
3. 对当前复核环境执行 `dc stop driver`，继续查询订单详情。核对业务 `degraded` 增加、业务失败比例上升；同时检查 HTTP 仍为 200。用 `dc start --wait driver` 恢复并再次查询，确认司机资料可读，`complete` 恢复增长。事件循环利用率按实例单独观察。

参考 [Grafana 仪表盘配置](https://grafana.com/docs/grafana/latest/administration/provisioning/#dashboards)和 [Prometheus 直方图查询](https://prometheus.io/docs/prometheus/latest/querying/functions/#histogram_quantile)。

## 本地验收记录

2026-12-15，以 `aef153153d402cbc1254ed734a204f5013dd784a` 加本卡改动在独立项目 `ase-lab5-71350631` 运行。用演示账号从网关创建并接单，在 Grafana 读取已加载的仪表盘并对照 Prometheus 返回值。

本次订单 `c2a78701-45d2-43b8-87a6-76aaec792f8f`。热身请求后连续查询 6 次，HTTP 200 的详情计数与 `complete` 均从 1 增至 7。停掉 Driver 再查 5 次，HTTP 200 详情计数从 7 增至 12，`degraded` 从 0 增至 5，`complete` 保持 7。单独发出一次缺少凭证的请求，HTTP 401 计数增加 1，业务结果总计数不变。恢复 Driver 后，详情再次返回 `AVAILABLE`。

| 面板查询（2 分钟窗口） | 正常查询时 | Driver 停止后 |
| --- | ---: | ---: |
| 详情请求速率 | 0.060 次/秒 | 0.102 次/秒 |
| 平均耗时 | 3.40 ms | 33.47 ms |
| P95 耗时 | 8.20 ms | 220.04 ms |
| HTTP 5xx 比例 | 0% | 0% |
| 业务失败比例 | 0% | 41.67% |
| Query 事件循环利用率 | 1.57% | 1.42% |

故障阶段的比例包含窗口内尚未移出的正常请求。Loki 和 Tempo 仍可按已接入的日志与追踪步骤排查对应的 Driver 依赖失败。Prometheus 实际返回了四种业务结果序列，`error` 和 `not_assigned` 在此轮为 0。现有 Node.js 24 回归测试 19 项通过，覆盖 Order 单元、前端、Query 容错及 Driver 消费者契约。
