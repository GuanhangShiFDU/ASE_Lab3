# ASE Lab5 · 网约车平台的微服务可观测性

2026 高级软件工程 · 第 22 小组 · 截止 2026-12-24。[Lab5 作业要求](https://openmsg.yuque.com/openmsg/gp3cfs/coumm34x3mglx65f) · [Lab5 实验报告](report-lab5.md)

Lab5 沿用 Lab4 的网关、订单与派单服务。观测入口选定已分配司机的订单详情 `GET /order-query/orders/{id}`，由 Order Query 调用 Driver 读取司机资料。应用通过 OpenTelemetry Collector 上报日志、指标和追踪，在 Grafana 查看数据和告警。

## 启动 Lab5

需要 Docker、支持 `!reset` 和 `--wait` 的 Docker Compose，并能访问 Docker 镜像仓库和 npm 源。运行故障复现脚本还需要本机 Node.js 24 或更新版本。可复制 `.env.example` 为 `.env` 调整端口和 Grafana 演示账号。以下命令从仓库根目录执行，创建一个独立的 Compose 项目。

```sh
export COMPOSE_PROJECT_NAME="ase-lab5-incident-$(date +%s)"
dc() { docker compose -p "$COMPOSE_PROJECT_NAME" -f compose.yaml -f compose.lab4.yaml -f compose.lab5.yaml "$@"; }
dc up -d --build --wait --scale order-query=1
dc ps
```

如有其他实例占用宿主机端口，可在启动前调整 `FRONTEND_PORT`、`ORDER_PORT`、`DRIVER_PORT`、`DISPATCH_PORT` 和 `GRAFANA_PORT`。同一项目中使用下列入口。

| 工具 | 地址与用途 |
| --- | --- |
| 网约车前端与业务 API | [http://127.0.0.1:18080](http://127.0.0.1:18080)，端口由 `FRONTEND_PORT` 设置。也可用[无在线底图的演示入口](http://127.0.0.1:18080/?tiles=off)。 |
| Grafana | [http://127.0.0.1:13001](http://127.0.0.1:13001)，端口由 `GRAFANA_PORT` 设置。新数据卷的本机演示账号为 `admin`，密码为 `lab5-dev-grafana`。自定义账号由 `GRAFANA_ADMIN_USER` 和 `GRAFANA_ADMIN_PASSWORD` 设置。 |
| Prometheus | Compose 内为 `http://prometheus:9090`，在 Grafana **Dashboards → Lab5** 打开 **Lab5 · Order Query 黄金指标**，或在 **Explore** 选择 Prometheus。 |
| Loki | Compose 内为 `http://loki:3100`，在 Grafana **Explore** 选择 Loki 查询结构化日志。 |
| Tempo | Compose 内为 `http://tempo:3200`，在 Grafana **Explore** 选择 Tempo 查询调用链。 |
| OpenTelemetry Collector | Compose 内通过 OTLP HTTP `http://collector:4318` 接收数据，Prometheus 抓取 `http://collector:9464/metrics`。 |
| Grafana 告警 | 打开 **Alerting → Alert rules → Lab5**，查看 `Lab5 Order Query business failure`。 |

数据源、仪表盘和规则随 Compose 自动加载。[环境与数据流](docs/lab5-observability-setup.md) · [结构化日志](docs/lab5-structured-logs.md) · [黄金指标](docs/lab5-golden-signals.md) · [分布式追踪](docs/lab5-distributed-tracing.md) · [SLO 与告警](docs/lab5-slo-alerting.md)

## 复现 Driver 故障与恢复

在刚启动的独立项目中运行以下脚本。脚本使用演示账号创建并接单，持续查询同一订单，依次验证正常请求、停止 Driver 后的降级与告警、重新启动后的业务和告警恢复。复跑使用新项目名和新输出路径。若 Grafana 使用自定义账号，运行脚本前在当前终端导出 `GRAFANA_ADMIN_USER` 和 `GRAFANA_ADMIN_PASSWORD`。

```sh
lab5_evidence_dir=$(mktemp -d "${TMPDIR:-/tmp}/lab5-evidence.XXXXXX")
node scripts/lab5-incident.mjs "$COMPOSE_PROJECT_NAME" "$lab5_evidence_dir/run.json"
```

也可在独立的演示环境手动操作。先让「司机一」接下「乘客一」发起的订单，再持续查询该订单详情。运行 `dc stop driver` 后，核对详情返回 HTTP 200 且 `driverProfileStatus` 变为 `UNAVAILABLE`。保持查询流量，观察业务失败比例、告警及关联 Trace 和日志。告警要求最近 1 分钟至少有 5 次已分类请求，且业务失败比例持续 20 秒高于 20%。运行 `dc start --wait driver`，继续查询直到司机资料恢复为 `AVAILABLE` 且告警回到 Normal。复核结束运行 `dc down`，保留数据卷。[故障复现说明与实测证据](docs/lab5-incident.md)

## Lab5 分工

| 工作项 | 成员 | 交付内容 |
| --- | --- | --- |
| #71350628 | 史冠航 | Compose 观测组件、采集和数据源 |
| #71350629 | 李全昊 | Order Query 到 Driver 的分布式追踪 |
| #71350630 | 刘子扬 | 结构化日志与 Loki 检索 |
| #71350631 | 刘乐翔 | 黄金指标和 Grafana 仪表盘 |
| #71350632、#71350633 | 杨润东 | SLO 与告警、Driver 故障实验和证据 |
| #71350634 | 史冠航 | 最终联调、README、报告及提交 |

## Lab4 与 Lab3

2026 高级软件工程 · 第 22 小组。[Lab4 作业要求](https://openmsg.yuque.com/openmsg/gp3cfs/miysg6s0b54l6hrw) · 截止 2026-12-09。

本实验在 Lab3 的四个 Node.js 24 服务、MySQL 8.4 和双角色前端上增加微服务治理与契约测试。[Lab4 实验报告](lab4-report.md)汇总实现、复现方式与验证证据。

### 启动 Lab4

在仓库根目录运行。需要 Docker 与支持 `!reset` 的 Docker Compose，首次构建需要访问 Docker 镜像仓库和 npm 源。可复制 `.env.example` 为 `.env` 调整宿主机端口与演示配置。

```sh
dc() { docker compose -p ase-lab4 -f compose.yaml -f compose.lab4.yaml "$@"; }
dc up -d --build --wait --scale order-query=1
dc ps
```

浏览器打开 [http://127.0.0.1:18080](http://127.0.0.1:18080)。Nginx 在同一入口提供页面与 API。订单写入使用 `/order/`，订单查询使用 `/order-query/`，登录、司机和派单使用 `/api/`。入口端口由 `FRONTEND_PORT` 设置。[API 网关路由与请求示例](docs/lab4-api-gateway.md)

| 业务服务 | 容器内地址 | 本机调试健康检查 |
| --- | --- | --- |
| Order | `order:3000` | `http://127.0.0.1:18101/health` |
| Order Query | `order-query:3000` | 基础 Compose 的直连端口为 18102，Lab4 的业务查询使用统一入口 |
| Driver | `driver:3000` | `http://127.0.0.1:18103/health` |
| Dispatch | `dispatch:3000` | `http://127.0.0.1:18104/health` |

容器内健康检查使用各服务的 `/health`。在两个独立浏览器会话中分别登录「乘客一」与「司机一」。司机上线后，乘客选点叫车，司机接单，乘客可见订单状态与司机资料。也可用[无在线底图的演示入口](http://127.0.0.1:18080/?tiles=off)。[双角色操作流程](contracts/frontend.md) · [真实订单请求与日志](docs/lab4-order-request-trace.md)

### Order Query 扩缩容

继续使用同一终端定义的 `dc`。在 1 个副本时先查询一次订单，然后扩到 2 个：

```sh
dc up -d --wait --scale order-query=2 order-query
dc ps order-query
```

等 DNS 刷新后连续查询几次，在 `dc logs --tail 12 frontend` 中确认 `upstream=` 出现两个地址。然后缩回 1 个：

```sh
dc up -d --wait --scale order-query=1 order-query
dc ps order-query
```

再查原订单并核对日志中新的请求只命中剩下的实例。Nginx 的 DNS 缓存有效期为 5 秒。各副本共享同一个 Order Query 数据库。[DNS 检查与完整实跑步骤](docs/lab4-discovery-scaling.md)

演示结束可运行 `dc down`，保留数据卷。

### 数据库与演示数据

Compose 内使用 `db:3306`，MySQL 无宿主机端口映射。四个业务账号分别访问自己的 `lab3_order`、`lab3_order_query`、`lab3_driver` 和 `lab3_dispatch` 库。服务间通过接口或事件访问彼此的数据。应用容器使用各自业务账号。

Driver 库首次初始化时预置以下身份：

| 角色 | 账号 ID |
| --- | --- |
| 乘客 | `passenger-1`、`passenger-2` |
| 司机 | `driver-1`、`driver-2` |

共享环境通过本地 `.env` 设置独立密钥和密码。应用库密码使用至少 8 个字母、数字、下划线或连字符。数据库初始化仅在空数据卷上运行，已有数据卷的账号密码变更需在 MySQL 内同步。

### 测试

以下命令从仓库根目录执行。先运行 Node.js 24 的 Lab3 单元测试，再运行基于独立数据库的 Order 组件测试：

```sh
node --test services/order/test/domain.test.mjs services/order/test/application.test.mjs
npm --prefix frontend test
sh scripts/test-order-components.sh
```

运行 Lab4 司机资料容错和契约消费者测试：

```sh
docker run --rm -w /app \
  -v "$PWD/services/order-query/src:/app/src:ro" \
  -v "$PWD/services/order-query/test:/app/test:ro" \
  -v "$PWD/services/shared:/app/shared:ro" \
  -v "$PWD/contracts:/app/contracts:ro" \
  node:24-alpine node --test test/resilience.test.mjs test/driver-profile.contract.test.mjs
```

运行契约提供者测试，使用独立项目中的实际 Driver 与 MySQL：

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

[司机资料容错场景](docs/lab4-order-query-resilience.md) · [共享契约与双侧测试结果](docs/lab4-driver-profile-contract.md) · [Lab3 Order 测试记录](docs/order-testing.md)

### Lab3 回归环境

停止使用默认端口的 Lab4 演示后，可用基础配置启动。这保留了 Order Query 的宿主机直连端口 18102，供已有查询与恢复脚本使用。

```sh
docker compose up -d --build --wait
sh scripts/smoke.sh
sh scripts/check-databases.sh
```

数据库隔离和完整业务回归步骤见 [Lab3 验收记录](docs/acceptance.md)、[Order Query 验证](contracts/order-query.md#独立环境验证)和 [Order 跨服务恢复](contracts/order-recovery.md#本地验证)。其他服务测试入口见[服务接口与事件](contracts/README.md)。运行 `docker compose down` 停止基础环境并保留数据。

### Lab4 分工

| 工作项 | 成员 | 交付内容 |
| --- | --- | --- |
| #71318302 | 史冠航 | 服务发现与 Compose 扩缩容 |
| #71318303 | 刘乐翔 | API 网关与前端接入 |
| #71318304 | 李全昊 | 真实订单请求链路与日志 |
| #71318305 | 刘子扬 | Order Query 容错与恢复验证 |
| #71318306 | 杨润东 | Driver 提供者与 Order Query 消费者契约测试 |
| #71318307 | 史冠航，杨润东协助验收 | 联调、证据汇总与最终提交 |

Lab3 的前序成果见 [Lab3 实现报告](docs/report.md)、[总体架构](docs/architecture.png)和[数据模型](docs/data-model.png)。

## CodeArts 同步与提交

Lab5 沿用第 22 小组的 [CodeArts lab3 仓库](https://devcloud.cn-north-4.huaweicloud.com/codehub/project/c1aa0a224dba4c2591226b87a5af9407/codehub/3123171/home?ref=master)。最终 PR 合并后，在 GitHub Actions 查看 **Sync master to CodeArts** 运行结果和摘要中的完整提交 SHA。[同步工作流](https://github.com/GuanhangShiFDU/ASE_Lab3/actions/workflows/sync-codearts.yml)

有 CodeArts SSH 访问权限时，可直接核对两个远端 `master`。每条输出的第一列是完整提交 SHA。

```sh
git ls-remote --exit-code https://github.com/GuanhangShiFDU/ASE_Lab3.git refs/heads/master
git ls-remote --exit-code git@codehub.devcloud.cn-north-4.huaweicloud.com:c1aa0a224dba4c2591226b87a5af9407/lab3.git refs/heads/master
```

两个 SHA 一致后，按小组提交一份，填写 CodeArts 仓库地址和该完整 SHA。源代码、观测配置、实测材料和根目录 [Lab5 实验报告](report-lab5.md) 随仓库提交。Lab4 的源代码、测试材料和 [Lab4 实验报告](lab4-report.md) 也可在同一仓库查阅。
