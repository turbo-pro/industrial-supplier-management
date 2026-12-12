# 可配置审批工作流

## 能力边界

该模块提供租户内的通用人工审批闭环：流程草稿、校验、版本发布、业务发起、候选人认领、审批或驳回、实例归档。业务模块只保存自己的业务数据，通过 `businessType + businessId` 与流程实例关联。

当前版本采用“受限 BPMN”，支持开始/结束、人工任务、顺序流及无表达式的网关；租户配置仅接受声明式节点。这样可避免租户上传的流程定义执行代码、访问网络或读取服务器数据。业务自动化动作后续通过平台审核过的动作注册表扩展，不允许在 BPMN 中直接写类名或 URL。

## 版本规则

- 流程编码是租户内稳定业务标识，创建后不可修改。
- 编辑只修改草稿；每次发布生成不可变版本，并记录 Flowable 部署和流程定义 ID。
- 新实例固定使用发布时的精确流程定义 ID，后续发布不会改变运行中的实例。
- 更新和发布均使用 `version` 乐观锁，冲突返回 409。

## 租户与权限

- 自研元数据表始终按 `tenant_id` 查询，Flowable 部署、实例和任务同时写入 tenantId。
- 待办列表只返回当前用户可认领或已认领的活动任务。
- 未认领任务只能由 Flowable 候选用户认领；办理只能由当前受理人完成。
- 流程变量限制为最多 50 个标量值，系统保留变量不可覆盖，接口不返回完整变量，避免敏感数据泄露。

权限点：`workflow:definition:view`、`workflow:definition:manage`、`workflow:instance:start`、`workflow:task:view`、`workflow:task:operate`。

## BPMN 示例

流程的 `process id` 必须与流程编码相同，且 `isExecutable=true`。候选人目前使用用户 ID：

```xml
<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
             xmlns:flowable="http://flowable.org/bpmn" targetNamespace="ism">
  <process id="supplier_approval" isExecutable="true">
    <startEvent id="start"/>
    <userTask id="review" name="供应商审核" flowable:candidateUsers="1001,1002"/>
    <endEvent id="end"/>
    <sequenceFlow id="f1" sourceRef="start" targetRef="review"/>
    <sequenceFlow id="f2" sourceRef="review" targetRef="end"/>
  </process>
</definitions>
```

## 验收清单

1. 不同租户可创建相同流程编码，且互不可见。
2. 非法 XML、process id 不一致、非可执行流程、多个 process、脚本/服务任务、监听器、外部实体和属性表达式均拒绝发布。
3. 发布产生新版本；旧实例仍绑定旧版本，新实例使用最新版本。
4. 非候选用户无法认领，用户无法办理他人任务，跨租户任务 ID 返回不存在。
5. 审批意见写入 Flowable comment；流程结束后业务实例状态变为 `COMPLETED`。
6. 并发编辑或发布只有一个请求成功，另一个返回版本冲突。

## 管理端配置与办理

- B2-11 至 B2-13 的管理端入口保留「流程中心 → 流程定义 / 我的待办」。V112 把工作流加入平台套餐模块目录。已有套餐需要由平台管理员启用工作流模块，租户账号还需具备相应菜单及操作权限。
- 流程定义支持新建、编辑、保存与发布。单节点示例将当前账号配置成候选人，便于校验和试跑。编辑已发布流程会留下新草稿，发起仍使用最新发布版。已发布的流程编码和业务类型保持固定。
- 我的审批待办显示业务编号、流程实例和受理状态。使用现有认领及办理权限；驳回结束整个流程并归档结果。GET /api/workflows/instances/my 按租户和发起人返回最近 200 条记录，可核对版次和最终结果。
- 回滚可撤下管理页面与新增查询，保留 V112 和已保存的流程数据。业务结果回写、面向业务模块的回调、管理员全量监控和图形化设计器仍待交付。

验收记录（2026-12-13）。管理端构建、真实 Chrome、Flowable 与隔离 MySQL 通过。从正式菜单建稿、发布第 1 版并发起，随后编辑并发布第 2 版。分别认领两版任务，验证第 1 版按原节点通过，第 2 版驳回结束，最终版次与结论从发起页和数据库均可核对。无发起权限账号读取发起记录返回 403。首轮发现平台套餐目录缺少模块登记，补 V112 后通过。证据见 output/workflow-admin-build.log 和 output/playwright/iam-batch-roles-e2e-1797116743889/database-assertions.txt。多节点及并发办理未单独联验。

## 顺序审批配置

