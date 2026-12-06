# Lab4 订单请求链路 · #71318304

2026-12-06，在独立 Docker Compose 项目 `ase-lab4-71318304` 上运行 GitHub `master` 提交 `f8ec25f128faebc15770cdfddb4637eef8fc5308`。用 Chrome 登录「乘客一」，从人民广场到虹桥火车站发起一次叫车。两名演示司机均未上线。下方证据对应同一笔订单 `05c85f99-d40d-4d99-b496-d2601cceb4da`。

## 浏览器、网关与写入

1. 点击「发起叫车」后，[前端](../frontend/src/main.js#L420)从页面取起终点，向同源地址 `POST http://127.0.0.1:19084/order/orders` 发送 JSON。请求带 `Content-Type: application/json`、用户 Bearer JWT 和 `Idempotency-Key`。当前用户来自登录令牌，起终点是请求体的主要字段。

   ```json
   {
     "pickup": {"label":"人民广场","longitude":121.475,"latitude":31.2304},
     "dropoff": {"label":"虹桥火车站","longitude":121.327,"latitude":31.197}
   }
   ```

2. [Nginx](../frontend/nginx.conf#L26)匹配 `/order/orders` 的订单写路由。[改写规则](../frontend/proxy.inc)剥掉前缀，向 `http://order:3000/orders` 转发 POST、请求头和请求体。Nginx 用 Compose 网络的 Docker DNS `127.0.0.11` 按服务名找到本次 Order 实例 `172.21.0.5:3000`。浏览器只连接前端入口端口，实例地址由网关解析。
3. [Order HTTP 处理器](../services/order/src/interface/http.mjs#L62)匹配 `POST /orders`，验证 JWT 并读取 JSON 和幂等键。[应用层](../services/order/src/application/order-service.mjs#L33)确认乘客身份，校验并规范化坐标和幂等键，用命令和数据计算请求指纹，再创建订单初始快照。[存储层](../services/order/src/infrastructure/order-store.mjs#L110)在同一 MySQL 事务中检查 `lab3_order.order_requests` 的幂等记录、写入 `orders` 和 `order_outbox`，并保存响应。同一身份用同一幂等键和请求指纹重试时，返回已保存的结果。
4. 事务提交后，Order 经 Nginx 返回 HTTP 201 和版本 1 的快照。页面保存响应，展示「叫车已受理，正在寻找司机」与「正在匹配」。该响应中的估算距离为 14556 米，估算金额为 4839 分。

   ```json
   {"orderId":"05c85f99-d40d-4d99-b496-d2601cceb4da","status":"MATCHING","orderVersion":1,"estimatedDistanceMeters":14556,"estimatedFareCents":4839}
   ```

## 回包后的异步更新

- [Order 投递器](../services/order/src/infrastructure/order-workers.mjs#L14)从 Outbox 读取 `OrderSnapshotChanged`，通过服务名调用 `POST http://order-query:3000/internal/order-events`，收到成功响应才标记已投递。[Query Inbox](../services/order-query/src/inbox.mjs#L48)按事件 ID 去重后接收数据，由[投影循环](../services/order-query/src/read-model.mjs#L19)将版本更新到 `lab3_order_query.order_read_model`。事件接收和读模型更新分别执行。
- [Dispatch](../services/dispatch/src/matching.mjs#L90)另行轮询 Order 的 `GET /internal/orders/matching`，并向 Driver 查询候选人。本次没有在线候选人，Dispatch 没有生成邀约，通过 Order 的 `POST /internal/orders/{id}/match-failed` 写入 `MATCH_FAILED` 版本 2，关闭匹配记录。第二次状态变化同样经 Outbox 和 Inbox 到达读模型。
- [前端轮询](../frontend/src/main.js#L229)走 `GET /order-query/orders/{id}`，由网关改写为 Query 的 `GET /orders/{id}`。首次查详情时读模型尚未追上，网关记录了 404，页面保留写入结果。下一次查询返回 200，页面展示「匹配失败」，同一订单进入历史。HTTP 201 表示叫车申请已保存，司机匹配结果随之后的查询返回。

## 实跑证据

下列时间为容器日志的 UTC 时间。Nginx 日志中的路径是改写后的上游路径。

```text
05:35:46.817Z frontend POST /orders 201 upstream=172.21.0.5:3000
05:35:46.829Z frontend GET /orders/05c85f99-d40d-4d99-b496-d2601cceb4da 404 upstream=172.21.0.6:3000
05:35:47.287Z order    [order-worker] delivery done 05c85f99-d40d-4d99-b496-d2601cceb4da 240ffa91-6412-4d2a-bce6-abb11eff8f4e
05:35:47.304Z dispatch [dispatch] matching ended 05c85f99-d40d-4d99-b496-d2601cceb4da
05:35:47.800Z order    [order-worker] delivery done 05c85f99-d40d-4d99-b496-d2601cceb4da 552af909-ef22-4478-83f7-492fec1d2aae
05:35:48.582Z frontend GET /orders/05c85f99-d40d-4d99-b496-d2601cceb4da 200 upstream=172.21.0.6:3000
```

| 证据 | 同一订单的查询结果 |
| --- | --- |
| 网关容器 DNS | `order` 为 `172.21.0.5`，`order-query` 为 `172.21.0.6`，与日志上游地址一致 |
| Order 幂等记录 / 当前写模型 | 保存建单响应 201、`MATCHING` v1；当前订单为 `MATCH_FAILED` v2 |
| Order Outbox / Query Inbox | 两条事件的 ID 分别对应上方两条投递日志，均已投递且已投影 |
| Dispatch 自有库 / Query 读模型 | 匹配记录 `CLOSED`，邀约数 0；读模型为 `MATCH_FAILED` v2 |
| 乘客界面 | 先显示订单 ID 和「正在匹配」，后显示「本次没有匹配到司机，可以重新叫车」，历史包含同一行程 |

## 复现

从仓库根目录用独立 Compose 项目启动，在两个司机都离线时，用「乘客一」选择起终点并发起叫车。浏览器 Network 面板可核对原始 POST 路径及回包。复制页面这次生成的订单 ID，再查网关和服务日志。Compose 每次分配的 IP 和订单 ID 会变化。

```sh
export FRONTEND_PORT=19084 ORDER_PORT=19401 DRIVER_PORT=19403 DISPATCH_PORT=19404 MAP_TILE_URL=off
dc() { docker compose -p lab4-order-trace -f compose.yaml -f compose.lab4.yaml "$@"; }
dc up -d --build --wait
# 打开 http://127.0.0.1:19084/?tiles=off，在页面发起叫车。
order_id=替换为这次的订单ID
dc exec -T frontend getent hosts order order-query
dc logs --no-color --timestamps frontend order dispatch |
  awk -v id="$order_id" 'index($0,id) || /POST \/orders 201/'
```
