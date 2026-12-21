---
marp: true
paginate: true
theme: default
style: |
  section {
    background-color: #f7fbff;
    color: #0b2545;
    font-size: 21px;
    padding: 44px 52px;
  }
  section::after {
    color: #5b7c99;
    font-size: 14px;
  }
  section h1 {
    font-size: 48px;
    font-weight: bold;
    text-align: center;
    padding: 20px 30px;
    color: white;
    background-color: #3333ab;
    border-radius: 8px;
  }
  section h2 {
    font-size: 33px;
    font-weight: bold;
    text-align: left;
    margin: 0 0 20px;
    padding: 12px 18px;
    border-radius: 8px;
    background: linear-gradient(90deg, #0d3b66, #1565c0);
    color: #ffffff;
  }
  .hero {
    text-align: center;
    padding-top: 90px;
  }
  .kicker {
    color: #0f766e;
    font-size: 17px;
    font-weight: 700;
    letter-spacing: 2px;
    text-transform: uppercase;
  }
  .title {
    margin: 18px auto 12px;
    padding: 18px 24px;
    border-radius: 12px;
    background: linear-gradient(135deg, #0d3b66, #1565c0 60%, #0891b2);
    color: #ffffff;
    font-size: 46px;
    font-weight: bold;
  }
  .subtitle {
    color: #335c7d;
    font-size: 23px;
    line-height: 1.35;
  }
  .author {
    margin-top: 26px;
    color: #0d3b66;
    font-size: 27px;
  }
  .author span {
    display: block;
    margin-top: 6px;
    color: #5b7c99;
    font-size: 16px;
    font-weight: normal;
  }
  .definition {
    background-color: #e6f0fa;
    border-left: 6px solid #1565c0;
    border-radius: 8px;
    padding: 14px 20px;
    font-size: 21px;
    line-height: 1.35;
  }
  .definition strong {
    color: #0d3b66;
  }
  .example {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 14px;
    align-items: stretch;
    margin-top: 16px;
  }
  .panel {
    background-color: #ffffff;
    border: 1px solid #cfe0f0;
    border-radius: 10px;
    padding: 14px 18px;
    box-shadow: 0 2px 6px rgba(13, 59, 102, 0.08);
  }
  .panel .label {
    display: block;
    margin-bottom: 7px;
    color: #5b7c99;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 1px;
    text-transform: uppercase;
  }
  .panel p {
    margin: 0;
    font-size: 18px;
    line-height: 1.4;
  }
  .panel code {
    color: #0d3b66;
    font-size: 17px;
  }
  .nl {
    background-color: #e8f5f1;
    border-color: #a7d8c9;
  }
  .sql {
    background-color: #e8f1fb;
    border-color: #a9c8ea;
  }
  .arrow {
    display: flex;
    align-items: center;
    justify-content: center;
    color: #1565c0;
    font-size: 34px;
    font-weight: bold;
  }
  .pipeline {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    margin-top: 16px;
  }
  .step {
    background-color: #ffffff;
    border-top: 5px solid #0891b2;
    border-radius: 8px;
    padding: 10px 14px;
    font-size: 16px;
    line-height: 1.35;
    box-shadow: 0 2px 6px rgba(13, 59, 102, 0.07);
  }
  .step b {
    display: block;
    margin-bottom: 3px;
    color: #0d3b66;
    font-size: 18px;
  }
  .card-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 14px;
    margin-top: 14px;
  }
  .card {
    background-color: #ffffff;
    border: 1px solid #cfe0f0;
    border-radius: 10px;
    padding: 14px 16px;
    box-shadow: 0 2px 6px rgba(13, 59, 102, 0.08);
  }
  .card h3 {
    margin: 0 0 7px;
    color: #0d3b66;
    font-size: 19px;
  }
  .card p {
    margin: 0;
    font-size: 16px;
    line-height: 1.38;
  }
  .badge {
    display: inline-block;
    margin-bottom: 8px;
    padding: 2px 9px;
    border-radius: 999px;
    background-color: #1565c0;
    color: #ffffff;
    font-size: 13px;
    font-weight: 700;
  }
  .badge.teal {
    background-color: #0f766e;
  }
  .badge.green {
    background-color: #2e7d32;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 14px;
  }
  .chip {
    padding: 5px 12px;
    border: 1px solid #a9c8ea;
    border-radius: 999px;
    background-color: #e6f0fa;
    color: #0d3b66;
    font-size: 15px;
    font-weight: 600;
  }
  .evolution {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    margin-top: 14px;
  }
  .era {
    padding: 8px 12px;
    border-left: 4px solid #0f766e;
    border-radius: 6px;
    background-color: #eef7f4;
    color: #335c7d;
    font-size: 14px;
    line-height: 1.3;
  }
  .era b {
    display: block;
    color: #0d3b66;
    font-size: 15px;
  }
  .takeaway {
    margin-top: 14px;
    padding: 11px 18px;
    border-radius: 8px;
    background-color: #0d3b66;
    color: #e8f1fb;
    font-size: 17px;
    line-height: 1.35;
  }
  .takeaway strong {
    color: #ffffff;
  }
  .sources {
    margin-top: 16px;
    padding-top: 7px;
    border-top: 1px solid #cfe0f0;
    color: #5b7c99;
    font-size: 12.5px;
    line-height: 1.35;
  }
  .sources b {
    color: #335c7d;
  }
  section table {
    width: 100%;
    margin-top: 10px;
    border-collapse: collapse;
    font-size: 16.5px;
  }
  section thead th {
    padding: 8px 10px;
    background-color: #0d3b66;
    color: #ffffff;
    text-align: left;
  }
  section tbody td {
    padding: 7px 10px;
    border-bottom: 1px solid #cfe0f0;
    vertical-align: top;
    line-height: 1.32;
  }
  section tbody tr:nth-child(even) {
    background-color: #eef4fb;
  }
  section tbody tr:last-child td {
    border-top: 2px solid #0d3b66;
    font-weight: 700;
  }
  .trend {
    margin-top: 8px;
  }
  .plot {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    align-items: end;
    height: 218px;
    padding: 0 8px;
    border-bottom: 2px solid #8fb3d1;
  }
  .bcol {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    height: 100%;
  }
  .bcount {
    margin-bottom: 3px;
    color: #0d3b66;
    font-size: 14px;
    font-weight: 700;
  }
  .stack {
    display: flex;
    flex-direction: column-reverse;
    width: 56px;
    overflow: hidden;
    border-radius: 4px 4px 0 0;
  }
  .seg {
    width: 100%;
  }
  .seg.bench { background-color: #1565c0; }
  .seg.schema { background-color: #2e7d32; }
  .seg.llm { background-color: #ef6c00; }
  .seg.agentic { background-color: #00838f; }
  .seg.rank { background-color: #6a1b9a; }
  .seg.slm { background-color: #c62828; }
  .seg.ind { background-color: #546e7a; }
  .years {
    display: grid;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    padding: 4px 8px 0;
    color: #335c7d;
    font-size: 14px;
    font-weight: 600;
    text-align: center;
  }
  .chart-legend {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px 16px;
    margin-top: 9px;
    color: #335c7d;
    font-size: 12.5px;
  }
  .chart-legend span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .dot {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }
  .findings {
    margin: 11px 0 0;
    padding-left: 20px;
    font-size: 16.5px;
    line-height: 1.38;
  }
  .findings li {
    margin-bottom: 3px;
  }
---

<div class="hero">
<div class="title">高级软件工程课程项目展示(Lab 3→5)</div>
<div class="kicker">(第22组)</div>
</div>

---

<h1>Lab 3：网约车平台的微服务开发</h1>
<!-- source: docs/report.md -->

---

## 业务功能
| 阶段 | 页面行为与服务实现 |
| --- | --- |
| 登录与接单状态 | Driver 从自己库中的四个预设账号签发短期 JWT。司机可上线或暂停接单。下线只改变在线标记，已承接订单仍可操作。服务间接口使用单独的 Bearer 凭证。 |
| 选点、估价与叫车 | 乘客选上海预设起终点，Order 校验坐标并用直线距离估算，按 1200 分加每公里 250 分计算。创建订单后返回 `MATCHING`，页面继续查询进度。 |
| 派单与接单 | Dispatch 从 Order 分页发现待匹配订单，从 Driver 查询在线空闲司机。按 ID 依次邀请尚未尝试的候选；无人可用、候选耗尽或总期限到达时写回 `MATCH_FAILED`。接受时须由 Driver 占用并由 Order 确认。 |
| 接驾、上车与结束 | 承接司机在界面确认到达、上车、结束。Order 记录各时点，完成时保存模拟里程和费用摘要。接单后，乘客能看到司机姓名，司机能看到起终点和订单进度。 |
| 取消、重叫与历史 | 上车前乘客可取消自己的订单。取消终止匹配、使旧邀约失效，已占用的司机异步释放。司机界面轮询看到取消。重新叫车使用新幂等键和新订单。乘客可查自己的当前单及终态历史。 |

<!-- JWT: JSON Web Token -->
---

## 架构

<img src="./architecture.png" height="600px" />

---

## 数据库Schema

<img src="./data-model.png" height="600px" />

---

## 服务划分与 Lab 2 调整

| Lab 2 设计 | Lab 3 实现及原因 |
| --- | --- |
| S-02 Ride 负责订单和行程，S-03 Dispatch 提供候选 | Order 保留订单权威与状态机。Dispatch 持久管理匹配、邀约及接单协调；顺序邀请降低演示复杂度，仍保留期限、重试及并发保护。 |
| S-01 Participant 提供身份，Ride 同时维护司机占用 | Driver 提供预设身份、资料、在线和实际占用。Order 仍保留有效乘客与司机唯一索引，确保订单写侧唯一性。两个服务间通过 HTTP 和持久任务协调。 |
| S-08 Operations 维护运营投影 | 本轮不实现完整运营后台，新建独立 Order Query，向乘客与司机提供客户侧读模型与组合查询。 |
| S-04 Pricing、S-05 Location、S-06 Payment、S-07 Notification 各有独立职责 | 将模拟估价合入 Order，以预设地点替代实时定位，以界面轮询体现状态更新，本轮省去真实支付、取消费和推送通知。 |
| RabbitMQ 业务事件、多城市部署 | 本轮固定上海，采用 Compose 内部 HTTP。Order 事务 Outbox、异步投递和 Query 持久 Inbox 保留失败重试与去重能力，减少部署依赖。 |


<div class="takeaway">项目统一使用 Node.js 24。Order、Driver、Dispatch、Order Query 由 Compose 分别构建和运行，每个暴露自己的健康检查。Nginx 提供前端与公开接口路由，MySQL 提供持久化。这两类基础设施独立于四个业务服务的计数。</div>

---

## 自动化测试、前端与系统验证

| 验证 | 实际结果 |
| --- | --- |
| Order 单元级 | 8/8，覆盖估价、状态规则、身份归属及应用层命令。 |
| Order 服务级 | 6/6，运行真实 HTTP 处理器及独立 MySQL 测试库。覆盖完整生命周期、并发重复建单、司机竞争、取消与上车竞争，以及 Outbox 写失败时的事务回滚。 |
| 前端状态测试 | 3/3，覆盖延迟投影、重叫时切换版本以及按角色展示动作。 |
| 集成与恢复 | 派单、恢复、查询脚本通过。实际暂停 Driver 和 Query，再重启 Order 后补做释放和投递；查询退化、乱序拒绝和读写分离均通过。 |
| 浏览器 | 两个独立 Chrome 会话跑通双角色完整流程、刷新恢复、历史和取消后重叫；拦截瓦片请求验证地图降级。 |

---

<h1>Lab 4: 网约车平台的微服务治理与测试</h1>

---

## 服务治理

<div class="pipeline">
<span class="step">
<b>服务注册与发现</b>
<ul>
  <li>Order 容器发起 DNS 查询</li>
  <li>实测记录了 Query 扩容前、扩容后和缩容后返回的地址</li>
  <li>与网关日志中的上游一致</li>
</ul>
</span>

<span class="step">
<b>水平扩/缩容</b>
<ul>
  <li><i>docker compose --scale</i>扩容Order Query后缩容</li>
  <li>扩容后上游实例均返回 200；</li>
  <li>缩容后只命中保留的实例；订单/行程不受影响</li>
</ul>
</span>

<span class="step">
<b>契约测试</b>
<ul>
  <li>Order Query向 Driver 请求司机资料</li>
  <!-- 提供者定义契约 → 发布契约与 Stub → 消费者基于 Stub 开发并验证 -->
  <li><b>提供方测试：</b>用真实 Driver 和 MySQL，查询种子数据。测试容器发请求，对照契约核对 HTTP 状态、JSON 类型</li>
  <!-- 消费者定义契约、生成测试stub，提供者验证; 消费者驱动把“我需要什么”变成提供者必须通过的自动化测试 -->
  <li><b>消费方测试：</b>运行真实Order Query。测试 HTTP 服务按同一契约返回 Driver 响应和返回给乘客的完整订单详情。</li>
</ul>
</span>
</div>

---

## 服务容错

| 策略 | 参数与行为 |
| --- | --- |
| 超时 | 单次 350 ms，涵盖响应体读取 |
| 重试 | 超时、网络错误和 HTTP 5xx 后等 100 ms，最多重试一次。只读调用正常路径下最多约 800 ms，低于 Nginx 的 5 秒读取超时 |
| 限流 | 每副本最多 4 个并发资料查询，含其重试等待，额外请求直接降级 |
| 熔断 | 连续 3 次逻辑查询终止于可重试错误时打开，冷却 2 秒后只放行 1 次探测。探测失败重新冷却 |
| 降级 | 订单仍返回 200，保留订单字段和 `driverId`，将 `driver` 置为 `null`，资料状态设为 `UNAVAILABLE` |

---

<h1>Lab 5：网约车平台的微服务可观测性</h1>

---

## 实验内容

| | |
| --- | --- |
| **日志采集** | 单行JSON; 依事件附带结果、路由、响应码或失败原因 |
| **指标采集与可视化** | 采集端和 Prometheus 的周期均为 5 秒；Grafana建立仪表盘  |
| **分布式追踪** | OpenTelemetry 对 Node HTTP 和 Undici 自动插桩，网关透传 `traceparent` |
| **SLO 与告警** | SLO 为**滚动 24 小时内至少 99% 的已分类请求返回正确业务结果**；规则关联黄金指标的业务失败率面板 |
| **故障实验** | 对同一订单持续发详情请求→停止Driver实例→观察业务状态、日志、指标和告警  |

---

<h1>Implementation Puzzles</h1>

---

## 并发接单与司机资源竞争

- Driver 在预留时锁司机行并再次检查在线和空闲，同时用 `driver_state.order_id` 的唯一约束避免同一订单并占多名司机。
- Order 在订单行锁下确认承接，自己库中的有效司机索引也会拒绝司机被绑定到另一笔有效订单。
- 对争抢失败的一方返回冲突；Dispatch 将不可承接的邀约作废，并按规则尝试下一名司机或结束匹配。

<div class="takeaway">顺序派单保证同一订单最多一个未完成邀约。超时依据持久化截止时间，响应时由 MySQL 条件更新判定，过期邀约返回 409。司机看见邀请后如果下线，Driver 会在预留时拒绝，除非是对已经成功占用的同一订单重试。这样可以安全分辨“重试确认”和“尝试新占用”。</div>

<div class="sources">Lab 3 Report, §5.1</div>

---

## 重复请求、重复事件与乱序更新

- Order 幂等记录按身份、角色和请求键唯一，且比对请求摘要。
- 相同键重试返回原结果，换内容用旧键返回 409。
- 即使换键重复开始、结束等已生效动作，也不会重写首次时点、重复计费或新增版本。重新叫车使用新键和新订单 ID。

<div class="takeaway">

- 事件收件以 `eventId` 去重，投影只接受更高的订单版本，避免旧状态覆盖新状态。
- 邀约绑定原订单和司机，过期或取消的邀约不能确认新订单。
- 释放时 Driver 按原订单条件清理占用，并保留释放记录，避免随后收到的旧预留重新生效。

</div>

<div class="sources">Lab 3 Report, §5.4</div>

---

<h1>The End</h1>
