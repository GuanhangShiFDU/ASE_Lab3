# Lab4 网约车平台的微服务治理与测试

部署环境为 Docker Compose，使用 [基础配置](compose.yaml)和 [Lab4 叠加配置](compose.lab4.yaml)。项目为 2026 高级软件工程第 22 小组。从 [CodeArts lab3](https://devcloud.cn-north-4.huaweicloud.com/codehub/project/c1aa0a224dba4c2591226b87a5af9407/codehub/3123171/home?ref=master) 干净克隆后，核对 GitHub 和 CodeArts 的 `master` 同为 `44983a19568385634a5412221f504c76bd2f73bc`，在此版本复跑业务代码、配置和测试。

| 验收项 | 环境 |
| --- | --- |
| 日期和环境 | 2026-12-06，macOS 26.6.2，Docker 29.4.3，Docker Compose v5.1.4 |
| 容器 | Node.js 24、Nginx 1.28、MySQL 8.4，四个业务服务各用自己的数据库账号和库 |
| 启动 | 独立项目 `ase-lab4-71318307`，新建 MySQL 数据卷，按 Compose 启动，不复制其他项目的 `.env` 或数据 |
| 入口 | 验收时为 `http://127.0.0.1:19800`，默认启动入口见 [README](README.md) |

## 一、服务注册与发现

Compose 在项目网络注册业务容器的服务名和实例地址。Nginx 使用 Docker DNS `127.0.0.11` 按名称解析，`order_query_pool` 通过共享内存和 `resolve` 更新实例地址，缓存有效期 5 秒。其他 Nginx 上游同样按服务名解析。应用侧以环境变量配置服务名，例如 Order 通过 `order-query:3000` 投递，Order Query 通过 `driver:3000` 查询资料，Dispatch 通过 `order:3000`、`driver:3000` 匹配。新连接可以获得当前容器地址，Order 的 Outbox 在短暂投递失败时重投。

本次从 Order 容器发起 DNS 查询，实测记录了 Query 扩容前、扩容后和缩容后返回的地址，和网关日志中的上游一致。见[服务发现配置与操作](docs/lab4-discovery-scaling.md)及[最终验证记录](docs/evidence/lab4-final/verification.txt)。

## 二、API 网关

同一个 Nginx 入口提供页面和 API。浏览器从页面的同源地址发请求。

| 网关请求 | 转发目标和路径 | 最终验收响应 |
| --- | --- | --- |
| `POST /order/orders/estimate` | `order:3000/orders/estimate` | 200，人民广场至虹桥火车站的估算金额为 4839 分 |
| `POST /order/orders` | `order:3000/orders` | 201，建单后为 `MATCHING`，重复幂等键返回同一订单 |
| `GET /order-query/orders/{id}` | `order_query_pool` 的一个实例，`/orders/{id}` | 200，返回对应订单和司机资料 |
| `GET /order-query/orders/history?limit=1` | 同一查询上游，`/orders/history?limit=1` | 200，列表首条是本次完成的订单 |

网关移除服务前缀，转发方法、请求头、请求体和查询参数。登录、司机上下线和邀约走 `/api/`，订单写入和查询走各自前缀。规则仅匹配公开业务路径，内部事件和更新请求供容器间调用。见[路由配置](frontend/nginx.conf)、[改写规则](frontend/proxy.inc)和[可复现请求/响应](docs/lab4-api-gateway.md)。

## 三、一次真实订单请求的处理

[浏览器链路记录](docs/lab4-order-request-trace.md)保留了一次真实点击的请求参数、HTTP 回应、同一订单的 MySQL 查询和带时间的日志。乘客选择人民广场和虹桥火车站后，页面带用户 Bearer JWT、幂等键和起终点 JSON 调用 `POST /order/orders`。Nginx 通过 Docker DNS 找到 Order，改写为 `POST /orders`，将请求交给实例。Order 校验乘客和输入，在同一事务中写订单、幂等结果和 Outbox，提交后返回 201 与状态 `MATCHING`。页面立即展示写入结果，再走 `/order-query/` 轮询。

订单事件经 Order Query Inbox 投影到读模型。Dispatch 独立轮询待匹配订单，向 Driver 查询可用候选。浏览器链路记录中没有在线候选，初次投影延迟时查详情返回 404，之后返回 200 与 `MATCH_FAILED`。最终验收另外让司机上线并真实接单，双方读到 `ASSIGNED`，完成到达、上车、完单，乘客历史读到订单，司机占用随后释放。见[最终验证记录](docs/evidence/lab4-final/verification.txt)中的订单 ID、邀约 ID 与日志。

## 四、服务容错

选择 `GET /order-query/orders/{id}` 到 Driver `GET /internal/drivers/{driverId}` 的资料补充调用。[策略实现](services/order-query/src/driver-lookup.mjs)按 Query 副本生效。

| 策略 | 参数与行为 |
| --- | --- |
| 超时 | 单次 350 ms，涵盖响应体读取 |
| 重试 | 超时、网络错误和 HTTP 5xx 后等 100 ms，最多重试一次。只读调用正常路径下最多约 800 ms，低于 Nginx 的 5 秒读取超时 |
| 限流 | 每副本最多 4 个并发资料查询，含其重试等待，额外请求直接降级 |
| 熔断 | 连续 3 次逻辑查询终止于可重试错误时打开，冷却 2 秒后只放行 1 次探测。探测失败重新冷却 |
| 降级 | 订单仍返回 200，保留订单字段和 `driverId`，将 `driver` 置为 `null`，资料状态设为 `UNAVAILABLE` |

复跑的 6 项 HTTP 测试覆盖延迟、瞬时 503、持续 503、并发负载和单次探测。最终联调另外停掉真实 Driver，同一订单连续 4 次仍返回 200 和基础快照。恢复 Driver 后，原 Order Query 容器探测成功，司机资料恢复 `AVAILABLE`。日志包含 `retry`、`circuit_open`、`circuit_skipped`、`circuit_half_open` 和 `circuit_closed`。详见[策略取值依据和受控测试](docs/lab4-order-query-resilience.md)。

## 五、服务水平扩缩容

`compose.lab4.yaml` 去掉 Order Query 固定宿主机端口，所有副本使用同一个 Compose 服务名和同一个 Query 数据库。事件去重、行锁和版本判断保证投影按版本更新。使用 `docker compose up -d --wait --scale order-query=2 order-query` 扩容，随后用 `--scale order-query=1` 缩容，命令都带基础与 Lab4 两份配置文件。

本次在订单已接单时验证 **1 → 2 → 1**。扩容期间，同一笔详情通过两个上游实例均返回 200。缩容且 DNS 刷新后，连续五次查询只命中留下的实例，读到同一笔订单，并继续完成行程。容器数、DNS 和网关上游见[最终验证记录](docs/evidence/lab4-final/verification.txt)。

## 六、契约测试

[共享契约](contracts/driver-profile.contract.json)约定 Order Query 使用内部 Bearer 令牌调用 Driver，`GET /internal/drivers/{id}` 在司机存在时返回 200 和 `driverId`、`displayName`，不存在时返回 404 与 `NOT_FOUND`。

提供方测试访问真实 Driver 与 MySQL，验证 200、404 及缺少令牌的 401，3/3 通过。消费方测试让实际的 Order Query 处理器请求按契约返回的 HTTP 测试服务，检查真实请求方法、路径、令牌和次数，并验证详情的 `AVAILABLE` 与 `UNAVAILABLE`，2/2 通过。复现命令和用例见[契约说明](docs/lab4-driver-profile-contract.md)。

## 验收与提交记录

验收覆盖干净克隆启动、网关与六项治理要求、完整行程、四库隔离、Lab4 契约与容错，以及 Lab3 回归。运行输出见[最终验证记录](docs/evidence/lab4-final/verification.txt)，组内分工及演示命令见 [README](README.md)。

课程交付使用小组 [CodeArts lab3 仓库](https://devcloud.cn-north-4.huaweicloud.com/codehub/project/c1aa0a224dba4c2591226b87a5af9407/codehub/3123171/home?ref=master)的 `master`。最终报告 PR 合并后，由同步工作流更新 CodeArts，课程提交表填写两端核对一致的最终完整 SHA。上文的 SHA 标识本次联调实际运行的代码基线。
