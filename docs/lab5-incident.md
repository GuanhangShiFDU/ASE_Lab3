# Lab5 Driver 故障实验 · #71350633

实验持续查询同一笔已接单订单的 `GET /order-query/orders/{id}`。Order Query 读出订单后会到 Driver 查询司机资料。选用停止并重新启动 Driver 的方式，验证依赖中断时的用户体验、告警和排障路径。

## 复现

需要 Docker Compose 和 Node.js 24 或更新版本。从仓库根目录启动命名独立、全新的复核项目，端口可按本机情况调整。实验使用应用已有的演示账号和项目独立的数据库卷。

```sh
export COMPOSE_PROJECT_NAME=ase-lab5-incident-review
export FRONTEND_PORT=19750 ORDER_PORT=19751 DRIVER_PORT=19753 DISPATCH_PORT=19754 GRAFANA_PORT=19755 MAP_TILE_URL=off
dc() { docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.lab4.yaml -f compose.lab5.yaml "$@"; }
dc up -d --build --wait --scale order-query=1
node scripts/lab5-incident.mjs "$COMPOSE_PROJECT_NAME" /tmp/lab5-incident-evidence.json
```

脚本使用所选项目发布到本机的网关和 Grafana 端口。Grafana 使用 [Lab5 环境文档](lab5-observability-setup.md)中的默认演示账号，也可用 `GRAFANA_ADMIN_USER` 和 `GRAFANA_ADMIN_PASSWORD` 环境变量提供本机自定义账号。复跑时使用新的 `ase-lab5-incident-` 项目名和未使用的 JSON 路径。结束后可执行 `dc down`，观测和数据库卷会保留。

1. 脚本让演示司机上线并接单，以真实乘客会话持续查询详情，记录正常指标和代表性 Trace。
2. 脚本停止独立项目的 Driver，保持查询流量，记录降级响应、重试、追踪、Prometheus 观测值，以及 Grafana 从 Pending 到 Firing 的过程。
3. 脚本启动 Driver，继续请求，等待司机资料恢复、短窗口的业务失败比例回到 0、规则回到 Normal。实验记录写入指定 JSON，复跑会生成新的订单 ID 和 Trace ID。

## 排障路径

1. 在 Grafana **Dashboards → Lab5** 打开黄金信号仪表盘，时间范围对准故障时段。用「业务失败比例」对照「HTTP 5xx 比例」，在 **Alerting → Alert rules → Lab5** 核对告警评估窗口。告警使用 1 分钟窗口，面板使用自己的采样窗口，数值可能不同。[指标口径](lab5-golden-signals.md) · [告警规则](lab5-slo-alerting.md)
2. 在 **Explore → Tempo** 选故障时间范围，运行下方 TraceQL 搜索同时包含降级请求和错误 CLIENT Span 的 Trace。展开 Query SERVER 查看业务结果，按父 Span ID 找到它的客户端调用并查看 `error.type`。停止 Driver 后，调用未抵达 Driver。[Grafana TraceQL 文档](https://grafana.com/docs/tempo/latest/traceql/construct-traceql-queries/)

   ```traceql
   { resource.service.name = "order-query" && span.http.route = "/orders/{id}" && span.app.order_query.result = "degraded" }
   && { resource.service.name = "order-query" && span:kind = client && span:status = error }
   ```

3. 在 **Explore → Loki** 使用同一故障 Trace ID 找到重试、失败原因和降级结果。核对日志的 `span_id` 等于 Query SERVER 的 Span ID。已进入熔断后出现的 `driver_lookup_circuit_skipped` 表示本次请求直接走了降级路径。

   ```logql
   {service_name="order-query"} | trace_id="<故障 Trace ID>" | severity_text="WARN"
   ```

## 实测记录

2026-12-15，在 `343c1090ff87201ad813f9e715f9da61fc06faba` 上使用独立项目 `ase-lab5-71350633`，网关端口 `19750`，Grafana 端口 `19755`。本轮订单为 `0ca60fd2-3453-4ed9-a857-4585cfa1faaf`。[实测 JSON](evidence/lab5-incident/run.json)

| 采样时间（北京时间） | 订单详情 | 速率（次/秒） | P95（ms） | 业务失败比例 | Grafana 告警 |
| --- | --- | ---: | ---: | ---: | --- |
| 19:20:16 | HTTP 200，`AVAILABLE` | 0.42 | 9.71 | 0% | Normal |
| 19:20:30 | HTTP 200，`UNAVAILABLE` | 1.05 | 142.50 | 28.57% | Pending |
| 19:20:50 | HTTP 200，`UNAVAILABLE` | 2.13 | 20.57 | 69.64% | Firing |
| 19:21:50 | HTTP 200，`AVAILABLE` | 2.93 | 9.56 | 0% | Normal |

各行的 Prometheus 值都采用 1 分钟滑动窗口，请求速率和 P95 来自详情响应直方图，业务失败比例来自 `degraded` 与 `error` 的计数。四次采样的 HTTP 5xx 增量均为 0。JSON 使用 UTC，并保留状态的实际评估时间及分阶段请求计数。窗口计数经 `increase()` 外推时可能带小数。

### 现象

19:20:16 停止 Driver。订单状态仍为 `ASSIGNED`，司机资料改为 `null`，`driverProfileStatus` 为 `UNAVAILABLE`。Grafana 在 19:20:30 进入 Pending，20 秒后进入 Firing。

### 证据

- 正常 Trace `b0837500c69ee9afc7040c17e9b7876d` 依次包含 Query SERVER、Query CLIENT 和 Driver SERVER，三个 Span 的 HTTP 状态均为 200。Loki 的 `order_query_detail` 和 `driver_profile_lookup` 分别对上两个服务端 Span。
- 在停止到重启的时间窗运行上方 TraceQL，返回了 17 条匹配 Trace，其中 `08325fda086ffdd63821f46668f045a2` 是停机后的首条详情样本。其 Query SERVER `223ff19676f2d797` 返回 200、`degraded`，用时 130.77 ms。初次调用 `b700c58ab8da696f` 和重试 `ca27e53db838ca09` 均为该 SERVER Span 的子调用，均显示 `ERROR` 和 `ENOTFOUND`。
- 按同一故障 Trace ID 在 Loki 找到 `driver_lookup_retry`、`driver_lookup_failed` 和 `order_query_detail` 三条 `WARN`。三条日志的 `span_id` 均为 `223ff19676f2d797`，依赖失败的 `reason` 为 `network`。同一故障窗另外查到 86 条 `driver_lookup_circuit_skipped`。

### 判断

停止 Driver 后，Query 在解析依赖地址时失败并重试，随后由熔断和降级逻辑维持订单详情可用。熔断跳过下游调用期间，P95 回落，司机资料仍不可用。业务失败比例继续上升并触发告警，HTTP 5xx 指标在本轮一直为 0。

### 恢复

19:20:50 启动 Driver，19:20:54 首次重新读到司机资料。继续发送详情请求后，`complete` 计数从告警触发时的 40 增到 201。19:21:50，窗口内业务失败比例回到 0，有效请求速率仍为每秒 2.93 次，Grafana 规则恢复 Normal。
