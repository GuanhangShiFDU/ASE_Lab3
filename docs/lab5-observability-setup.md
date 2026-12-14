# Lab5 可观测环境 · #71350628

本实验沿用 Lab4 的应用和 Compose 网络。选定已分配司机的订单详情 `GET /order-query/orders/{id}`，它经 Order Query 的 `GET /orders/{id}` 调用 Driver 的 `GET /internal/drivers/{driverId}`。本卡提供接收、存储和查询观测数据的环境，业务插桩由对应开发卡接入。

## 启动

从仓库根目录执行。需要 Docker 和支持 `!reset` 的 Docker Compose。首次启动需要下载镜像并构建应用。

```sh
export COMPOSE_PROJECT_NAME=ase-lab5
dc() { docker compose -f compose.yaml -f compose.lab4.yaml -f compose.lab5.yaml "$@"; }
dc up -d --build --wait --scale order-query=1
dc ps
```

业务页面默认在 `http://127.0.0.1:18080`。Grafana 默认在 `http://127.0.0.1:13001`，本机演示账号为 `admin`，初始密码为 `lab5-dev-grafana`。可在首次启动前通过环境或 `.env` 设置 `GRAFANA_PORT`、`GRAFANA_ADMIN_USER`、`GRAFANA_ADMIN_PASSWORD`。已有 Grafana 数据卷使用其中保存的账号。其他观测组件通过 Compose 网络访问。

| 数据流 | Compose 内部地址 |
| --- | --- |
| 应用 → Collector | OTLP HTTP `http://collector:4318` 或 OTLP gRPC `collector:4317` |
| Collector → Loki 日志 | `http://loki:3100/otlp`，由 HTTP 导出器添加 `/v1/logs` |
| Collector → Tempo 追踪 | OTLP gRPC `tempo:4317` |
| Prometheus ← Collector 指标 | 每 5 秒抓取 `collector:9464/metrics` |
| Grafana → 后端 | 按 UID `loki`、`prometheus`、`tempo` 自动配置，可在 Explore 中选择 |

停止使用 `dc down`，项目内的业务和观测数据卷会保留。

## 给日志、指标和追踪卡的接入约定

| 项目 | 约定 |
| --- | --- |
| SDK | HTTP 方式使用 `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf` 和 `OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318`，让 SDK 分别上报到 `/v1/logs`、`/v1/metrics`、`/v1/traces`。配置完成后应先初始化插桩，再加载 Node.js 服务模块。 |
| 服务身份 | `service.name` 分别用 `order-query` 和 `driver`，`service.instance.id` 用容器内主机名，使副本可区分。 |
| 路由 | Query 服务端使用模板 `http.route=/orders/{id}`，与 HTTP 方法一起定位目标 API。指标使用模板和固定业务枚举，避免每个订单号产生时间序列。 |
| 日志 | 日志记录包含时间、级别、消息和业务结果。关联活跃 Span 的 Trace ID、Span ID。Loki 用 `service_name` 作为索引标签，`trace_id`、`span_id` 和实例标识作为结构化元数据。例 `{service_name="order-query"} \| trace_id="<实际 ID>"`。 |
| 追踪 | 使用 W3C Trace Context。已分配订单的健康请求应包含 Query 入站、依赖客户端及 Driver 入站 Span。建议附 `app.order_query.result` 业务属性。 |
| 业务指标 | 约定 OTel Counter 为 `lab5_order_query_detail_results`（Prometheus 中为 `lab5_order_query_detail_results_total`），属性 `result` 使用 `complete`、`degraded`、`not_assigned`、`error`。HTTP 200 且返回 `UNAVAILABLE` 算降级。SLO 卡据此定统计窗口和失败口径。 |

## 本地验证

用同一个 Compose 项目执行。冒烟脚本生成一组独立测试信号，使用 Grafana 数据源代理读回，核对 Prometheus 样本值及 Loki 和 Tempo 的相同 Trace ID、Span ID。

```sh
docker run --rm --network "${COMPOSE_PROJECT_NAME}_default" \
  -e GRAFANA_ADMIN_USER -e GRAFANA_ADMIN_PASSWORD \
  -v "$PWD/scripts/smoke-observability.mjs:/smoke.mjs:ro" \
  node:24-alpine node /smoke.mjs
```

如使用自定义 Grafana 账号，将相同的 `GRAFANA_ADMIN_USER` 和 `GRAFANA_ADMIN_PASSWORD` 导出到当前终端供脚本读取。测试数据的服务名为 `lab5-scaffold-probe`，可在 Explore 里用 PromQL `lab5_scaffold_probe`、LogQL `{service_name="lab5-scaffold-probe"}` 或脚本输出的 Trace ID 查询。

2026-12-14，在独立项目 `ase-lab5-71350628` 使用 Docker Compose v5.1.4 和五个原生 arm64 镜像实跑。Grafana、三个数据后端和 Collector 均就绪。Collector 日志确认 HTTP 4318 与 gRPC 4317 两个接收端口已启动。冒烟测试通过 OTLP HTTP 注入信号，Grafana 数据源实际读回如下结果。

| 数据源 | 实跑结果 |
| --- | --- |
| Loki | 用 `service_name`、`trace_id`、`span_id` 找回该条测试日志 |
| Tempo | 找回同一 Trace `9919cf8040037145182d8553444ca3a7` 与 Span `24ef0a22b5754dca` |
| Prometheus | 找回测试写入的 `lab5_scaffold_probe=1687738205` |

叠加后，四个业务服务健康检查、四库隔离、前端入口检查均通过。Order 和前端现有单元测试合计 11/11 通过。

参考 [OTLP 导入 Loki](https://grafana.com/docs/loki/latest/send-data/otel/)、[Collector Prometheus 导出器](https://github.com/open-telemetry/opentelemetry-collector-contrib/tree/v0.144.0/exporter/prometheusexporter) 和 [Grafana 数据源代理](https://grafana.com/docs/grafana/latest/developer-resources/api-reference/http-api/api-legacy/data_source/)。
