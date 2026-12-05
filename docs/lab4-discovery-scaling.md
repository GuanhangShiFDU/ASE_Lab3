# Lab4 服务发现与扩缩容 · #71318302

## 服务发现

Docker Compose 把服务接入同一个项目网络。容器启动时，Docker DNS 为 Compose 服务名登记实例地址，容器退出时移除对应地址。应用配置只使用服务名，演示用 `--wait` 等待实例通过健康检查。

| 调用方 | 目标 |
| --- | --- |
| Nginx 前端入口 | `order:3000`、`order-query:3000`、`driver:3000`、`dispatch:3000` |
| Order | `driver:3000`（释放司机占用）、`order-query:3000`（投递订单事件） |
| Order Query | `driver:3000`（查询司机资料） |
| Dispatch | `driver:3000`、`order:3000`（匹配与更新订单） |
| 四个业务服务 | `db:3306`（分别访问自己的库） |

Nginx 在容器内通过 `127.0.0.11` 查询 Docker DNS。现有 `/api/orders/current` 等读接口通过 `order_query_pool` 轮询已解析出的实例。该上游组使用共享内存和 `resolve`，可在运行中更新地址，DNS 缓存有效期为 5 秒。扩缩容后短时间内可能遇到旧地址，验证时等到解析及健康状态稳定。Node.js 服务用服务名建立新连接。Order 投递失败时，现有 Outbox 会保留事件，按退避间隔重投。

Order Query 的副本连接同一个 `lab3_order_query` 库。Inbox 以事件 ID 去重，投影更新和处理标记在同一事务中完成，行锁与版本判断保护多个副本处理同一读模型。

## 启动与演示

使用 Docker 和支持 `!reset` 的 Docker Compose。从仓库根目录启动独立项目。Lab4 叠加配置移除 Order Query 在宿主机的固定端口，各副本仍在容器内监听 3000。基础配置保留 Lab3 的宿主机直连端口，供原有测试使用。

```sh
export FRONTEND_PORT=19080
dc() { docker compose -p lab4-demo -f compose.yaml -f compose.lab4.yaml "$@"; }
dc up -d --build --wait --scale order-query=1
dc ps order-query
```

从 Order 容器验证服务名返回的实例。初始应返回一个地址。

```sh
query_dns() {
  dc exec -T order node -e 'require("node:dns").lookup("order-query", {all: true}, (error, addresses) => { if (error) throw error; console.log(addresses); })'
}
query_dns
```

打开 `http://127.0.0.1:19080` 登录并查询订单，或在终端通过同一个入口发起请求。使用不同端口时也需修改下方入口。

```sh
base=http://127.0.0.1:19080
token=$(curl -fsS "$base/api/auth/login" \
  -H 'Content-Type: application/json' -d '{"accountId":"passenger-1"}' |
  dc exec -T order node -pe 'JSON.parse(require("node:fs").readFileSync(0,"utf8")).token')
query_gateway() {
  curl -fsS -w '\nHTTP %{http_code}\n' -H "Authorization: Bearer $token" "$base/api/orders/current"
}
query_gateway

dc up -d --wait --scale order-query=2 order-query
dc ps order-query
query_dns
# DNS 和网关地址更新后，连续查询几次。
sleep 6
for i in 1 2 3 4; do query_gateway; done
dc logs --tail 12 frontend

dc up -d --wait --scale order-query=1 order-query
dc ps order-query
query_dns
# 等待网关刷新实例地址，再检查日志中的 upstream 已回到 1 个。
sleep 6
query_gateway
dc logs --tail 12 frontend
```

检查 Nginx 日志中读请求的 `upstream=`。扩容后的成功请求应出现两个实例，缩容后新请求只由保留下来的实例处理。若日志仍有旧地址，等下一次 DNS 更新后重试。演示结束运行 `dc down`，可保留数据卷。

## 实跑记录

2026-12-05，在独立 Compose 项目 `ase-lab4-71318302` 上验证。Docker 29.4.3，Compose v5.1.4，Nginx 1.28.3。

| 阶段 | 健康副本数 | Order 容器对 `order-query` 的 DNS 结果 | 网关查询结果 |
| --- | --- | --- | --- |
| 初始 | 1 | `172.21.0.5` | 通过网关建单返回 201，随后从 `172.21.0.5:3000` 查询到同一订单（200） |
| 扩容 | 2 | `172.21.0.5`、`172.21.0.8` | 两个副本均对同一订单返回 200 |
| 缩容 | 1 | `172.21.0.5` | 连续 5 次查询原订单返回 200，全部由 `172.21.0.5:3000` 处理；随后新建订单并成功读到投影 |

扩容阶段，同一订单在 Nginx 日志中实际命中两个地址。

```text
GET /orders/d4c9a0e6-8049-4e60-9e98-f4d79376f92c 200 upstream=172.21.0.5:3000
GET /orders/d4c9a0e6-8049-4e60-9e98-f4d79376f92c 200 upstream=172.21.0.8:3000
```

验证期间未重启 Nginx。四个服务健康检查与数据库隔离检查均通过。使用基础 Compose 配置另跑 Lab3 原有的 Order Query 冒烟测试，通过投影、权限、司机服务停机、读服务恢复、重复和旧事件及分页检查。