B2-11 管理端在流程编辑中提供 1–20 个顺序审批节点的配置。可选择租户账号目录中的候选人并调整节点顺序。一个节点由其中一人认领，当前节点通过后进入下一节点。打开由本工具生成的 XML，可以恢复节点配置继续编辑。自定义 BPMN 仍可在源码编辑区维护，改为顺序审批前需确认替换。目录读取失败时可使用当前登录账号。候选人仍需拥有原有的待办查看及办理权限。

应用只更新编辑区，保存和发布仍使用原有服务端校验及版本契约。无迁移或接口变更，回退配置界面可保留已有草稿和发布版。画布、并行、条件分支及业务回写仍待交付。

验收记录（2026-12-13）。构建、真实 Chrome、Flowable 和隔离 MySQL 通过。覆盖空配置校验、候选账号选择、两节点排序和重新打开配置、旧版不受影响、新版第一节点通过后生成第二节点，第二节点驳回后归档。首轮调整了多选下拉的测试定位，随后将历史处置断言改为按方案及状态核对，避免依赖生成 ID 的顺序。证据见 output/playwright/iam-batch-roles-e2e-1797117780414/database-assertions.txt。账号目录失败和多候选人竞相认领未分别联验。

## 发布版本历史

B2-11 流程定义的「版本历史」按版次分页显示发布人和时间，并可按版次读取只读 BPMN。两个 GET 接口沿用流程定义查看权限，并按租户和定义 ID 查询。复制历史 XML 先更新编辑区，保留当前草稿的并发版本号。保存和发布仍由原权限接口处理。无迁移，回退入口和查询可保留发布记录。

2026-12-13 管理端构建、真实 Chrome、Flowable 和隔离 MySQL 通过。覆盖列表读取失败重试、查看旧版、复制并保存草稿、确认当前发布版仍为第 2 版、无权限拒绝和不存在版次返回 404。证据见 output/playwright/iam-batch-roles-e2e-1797118099429/database-assertions.txt。多页记录与复制后重新发布未单独联验。

## 发起人办理历程

B2-12/13 「流程定义 → 我的发起 → 办理历程」查询当前租户且当前发起人所有的实例，GET /api/workflows/instances/my/{id}/timeline 返回记录及最近 200 个 Flowable 人工任务节点，按时间查看节点名称、状态、办理人、意见和开始/结束时间。新办理动作使用 Flowable 类型化审批意见，区分逐节点通过和驳回。较早版本保留既有意见，未记录的逐节点判定仅按可查状态展示。无数据库迁移，回退查询和入口可保留已记录的意见。

2026-12-13 管理端构建、真实 Chrome、Flowable 和隔离 MySQL 通过。覆盖运行中待认领、两节点分别通过和驳回、办理人与意见回查、同租户其他发起人不得读取，以及引擎表中的审批意见。证据见 output/playwright/iam-batch-roles-e2e-1797118497531/database-assertions.txt。管理员跨发起人监控、异常节点处理和业务回调继续待交付。

## 租户流程监控

B2-12 「流程中心 → 流程监控」使用专项权限 workflow:instance:monitor，提供本租户跨发起人的实例查询及只读历程。GET /api/workflows/instances/monitor 支持按流程名称或业务编号检索、按状态与结果筛选及每页 20 条。GET /api/workflows/instances/monitor/{id}/timeline 复用流程节点历程。两个接口均以会话租户限定范围。V113 新增菜单与专项权限，其他角色由租户管理员按需授权。撤下应用入口可保留迁移和既有实例记录。

2026-12-13 管理端构建、真实 Chrome、Flowable 和隔离 MySQL 通过。覆盖菜单进入、按关键词和审批中状态查询其他发起人的实例、打开节点历程、筛选已驳回及普通发起人访问监控接口被拒绝。证据见 output/playwright/iam-batch-roles-e2e-1797118871228/database-assertions.txt。多页数据及跨租户组合未单独联验。异常处置与回调状态继续待交付。

## 发起人撤回

B2-12/13 在「我的发起 → 办理历程」撤回仍在审批中的实例。POST /api/workflows/instances/my/{id}/withdraw 校验租户和发起人及 1–500 字原因。撤回与任务办理使用同一实例锁，撤回在同一事务内取消引擎待办并写入终态和撤回原因。详情保留原因及节点历史。撤回只影响通用流程实例，独立业务状态回写待接入。无迁移，撤下入口及接口可留存已撤回记录。

2026-12-13 管理端构建、真实 Chrome、Flowable 和隔离 MySQL 通过。覆盖其他发起人被拒绝、本人撤回、原因回查、重复撤回被拒绝、待办移出及隔离库终态。证据见 output/playwright/iam-batch-roles-e2e-1797119262957/database-assertions.txt。撤回与办理并发争抢未单独联验。
