# Lab4 Order Query 容错 · #71318305

浏览器经 Nginx 请求 `GET /order-query/orders/{id}`。Order Query 先从自己的 MySQL 读模型取订单并校验归属。如果订单已分配司机，再通过 Compose 服务名调用 `GET http://driver:3000/internal/drivers/{driverId}` 补充资料。当前订单接口复用同一个查询逻辑，历史列表直接读取快照。

## 策略和取值

策略集中在 [Driver 查询](../services/order-query/src/driver-lookup.mjs)，按 Order Query 副本独立生效。每个副本对所有司机资料查询共用一个并发上限和熔断器。

| 策略 | 实现 |
| --- | --- |
| 超时 | 每次依赖请求 350 ms，包含读取响应体。本实验的同网段查询通常远低于该上限。 |
| 重试 | 关闭状态下遇到超时、网络错误或 HTTP 5xx，间隔 100 ms 最多重试一次。两次依赖调用和等待合计约 800 ms，低于网关读取超时。该调用是只读 GET。4xx 和不符合契约的响应不重试。 |
| 限流 | 最多 4 个并发司机资料查询。一次重试和等待仍占用原名额。超出上限的查询立即降级，无排队，也不额外请求 Driver。 |
| 熔断 | 连续 3 次查询用完重试仍遇到可重试错误时打开。打开后 2 秒内直接降级。冷却结束后只放行一次探测，探测不重试。如果仍遇到可重试错误，就再进入一轮冷却。收到可判定的响应（例如 HTTP 404 资料不存在）即视为依赖已恢复响应，随后正常处理新请求。2 秒冷却便于本地观测恢复，4 个并发名额用于限制上游连接压力。 |
| 降级 | 订单读模型仍可用时返回 HTTP 200 和基础订单快照，包含原 `driverId`，并返回 `driver: null`、`driverProfileStatus: "UNAVAILABLE"`。依赖恢复后恢复 `AVAILABLE` 和司机资料。未分配仍返回 `NOT_ASSIGNED`，读库异常时仍返回 503。 |

熔断、限流和超时作用于补充资料的调用，不改变订单详情的授权或持久数据。扩容之后，各副本分别统计自身调用。日志前缀为 `[order-query:driver]`，记录重试原因及熔断状态、限流事件。

## 复现命令

从仓库根目录运行。测试启动真实的 Order Query HTTP 处理器，使用固定订单读模型和本机测试 Driver 接口来控制延迟、5xx、并发数及恢复。测试用 Docker 构建时相同的目录布局加载 Node.js 24 源码。

```sh
docker run --rm -w /app \
  -v "$PWD/services/order-query/src:/app/src:ro" \
  -v "$PWD/services/order-query/test:/app/test:ro" \
  -v "$PWD/services/shared:/app/shared:ro" \
  node:24-alpine node --test test/resilience.test.mjs
```

真实 MySQL、Order、Order Query 和 Driver 的回归步骤见 [Order Query 独立环境验证](../contracts/order-query.md#独立环境验证)。其中已有读取测试会停止真实 Driver，再让服务恢复并检查司机资料和数据投影。

## 实跑记录

2026-12-06，基于 `b84763b2678f719360ede76000cbc358762c6494` 和本卡改动验证。Node.js 24 容器内受控 HTTP 场景 6/6 通过。

| 模拟场景 | 实际响应和调用次数 |
| --- | --- |
| 正常返回 | 发送 1 次带内部令牌的司机资料请求，详情返回 200、`AVAILABLE` |
| Driver 返回响应头后一直未完成响应体 | 2 次调用均超时，记录一次 `retry`（`timeout`），详情约 824 ms 后返回 200、`UNAVAILABLE` |
| 短暂故障 | Driver 首次返回 503，第二次返回 200，详情返回 200、`AVAILABLE` |
| 404、错误司机 ID 或非法 JSON | 每次详情只发起 1 次依赖调用，均返回 200、`UNAVAILABLE`，随后合法响应恢复 `AVAILABLE` |
| 5 个并发详情请求 | 前 4 个请求调用 Driver，超出的请求返回 200、`UNAVAILABLE`，并记录 `rate_limited` |
| 持续 503 后恢复 | 3 次详情共 6 次 Driver 调用后熔断，下一次详情没有调用 Driver。首次半开探测返回 503，立即再次打开。第二轮只放行 1 次探测，探测成功后恢复 `AVAILABLE`。 |

Lab3 原有的真实 MySQL 和 Driver 回归测试通过，Driver 停机时观测到 `[order-query:driver] retry { reason: 'network' }`。Order 单元测试和前端状态测试合计 11/11 通过。

另在独立 Lab4 Compose 项目通过网关查询已分配订单 `b6d4fae3-b2e3-4fec-ba80-1fd2aacbb03a`。停 Driver 前返回 HTTP 200、版本 2、`AVAILABLE`。停机后连续 4 次详情均返回 HTTP 200、同一订单版本和 `driverId: "driver-1"`，附 `driver: null`、`UNAVAILABLE`。Driver 重新就绪后，同一个 Order Query 容器成功完成恢复探测，详情再次返回 `AVAILABLE` 和「司机一」。

```text
[order-query:driver] retry { reason: 'network' }
[order-query:driver] retry { reason: 'network' }
[order-query:driver] retry { reason: 'network' }
[order-query:driver] circuit_open { reason: 'network', cooldownMs: 2000 }
[order-query:driver] circuit_skipped
[order-query:driver] circuit_half_open
[order-query:driver] circuit_closed
```

手工复查时，按 [Lab4 网关说明](lab4-api-gateway.md) 启动独立项目，建立一笔已接单的订单，再用同一个乘客会话查详情。用同一组 Compose 参数执行 `stop driver`，连续查详情并查看 `logs order-query`，随后执行 `up -d --wait driver`，确认恢复后的响应。
