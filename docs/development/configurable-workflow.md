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
