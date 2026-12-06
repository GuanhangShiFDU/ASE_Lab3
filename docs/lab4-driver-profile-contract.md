# Lab4 司机资料契约测试 · #71318306

Order Query 在组装已分配订单的详情时，会向 Driver 请求司机资料。双方测试使用同一份 [JSON 交互契约](../contracts/driver-profile.contract.json)，由 Node.js 自带的测试工具执行。契约只校验 Order Query 依赖的字段，Driver 可以返回其他业务字段。

| 交互 | 请求 | Driver 响应 | Order Query 详情 |
| --- | --- | --- | --- |
| 司机存在 | `GET /internal/drivers/driver-1`，带内部 Bearer 令牌 | HTTP 200，JSON 包含 `driverId: "driver-1"`、`displayName: "司机一"` | HTTP 200，`driverProfileStatus: "AVAILABLE"`，并返回这两项司机资料 |
| 司机不存在 | `GET /internal/drivers/contract-missing-driver`，带内部 Bearer 令牌 | HTTP 404，JSON 包含 `error.code: "NOT_FOUND"` | HTTP 200，保留订单和 `driverId`，`driver: null`、`driverProfileStatus: "UNAVAILABLE"` |
| 未提供内部令牌 | 同一司机资料接口 | HTTP 401，JSON 包含 `error.code: "UNAUTHORIZED"` | 提供方授权检查 |

## 执行方式

从仓库根目录执行，需要 Docker 和 Docker Compose。

**提供方**测试使用 Compose 启动真实 Driver 和 MySQL，查询种子数据。测试容器在同一网络通过 `driver:3000` 发请求，对照契约核对 HTTP 状态、JSON 类型和必要字段。

```sh
(
  export COMPOSE_PROJECT_NAME="lab4-driver-contract-$(date +%s)"
  export DRIVER_PORT=0 LAB3_INTERNAL_TOKEN=lab4-driver-contract-fixture
  trap 'docker compose down' EXIT
  docker compose up -d --build --wait driver &&
  docker run --rm --network "${COMPOSE_PROJECT_NAME}_default" \
    -e DRIVER_BASE_URL=http://driver:3000 -e LAB3_INTERNAL_TOKEN \
    -v "$PWD/contracts:/app/contracts:ro" \
    -v "$PWD/services/driver/test:/app/services/driver/test:ro" \
    -w /app node:24-alpine node --test services/driver/test/driver-profile.contract.test.mjs
)
```

**消费方**测试运行真实 Order Query HTTP 处理器和司机资料客户端。固定订单读模型提供已分配订单，测试 HTTP 服务按同一契约返回 Driver 响应。断言覆盖实际发出的请求方法、路径、令牌和调用次数，以及返回给乘客的完整订单详情。

```sh
docker run --rm -w /app \
  -v "$PWD/services/order-query/src:/app/src:ro" \
  -v "$PWD/services/order-query/test:/app/test:ro" \
  -v "$PWD/services/shared:/app/shared:ro" \
  -v "$PWD/contracts:/app/contracts:ro" \
  node:24-alpine node --test test/driver-profile.contract.test.mjs test/resilience.test.mjs
```

## 实跑结果

2026-12-06，基于 `854a915789da972fa853ec851f9eeb12c785668d` 和本卡改动，在 Node.js 24 Docker 容器中运行。

| 测试 | 结果 |
| --- | --- |
| Driver 提供方，对接实际 Driver 与 MySQL 8.4 | 3/3。资料存在返回 200，缺失返回 404，无内部令牌返回 401，均符合共享契约。 |
| Order Query 消费方，经实际详情处理器请求模拟 Driver | 2/2。Driver 的 200 和 404 分别映射为订单详情 200 `AVAILABLE` 和 200 `UNAVAILABLE`。 |
| 已有 Order Query 容错测试 | 6/6。 |
| Lab3 Order 单元和前端状态测试 | 11/11。 |
