# Lab4 统一 API 网关 · #71318303

前端页面和 API 共用 Nginx 入口，默认是 `http://localhost:18080`。浏览器从当前页面来源发请求，用户登录令牌和订单幂等键沿用 Lab3 约定。

| 网关路径 | 转发目标 | 路径改写示例 |
| --- | --- | --- |
| `/order/orders`、估价及订单状态操作 | Docker DNS 中的 `order:3000` | `POST /order/orders/estimate` → `POST /orders/estimate` |
| `/order-query/orders/...`、`/order-query/drivers/me/order` | `order_query_pool`，由 Docker DNS 更新 `order-query:3000` 的实例地址 | `GET /order-query/orders/history?limit=1` → `GET /orders/history?limit=1` |
| `/api/auth/login`、`/api/drivers/me/status` | `driver:3000` | `POST /api/auth/login` → `POST /auth/login` |
| `/api/drivers/me/offers`、`/api/offers/...` | `dispatch:3000` | `GET /api/drivers/me/offers` → `GET /drivers/me/offers` |

网关只去掉开头的服务前缀，保留查询参数、请求方法和请求体。旧 `/api/orders/...` 路径继续供 Lab3 调用及扩缩容演示使用。面向浏览器的规则只匹配已公开的业务路径，对内部事件与更新接口返回 404。

## 复现

从根目录按 [服务发现与扩缩容说明](lab4-discovery-scaling.md) 使用基础文件和 Lab4 叠加配置启动。浏览器登录「乘客一」，在网络面板观察估价、叫车、刷新状态和历史。登录走 `/api/auth/login`，估价和叫车走 `/order/`，读取订单和历史走 `/order-query/`。也可用下面的终端请求检查同一个入口。示例使用 Node.js 解析 JSON，按实际入口调整端口。

```sh
base=http://localhost:18080
token=$(curl -fsS "$base/api/auth/login" \
  -H 'Content-Type: application/json' -d '{"accountId":"passenger-1"}' |
  node -pe 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).token')

curl -fsS -w '\nHTTP %{http_code}\n' "$base/order/orders/estimate" \
  -H "Authorization: Bearer $token" -H 'Content-Type: application/json' \
  -d '{"pickup":{"label":"人民广场","longitude":121.475,"latitude":31.23},"dropoff":{"label":"虹桥站","longitude":121.327,"latitude":31.197}}'

curl -fsS -w '\nHTTP %{http_code}\n' "$base/order-query/orders/history?limit=1" \
  -H "Authorization: Bearer $token"
```

## 实跑结果

2026-12-05，在独立 Lab4 Compose 项目的同一前端端口 `19083` 验证。Order Query 使用容器内端口。

| 请求或操作 | 观察结果 |
| --- | --- |
| `POST /order/orders/estimate` | HTTP 200，返回 `{"estimatedDistanceMeters":14545,"estimatedFareCents":4836}` |
| `POST /order/orders` | HTTP 201，响应包含 `{"orderId":"12e18550-ac70-44c1-bd46-f80f6a6336dd","status":"MATCHING",…}`，重放同一个幂等键仍得到同一订单 ID |
| `GET /order-query/orders/12e18550-ac70-44c1-bd46-f80f6a6336dd` | 读模型追上后 HTTP 200，返回同一订单 ID 与 `MATCHING` 状态，旧 `/api` 路径也查到同一订单 |
| `GET /order-query/orders/history?limit=1` / `?limit=0` | 分别返回 HTTP 200 和 HTTP 400，参数到达查询服务 |
| 未登录查询、内部路径、错用服务前缀 | 分别验证了 HTTP 401 和预期的 HTTP 404 |
| Chrome 乘客界面 | 登录、估价、提交订单、刷新历史均通过。界面中订单 `a219e926-6d14-4b0e-a199-24f68065ea46` 在无在线司机时由匹配中进入匹配失败，并出现在历史 |

前端 Vite 构建及 3 个已有前端单元测试通过。
