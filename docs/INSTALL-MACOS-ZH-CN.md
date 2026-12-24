# 在新 Mac 上安装 Harness Share（保姆级指南）

适用版本：**Harness Share 1.0.12**  
适用系统：**macOS 12 或更高版本**，Apple Silicon 与 Intel Mac 均可使用本安装包中的通用二进制。  
本指南不包含 Windows 安装步骤。

## 一、先弄清楚：需要安装两个部分

Harness Share 由两个部分组成，缺一不可：

1. **DSH 插件**：`dsh-harness-share-1.0.12.tgz`  
   负责接收分享内容、读取 Harness 项目与会话，并把内容放入输入框草稿。
2. **macOS 配套 App**：`HarnessShare-native-macOS-1.0.12.zip`  
   内含系统 Share Extension，负责让 **Harness** 出现在 Finder、微信等 App 的 macOS 分享菜单中。

只安装 `.tgz`，不会出现系统分享菜单；只安装 App，也无法把内容送入 Harness。

## 二、安装前准备

请先确认：

- 新 Mac 已安装并可正常打开 **DeepSeek Harness**。
- 已至少启动过一次 DeepSeek Harness，并完成必要的基础设置。
- 你拿到的是完整合集：**`HarnessShare-release-macOS-1.0.12.zip`**，而不只是一个 `.tgz` 文件。
- 安装过程中可能需要输入这台 Mac 的管理员密码。

> 建议把完整合集保存到一个普通文件夹，不要直接在 ZIP 压缩包内运行 App。

## 三、解压并检查安装文件

1. 在 Finder 中找到 `HarnessShare-release-macOS-1.0.12.zip`。
2. 双击 ZIP，得到 `HarnessShare-release-macOS-1.0.12` 文件夹。
3. 打开该文件夹，确认至少能看到：
   - `dsh-harness-share-1.0.12.tgz`
   - `HarnessShare-native-macOS-1.0.12.zip`
   - `SHA256SUMS`
   - `README.md`
   - `docs` 文件夹
   - `scripts` 文件夹

### 可选但推荐：校验文件是否完整

如果你通过聊天工具、网盘或 U 盘复制了安装包，可以做一次完整性校验：

1. 打开 macOS 自带的“终端”。
2. 输入 `cd `（`cd` 后面保留一个空格），先不要按回车。
3. 把解压后的 `HarnessShare-release-macOS-1.0.12` 文件夹拖进终端窗口，再按回车。
4. 执行：

   ```bash
   shasum -a 256 -c SHA256SUMS
   ```

5. 正常结果应包含：

   ```text
   dsh-harness-share-1.0.12.tgz: OK
   HarnessShare-native-macOS-1.0.12.zip: OK
   ```

如果出现 `FAILED` 或“没有此文件”，请重新复制并解压完整合集，不要继续安装损坏或不完整的文件。

## 四、第一步：安装 DSH 插件

1. 打开 **DeepSeek Harness**。
2. 打开 **插件 / Plugins** 页面。
3. 点击 **安装 bundle / Install bundle**。
4. 选择完整合集里的：

   ```text
   dsh-harness-share-1.0.12.tgz
   ```

5. 安装完成后，确认 **Harness Share** 已启用。
6. 如果界面提示需要重载或重启，请按提示操作；若没有提示，也建议安装后重启一次 DeepSeek Harness，让 Host 与 Client 都使用新版本。

这个插件没有第三方运行时依赖，普通安装不需要执行 `npm install` 或 `pnpm install`，也不需要安装 Xcode。

## 五、第二步：安装 macOS 配套 App

1. 回到完整合集文件夹。
2. 双击解压：

   ```text
   HarnessShare-native-macOS-1.0.12.zip
   ```

3. 解压后得到 **Harness Share.app**。
4. 把它拖入 macOS 的 **应用程序 / Applications** 文件夹。
   - 可以在 Finder 菜单选择“前往 → 应用程序”。
   - 如果系统要求管理员授权，请输入这台 Mac 的管理员密码。
5. 在“应用程序”中找到 **Harness Share**，打开一次。首次启动会让 macOS 注册分享扩展。

### 如果 macOS 提示“无法验证开发者”

当前公开安装包使用本地 ad-hoc 签名，**不是 Developer ID 签名，也没有 Apple 公证票据**。这不代表安装包已经通过 Apple 公证。

只有在安装包来源可靠、且上述 SHA-256 校验通过后，才按以下方式针对这一个 App 放行：

1. 在 Finder 中按住 Control 点击 **Harness Share.app**。
2. 选择“打开”。
3. 在再次出现的对话框中确认“打开”。
4. 如果系统仍阻止打开，可前往“系统设置 → 隐私与安全性”，查看是否出现针对 Harness Share 的“仍要打开”选项。

不要为了安装本插件关闭 macOS 的全局安全防护，也不要执行来路不明的“移除隔离属性”命令。正式对外分发时，发布者应使用自己的 Developer ID 签名并完成 Apple 公证。

## 六、启用系统分享扩展

### macOS 13 或更高版本

1. 打开 **系统设置**。
2. 进入 **通用 → 登录项与扩展**。
3. 找到 **共享 / Sharing** 扩展设置。
4. 启用 **Harness Share**；分享菜单中的显示名称是 **Harness**。

### macOS 12

1. 打开 **系统偏好设置**。
2. 进入 **扩展 → 共享**。
3. 启用 **Harness Share**。

