# Lab5 SLO 与 Grafana 告警 · #71350632

服务级目标覆盖 Order Query 的订单详情请求 `GET /order-query/orders/{id}`。网关将路径转为服务内的 `/orders/{id}`。本卡使用黄金信号卡已经采集的 `lab5_order_query_detail_results_total`，汇总所有 Order Query 实例。[黄金信号与业务结果口径](lab5-golden-signals.md)

## SLI 与目标

**在滚动 24 小时内，至少 99% 的已分类订单详情请求获得预期的业务结果。** SLI 为成功请求数除以全部已分类请求数，目标对应 1% 的业务失败预算。

| 请求结果 | SLI 分子 | SLI 分母 |
| --- | --- | --- |
| `complete`（成功返回订单和司机资料） | 计入 | 计入 |
| `not_assigned`（正确返回尚未分配司机的订单） | 计入 | 计入 |
| `degraded`（HTTP 200、订单可读但司机资料 `UNAVAILABLE`） | — | 计入 |
| `error`（读取查询模型失败，HTTP 503） | — | 计入 |
| HTTP 401、403、404 等未分类请求，以及未进入该统计点的网关超时或客户端中断 | — | — |

Driver 超时后若重试成功，结果为 `complete`。重试耗尽且服务以 `UNAVAILABLE` 返回时，结果为 `degraded`。一次详情请求最多产生一个业务结果。若窗口内没有已分类请求，SLI 查询返回空，验收记录为「无流量」。初次部署的 24 小时查询只覆盖已有样本。

```promql
sum(increase(lab5_order_query_detail_results_total{job="order-query",http_route="/orders/{id}",result=~"complete|not_assigned"}[24h]))
/ (sum(increase(lab5_order_query_detail_results_total{job="order-query",http_route="/orders/{id}"}[24h])) > 0)
```

## Grafana 告警规则

Lab5 Compose 自动导入 [告警规则文件](../observability/grafana/slo-alerting.yaml)。在 Grafana 的 **Alerting → Alert rules → Lab5** 查看 `Lab5 Order Query business failure`。规则关联黄金信号仪表盘的「业务失败比例」面板。

| 设置 | 值 |
| --- | --- |
| 规则 UID | `lab5-order-query-business-failure` |
| 服务与接口 | `order-query`，`GET /order-query/orders/{id}` |
| 查询 | 最近 1 分钟，`degraded` 和 `error` 的增量之和除以全部已分类请求的增量 |
| 门槛 | Prometheus 估算请求增量至少 5 次，且失败比例高于 20% |
| 评估和持续时间 | 每 10 秒评估，连续满足 20 秒后进入 Firing |
| 恢复 | 后续评估回到阈值以内即清除告警 |
| 低流量、缺样本和查询异常 | 请求数低于门槛时 A 返回 0。指标缺少可用样本时呈现 No Data，查询异常时呈现 Error。 |

1 分钟阈值用于短时故障演示，24 小时 SLI 用于回顾长期服务质量。`increase()` 会处理计数器重置，并按窗口边界外推。5 次门槛采用 Prometheus 的估算值。告警通过 Grafana 页面或 API 查看。

告警的完整 PromQL 如下。查询 A 返回 0 到 1 的比例，Grafana 的表达式 B 负责阈值比较。

```promql
(sum(increase(lab5_order_query_detail_results_total{job="order-query",http_route="/orders/{id}",result=~"degraded|error"}[1m]))
/ (sum(increase(lab5_order_query_detail_results_total{job="order-query",http_route="/orders/{id}"}[1m])) >= 5))
or (0 * sum(increase(lab5_order_query_detail_results_total{job="order-query",http_route="/orders/{id}"}[1m])))
```

## 复现步骤

1. 按[追踪文档的步骤](lab5-distributed-tracing.md#复现步骤)启动独立 Compose 环境并完成司机接单。先用乘客会话每秒查询一次这笔订单详情，等待指标导出和抓取。可从浏览器 Network 复制已授权的请求，在本机终端重复执行。检查 Grafana 规则为 **Normal**，业务失败比例为 0。
2. 保持查询流量，在复核项目里执行 `dc stop driver`。详情应保持 HTTP 200，并显示 `driverProfileStatus: UNAVAILABLE`。检查规则先进入 **Pending**，持续满足条件后进入 **Firing**。记录时间、业务失败比例或告警页面。
3. 运行 `dc start --wait driver`，继续查询直到资料恢复 `AVAILABLE`，保持正常请求让故障样本退出滑动窗口。检查 Grafana 回到 **Normal**，同时确认 `complete` 继续增加。这一步验证有流量时确实恢复。结束后取消演示订单。

参考 [Grafana 告警文件配置](https://grafana.com/docs/grafana/latest/alerting/set-up/provision-alerting-resources/file-provisioning/)与 [Prometheus `increase()`](https://prometheus.io/docs/prometheus/latest/querying/functions/#increase)。

## 实测记录

在独立 Compose 项目 `ase-lab5-71350632` 中，以 `bece6c4ef07bbdbbfa91fa154aef17e9fc512a66` 加本卡改动验证。通过实际网关登录、叫车和接单，并通过 Grafana 查询本地 Prometheus 数据和规则状态。

2026-12-15，测试订单 `29160bad-78da-41ce-9d57-fbd0ae2163de`。Grafana 规则成功加载，并关联 Lab5 仪表盘第 4 号面板。无流量时，24 小时 SLI 返回空，告警查询 A 返回 0。正常流量进入 Prometheus 后，当前已采集样本的 SLI 为 100%。

| Grafana 评估时间（北京时间） | 场景 | 状态 | 实测 1 分钟业务失败比例 | HTTP 5xx |
| --- | --- | --- | ---: | ---: |
| 17:11:40 | Driver 正常，详情返回 `AVAILABLE` | Normal | 0% | 0 |
| 17:11:50 | Driver 停止，详情返回 HTTP 200 与 `UNAVAILABLE` | Pending | 60.49% | 0 |
| 17:12:10 | 持续查询 20 秒后，司机资料仍不可用 | Firing | 84.85% | 0 |
| 17:13:10 | Driver 恢复，继续查询直至故障样本退出窗口 | Normal | 0% | 0 |

状态来自 Grafana `/api/prometheus/grafana/api/v1/rules`，其中 `inactive` 对应页面的 Normal。失败比例是读取状态时取回的 Prometheus 样本。恢复后总 `complete` 计数从 15 增至 183，且恢复评估时窗口中仍有正常请求。以上时间和比例随流量和抓取时点变化。
