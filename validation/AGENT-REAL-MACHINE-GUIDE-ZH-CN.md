# Harness Share 1.0.12-r1：交给 Agent 的非构建机实机复测指南

> 本文件同时是检测包内的 `START-HERE-ZH-CN.md`。执行 Agent 必须完整阅读本指南后再操作，不能只挑命令运行。
> 目标：在**另一台真实 Apple Silicon Mac**上验收最终 1.0.12 安装包，自动整理日志、截图清单、哈希、逐项结论和证据 ZIP，交回发布者复核。

> 1.0.12 保留 1.0.7 的 Return 防护与两条最小 NSLog，以及 1.0.8—1.0.10 的公开接口、焦点和失败清理修复。原生端用 loadObject(ofClass: NSURL.self) 保留原始文件 URL，并在描述符读取前取得安全作用域授权；Open/Finder 使用按附件 index 隔离、带原始名称与扩展名的导出副本，避免任何重名或长名碰撞及符号链接越界。不得沿用旧版 FAIL/PASS 作为本轮新 UI 证据。用户已授权省略 clean install、noReplay、VoiceOver 等非关键或环境受限验证。

## 0. 给 Agent 的执行契约

你要执行的是一次真实验收，不是演示，也不是自动签发通过结论。

1. **机器门槛**：先向操作者确认当前机器不是构建机，且是 Apple Silicon。`uname -m` 必须为 `arm64`。fresh DSH profile、虚拟机和构建机上的测试都不能替代这台非构建机。
2. **不自动发布**：不得创建 Git 提交、GitHub 仓库、Release 或上传文件；不得改写发布仓库的版本号。你的交付物是证据 ZIP 和报告。
3. **不伪造实测**：只有实际完成并观察到的项目才能记 `PASS`。未执行记 `NOT_RUN`，失败记 `FAIL`，未开始保持 `PENDING`。禁止把命令存在、进程启动、测试截图或旧版本截图当成当前版本通过证据。
4. **不降低系统安全**：不要全局关闭 Gatekeeper、SIP、File Provider 或 DSH 审批；不要索要密码、验证码或浏览器凭据。系统扩展授权、微信或 Finder 需要人工操作时，明确请操作者完成。
5. **保护其他数据**：插件只通过 `plugin_manager` 安装/移除 `dsh-harness-share`；不得删除其他插件、DSH 配置、工作区、会话或用户文件。已有 App 只移动到本次 `work/` 或既有备份目录，不永久删除。
6. **使用虚构数据**：测试文件、压缩包、项目、DSH 会话和微信聊天必须专为测试创建。不得使用真实客户、案件、合同、聊天、联系人或项目资料。
7. **隐私不泄漏**：不得复制或上传 `config.json`、bearer token、账号密码、验证码、真实会话 UUID、Mac 序列号、完整用户名或主目录。截图前关闭无关窗口和通知，必要时先遮盖再交付。
8. **完整走完流程**：即使某项失败，也继续收集不影响失败判断的其他材料；最终按实际情况生成 `FAIL` 或 `NOT_READY` 报告，不得静默停止。
9. **外部不可用时**：微信未安装、无法登录、没有可用的测试聊天、扩展授权被拒绝或无法操作 UI，都必须记 `NOT_RUN` 或 `FAIL`，不能用本机 Host 健康检查代替。
10. **返回材料**：只返回文末指定的脱敏证据 ZIP、报告和公开摘要。不要返回 `work/`、`incoming/`、真实分享文件或 DSH 配置。
11. **验收期间不发送**：本指南没有向 Harness 发送消息的测试。不得点击蓝色发送箭头，不得输入“请读取附件”等指令，也不得让另一个 Agent 接手并读取该草稿。除 5.1.1 明确规定的单次 Return 探针外，不得按 Enter/Return、Command+Enter、Control+Enter 或 Space；只能读取界面和截图。

## 1. 你应当收到的文件

