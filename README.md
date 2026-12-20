# 提示词注入 / Prompt injector

把常用指令固定在系统提示词里：可以只设置一份**全局提示词**，也可以为不同的工作区文件夹分别设置**文件夹提示词**。每次对话发起模型请求时，DSH 会重新计算当前生效的内容，因此修改后从下一次模型请求开始生效，已有对话也无需新建。

![左上角的提示词注入入口](docs/ui-entry.webp)

![提示词注入面板：自动编号的多个提示词段落](docs/ui-blocks.webp)

> 注：面板截图拍摄于「备份与迁移」栏加入之前；最新版本会在全局提示词卡片上方先显示 **导出配置 / 导入配置**。

## 安装

要求 DSH `^0.3.0-rc.4`，无额外 npm 依赖。

1. 克隆本仓库，或下载 [release](https://github.com/BobDog224/dsh-prompt/releases) 中的压缩包并解压。
2. 把仓库目录作为本地插件（profile bundle）安装到 DSH：
   - 桌面端：在 DSH 的插件管理中使用本地插件安装入口，选择本仓库目录；
   - CLI（例如 `web` profile）：`dsh plugin --profile web add link:/absolute/path/to/dsh-prompt`。`desktop` profile 由桌面应用管理，CLI 不能直接修改。
3. 刷新或重启 DSH，在会话窗口**左上角**点击 **提示词注入**。

## 在哪里使用

- 点击窗口**左上角**、会话标题左侧的 **提示词注入** 按钮（带提示气泡图标），即可打开面板。
- 不需要进入设置；**插件** 页只用于查看插件说明与启停。

面板包含：

- **全局提示词**：一段输入文本，作用于所有对话；留空并保存即可停用。
- **文件夹提示词**：为单个文件夹保存提示词。可以从当前工作区列表一键选择，也可以点击 **浏览…** 选择文件夹，或直接输入完整路径。
- 每个文件夹规则都可以单独设置 **包含子文件夹**、修改文本、保存更改或删除。
- 提示词按“段落块”编辑：每段可以单独输入、上移、下移、删除，也可以插入新段落；新增段落会自动获得焦点，删除非空段落前会先确认。每段文字前的首行会按当前顺序自动显示 **1.、2.、3. …** 编号；编号不写入存储的文本，而是在组装系统提示词时加在每段前，所以移动、增删段落或修改内容后都会自动重新编号。全局提示词与每个文件夹提示词各自从 1 开始。提示词以空行分隔的普通段落保存，不提供标题级别或快捷键。
- 新增和更新共用一个 **添加或更新文件夹提示词** 表单：已有该文件夹的提示词时会更新原记录，不会重复创建。
- 未保存的全局草稿、文件夹草稿和添加表单会暂存在当前浏览器标签页的 `sessionStorage` 中；关闭面板后再次打开可以恢复，重载或关闭标签页时浏览器也会在有未保存更改时询问确认。保存或还原后对应草稿会清除。

## 文件夹级别如何匹配

文件夹规则只对工作目录落在该文件夹范围内的对话生效，不会影响其他文件夹里的对话。

- 默认开启 **包含子文件夹**：工作目录等于该文件夹或其任意子文件夹的对话都会生效。例如 `D:\Codes\project` 会覆盖 `D:\Codes\project`、`D:\Codes\project\packages\app`，但不会覆盖 `D:\Codes\project-old`。
- 关闭后：仅工作目录正好等于该文件夹的对话生效。
- 匹配按对话的**当前工作目录**进行；对话切换工作目录后，下一次模型请求就会按新的目录重新匹配。
- Windows 下按不区分大小写的方式比较路径。
- 一份全局提示词和所有命中的文件夹提示词会合并进同一个系统提示词小节：先全局，再由范围最广的父文件夹到最具体的子文件夹。所有命中的内容都会保留，顺序不代表覆盖；子文件夹也可以有自己更具体的提示词，二者会同时生效。

## 导入与导出

面板顶部的 **备份与迁移** 区域提供 **导出配置** 和 **导入配置**。

- **导出**：把当前**已保存**的全局提示词与全部文件夹提示词写入 `prompt-injector-YYYYMMDD-HHmmss.json`，由浏览器 / DSH 下载。存在未保存的修改时，需要先保存或还原，避免导出的内容与界面不一致。
- **导入**：选择本插件导出的 `.json` 文件后，面板会先显示文件名、全局提示词是否有内容、文件夹提示词条数，然后让你选择导入方式：
  - **合并到当前配置**（默认）：保留文件中没有的现有文件夹提示词；同路径文件夹以文件为准；文件中的全局提示词非空时替换当前全局提示词，文件中的全局提示词为空时保留当前全局提示词。
  - **覆盖当前全部配置**：清空当前全局提示词和全部文件夹提示词，然后完全使用文件内容（文件里全局为空就会清空全局）。
- 导入会在 Host 端完整校验后再应用；如果写入中途失败，会尝试回滚到导入前的配置。校验失败不会修改当前配置。
- 导入文件可包含当前机器上尚不存在的绝对文件夹路径：规则会保留，但在该目录出现前不会命中任何对话。相对路径、重复的文件夹路径、超过 100 条文件夹规则、单条超过 20,000 字符或版本不支持的文件会被拒绝。
- 单个导入文件最大 16 MB。导出文件包含明文提示词，请妥善保管。

导出文件的格式如下（`exportedAt` 仅供参考，导入时忽略）：

```json
{
  "format": "dsh-prompt-injector",
  "version": 1,
  "exportedAt": "2026-12-20T10:00:00.000Z",
  "global": { "text": "全局提示词" },
  "folders": [
    { "path": "D:\\Codes\\project", "text": "文件夹提示词", "includeSubfolders": true }
  ]
}
```

## 生效方式

- 提示词放在 DSH 的系统提示词中，名称固定为 `prompt-injector:instructions`，位置在部署人设后缀之后。
- 每个生效的提示词组（全局提示词、每个命中的文件夹提示词）内，所有非空段落都会自动加上 `1. `、`2. ` 前缀；每个组各自从 1 开始，编辑器中看到的编号与模型收到的顺序一致。
- 关闭会话或重新加载后依然生效；提示词属于会话的系统提示词，不会作为用户消息出现在聊天记录里。
- 修改文本后，下一次模型步骤会收到一条更新后的系统提示词变更；清空文本并保存会让模型收到撤回说明。已有对话继续使用同一来源名，不会生成多份重复指令。
- 提示词文本按字面量使用，其中的 `{{...}}` 不会被 DSH 当作模板变量解析，也不会因为花括号导致模型请求失败。
- 只注入到拥有会话的模型组装中，不会影响没有会话的提示词组装。

## 数据与限制

- 数据通过 DSH 的 storage-domain 持久化在本机，storage 域名为 `prompt_injector`，文件由当前 profile 的 storage 后端管理（通常为 `storages/prompt_injector.json`）。不会跨设备同步。
- 每段提示词最多 20,000 个 Unicode 码点（一个 emoji 记作 1 个字符），最多 100 条文件夹规则。达到 100 条后，界面会提示上限；保存已有文件夹仍可更新，保存新文件夹会被拒绝并保留输入。过长的文本无法保存。
- 设置接口要求通过 DSH 的身份认证，并校验调用方是 owner；未认证请求会被拒绝。注意：在 DSH 中通过链接、二维码或配对登录的远程浏览器同样拥有 owner 权限，也能读取和修改这些提示词，请只在可信设备上登录。
- 通过表单新增或更新文件夹规则时，该目录必须存在。导入可以保留当前机器上不存在的路径。移动或删除文件夹后，旧规则仍会保留，但不会命中新的路径；请在面板中删除旧规则并为新路径重新添加。
- 提示词只会发送给实际命中规则的会话。它们会进入系统提示词并随会话记录保存下来，因此请不要写入密码、API 密钥或其他敏感信息。全局提示词会发送给所有对话，包括子代理会话。
- 未保存的草稿只保存在当前浏览器标签页的 `sessionStorage` 中，不会发送给模型；关闭标签页后通常会被浏览器清除。

## English

Write standing instructions once and have them added to matching conversations. Click **Prompt injector** at the **top-left** of the window, beside the conversation title, to open the panel and edit a global prompt for every conversation and folder prompts for selected folders. The plugin is listed on the Plugins page for description and enable/disable only; no Settings entry is needed.

Requires DSH `^0.3.0-rc.4` and no extra npm dependencies. Clone this repository or unpack a release archive, then install its directory as a local profile bundle (on Desktop use the app's plugin manager; with the CLI: `dsh plugin --profile web add link:/absolute/path/to/dsh-prompt`). Reload DSH and click **Prompt injector** at the top-left of a conversation.

Folder prompts apply only when the conversation's current working directory lies inside the configured folder. **Include subfolders** is on by default and covers the folder and any descendant directory; turn it off to match only that exact folder. Matching is case-insensitive on Windows. All applicable prompts are combined without overwriting each other: global first, then from the broadest ancestor to the most specific folder.

Prompts are edited as separate blocks: type each paragraph in its own field, add blocks, move them up or down, or remove them. New blocks take focus automatically, and removing a non-empty block asks for confirmation first. Every block shows its number immediately before the first line of its text and renumbers in order (**1., 2., 3., …**). Numbers are not stored in the prompt text; they are added ahead of each paragraph when the system prompt is assembled, so moving, adding, or removing blocks renumbers the rest automatically. Global prompts and each folder prompt start at 1. Prompts are stored as plain paragraphs separated by blank lines; there are no heading levels or heading shortcuts.

Saved changes take effect from the next model request, including in existing conversations. The text is added as the system-prompt section `prompt-injector:instructions` after the deployment persona suffix, with no `{{variable}}` interpolation. Within each active prompt group (the global prompt and each matching folder prompt), non-empty paragraphs are prefixed with `1. `, `2. `, …; numbering restarts at 1 per group and matches the editor order. Empty prompts are not injected. Data is persisted locally through DSH's storage domain (`prompt_injector`), limited to 20,000 Unicode code points per prompt (one emoji counts as one character) and 100 folder rules. At 100 rules the page explains the limit: saving an existing folder still updates it, while saving a new folder is refused and the input is kept. Over-long text cannot be saved. The settings endpoint requires DSH authentication and an owner principal; remote browsers signed in through a link, QR code, or pairing also have owner access in DSH, so only sign in on trusted devices. A folder must exist when its rule is added; a moved folder needs a new rule.

Unsaved global, folder, and add-form drafts are kept in this browser tab's `sessionStorage` (cleared on save or discard) so reopening the panel restores them; the page also warns before an unload while changes are unsaved. Active prompts enter the system prompt and are persisted in the session log, so don't put passwords, API keys, or other sensitive data in them. Global prompts apply to all conversations, including subagent sessions.

### Import and export

The **Backup & transfer** bar at the top of the panel offers **Export** and **Import**. Export writes every *saved* prompt to `prompt-injector-YYYYMMDD-HHmmss.json`; save or discard unsaved edits first. Import previews a previously exported `.json` file and offers **Merge** (default: keep current folders absent from the file, update matching paths from the file, and replace the current global prompt only when the file's global prompt is non-empty) or **Replace** (clear the current global prompt and all folder prompts, then use only the file). Imports are validated on the Host and applied with a rollback attempt if a write fails partway through. Absolute folder paths that do not exist on this machine are kept but do not match yet; relative or duplicate paths, unsupported versions, over-limit text, and more than 100 folder rules are rejected. Import files are limited to 16 MB. Export files contain plaintext prompts, so store them securely.

## License

MIT © 2026 BobDog224. See [LICENSE](LICENSE).