> 不同 macOS 小版本的按钮名称可能略有差异。也可以在 App 的“共享”菜单中寻找“更多”或“编辑扩展”，然后启用 Harness。

## 七、测试连接

1. 确保 **DeepSeek Harness 正在运行**。
2. 打开 **Harness Share.app**。
3. 点击 **测试连接**。
4. 看到连接成功提示后，说明配套 App 已能连接本机 DSH 插件。
5. 配套 App 测试完成后可以关闭；日常分享时由系统调用扩展，但 **DeepSeek Harness 本身应保持运行**。

如果连接失败，先回到 Harness 的插件页面确认 Harness Share 已安装并启用，再重启 Harness 后重试。

## 八、第一次实际分享：建议先用 Finder 测试

1. 在 Finder 中随便选一个不重要的小文件，例如一个文本文件。
2. 右键点击文件，选择 **共享…**。
3. 在系统分享菜单中选择 **Harness**。
4. 在弹出的 Harness Share 窗口中：
   - 选择一个 Harness **项目**；
   - 选择 **新会话**，或选择该项目中的一个现有会话；
   - 点击 **添加到 Harness 会话 / Add to Harness conversation**。
5. 系统会打开或切换到 DeepSeek Harness。
6. 检查输入框：
   - 文件应显示为真实附件；
   - 文字或链接应显示为草稿内容；
   - **不会自动发送，也不会自动启动 Agent**。
7. 由你自己补充问题或指令，确认无误后再手动发送。

对于分享的 ZIP 附件，输入框附近还提供文件名“打开”和 **Finder** 定位操作。

## 九、在微信等 App 中使用

在支持 macOS 系统分享菜单的 App 中选择文字、链接、图片或文件，然后选择 **共享 → Harness**。

注意：

- Harness Share 只处理你主动选择并分享的内容。
- 它不会在后台读取微信聊天记录，也不会抓取整个聊天数据库。
- 微信生成的临时导出文件可能很快失效；如果提示临时 ZIP 已消失，请立即重新分享。
- 如果微信暂时不显示 Harness，请彻底退出并重新打开微信，因为 App 可能缓存了旧分享菜单。

## 十、常见问题

### 1. 分享菜单里没有 Harness

依次检查：

1. **Harness Share.app** 是否已放入“应用程序”并至少打开一次。
2. “共享”扩展设置中是否已启用 Harness Share。
3. 是否已彻底退出并重新打开 Finder、微信或其他来源 App。
4. 必要时重新启动 Mac，再检查扩展设置。

### 2. 配套 App 提示无法连接 DSH

1. 打开 DeepSeek Harness。
2. 确认 Harness Share 插件已安装并启用。
3. 重启 DeepSeek Harness。
4. 再打开 Harness Share.app，点击“测试连接”。

### 3. 项目列表为空或无法选择项目

1. 确认 Harness 中已有可用项目/工作区。
2. 确认 DSH 插件与原生 App 均为 **1.0.12**。
3. 重启 Harness 后重新打开分享窗口。
4. 如果旧版提示“项目列表读取失败……未能读取数据，因为数据丢失”，这不表示项目或会话被删除；1.0.12 已修复旧版对项目目录可选字段的解码问题。请同时升级 `.tgz` 和配套 App，不要只升级其中一个。

### 4. 已归档会话仍显示，或同一会话第二次分享没有附件

请确认 DSH 插件与原生 App 均为 **1.0.12**，重启 Harness 并重新加载会话窗口后再试。1.0.12 会隐藏已归档会话，并允许同一会话连续接收多次分享；每次分享只挂接一次附件，不会自动发送。

### 5. 关闭分享快捷卡或区分同名附件

上方“分享附件”区域是打开文件、在 Finder 中定位的快捷操作区。同名卡片会显示“名称（1）”“名称（2）”“名称（3）”；关闭前面的卡片后，后续卡片保留原序号。点击卡片右上角的 **×** 只会隐藏这张快捷卡，不会删除输入框中的原生 ZIP 附件，也不会修改真实文件名。

### 6. 分享后没有自动发消息

这是设计行为，不是故障。插件只准备**未发送草稿**，由你检查并手动发送。

### 7. Intel Mac 是否一定能用

安装包包含 `arm64 + x86_64` 通用二进制，并已检查架构、签名与 App Sandbox。若在发布验证矩阵中 Intel 真机仍标为“未验证”，则不能把“已构建 Intel 二进制”理解为“已在所有 Intel Mac 上实测通过”。

## 十一、可选：运行安装验收脚本

普通用户完成上面的 Finder 实测即可。需要在其他 Mac 上做发布验收时，可在解压后的完整合集目录运行：

```bash
bash scripts/verify-installation.sh
```

如需创建一个不含个人信息的测试草稿，可运行：

```bash
bash scripts/verify-installation.sh --smoke
```

随后在 Harness 中确认附件、打开/Finder 操作和“未自动发送”行为，再删除测试会话。

## 十二、卸载

1. 在 DeepSeek Harness 的插件页面禁用或移除 **Harness Share**。
2. 在 macOS“共享”扩展设置中关闭 Harness Share。
3. 将“应用程序”里的 **Harness Share.app** 移到废纸篓。
4. 是否删除本地分享接收目录由你自行决定；其中可能包含此前主动分享的附件和本机连接配置。

## 隐私说明

Harness Share 不包含遥测、广告分析或远程市场上传。分享内容只在你主动调用系统分享菜单后处理；原生扩展仅通过 `127.0.0.1` 与本机 DSH 插件通信。详细数据流见 `PRIVACY.md`。