交付给 Agent 的是一个检测包：

```text
HarnessShare-real-machine-test-kit-1.0.12-r1.zip
├── START-HERE-ZH-CN.md
├── HarnessShare-release-macOS-1.0.12.zip
├── KIT-CONTENTS-SHA256SUMS
└── validation/
    └── real-machine-evidence.mjs
```

请先解压检测包，并在解压后的根目录执行后续命令。文中的 `<KIT_DIR>` 指该根目录，`<EVIDENCE_DIR>` 指本次新生成的证据目录；不要用旧证据目录。

检测包内的最终安装合集必须是以下固定版本：

| 文件 | SHA-256 |
|---|---|
| `HarnessShare-release-macOS-1.0.12.zip` | `71f4be71ab87b223b8292c98ed395b546545dd2b92b6594d95f35e75acc4019e` |
| `dsh-harness-share-1.0.12.tgz` | `8401dca08d91d80e75099318d0bf12953b9288eb075adcc5836a8ce90663e489` |
| `HarnessShare-native-macOS-1.0.12.zip` | `e5893e24c445c45d0f37553b27b42ecb76d9f2b6c12d78bc673c915f3d3982a5` |

`init` 会强制核对这三个哈希，任何不一致都必须停止并重新获取检测包。

## 2. 前置条件

- macOS Apple Silicon，能够运行 DSH 0.4.0-alpha.1 或兼容的更新版本。
- DSH 已安装并能正常使用；执行 Agent 有 `plugin_manager`、shell、文件和必要的 CUA 能力。
- Finder 中有专门为测试准备的两个不同 ZIP，以及另外三个内容可区分但文件名相同的 ZIP。不要包含真实资料。
- DSH 中先建立一个名称明确的既有专用测试会话（建议公开别名 `QA-FICTION-ALPHA`），Composer 为空、没有正在运行的 Agent；实际分享时必须选择这个既有会话，不能选“＋ 新建会话”。
- 微信已安装且操作者已经准备好一个只含虚构内容的专用测试聊天；否则微信相关项只能 `NOT_RUN`，不得打开真实个人聊天代替。
- 有足够磁盘空间解压安装包、创建日志和截图。

如果机器以前装过 Harness Share，本次不能声称是 clean install：将 `cleanInstall` 记为 `NOT_RUN`，可继续做 reinstall，但最终发布门槛仍会保持未通过。需要换一台从未安装过的机器补 clean install。

## 3. 初始化：校验安装包并建立证据目录

先设置本次使用的 Electron/Node 和路径。不要把真实用户名、机器名或项目名写进公开别名。

```bash
cd "<KIT_DIR>"
export DSH_DESKTOP_NODE_EXECUTABLE="/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness"
export ELECTRON_RUN_AS_NODE=1
NODE="$DSH_DESKTOP_NODE_EXECUTABLE"
EVIDENCE_DIR="$HOME/HarnessShare-validation-1.0.12"

"$NODE" validation/real-machine-evidence.mjs init \
  --kit "$PWD" \
  --evidence "$EVIDENCE_DIR" \
  --operator-alias "<操作者公开别名>" \
  --confirm-non-build
```

成功后应看到 `EVIDENCE_INIT_PASS`，并生成：

- `state.json`：逐项状态机；
- `logs/00-package-integrity.log`：三个固定哈希的核验；
- `logs/00-environment.json`：macOS、芯片型号、DSH 版本；不采集序列号和主机名；
- `work/release/HarnessShare-release-macOS-1.0.12/`：仅供本次安装使用，**不会进入最终证据 ZIP**；
- `logs/99-privacy-review-template.md`：最后的隐私复核模板。

设置后续使用的完整合集目录：

```bash
FULL_DIR="$EVIDENCE_DIR/work/release/HarnessShare-release-macOS-1.0.12"
```

## 4. Clean install：安装 Host 插件和原生 App

### 4.1 插件安装

