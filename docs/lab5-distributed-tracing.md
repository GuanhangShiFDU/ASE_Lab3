# Lab5 分布式追踪 · #71350629

选定已分配司机的订单详情请求。网关收到 `GET /order-query/orders/{id}` 后转发给 Order Query 的 `GET /orders/{id}`，Order Query 再调用 Driver 的 `GET /internal/drivers/{driverId}` 获取司机资料。

## 接入方式

Lab5 Compose 在加载 Order Query 和 Driver 的服务入口前运行 `services/shared/telemetry.mjs`。OpenTelemetry 自动记录 Node HTTP 服务端 Span 和 Undici `fetch` 客户端 Span，使用 W3C `traceparent` 传递上下文，经 OTLP HTTP 发送到 Collector，再由 Collector 导出到 Tempo。健康探针 `/health` 跳过插桩。

| Span | 可核对的字段 |
| --- | --- |
| `order-query` SERVER | `http.route=/orders/{id}`、`http.request.method`、`http.response.status_code`、`app.order_query.result` |
| `order-query` CLIENT | `url.full`、HTTP 方法和响应码。连接失败时查看 Span 的错误状态和 `error.type` |
| `driver` SERVER | `url.path=/internal/drivers/{driverId}`、HTTP 方法和响应码 |

资源属性 `service.name` 区分服务，`service.instance.id` 使用容器主机名。日志卡可以在请求上下文中通过 `trace.getActiveSpan()?.spanContext()` 取得当前的 `traceId` 和 `spanId`。

## 复现步骤

在本地仓库根目录启动。端口沿用 [Lab5 环境文档](lab5-observability-setup.md) 的默认配置。

```sh
dc() { docker compose -p ase-lab5-trace-review -f compose.yaml -f compose.lab4.yaml -f compose.lab5.yaml "$@"; }
dc up -d --build --wait --scale order-query=1
```

1. 在两个独立浏览器会话中打开 [演示页面](http://127.0.0.1:18080/?tiles=off)。用「司机一」登录并上线。用「乘客一」登录，选起终点并发起叫车。司机接单后，确认乘客页面显示「司机已接单」和司机资料。已有行程时先结束或取消，再发起新的测试订单。
2. 在乘客窗口打开开发者工具的 Network 面板。选定这笔订单的 `GET /order-query/orders/<订单 ID>` 请求，确认 HTTP `200` 和 `driverProfileStatus: AVAILABLE`。右键该请求选择 **Copy as cURL**。这条命令含该会话的授权头，留在本地终端使用。
3. 在终端生成本次验收的父上下文，再把下面的 `-H` 参数附到刚复制的 cURL 命令末尾并运行。记录输出的 Trace ID。

   ```sh
   trace_id=$(openssl rand -hex 16)
   parent_span_id=$(openssl rand -hex 8)
   printf '%s\n' "$trace_id"
   # 添加到复制出的 curl 命令
   # -H "traceparent: 00-$trace_id-$parent_span_id-01"
   ```

4. 打开 [Grafana](http://127.0.0.1:13001)，在 **Explore** 中选择 **Tempo**，使用 **Trace ID** 查询刚才的值。等待几秒再查，展开三个 Span 并核对时间轴、状态和字段。客户端 Span 的父级应为 Query 服务端 Span，Driver 服务端 Span 的父级应为客户端 Span。
5. 在这个复核环境运行 `dc stop driver`。生成新的 Trace ID 和父 Span ID，再发一次同一订单的查询。预期仍有 HTTP `200`，业务状态改为 `UNAVAILABLE`，Tempo 中能看到依赖请求失败。用 `dc start --wait driver` 恢复，再次查询应返回 `AVAILABLE`。结束演示后可使用 `dc down` 保留数据卷。

## 本地验收记录

2026-12-14，从 `855e2c6c6ee729448b368f052b7b1c98188d4da5` 加本卡改动，在独立 Compose 项目 `ase-lab5-71350629` 验收。通过真实网关登录、上线、叫车和接单，随后查询订单 `7e916459-4881-4910-811d-7fda7db9f734`，并通过 Grafana 的 Tempo 数据源读取追踪数据。以下 ID 和耗时来自本次 Tempo 响应，复跑时会产生新的 ID。

正常请求的 Trace ID 为 `73d9f6f69a587cd23cb38c2bfe4baa62`。网关返回 HTTP `200`、`ASSIGNED` 和 `driverProfileStatus: AVAILABLE`。Query 服务端 Span 的业务结果为 `complete`。客户端和 Driver 服务端路径均匹配 `/internal/drivers/driver-1`。

| 服务与 Span 类型 | Span ID | 父 Span ID | HTTP | 耗时 |
| --- | --- | --- | --- | --- |
| Order Query SERVER | `1e589fd49823215c` | `eba821ae3632b70c`（测试请求传入） | 200 | 2.897 ms |
| Order Query CLIENT | `619655cf15b793d8` | `1e589fd49823215c` | 200 | 1.364 ms |
| Driver SERVER | `b10ff5d12d1aff18` | `619655cf15b793d8` | 200 | 0.736 ms |

停止 Driver 后，Trace `5f0878232a9371de238384b96521f401` 中的 Query 服务端 Span 为 `ebbafd3ff09fe21d`。请求用时 139.389 ms，保留订单信息并返回 HTTP `200`、`driver: null`、`driverProfileStatus: UNAVAILABLE`，Span 的业务结果为 `degraded`。原请求和一次重试生成两个客户端子 Span `96873f1b5e5f5c70` 与 `6873f741e86343bc`，均标记为 `ERROR`，`error.type=ENOTFOUND`。请求未到达已停止的 Driver，因此没有 Driver 服务端 Span。Driver 恢复后再次查询，司机资料恢复为 `AVAILABLE`。

现有回归测试在 Node.js 24.21.0 全部通过。Order 单元 8 项、前端 3 项、Order 组件 6 项、Query 容错 6 项、Driver 消费者契约 2 项，共 25 项。
