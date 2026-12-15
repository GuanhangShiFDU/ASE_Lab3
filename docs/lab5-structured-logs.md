# Lab5 结构化日志与 Loki 检索 · #71350630

这次记录已分配司机的订单详情链路。乘客请求 `GET /order-query/orders/{id}`，Order Query 读取订单投影，再请求 Driver 获取司机资料。两个服务各自的日志可用同一 Trace ID 查出，Span ID 对应各自的 Tempo 服务端 Span。

## 日志字段与事件

日志以单行 JSON 输出到容器 stdout。Lab5 Compose 同时启用 OpenTelemetry 的 OTLP 日志导出，通过已有 Collector 送到 Loki。资源属性和 JSON 使用同一个容器主机名标识实例。

每条业务记录包含时间 `time`（UTC）、级别 `level`、服务 `service`、实例 `instance` 和事件 `event`。在有效的请求 Span 中记录 `trace_id`、`span_id`。字段只来自事件定义、路由模板、状态码和归类后的失败原因，不记录授权头、请求体或响应体。Loki 用 `service_name` 作索引标签，`trace_id`、`span_id`、`service_instance_id`、`severity_text` 和事件属性通过结构化元数据检索。

| 服务 | 事件 | 级别与含义 |
| --- | --- | --- |
| `order-query` | `order_query_detail` | `INFO` 对应 `complete` 或 `not_assigned`，`WARN` 对应 `degraded`（仍返回 HTTP 200），`ERROR` 对应读模型异常 `error`（HTTP 503）。 |
| `order-query` | `driver_lookup_failed` | `WARN`，Driver 查询最终失败。`reason` 可为网络错误 `network`、超时 `timeout`、`http_<状态码>`、无效 JSON `invalid_json` 或无效资料 `invalid_profile`。 |
| `order-query` | `driver_lookup_retry`、`driver_lookup_circuit_*`、`driver_lookup_rate_limited` | 已有的重试、熔断与并发限制事件，用来解释为何会降级。 |
| `driver` | `driver_profile_lookup` | `INFO` 表示找到资料，`WARN` 表示资料不存在，`ERROR` 表示读取异常。 |

## 复现与检索

1. 按[分布式追踪复现步骤](lab5-distributed-tracing.md#复现步骤)启动隔离的 Compose 项目，使用一笔已接单的演示订单。给详情请求加独立的 `traceparent`，记下 Trace ID。发起成功查询后也可以临时停止 Driver，用新的 Trace ID 发出同一查询，记录降级结果后恢复 Driver。
2. 在 Grafana 的 **Explore** 选择 **Loki**，把时间范围设为最近 5 分钟，切换到 **Code**，执行以下 LogQL。将 `<trace-id>` 替换为对应请求的 32 个十六进制字符。日志批量导出，查不到时等几秒再刷新。

   ```logql
   {service_name=~"order-query|driver"} | trace_id="<trace-id>"
   ```

   ```logql
   {service_name="order-query"} | trace_id="<trace-id>" | severity_text="WARN"
   ```

   ```logql
   {service_name="order-query"} | trace_id="<trace-id>" | event="driver_lookup_failed" | reason="network"
   ```

3. 切换到 **Tempo** 并按同一个 Trace ID 查询。展开两个服务的 SERVER Span，对照 Loki 记录里的 `span_id`。Driver 停止时，Order Query 的 `driver_lookup_failed` 和 `order_query_detail` 应对应同一个 Query SERVER Span。Tempo 的客户端子 Span 可进一步核对依赖错误与重试。

参考 [OpenTelemetry 日志数据模型](https://opentelemetry.io/docs/specs/otel/logs/data-model/)和 [Loki 的 OTLP 字段映射](https://grafana.com/docs/loki/latest/send-data/otel/)。

## 本地验收记录

2026-12-14，在 `master` 提交 `5a90d1a01fb2b2daad489da2ad3ad9a21fd74b1f` 上叠加本卡改动，使用独立项目 `ase-lab5-71350630`。验收登录真实演示账号，通过网关上线、叫车和接单，再用 Grafana 的 Loki 与 Tempo 数据源分别读回实际日志和 Span。

订单 `2fbe1f00-c2ef-4f92-89cb-682883e79968` 正常查询返回 HTTP 200 和 `AVAILABLE`。Trace ID `67b65774fe7b8fcc7aa6e4abe8a99113` 的 Tempo 顺序为 Query SERVER → Query CLIENT → Driver SERVER。Loki 中两条 `INFO` 日志的 Span ID 和实例均与 Tempo 对应。

| Loki 事件 | 日志时间（UTC） | 结果 | 实例 | Tempo 对应 Span ID |
| --- | --- | --- | --- | --- |
| `order_query_detail` | `11:30:49.884` | `complete` | `0c4ebc5d1fcc` | Query SERVER `d5a72d91e5d07ff9` |
| `driver_profile_lookup` | `11:30:49.881` | `available` | `8a01415c9a40` | Driver SERVER `e5c9ec1d21e3f826` |

Driver 停止后，订单详情仍返回 HTTP 200，`driverProfileStatus` 为 `UNAVAILABLE`。按 Trace ID `752acf9aadd00b752409251b3cf90f6a` 与 `severity_text="WARN"` 在 Loki 查到 `driver_lookup_retry`、`driver_lookup_failed` 和 `order_query_detail`。三条日志都对应 Tempo 的 Query SERVER Span `db910a2a35fbfcb6`，其下两个客户端 Span 均为 `ERROR`（`ENOTFOUND`）。以下是 Loki 返回的一条原始日志。

```json
{"time":"2026-12-14T11:30:54.465Z","level":"WARN","service":"order-query","instance":"0c4ebc5d1fcc","event":"driver_lookup_failed","trace_id":"752acf9aadd00b752409251b3cf90f6a","span_id":"db910a2a35fbfcb6","dependency":"driver","reason":"network"}
```

恢复 Driver 后再次请求，司机资料回到 `AVAILABLE`。Node.js 24 回归测试通过 22 项，覆盖 Query 容错 6 项、消费者契约 2 项、Driver 提供者契约 3 项、Order 单元 8 项和前端 3 项。