1. 确认这是一台此前未安装 Harness Share 的机器；否则按第 2 节处理，不能记 clean PASS。
2. 用 `plugin_manager` 先 `list_bundles`，再 `install_bundle` 安装：

```text
$FULL_DIR/dsh-harness-share-1.0.12.tgz
```

3. 再 `list_bundles` 回读：必须为 `dsh-harness-share`、版本 `1.0.12`、`enabled=true`，`source` 指向上述精确 tgz。
4. 如果返回的 `application` 不是 `applied`，严格按 `nextStep` 重启 DSH 或刷新；不要假定已即时加载。
5. 打开一次 `/Applications/Harness Share.app` 的分享 Host。用 `open -gj` 后台启动即可，不要抢占操作者前台。

### 4.2 安装并启用原生 App / Extension

```bash
cd "$FULL_DIR"
bash scripts/verify-installation.sh --install-app
```

该脚本会备份既有 App、从精确 native ZIP 安装、清除扩展属性、验签并注册 Extension。随后检查 macOS「系统设置 → 通用 → 登录项与扩展 → 文件提供程序」；若系统要求授权，请操作者本人允许 `dev.harness-share.macos.share-extension`。

不得通过全局禁用安全机制绕过授权。扩展未启用时，真实 Finder/微信项目不得记 PASS。

### 4.3 自动采集双端健康和未发送 smoke 草稿

在一个专门的测试 DSH 工作区/会话中执行：

```bash
"$NODE" "$EVIDENCE_DIR/validation/real-machine-evidence.mjs" snapshot \
  --evidence "$EVIDENCE_DIR" \
  --phase clean \
  --smoke
```

该命令会调用既有 `verify-installation.sh --smoke`，并记录到 `logs/01-clean-install-health.log`。只有以下条件同时满足，才会自动记 PASS：

- `DSH_HOST_HEALTH_PASS`、`INSTALLATION_VERIFICATION_PASS`；
- 使用 `--smoke` 时还有 `UNSENT_DRAFT_SMOKE_PASS`；
- App 与 Extension 均为 1.0.12，App 为 arm64+x86_64，Extension 沙盒有效；
- codesign 通过，PlugInKit 显示扩展为 `+`。

如果失败，命令会记录 FAIL 并返回非零；先保存日志再排查，不要手工把自动项改成 PASS。每个阶段最后一次健康采集都必须带 `--smoke`；不带 `--smoke` 的重跑会把对应 smoke 项重置为 PENDING，避免沿用旧日志中的 PASS。

### 4.4 记录 clean install 实际执行结果

新建 `logs/01-clean-install-agent.md`，记录插件回读、App/Extension 版本、是否重启、操作时间和异常。确认实际完成后：

```bash
"$NODE" "$EVIDENCE_DIR/validation/real-machine-evidence.mjs" record \
  --evidence "$EVIDENCE_DIR" \
  --key cleanInstall --status PASS \
  --evidence-file logs/01-clean-install-agent.md \
  --note "<填写这台非构建机从未安装后的实际安装结果>"
```

## 5. Clean install：真实 UI 验收

以下项目必须实际观察。截图存入 `$EVIDENCE_DIR/screenshots/`，文件名建议使用下表名称。截图中只能出现虚构测试内容。

### 5.1 Finder 分享

1. 在 Finder 右键第一个测试 ZIP →「共享…」→「Harness」。
2. 在原生扩展中先保存 `screenshots/03a-clean-finder-extension.png`，再展开会话下拉并明确选择既有 `QA-FICTION-ALPHA`。如果下拉操作失败，记 FAIL；不得改用“＋ 新建会话”后继续宣称本项通过。
3. **先不要点击 Add**，严格执行 5.1.1 的零输入观察、单次 Return 探针和显式 Add 顺序。
4. 显式 Add 后确认原生 ZIP 卡片进入该既有会话 Composer，而不是只显示「分享附件」快捷卡；保存 `screenshots/03-clean-finder.png`。
5. 只有在全部观察期确认没有非预期用户消息、Agent 回复或新任务后，`finderClean` 才能记 PASS。新建会话、改名或暂存文件名变化都应如实记录，但不能代替目标会话和未发送要求。

#### 5.1.1 不自动发送的受控观察（必须按顺序执行）

1. 在打开扩展前，记录本地时间、目标会话公开别名、Composer 为空、无 Agent 运行；关闭无关窗口和通知。
2. **零输入阶段**：扩展已显示且目标会话已选好后，不要点击 Add。连续至少 60 秒不做任何鼠标、键盘、CGEvent 或其他 Agent 操作，只能只读 accessibility 和截图。确认没有 `/v1/share` 所导致的新会话、用户 ZIP 消息或 Agent 任务。
3. **Return 探针**：零输入阶段仍安全时，在扩展窗口保持前置的状态下只按一次 Return，再继续至少 30 秒只读观察。1.0.12 不应触发 Add；若触发，立即记 FAIL，不得再手动 Add。
4. **显式 Add 阶段**：前两阶段均安全后，只用鼠标或辅助功能显式激活一次「添加到 Harness 对话」。随后至少 60 秒不做任何输入，确认目标会话只有未发送 Composer 草稿，没有用户消息或 Agent 回复。
5. 保存 `screenshots/06-no-auto-send.png`，画面必须同时证明没有新增用户消息和 Agent 回复。新建 `logs/05-no-auto-send-timeline.md`，逐项写明三个阶段的起止时间、全部鼠标/键盘/AX 动作、Add 的准确次数、是否出现新会话/用户消息/Agent 任务、操作者是否确认未发送。
6. 用以下命令提取本次扩展的两类诊断事件；不要导出整个系统日志。若命令失败，记录失败原因，不能伪造日志：

```bash
log show --last 15m --style compact \
  --predicate 'process == "HarnessShareExtension" AND eventMessage CONTAINS "HarnessShare "' \
  > "$EVIDENCE_DIR/logs/05-native-events.log"
```

7. 如果出现非预期提交或 Agent 回复，`noAutoSend=FAIL`。不要为了“诊断”再次发送、让 Agent 读取附件或点击重试；保留现场、时间线和原生事件日志交回发布者。后续 Open/Finder 或其他项目另建专用测试会话，避免污染失败证据。

### 5.2 微信分享

1. 在一个专门测试聊天中选择另一个测试 ZIP，通过「分享…」→「分享附件」。
2. 确认进入目标测试会话的未发送 Composer；不要发送。
3. 保存 `screenshots/04-clean-wechat.png`，只保留必要的测试窗口。

微信不能使用时必须 `NOT_RUN`，不要用 Finder 结果替代。

### 5.3 附件动作、重启与归档

- **附件动作**：必须先完成 5.1.1 的 60 秒不发送观察，再对附件分别使用 Open 和 Finder；确认打开对应 ZIP、在 Finder 中定位对应 ZIP。保存 `05-open-finder.png`。
- **不自动发送**：使用 5.1.1 的 `06-no-auto-send.png` 和 `logs/05-no-auto-send-timeline.md`，不能只凭一张短暂草稿截图记 PASS。
- **重启不重放**：先保存草稿并完成不发送观察，再受控重启 DSH；重启前后不点击发送、不按 Enter，确认没有自动发送或再次执行分享。保存 `07-restart-no-replay.png`。若出现“部分草稿附件已失效”，必须另记实际提示和截图，不得省略；本项也只按真实观察记录，不把进程存活当作通过。
- **归档过滤**：建立两个可明确区分的测试会话，将其中一个归档。确认分享目标列表不包含已归档会话，取消归档后恢复。保存 `08-archived.png`。
- **同会话第二次分享**：在同一个会话、同一窗口中先分享第一个 ZIP，再分享另一个 ZIP。第二次必须也在 Composer 形成对应的原生 ZIP 卡片，且快捷卡与 ZIP 指向各自请求。保存 `09-repeat-share.png`。

### 5.4 同名快捷卡、关闭与键盘

1. 连续分享三个同名 ZIP。快捷卡应显示同一基础文件名加 `（1）`、`（2）`、`（3）`，当前可见卡片不能重号；真实文件名保持不变。
2. 用超长文件名再测一次，序号后缀不能被裁掉；悬停或辅助提示能看到完整显示名。保存 `10-same-name.png`。
3. 关闭中间一张快捷卡：只关闭该自定义卡片，其他卡片保留且已有序号不重排；对应原生 ZIP 仍在 Composer，Open/Finder 仍指向正确附件，真实文件未变化。保存 `11-dismiss.png`。
4. 使用 Tab / Shift+Tab 将焦点移到关闭按钮，按 Enter 或 Space。关闭按钮应可辨识，焦点转到相邻快捷卡；全部关闭后焦点回到 Composer，并恢复原光标位置。保存 `12-keyboard.png`。
5. **建议项**：启用 VoiceOver，核对打开、Finder 和关闭按钮均包含完整显示名与序号；保存 `13-voiceover.png`。无法执行时记 `NOT_RUN`，不阻断必需项汇总，但不能宣称 VoiceOver 已通过。

### 5.5 逐项记录真实观察

下面命令中的备注只是格式示例。必须按真实结果修改；如果失败或未执行，改成 `--status FAIL` 或 `--status NOT_RUN`，并写明原因。PASS 缺少证据文件会被脚本拒绝。

```bash
EV=("$NODE" "$EVIDENCE_DIR/validation/real-machine-evidence.mjs" record --evidence "$EVIDENCE_DIR")

"${EV[@]}" --key finderClean --status PASS --evidence-file screenshots/03-clean-finder.png --note "<实际 Finder 分享结果>"
"${EV[@]}" --key wechatClean --status PASS --evidence-file screenshots/04-clean-wechat.png --note "<实际微信分享结果>"
"${EV[@]}" --key attachmentActions --status PASS --evidence-file screenshots/05-open-finder.png --note "<Open 与 Finder 分别打开的正确定位>"
"${EV[@]}" --key noAutoSend --status PASS --evidence-file screenshots/06-no-auto-send.png --evidence-file logs/05-no-auto-send-timeline.md --evidence-file logs/05-native-events.log --note "<零输入、Return探针、显式Add三阶段结果；未发送、未启动 Agent>"
"${EV[@]}" --key noReplay --status PASS --evidence-file screenshots/07-restart-no-replay.png --note "<重启后未重放的实际结果>"
"${EV[@]}" --key archivedSessions --status PASS --evidence-file screenshots/08-archived.png --note "<归档隐藏、取消归档恢复>"
"${EV[@]}" --key repeatShare --status PASS --evidence-file screenshots/09-repeat-share.png --note "<同会话第二次 ZIP 进入 Composer>"
"${EV[@]}" --key sameNameSequence --status PASS --evidence-file screenshots/10-same-name.png --note "<同名序号、长名后缀、真实文件名不变>"
"${EV[@]}" --key dismissActionCard --status PASS --evidence-file screenshots/11-dismiss.png --note "<关闭卡片不影响原生 ZIP、文件和附件动作>"
"${EV[@]}" --key keyboardFocus --status PASS --evidence-file screenshots/12-keyboard.png --note "<键盘关闭、相邻卡焦点、最后回 Composer>"
```

建议项示例：

```bash
"${EV[@]}" --key voiceOver --status PASS --evidence-file screenshots/13-voiceover.png --note "<VoiceOver 实际朗读结果>"
```

随时查看状态，不要把 `NOT_READY` 当成脚本故障：

```bash
"$NODE" "$EVIDENCE_DIR/validation/real-machine-evidence.mjs" status --evidence "$EVIDENCE_DIR"
```

## 6. Reinstall：移除后用同一精确安装包复装

1. 用 `plugin_manager` 的 `remove_bundle` 只移除 `dsh-harness-share`，不要删除整个 profile。
2. 将本次安装的 `/Applications/Harness Share.app` 移到 `$EVIDENCE_DIR/work/removed-app/`，不要永久删除。先核对源和目标确为本次 App 与本次 work 目录。
3. 按第 4 节，用 `$FULL_DIR` 中**同一份** tgz 和 native ZIP 重新安装；回读插件版本、source、enabled 和 `application/nextStep`。
4. 再次运行健康采集：

```bash
"$NODE" "$EVIDENCE_DIR/validation/real-machine-evidence.mjs" snapshot \
  --evidence "$EVIDENCE_DIR" \
  --phase reinstall \
  --smoke
```

5. 新建 `logs/02-reinstall-agent.md`，记录移除、复装、回读和重启，再记录：

```bash
"${EV[@]}" --key reinstall --status PASS --evidence-file logs/02-reinstall-agent.md --note "<同包移除并复装的实际结果>"
```

6. 在真实 Finder 和微信中分别再分享一次，选择明确的既有专用测试会话，确认 ZIP 进入 Composer、Open/Finder 正常。每次分享后都按 5.1.1 停止输入并观察至少 60 秒，不因重装而省略。保存 `14-reinstall-finder.png` 和 `15-reinstall-wechat.png`，再记录：

```bash
"${EV[@]}" --key finderReinstall --status PASS --evidence-file screenshots/14-reinstall-finder.png --note "<复装后的真实 Finder 结果>"
"${EV[@]}" --key wechatReinstall --status PASS --evidence-file screenshots/15-reinstall-wechat.png --note "<复装后的真实微信结果>"
```

## 7. 隐私复核并生成最终材料

1. 打开 `logs/99-privacy-review-template.md`，逐项检查全部文本、截图和录屏。
2. 将完成后的模板保存为 `logs/99-privacy-review.md`。如有敏感信息，先遮盖或移除对应材料，并重新核对；不要只写“已脱敏”。
3. 确认证据目录没有 `config.json`、真实微信材料、真实会话导出、真实分享文件或浏览器资料。`work/` 会由脚本排除，但不要手工把它压缩进证据包。
4. 记录隐私复核：

```bash
"${EV[@]}" --key privacyReview --status PASS --evidence-file logs/99-privacy-review.md --note "<实际完成的文本、截图与排除目录复核>"
```

5. 生成报告、清单、哈希和证据 ZIP：

```bash
"$NODE" "$EVIDENCE_DIR/validation/real-machine-evidence.mjs" finalize --evidence "$EVIDENCE_DIR"
```

`finalize` 会：

- 重新核验每条 PASS 的证据文件；文件被删除、越界、变成非普通文件，或真实 UI 项缺少截图/录屏时，对应项自动降级为 `NOT_RUN`；
- 对 `noAutoSend` 额外强制 `logs/05-no-auto-send-timeline.md`：record 时缺失会拒绝 PASS，finalize 前被删除也会自动降级；
- 汇总所有必需项；任何 FAIL 都使结论为 `FAIL`，缺少必需 PASS 则为 `NOT_READY`；
- 扫描文本中的本机路径、bearer、会话 UUID 和常见凭证字段；发现问题时不能得到 PASS；
- 生成 `REAL-MACHINE-REPORT.md`、`PUBLIC-RELEASE-SUMMARY.md`、`evidence-manifest.json`、`SHA256SUMS`；
- 验证证据 ZIP 完整性，并输出 ZIP 路径和 SHA-256；
- 排除 `work/`，不把安装解包目录、原生测试 ZIP 或真实分享文件带入证据包。

非 PASS 时命令可能返回退出码 2，这是发布门槛结果，不是让你改写状态的理由。

## 8. 返回给发布者的材料

只返回：

1. 终端输出的 `HarnessShare-validation-1.0.12-<时间>.zip`；
2. `REAL-MACHINE-REPORT.md`；
3. `PUBLIC-RELEASE-SUMMARY.md`；
4. 证据 ZIP 的 SHA-256。

发布者收到后还应回读报告、检查证据清单和截图，再决定是否把结果写入发布记录。即使报告为 PASS，也不代表你已经执行了 GitHub 发布。

### 结论含义

| 结论 | 含义 | 能否作为发布通过材料 |
|---|---|---|
| `PASS` | 所有必需项 PASS，且自动文本隐私扫描通过 | 可以交发布者复核，仍需发布者确认 |
| `NOT_READY` | 仍有 PENDING 或 NOT_RUN 必需项 | 否 |
| `FAIL` | 任一检查失败，或最终文本隐私扫描发现问题 | 否 |
| `FIXTURE` | 脚本自测材料 | 否，禁止用于发布 |

## 9. 常见问题

- **找不到 Node**：确认 `DSH_DESKTOP_NODE_EXECUTABLE` 指向 DSH 的 Electron 可执行文件，并保留 `ELECTRON_RUN_AS_NODE=1`；不要用未配置的旧包装器。
- **Host config 不存在或 health 失败**：确认插件已启用、App 已后台启动，并按 DSH 返回的 `nextStep` 重启。不要打印或复制 config/token。
- **PlugInKit 没有 `+`**：完成 macOS 扩展授权后再测；授权被拒绝就记 NOT_RUN/FAIL。
- **微信不可用**：保留 NOT_RUN，不要用截图编辑器制造界面，也不要用 Finder 结果替代。
- **机器以前安装过**：clean install 不能 PASS；继续收集 reinstall 结果，并换真正未安装过的机器补测。
- **截图含敏感信息**：先遮盖或重拍，更新隐私复核，再 finalize；不要在上传后才处理。
- **出现 Agent 回复**：保持现场，记 `noAutoSend=FAIL` 并附 60 秒时间线；不得通过再次发送、主动询问 Agent 或删除会话来“修复”证据。
- **误选新建会话或误点/误按**：如实记 FAIL，注明实际操作；换新的专用测试会话重测，不把旧截图当新证据。
- **报告 NOT_READY/FAIL**：按报告列出的键继续实测或修复；不要把 PENDING 改成 PASS 来消除提示。

## 10. 必需检查键速查

| 键 | 自动/手动 | 通过依据 |
|---|---|---|
| `packageIntegrity` | 自动 | 三个固定 SHA-256 |
| `cleanInstall` | 手动 | 非构建机首次安装记录 |
| `hostHealthClean` / `smokeClean` | 自动 | clean 阶段双端健康和未发送草稿 |
| `finderClean` / `wechatClean` | 手动 | clean 阶段真实截图与观察 |
| `reinstall` | 手动 | 同包移除、复装记录 |
| `hostHealthReinstall` / `smokeReinstall` | 自动 | reinstall 阶段双端健康和未发送草稿 |
| `finderReinstall` / `wechatReinstall` | 手动 | reinstall 阶段真实截图与观察 |
| `attachmentActions` | 手动 | Open / Finder 定位正确 |
| `noAutoSend` / `noReplay` | 手动 | 60 秒无输入观察、时间线、未启动 Agent、重启不重放 |
| `archivedSessions` / `repeatShare` | 手动 | 归档过滤、同会话第二次 ZIP |
| `sameNameSequence` / `dismissActionCard` | 手动 | 同名序号、长名后缀、独立关闭 |
| `keyboardFocus` | 手动 | 键盘关闭和焦点恢复 |
| `privacyReview` | 手动 | 完整隐私复核文件 |
| `voiceOver` | 建议 | VoiceOver 实际观察；NOT_RUN 不算通过 |
