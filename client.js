/**
 * Prompt Injector browser half: one settings section for editing the global
 * prompt and folder-scoped prompts. The Host stores the rules and applies them
 * to each conversation's system prompt.
 */
window.__ModuleLoader__.load({
  id: '@local/prompt-injector',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useRef, useState } = React

    const NS = 'promptInjector'
    const API_PATH = '/prompt-injector/api'
    const DEFAULT_LIMITS = { maxTextLength: 20000, maxFolders: 100 }
    const DRAFT_KEY = 'dsh.prompt-injector.drafts.v1'
    const EXPORT_FORMAT = 'dsh-prompt-injector'
    const EXPORT_VERSION = 1
    const MAX_IMPORT_FILE_BYTES = 16 * 1024 * 1024

    const zh = {
      nav: '提示词注入',
      title: '提示词注入',
      intro: '保存常用指令，让它们自动随匹配的对话发送。全局提示词作用于所有对话；文件夹提示词只作用于工作目录位于该文件夹或其子文件夹的对话。',
      behaviorNote: '保存后从下一次模型请求开始生效，已有对话无需新建。文件夹提示词按对话的当前工作目录匹配。',
      storageNote: '提示词保存在本机 DSH 数据目录；生效后会进入系统提示词并随会话记录保存，请勿写入密钥等敏感信息。已登录的 DSH 远程设备同样可以管理这些提示词。',
      loading: '正在读取提示词…',
      loadError: '无法读取提示词。请确认插件正在运行，然后重试。',
      retry: '重试',
      globalTitle: '全局提示词',
      globalBadge: '所有对话',
      globalDesc: '会作为系统指令加入每个对话。留空并保存即可停用。',
      globalPlaceholder: '例如：使用简洁的简体中文回答，先给结论再解释。',
      globalAria: '全局提示词内容',
      saveGlobal: '保存全局提示词',
      folderTitle: '文件夹提示词',
      folderDesc: '只对工作目录位于这些文件夹下的对话生效。命中的提示词会全部合并，不会互相覆盖：先全局，再按范围最广的父文件夹到最具体的子文件夹排列。',
      noFoldersTitle: '还没有文件夹提示词',
      noFoldersDesc: '在下方选择文件夹并添加提示词。',
      unsaved: '有未保存的更改',
      saveChanges: '保存更改',
      revert: '还原',
      saving: '保存中…',
      deleting: '删除中…',
      delete: '删除',
      deleteAria: '删除 {name} 的提示词',
      includeSubfolders: '包含子文件夹',
      includeSubfoldersHint: '关闭后，仅工作目录正好是该文件夹的对话会匹配。',
      folderTextPlaceholder: '输入仅对该文件夹下的对话生效的提示词…',
      folderTextAria: '{name} 的提示词',
      blockAria: '{name}，第 {index} 段',
      addBlock: '添加一段',
      addBlockAfter: '在下方添加一段',
      addBlockAfterAria: '在第 {index} 段后添加一段',
      removeBlock: '删除这一段',
      removeBlockAria: '删除第 {index} 段',
      removeBlockConfirm: '删除第 {index} 段？\n\n这一段的内容会一起删除，且无法撤销。',
      moveBlockUp: '上移这一段',
      moveBlockUpAria: '上移第 {index} 段',
      moveBlockDown: '下移这一段',
      moveBlockDownAria: '下移第 {index} 段',
      blockHint: '每段自动按顺序编号；可上移、下移或增删段落。',
      nextBlockPlaceholder: '继续输入下一段…',
      confirmTitle: '删除这个文件夹的提示词？',
      confirmDesc: '该文件夹下的对话将不再收到这段提示词。此操作无法撤销。',
      cancel: '取消',
      confirmDelete: '确认删除',
      addTitle: '添加或更新文件夹提示词',
      addDesc: '从工作区选择或输入文件夹路径。已有该文件夹的提示词时会更新原内容，不会新建重复规则。',
      addPathLabel: '文件夹路径',
      addPathPlaceholder: '例如 D:\\Codes\\my-project',
      browse: '浏览…',
      picking: '选择中…',
      workspaceChipsLabel: '工作区',
      addTextLabel: '提示词',
      addTextPlaceholder: '输入对该文件夹下的对话生效的提示词…',
      addHint: '填写文件夹路径和提示词后即可保存。',
      saveFolderPrompt: '保存文件夹提示词',
      limitNote: '已达到 {max} 条上限；仍可保存已有文件夹来更新提示词，新文件夹会被拒绝。',
      emptyNoInject: '内容为空，不会注入。',
      charCount: '{count} / {max}',
      savedGlobal: '全局提示词已保存。',
      savedFolder: '文件夹提示词已保存。',
      deletedFolder: '已删除文件夹提示词。',
      errInvalidFolder: '文件夹不存在或不是文件夹，请重新选择。',
      errInvalidPath: '请输入完整的文件夹路径。',
      errTooLong: '提示词不能超过 {max} 个字符。',
      errTooManyFolders: '最多只能配置 {max} 个文件夹提示词，请先删除不用的规则。',
      errPickerUnavailable: '无法打开文件夹选择器，请直接输入路径。',
      errForbidden: '只有已认证的 DSH 所有者可以管理提示词注入。',
      errGeneric: '操作失败，请稍后重试。',
      closeDialog: '关闭提示词注入',
      transferTitle: '备份与迁移',
      transferDesc: '导出全部已保存的提示词，或从导出文件导入。',
      exportConfig: '导出配置',
      importConfig: '导入配置',
      exported: '已生成导出文件：{name}',
      saveBeforeExport: '请先保存或还原未保存的更改，再导出配置。',
      saveBeforeImport: '请先保存或还原未保存的更改，再导入配置。',
      importTitle: '确认导入「{name}」',
      importSummary: '全局提示词：{global}；文件夹提示词：{count} 条。',
      importGlobalHasText: '有内容（{length} 字符）',
      importGlobalEmpty: '为空',
      importModeLegend: '导入方式',
      importMerge: '合并到当前配置',
      importMergeDesc: '保留文件中没有的现有文件夹提示词；同名文件夹以文件为准，非空的全局提示词会替换当前全局提示词。',
      importReplace: '覆盖当前全部配置',
      importReplaceDesc: '清空当前全局提示词和全部文件夹提示词，然后完全使用文件内容。',
      confirmImport: '确认导入',
      importing: '导入中…',
      cancelImport: '取消导入',
      importReady: '已读取导入文件，请选择导入方式并确认。',
      imported: '已导入配置（{count} 条文件夹提示词）。',
      errInvalidImport: '导入文件不是有效的提示词注入导出文件。',
      errImportVersion: '导入文件的版本不受支持。',
      errDuplicateFolder: '导入文件包含重复的文件夹路径。',
      errImportTooLarge: '导入文件太大，最多支持 16 MB。',
      errImportRead: '无法读取导入文件。',
      errExportFailed: '无法生成导出文件。',
    }

    const en = {
      nav: 'Prompt injector',
      title: 'Prompt injector',
      intro: 'Save standing instructions and automatically add them to matching conversations. Global prompts apply to every conversation; folder prompts apply only to conversations whose working directory is that folder or a subfolder.',
      behaviorNote: 'Changes take effect from the next model request, including in existing conversations. Folder prompts follow the conversation’s current working directory.',
      storageNote: 'Stored locally in DSH data. Active prompts enter the system prompt and are persisted in the session log—don’t put secrets or other sensitive data here. Signed-in remote DSH devices can manage these prompts too.',
      loading: 'Loading prompts…',
      loadError: 'Prompts couldn’t be loaded. Check that the plugin is running and try again.',
      retry: 'Retry',
      globalTitle: 'Global prompt',
      globalBadge: 'All conversations',
      globalDesc: 'Added as a system instruction to every conversation. Leave it empty and save to turn it off.',
      globalPlaceholder: 'For example: Answer in concise Chinese. Start with the conclusion, then explain.',
      globalAria: 'Global prompt text',
      saveGlobal: 'Save global prompt',
      folderTitle: 'Folder prompts',
      folderDesc: 'Apply only to conversations whose working directory is one of these folders. All matching prompts are combined, not overwritten: global first, then from the broadest parent folder to the most specific subfolder.',
      noFoldersTitle: 'No folder prompts yet',
      noFoldersDesc: 'Choose a folder below and add its prompt.',
      unsaved: 'Unsaved changes',
      saveChanges: 'Save changes',
      revert: 'Discard',
      saving: 'Saving…',
      deleting: 'Deleting…',
      delete: 'Delete',
      deleteAria: 'Delete prompt for {name}',
      includeSubfolders: 'Include subfolders',
      includeSubfoldersHint: 'When off, only conversations whose working directory is exactly this folder match.',
      folderTextPlaceholder: 'Write instructions that apply only to conversations under this folder…',
      folderTextAria: 'Prompt for {name}',
      blockAria: '{name}, block {index}',
      addBlock: 'Add block',
      addBlockAfter: 'Add block below',
      addBlockAfterAria: 'Add block after block {index}',
      removeBlock: 'Remove block',
      removeBlockAria: 'Remove block {index}',
      removeBlockConfirm: 'Remove block {index}?\n\nIts text will be deleted and can’t be undone.',
      moveBlockUp: 'Move block up',
      moveBlockUpAria: 'Move block {index} up',
      moveBlockDown: 'Move block down',
      moveBlockDownAria: 'Move block {index} down',
      blockHint: 'Blocks are numbered automatically in order; move, add, or remove them as needed.',
      nextBlockPlaceholder: 'Write the next block…',
      confirmTitle: 'Delete this folder prompt?',
      confirmDesc: 'Conversations under this folder will stop receiving this prompt. This can’t be undone.',
      cancel: 'Cancel',
      confirmDelete: 'Delete prompt',
      addTitle: 'Add or update a folder prompt',
      addDesc: 'Pick a workspace or enter a folder path. If the folder already has a prompt, saving updates it instead of creating a duplicate.',
      addPathLabel: 'Folder path',
      addPathPlaceholder: 'e.g. D:\\Codes\\my-project',
      browse: 'Browse…',
      picking: 'Choosing…',
      workspaceChipsLabel: 'Workspaces',
      addTextLabel: 'Prompt',
      addTextPlaceholder: 'Write instructions for conversations under this folder…',
      addHint: 'Enter a folder path and a prompt to save it.',
      saveFolderPrompt: 'Save folder prompt',
      limitNote: 'The limit of {max} folder prompts is reached; saving an existing folder still updates it, while new folders will be refused.',
      emptyNoInject: 'Empty prompts aren’t injected.',
      charCount: '{count} / {max}',
      savedGlobal: 'Global prompt saved.',
      savedFolder: 'Folder prompt saved.',
      deletedFolder: 'Folder prompt deleted.',
      errInvalidFolder: 'That folder doesn’t exist or isn’t a folder. Pick it again.',
      errInvalidPath: 'Enter a full folder path.',
      errTooLong: 'A prompt can be at most {max} characters.',
      errTooManyFolders: 'You can configure at most {max} folder prompts. Delete one first.',
      errPickerUnavailable: 'The folder picker isn’t available. Enter the path directly instead.',
      errForbidden: 'Only an authenticated DSH owner can manage prompt injections.',
      errGeneric: 'Something went wrong. Please try again.',
      closeDialog: 'Close Prompt injector',
      transferTitle: 'Backup & transfer',
      transferDesc: 'Export every saved prompt, or import a previous export file.',
      exportConfig: 'Export',
      importConfig: 'Import',
      exported: 'Export file generated: {name}',
      saveBeforeExport: 'Save or discard unsaved changes before exporting.',
      saveBeforeImport: 'Save or discard unsaved changes before importing.',
      importTitle: 'Import “{name}”?',
      importSummary: 'Global prompt: {global}; folder prompts: {count}.',
      importGlobalHasText: 'has text ({length} chars)',
      importGlobalEmpty: 'empty',
      importModeLegend: 'Import mode',
      importMerge: 'Merge into current configuration',
      importMergeDesc: 'Keep existing folder prompts not present in the file; file entries win for the same folder, and a non-empty global prompt replaces the current one.',
      importReplace: 'Replace all current configuration',
      importReplaceDesc: 'Clear the current global prompt and every folder prompt, then use only the file contents.',
      confirmImport: 'Import',
      importing: 'Importing…',
      cancelImport: 'Cancel import',
      importReady: 'Import file read. Choose how to import it.',
      imported: 'Configuration imported ({count} folder prompts).',
      errInvalidImport: 'This is not a valid Prompt injector export file.',
      errImportVersion: 'This export file version is not supported.',
      errDuplicateFolder: 'The import file contains duplicate folder paths.',
      errImportTooLarge: 'The import file is too large (maximum 16 MB).',
      errImportRead: 'The import file could not be read.',
      errExportFailed: 'The export file could not be generated.',
    }

    const CSS = [
      // Top-left header entry and its modal dialog
      '.dshpi-entry-root{display:flex;align-items:center;min-width:0;margin-right:8px;-webkit-app-region:no-drag;}',
      '.dshpi-entry-button{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer;transition:border-color .12s ease,background-color .12s ease,color .12s ease;}',
      '.dshpi-entry-button:hover{border-color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);}',
      '.dshpi-entry-button:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.dshpi-entry-button svg{flex:none;}',
      '.dshpi-dialog{width:min(900px,calc(100vw - 32px));max-height:min(92vh,940px);padding:0;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);box-sizing:border-box;overflow:hidden;-webkit-app-region:no-drag;}',
      '.dshpi-dialog[open]{display:flex;flex-direction:column;}',
      '.dshpi-dialog::backdrop{background:color-mix(in srgb,var(--dsw-alias-bg-base) 72%,transparent);backdrop-filter:blur(2px);}',
      '.dshpi-dialog-close{position:absolute;top:14px;right:14px;z-index:2;background:var(--dsw-alias-bg-layer-1);}',
      '.dshpi-dialog-body{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;overflow-y:auto;padding:20px 24px 22px;}',
      '.dshpi-dialog .dshpi-page{flex:none;padding:0;gap:18px;}',
      '.dshpi-dialog .dshpi-header{padding-right:38px;}',
      '@media (max-width:760px){.dshpi-entry-root{margin-right:4px;}.dshpi-entry-button{padding:0 8px;}.dshpi-entry-label{display:none;}.dshpi-dialog{width:calc(100vw - 16px);max-height:calc(100vh - 16px);border-radius:12px;}.dshpi-dialog-body{padding:16px 14px 18px;}}',
      // Page frame
      '.dshpi-page{display:flex;flex-direction:column;gap:20px;box-sizing:border-box;width:100%;min-width:0;padding:8px 0 24px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;}',
      '.dshpi-page *,.dshpi-page *::before,.dshpi-page *::after{box-sizing:border-box;}',
      '.dshpi-header{display:flex;flex-direction:column;gap:6px;min-width:0;}',
      '.dshpi-title{margin:0;font-size:18px;line-height:28px;font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.dshpi-lead{margin:0;font-size:13px;line-height:1.65;color:var(--dsw-alias-label-secondary);}',
      '.dshpi-note{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
      // Backup bar and import preview
      '.dshpi-transfer-bar{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 12px;padding:9px 11px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);}',
      '.dshpi-transfer-copy{display:flex;flex-direction:column;gap:1px;min-width:0;}',
      '.dshpi-transfer-title{margin:0;font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary);}',
      '.dshpi-transfer-actions{display:flex;align-items:center;flex-wrap:wrap;gap:6px;flex:none;margin-left:auto;}',
      '.dshpi-file-input{display:none;}',
      '.dshpi-import-preview{display:flex;flex-direction:column;gap:9px;min-width:0;padding:11px 12px;border:1px solid var(--dsw-alias-brand-primary);border-radius:10px;background:var(--dsw-alias-bg-base);}',
      '.dshpi-import-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;min-width:0;}',
      '.dshpi-import-title{margin:0;font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;}',
      '.dshpi-import-summary{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;}',
      '.dshpi-import-modes{margin:0;padding:0;border:0;display:flex;flex-direction:column;gap:6px;min-width:0;}',
      '.dshpi-import-legend{margin:0 0 1px;padding:0;font-size:11.5px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary);}',
      '.dshpi-import-option{display:flex;align-items:flex-start;gap:7px;min-width:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-primary);cursor:pointer;}',
      '.dshpi-import-option input{flex:none;width:14px;height:14px;margin:3px 0 0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer;}',
      '.dshpi-import-option-text{display:flex;flex-direction:column;gap:1px;min-width:0;}',
      '.dshpi-import-option-desc{font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary);}',
      '.dshpi-import-actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px;}',
      // Persistent live region
      '.dshpi-notice-anchor{position:sticky;top:0;z-index:5;padding:2px 0;background:var(--dsw-alias-bg-base);}',
      '.dshpi-notice-anchor.is-empty{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;}',
      '.dshpi-notice{display:flex;align-items:flex-start;gap:8px;padding:9px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:1.55;color:var(--dsw-alias-label-primary);}',
      '.dshpi-notice[data-kind="success"]{border-color:var(--dsw-alias-state-success-primary);}',
      '.dshpi-notice[data-kind="error"]{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary);}',
      '.dshpi-notice-mark{flex:none;width:6px;height:6px;margin-top:5px;border-radius:50%;background:currentColor;}',
      '.dshpi-notice[data-kind="success"] .dshpi-notice-mark{background:var(--dsw-alias-state-success-primary);}',
      '.dshpi-notice[data-kind="error"] .dshpi-notice-mark{background:var(--dsw-alias-state-error-primary);}',
      // Cards and sections
      '.dshpi-card{display:flex;flex-direction:column;gap:12px;min-width:0;padding:16px;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);}',
      '.dshpi-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;min-width:0;}',
      '.dshpi-heading-stack{display:flex;flex-direction:column;gap:2px;min-width:0;}',
      '.dshpi-heading-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0;}',
      '.dshpi-card-title{margin:0;font-size:14px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.dshpi-card-desc{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
      '.dshpi-badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:1;white-space:nowrap;}',
      '.dshpi-section{display:flex;flex-direction:column;gap:12px;min-width:0;}',
      '.dshpi-section-head{display:flex;flex-direction:column;gap:3px;min-width:0;}',
      '.dshpi-section-heading{display:flex;align-items:center;flex-wrap:wrap;gap:8px;}',
      '.dshpi-section-title{margin:0;font-size:15px;line-height:24px;font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.dshpi-count-pill{display:inline-flex;align-items:center;justify-content:center;min-width:22px;height:20px;padding:0 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;font-variant-numeric:tabular-nums;line-height:1;}',
      '.dshpi-empty{display:flex;flex-direction:column;gap:2px;padding:14px 16px;border:1px dashed var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-2);}',
      '.dshpi-empty-title{margin:0;font-size:12.5px;line-height:20px;font-weight:500;}',
      '.dshpi-empty-desc{margin:0;font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
      // Folder card identity
      '.dshpi-folder-head{display:flex;align-items:flex-start;gap:8px;min-width:0;}',
      '.dshpi-folder-glyph{display:inline-flex;align-items:center;justify-content:center;flex:none;width:26px;height:26px;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);}',
      '.dshpi-folder-info{display:flex;flex-direction:column;gap:1px;flex:1;min-width:0;}',
      '.dshpi-folder-name{margin:0;font-size:13px;line-height:22px;font-weight:500;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;}',
      '.dshpi-folder-path{margin:0;font-size:11.5px;line-height:1.5;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere;}',
      '.dshpi-folder-actions{display:flex;align-items:center;gap:4px;flex:none;}',
      // Block editor and inputs
      '.dshpi-blocks{display:flex;flex-direction:column;gap:8px;min-width:0;}',
      '.dshpi-block{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:start;column-gap:8px;row-gap:2px;min-width:0;padding:7px 9px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-alias-bg-base);transition:border-color .12s ease,box-shadow .12s ease;}',
      '.dshpi-block:focus-within{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 1px var(--dsw-alias-brand-primary);}',
      '.dshpi-block-number{grid-column:1;grid-row:1;display:inline-flex;align-items:center;justify-content:center;flex:none;min-width:28px;height:22px;padding:0 7px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;line-height:1;white-space:nowrap;}',
      '.dshpi-block-actions{grid-column:3;grid-row:1;display:inline-flex;align-items:center;gap:2px;flex:none;}',
      '@media (max-width:640px){.dshpi-block{grid-template-columns:auto minmax(0,1fr);}.dshpi-block-actions{grid-column:2;grid-row:2;justify-content:flex-end;}}',
      '.dshpi-block-actions .dshpi-icon-button{width:26px;height:26px;}',
      '.dshpi-block-actions .dshpi-icon-button[data-danger="true"]:hover:not(:disabled){color:var(--dsw-alias-state-error-primary);}',
      '.dshpi-block-input{grid-column:2;grid-row:1;display:block;width:100%;min-width:0;min-height:22px;max-height:200px;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.6;resize:none;overflow-y:auto;field-sizing:content;}',
      '.dshpi-block-input::placeholder{color:var(--dsw-alias-label-secondary);}',
      '.dshpi-block-input:focus-visible{outline:none;}',
      '.dshpi-block-input:disabled{opacity:.65;cursor:default;}',
      '.dshpi-block-input[aria-invalid="true"]{border-radius:0;box-shadow:inset 0 -1px 0 var(--dsw-alias-state-error-primary);}',
      '.dshpi-block-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;min-width:0;}',
      '.dshpi-add-block-button{gap:5px;}',
      '.dshpi-add-block-button svg{flex:none;}',
      '.dshpi-input{flex:1 1 220px;min-width:0;height:32px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:30px;transition:border-color .12s ease;}',
      '.dshpi-input::placeholder{color:var(--dsw-alias-label-secondary);}',
      '.dshpi-input:hover:not(:disabled){border-color:var(--dsw-alias-label-secondary);}',
      '.dshpi-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px;}',
      '.dshpi-input:disabled{opacity:.6;cursor:default;}',
      '.dshpi-input[aria-invalid="true"]{border-color:var(--dsw-alias-state-error-primary);}',
      '.dshpi-field-label{display:block;margin:2px 0 -5px;font-size:12px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.dshpi-foot-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;min-width:0;}',
      '.dshpi-actions{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:8px;margin-left:auto;}',
      '.dshpi-left-meta{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0;}',
      '.dshpi-button{display:inline-flex;align-items:center;justify-content:center;min-height:28px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;font-weight:500;line-height:1;white-space:nowrap;cursor:pointer;transition:border-color .12s ease,background-color .12s ease,opacity .12s ease;}',
      '.dshpi-button:hover:not(:disabled){border-color:var(--dsw-alias-label-secondary);}',
      '.dshpi-button:focus-visible,.dshpi-icon-button:focus-visible,.dshpi-chip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.dshpi-button:disabled{opacity:.45;cursor:default;}',
      '.dshpi-button-primary{border-color:var(--dsw-alias-brand-primary);background:var(--dsw-alias-brand-primary);color:var(--dsw-alias-bg-base);}',
      '.dshpi-button-primary:hover:not(:disabled){border-color:var(--dsw-alias-brand-primary);opacity:.88;}',
      '.dshpi-button-danger{border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-label-primary);}',
      '.dshpi-button-danger:hover:not(:disabled){border-color:var(--dsw-alias-state-error-primary);}',
      '.dshpi-icon-button{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background-color .12s ease,color .12s ease;}',
      '.dshpi-icon-button:hover:not(:disabled){border-color:var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}',
      '.dshpi-icon-button[data-danger="true"]:hover:not(:disabled){color:var(--dsw-alias-state-error-primary);}',
      '.dshpi-icon-button:disabled{opacity:.45;cursor:default;}',
      '.dshpi-count{font-size:11px;line-height:20px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);white-space:nowrap;}',
      '.dshpi-count[data-error="true"]{color:var(--dsw-alias-label-primary);font-weight:600;}',
      '.dshpi-unsaved{display:inline-flex;align-items:center;gap:4px;font-size:11px;line-height:20px;color:var(--dsw-alias-label-secondary);white-space:nowrap;}',
      '.dshpi-unsaved::before{content:"";flex:none;width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-warn-primary);}',
      '.dshpi-hint{margin:0;font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
      '.dshpi-field-error{display:flex;align-items:flex-start;gap:6px;margin:0;font-size:11.5px;line-height:1.55;font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.dshpi-field-error::before{content:"";flex:none;width:6px;height:6px;margin-top:6px;border-radius:50%;background:var(--dsw-alias-state-error-primary);}',
      // Options, folder path picker and workspace chips
      '.dshpi-options{display:flex;align-items:flex-start;flex-direction:column;gap:2px;min-width:0;}',
      '.dshpi-toggle{display:inline-flex;align-items:center;gap:6px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-primary);cursor:pointer;user-select:none;}',
      '.dshpi-toggle input{width:14px;height:14px;margin:0;accent-color:var(--dsw-alias-brand-primary);cursor:pointer;}',
      '.dshpi-toggle input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.dshpi-toggle[data-disabled="true"]{opacity:.6;cursor:default;}',
      '.dshpi-toggle[data-disabled="true"] input{cursor:default;}',
      '.dshpi-path-row{display:flex;align-items:stretch;flex-wrap:wrap;gap:8px;min-width:0;}',
      '.dshpi-path-row .dshpi-button{flex:none;min-height:32px;}',
      '.dshpi-chip-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;}',
      '.dshpi-chip-label{font-size:11px;line-height:22px;color:var(--dsw-alias-label-secondary);margin-right:2px;white-space:nowrap;}',
      '.dshpi-chip{display:inline-flex;align-items:center;max-width:100%;min-height:24px;padding:2px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font:inherit;font-size:11px;line-height:18px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;transition:border-color .12s ease,color .12s ease;}',
      '.dshpi-chip:hover{border-color:var(--dsw-alias-label-secondary);color:var(--dsw-alias-label-primary);}',
      '.dshpi-chip[aria-pressed="true"]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);}',
      // Delete confirmation
      '.dshpi-confirm{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;width:100%;padding:10px 12px;border:1px solid var(--dsw-alias-state-error-primary);border-radius:10px;background:var(--dsw-alias-bg-layer-2);}',
      '.dshpi-confirm-copy{display:flex;flex-direction:column;gap:2px;flex:1 1 220px;min-width:0;}',
      '.dshpi-confirm-title{margin:0;font-size:12.5px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-primary);}',
      '.dshpi-confirm-desc{margin:0;font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
      // Loading / load error
      '.dshpi-state{display:flex;align-items:center;flex-wrap:wrap;gap:10px;padding:16px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:1.55;color:var(--dsw-alias-label-secondary);}',
      '.dshpi-state[data-error="true"]{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-error-primary);}',
      '.dshpi-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0;}',
      '@media (max-width:560px){.dshpi-card{padding:12px;border-radius:12px;}.dshpi-page{padding-bottom:16px;}.dshpi-folder-head{gap:6px;}.dshpi-actions{margin-left:0;}.dshpi-foot-row{align-items:flex-start;}.dshpi-notice{padding:8px 10px;}}',
    ].join('\n')

    /* ---------- API ---------- */

    function makeApiError(code, message) {
      const error = new Error(message || code || 'Request failed')
      error.code = code
      return error
    }

    async function request(method, payload) {
      const options = {
        method: method,
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      }
      if (payload !== undefined) {
        options.headers['content-type'] = 'application/json'
        options.body = JSON.stringify(payload)
      }
      let response
      try {
        response = await fetch(API_PATH, options)
      } catch (error) {
        throw makeApiError('network', error instanceof Error ? error.message : 'Network request failed')
      }
      let data = null
      try {
        data = await response.json()
      } catch (error) {
        data = null
      }
      if (!response.ok || data === null || data.ok !== true) {
        throw makeApiError(data && data.error && data.error.code ? data.error.code : 'http-' + response.status,
          data && data.error && data.error.message ? data.error.message : 'Request failed')
      }
      return data
    }

    const defaultApi = {
      load: () => request('GET'),
      saveGlobal: (text) => request('POST', { action: 'saveGlobal', text: text }),
      saveFolder: (path, text, includeSubfolders) => request('POST', {
        action: 'saveFolder', path: path, text: text, includeSubfolders: includeSubfolders,
      }),
      deleteFolder: (key) => request('POST', { action: 'deleteFolder', key: key }),
      importState: (document, mode) => request('POST', { action: 'importState', document: document, mode: mode }),
    }

    /* ---------- pure UI helpers ---------- */

    function folderName(pathText) {
      const trimmed = String(pathText).replace(/[\\/]+$/, '')
      const parts = trimmed.split(/[\\/]/)
      return parts.length > 0 && parts[parts.length - 1] ? parts[parts.length - 1] : String(pathText)
    }

    function charLength(value) {
      return Array.from(String(value)).length
    }

    function sameFolderPath(a, b) {
      const normalize = (value) => String(value).trim().replace(/[\\/]+$/, '').replace(/\\/g, '/')
      const left = normalize(a)
      const right = normalize(b)
      const windowsPath = /^[A-Za-z]:\//.test(left) || left.startsWith('//')
      return windowsPath ? left.toLowerCase() === right.toLowerCase() : left === right
    }

    function draftOf(record) {
      return { text: record.text, includeSubfolders: record.includeSubfolders }
    }

    /**
     * Split prompt text into independently editable blocks. Blank lines separate
     * paragraphs. Numbering is derived from block order and is never stored in
     * the prompt text, so adding, moving, or removing a block renumbers the rest.
     */
    function parsePromptBlocks(value) {
      const text = String(value === undefined || value === null ? '' : value).replace(/\r\n?/g, '\n')
      if (text === '') return [{ text: '' }]
      return text.split('\n\n').map((chunk) => ({ text: chunk }))
    }

    /**
     * Turn blocks back into plain prompt paragraphs separated by blank lines.
     * The Host stores this string unchanged; composeInjection adds the numbers
     * at assembly time so the editor and the model always see the same order.
     */
    function serializePromptBlocks(blocks) {
      return blocks.map((block) => String(block.text === undefined || block.text === null ? '' : block.text).replace(/\r\n?/g, '\n')).join('\n\n')
    }

    function blockRows(text) {
      const value = String(text === undefined || text === null ? '' : text)
      const lines = value.split('\n').length
      const wrapped = Math.ceil(value.length / 72)
      return Math.min(10, Math.max(1, lines, wrapped))
    }

    function buildExportDocument(state, now) {
      const date = now instanceof Date ? now : new Date()
      return {
        format: EXPORT_FORMAT,
        version: EXPORT_VERSION,
        exportedAt: date.toISOString(),
        global: { text: String(state.global.text) },
        folders: state.folders.map((record) => ({
          path: record.path,
          text: record.text,
          includeSubfolders: record.includeSubfolders !== false,
        })),
      }
    }

    function exportFilename(now) {
      const date = now instanceof Date ? now : new Date()
      const pad = (value) => String(value).padStart(2, '0')
      return 'prompt-injector-' + date.getFullYear() + pad(date.getMonth() + 1) + pad(date.getDate())
        + '-' + pad(date.getHours()) + pad(date.getMinutes()) + pad(date.getSeconds()) + '.json'
    }

    function summarizeImportDocument(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw makeApiError('invalid-import', 'Not a Prompt Injector export file')
      }
      if (value.format !== EXPORT_FORMAT) throw makeApiError('invalid-import', 'Not a Prompt Injector export file')
      if (value.version !== EXPORT_VERSION) throw makeApiError('unsupported-import-version', 'Unsupported export version')
      if (value.global === null || typeof value.global !== 'object' || Array.isArray(value.global)
        || typeof value.global.text !== 'string' || !Array.isArray(value.folders)) {
        throw makeApiError('invalid-import', 'Not a Prompt Injector export file')
      }
      const folders = value.folders.map((item) => {
        if (item === null || typeof item !== 'object' || Array.isArray(item)
          || typeof item.path !== 'string' || typeof item.text !== 'string'
          || (item.includeSubfolders !== undefined && typeof item.includeSubfolders !== 'boolean')) {
          throw makeApiError('invalid-import', 'Invalid folder entry in export file')
        }
        return {
          path: item.path,
          textLength: charLength(item.text),
          includeSubfolders: item.includeSubfolders !== false,
        }
      })
      return { globalLength: charLength(value.global.text), folders: folders }
    }

    async function readImportFileText(file) {
      if (typeof file.text === 'function') return await file.text()
      return await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = () => reject(makeApiError('import-read', 'Could not read the import file'))
        reader.readAsText(file)
      })
    }

    function downloadJsonFile(filename, text) {
      if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function'
        || typeof document === 'undefined' || document.body === null || typeof document.createElement !== 'function') {
        throw makeApiError('export-failed', 'File downloads are unavailable')
      }
      const blob = new Blob([text], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.rel = 'noopener'
      link.style.display = 'none'
      document.body.appendChild(link)
      try {
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    }

    function readStoredDrafts() {
      try {
        const raw = window.sessionStorage ? window.sessionStorage.getItem(DRAFT_KEY) : null
        if (!raw) return null
        const value = JSON.parse(raw)
        return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : null
      } catch (error) {
        return null
      }
    }

    function writeStoredDrafts(value) {
      try {
        if (!window.sessionStorage) return
        if (value === null) window.sessionStorage.removeItem(DRAFT_KEY)
        else window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(value))
      } catch (error) {
        /* Draft recovery is best-effort; unavailable or full storage must not break editing. */
      }
    }

    function errorText(error, t, limits) {
      switch (error && error.code) {
        case 'invalid-folder': return t('errInvalidFolder')
        case 'invalid-path': return t('errInvalidPath')
        case 'text-too-long': return t('errTooLong', { max: limits.maxTextLength })
        case 'too-many-folders': return t('errTooManyFolders', { max: limits.maxFolders })
        case 'picker-unavailable': return t('errPickerUnavailable')
        case 'invalid-import': return t('errInvalidImport')
        case 'unsupported-import-version': return t('errImportVersion')
        case 'duplicate-folder': return t('errDuplicateFolder')
        case 'import-too-large': return t('errImportTooLarge')
        case 'import-read': return t('errImportRead')
        case 'export-failed': return t('errExportFailed')
        case 'forbidden': return t('errForbidden')
        default: return t('errGeneric')
      }
    }

    /* ---------- icons ---------- */

    function PromptGlyph(props) {
      const size = props && Number.isFinite(props.size) ? props.size : 18
      return h('svg', {
        viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      },
        h('path', { d: 'M5 4.8h14a2.2 2.2 0 0 1 2.2 2.2v7.4A2.2 2.2 0 0 1 19 16.6h-6.8L7.2 20v-3.4H5A2.2 2.2 0 0 1 2.8 14.4V7A2.2 2.2 0 0 1 5 4.8Z' }),
        h('path', { d: 'm7.2 8.6 2.6 2.4-2.6 2.4' }),
        h('path', { d: 'M11.7 13.4h4.2' }))
    }

    function FolderGlyph() {
      return h('svg', {
        viewBox: '0 0 20 20', width: 16, height: 16, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.45, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      },
        h('path', { d: 'M2.6 5.7c0-.8.6-1.4 1.4-1.4h3.1l1.5 1.7h6c.8 0 1.4.6 1.4 1.4v6.9c0 .8-.6 1.4-1.4 1.4H4c-.8 0-1.4-.6-1.4-1.4V5.7Z' }),
        h('path', { d: 'M2.8 8.2h14.4' }))
    }

    function TrashGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      },
        h('path', { d: 'M3.2 4.8h9.6M6.1 4.8V3.5c0-.4.3-.7.7-.7h2.4c.4 0 .7.3.7.7v1.3M4.8 4.8l.6 7.2c0 .5.4.9.9.9h3.4c.5 0 .9-.4.9-.9l.6-7.2' }),
        h('path', { d: 'M6.6 7.1v3.7M9.4 7.1v3.7' }))
    }

    function ArrowUpGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: 'M8 12.8V3.4M4.5 6.8 8 3.3l3.5 3.5' }))
    }

    function ArrowDownGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.3, strokeLinecap: 'round', strokeLinejoin: 'round',
        'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: 'M8 3.2v9.4M4.5 9.2 8 12.7l3.5-3.5' }))
    }

    function PlusGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 13, height: 13, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round',
        'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: 'M8 3.2v9.6M3.2 8h9.6' }))
    }

    function CloseGlyph() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.4, strokeLinecap: 'round',
        'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: 'm3.4 3.4 9.2 9.2M12.6 3.4 3.4 12.6' }))
    }

    /* ---------- small controls ---------- */

    function Toggle(props) {
      const id = props.id
      return h('label', {
        className: 'dshpi-toggle',
        htmlFor: id,
        title: props.title,
        'data-disabled': props.disabled ? 'true' : undefined,
      },
        h('input', {
          id: id,
          type: 'checkbox',
          checked: props.checked,
          disabled: Boolean(props.disabled),
          onChange: (event) => { props.onChange(event.target.checked) },
        }),
        h('span', null, props.label))
    }

    function CharCount(props) {
      const tooLong = props.length > props.max
      return h('span', { id: props.id, className: 'dshpi-count', 'data-error': tooLong ? 'true' : undefined },
        props.empty ? props.t('emptyNoInject') + ' ' : '',
        props.t('charCount', { count: props.length, max: props.max }))
    }

    function NoticeSlot(props) {
      return h('div', { className: 'dshpi-notice-slot', 'aria-live': 'polite', 'aria-atomic': 'true' },
        props.notice === null
          ? null
          : h('div', { className: 'dshpi-notice', 'data-kind': props.notice.kind, role: 'status' },
            h('span', { className: 'dshpi-notice-mark', 'aria-hidden': 'true' }),
            h('span', null, props.notice.text)))
    }

    /** Editable blocks: each paragraph or heading is its own input. */
    function PromptBlocksEditor(props) {
      const t = props.t
      const blocks = parsePromptBlocks(props.value)
      const disabled = Boolean(props.disabled)
      const prefix = props.idPrefix

      const commit = (next) => { props.onChange(serializePromptBlocks(next)) }
      const focusBlock = (index) => {
        const moveFocus = () => {
          if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return
          const input = document.getElementById(prefix + '-block-' + index)
          if (input !== null && typeof input.focus === 'function') input.focus()
        }
        if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(moveFocus)
        else if (typeof window.setTimeout === 'function') window.setTimeout(moveFocus, 0)
      }
      const updateText = (index, value) => {
        const next = blocks.slice()
        next[index] = { ...next[index], text: value }
        commit(next)
      }
      const addAfter = (index) => {
        const next = blocks.slice()
        next.splice(index + 1, 0, { text: '' })
        commit(next)
        focusBlock(index + 1)
      }
      const addAtEnd = () => {
        commit([...blocks, { text: '' }])
        focusBlock(blocks.length)
      }
      const remove = (index) => {
        if (blocks.length <= 1) return
        if (blocks[index].text.trim() !== '' && typeof window.confirm === 'function'
          && !window.confirm(t('removeBlockConfirm', { index: index + 1 }))) return
        const next = blocks.slice()
        next.splice(index, 1)
        commit(next)
        focusBlock(Math.min(index, next.length - 1))
      }
      const move = (index, delta) => {
        const target = index + delta
        if (target < 0 || target >= blocks.length) return
        const next = blocks.slice()
        const [item] = next.splice(index, 1)
        next.splice(target, 0, item)
        commit(next)
        focusBlock(target)
      }
      const rows = blocks.map((block, index) => {
        const inputId = prefix + '-block-' + index
        const ariaLabel = t('blockAria', { name: props.ariaLabel, index: index + 1 })
        const placeholder = index === 0 ? props.placeholder : t('nextBlockPlaceholder')
        return h('div', { key: index, className: 'dshpi-block', role: 'group', 'aria-label': ariaLabel },
          h('span', { className: 'dshpi-block-number', 'data-editor': prefix, 'aria-hidden': 'true' }, (index + 1) + '.'),
          h('textarea', {
            id: inputId,
            className: 'dshpi-block-input',
            value: block.text,
            placeholder: placeholder,
            'aria-label': ariaLabel,
            'aria-invalid': props.invalid ? 'true' : undefined,
            'aria-describedby': props.describedBy,
            rows: blockRows(block.text),
            spellCheck: false,
            disabled: disabled,
            onChange: (event) => { updateText(index, event.target.value) },
          }),
          h('div', { className: 'dshpi-block-actions' },
            h('button', {
              type: 'button', className: 'dshpi-icon-button',
              title: t('moveBlockUp'), 'aria-label': t('moveBlockUpAria', { index: index + 1 }),
              disabled: disabled || index === 0,
              onClick: () => { move(index, -1) },
            }, h(ArrowUpGlyph)),
            h('button', {
              type: 'button', className: 'dshpi-icon-button',
              title: t('moveBlockDown'), 'aria-label': t('moveBlockDownAria', { index: index + 1 }),
              disabled: disabled || index === blocks.length - 1,
              onClick: () => { move(index, 1) },
            }, h(ArrowDownGlyph)),
            h('button', {
              type: 'button', className: 'dshpi-icon-button',
              title: t('addBlockAfter'), 'aria-label': t('addBlockAfterAria', { index: index + 1 }),
              disabled: disabled,
              onClick: () => { addAfter(index) },
            }, h(PlusGlyph)),
            h('button', {
              type: 'button', className: 'dshpi-icon-button',
              'data-danger': 'true',
              title: t('removeBlock'), 'aria-label': t('removeBlockAria', { index: index + 1 }),
              disabled: disabled || blocks.length <= 1,
              onClick: () => { remove(index) },
            }, h(TrashGlyph))))
      })

      return h('div', { className: 'dshpi-blocks', role: 'group', 'aria-label': props.ariaLabel },
        rows,
        h('div', { className: 'dshpi-block-footer' },
          h('button', {
            type: 'button',
            className: 'dshpi-button dshpi-add-block-button',
            disabled: disabled,
            onClick: addAtEnd,
          }, h(PlusGlyph), h('span', null, t('addBlock'))),
          h('span', { className: 'dshpi-hint' }, t('blockHint'))))
    }

    /* ---------- cards ---------- */

    function GlobalCard(props) {
      const t = props.t
      const dirty = props.draft !== props.saved
      const length = charLength(props.draft)
      const tooLong = length > props.max
      const locked = props.busy !== null
      const saving = props.busy === 'global'
      return h('section', { className: 'dshpi-card' },
        h('div', { className: 'dshpi-card-head' },
          h('div', { className: 'dshpi-heading-stack' },
            h('div', { className: 'dshpi-heading-row' },
              h('h3', { className: 'dshpi-card-title' }, t('globalTitle')),
              h('span', { className: 'dshpi-badge' }, t('globalBadge')),
              dirty ? h('span', { className: 'dshpi-unsaved' }, t('unsaved')) : null),
            h('p', { className: 'dshpi-card-desc' }, t('globalDesc')))),
        h(PromptBlocksEditor, {
          t: t,
          idPrefix: 'dshpi-global',
          value: props.draft,
          placeholder: t('globalPlaceholder'),
          ariaLabel: t('globalAria'),
          disabled: locked,
          invalid: tooLong,
          describedBy: tooLong ? 'dshpi-global-count dshpi-global-error' : 'dshpi-global-count',
          onChange: props.onChange,
        }),
        h('div', { className: 'dshpi-foot-row' },
          h(CharCount, { id: 'dshpi-global-count', t: t, length: length, max: props.max, empty: props.draft.trim() === '' }),
          h('div', { className: 'dshpi-actions' },
            dirty
              ? h('button', {
                type: 'button', className: 'dshpi-button', disabled: locked,
                onClick: props.onRevert,
              }, t('revert'))
              : null,
            h('button', {
              type: 'button',
              className: 'dshpi-button dshpi-button-primary',
              disabled: !dirty || tooLong || locked,
              onClick: props.onSave,
            }, saving ? t('saving') : t('saveGlobal')))),
        tooLong
          ? h('p', { id: 'dshpi-global-error', className: 'dshpi-field-error', role: 'alert' }, t('errTooLong', { max: props.max }))
          : null)
    }

    function FolderCard(props) {
      const t = props.t
      const record = props.record
      const draft = props.draft
      const dirty = draft.text !== record.text || draft.includeSubfolders !== record.includeSubfolders
      const length = charLength(draft.text)
      const tooLong = length > props.max
      const locked = props.busy !== null
      const saving = props.busy === record.key
      const deleting = props.busy === 'delete:' + record.key
      const name = folderName(record.path)
      const toggleId = 'dshpi-folder-subfolders-' + props.index
      const countId = 'dshpi-folder-count-' + props.index
      const errorId = 'dshpi-folder-error-' + props.index
      const confirmTitleId = 'dshpi-confirm-title-' + props.index
      const confirmDescId = 'dshpi-confirm-desc-' + props.index
      return h('section', { className: 'dshpi-card' },
        h('div', { className: 'dshpi-folder-head' },
          h('span', { className: 'dshpi-folder-glyph', 'aria-hidden': 'true' }, h(FolderGlyph)),
          h('div', { className: 'dshpi-folder-info' },
            h('h3', { className: 'dshpi-folder-name' }, name),
            h('p', { className: 'dshpi-folder-path', title: record.path }, record.path)),
          h('div', { className: 'dshpi-folder-actions' },
            dirty ? h('span', { className: 'dshpi-unsaved' }, t('unsaved')) : null,
            h('button', {
              type: 'button',
              className: 'dshpi-icon-button',
              'data-danger': 'true',
              'aria-label': t('deleteAria', { name: name }),
              title: t('delete'),
              disabled: locked,
              onClick: props.onAskDelete,
            }, h(TrashGlyph)))),
        h(PromptBlocksEditor, {
          t: t,
          idPrefix: 'dshpi-folder-' + props.index,
          value: draft.text,
          placeholder: t('folderTextPlaceholder'),
          ariaLabel: t('folderTextAria', { name: name }),
          disabled: locked,
          invalid: tooLong,
          describedBy: tooLong ? countId + ' ' + errorId : countId,
          onChange: (value) => { props.onChange({ text: value }) },
        }),
        h('div', { className: 'dshpi-options' },
          h(Toggle, {
            id: toggleId,
            checked: draft.includeSubfolders,
            disabled: locked,
            label: t('includeSubfolders'),
            onChange: (includeSubfolders) => { props.onChange({ includeSubfolders: includeSubfolders }) },
          }),
          h('span', { className: 'dshpi-hint' }, t('includeSubfoldersHint'))),
        props.confirming
          ? h('div', {
            className: 'dshpi-confirm',
            role: 'alertdialog',
            'aria-labelledby': confirmTitleId,
            'aria-describedby': confirmDescId,
          },
            h('div', { className: 'dshpi-confirm-copy' },
              h('p', { id: confirmTitleId, className: 'dshpi-confirm-title' }, t('confirmTitle')),
              h('p', { id: confirmDescId, className: 'dshpi-confirm-desc' }, t('confirmDesc'))),
            h('div', { className: 'dshpi-actions' },
              h('button', { type: 'button', className: 'dshpi-button', disabled: locked, autoFocus: true, onClick: props.onCancelDelete }, t('cancel')),
              h('button', { type: 'button', className: 'dshpi-button dshpi-button-danger', disabled: locked, onClick: props.onDelete }, deleting ? t('deleting') : saving ? t('saving') : t('confirmDelete'))))
          : h('div', { className: 'dshpi-foot-row' },
            h(CharCount, { id: countId, t: t, length: length, max: props.max, empty: draft.text.trim() === '' }),
            h('div', { className: 'dshpi-actions' },
              dirty
                ? h('button', {
                  type: 'button', className: 'dshpi-button', disabled: locked,
                  onClick: props.onRevert,
                }, t('revert'))
                : null,
              h('button', {
                type: 'button',
                className: 'dshpi-button dshpi-button-primary',
                disabled: !dirty || tooLong || locked,
                onClick: props.onSave,
              }, saving ? t('saving') : t('saveChanges')))),
        tooLong
          ? h('p', { id: errorId, className: 'dshpi-field-error', role: 'alert' }, t('errTooLong', { max: props.max }))
          : null)
    }

    function AddFolderCard(props) {
      const t = props.t
      const draft = props.draft
      const length = charLength(draft.text)
      const tooLong = length > props.max
      const locked = props.busy !== null
      const saving = props.busy === 'add'
      const canSave = draft.path.trim() !== '' && draft.text.trim() !== '' && !tooLong && !locked && !props.picking
      const workspaces = Array.isArray(props.workspaces) ? props.workspaces : []
      const hintId = 'dshpi-add-hint'
      return h('section', { className: 'dshpi-card' },
        h('div', { className: 'dshpi-heading-stack' },
          h('h3', { className: 'dshpi-card-title' }, t('addTitle')),
          h('p', { className: 'dshpi-card-desc' }, t('addDesc'))),
        h('label', { className: 'dshpi-field-label', htmlFor: 'dshpi-add-path' }, t('addPathLabel')),
        h('div', { className: 'dshpi-path-row' },
          h('input', {
            id: 'dshpi-add-path',
            className: 'dshpi-input',
            type: 'text',
            value: draft.path,
            placeholder: t('addPathPlaceholder'),
            spellCheck: false,
            autoComplete: 'off',
            disabled: locked || props.picking,
            onChange: (event) => { props.onChange({ path: event.target.value }) },
          }),
          h('button', {
            type: 'button',
            className: 'dshpi-button',
            disabled: locked || props.picking,
            onClick: props.onBrowse,
          }, props.picking ? t('picking') : t('browse'))),
        workspaces.length > 0
          ? h('div', { className: 'dshpi-chip-row' },
            h('span', { className: 'dshpi-chip-label' }, t('workspaceChipsLabel')),
            workspaces.map((workspace) => {
              const pathValue = workspace && typeof workspace.path === 'string' ? workspace.path : ''
              const titleValue = workspace && typeof workspace.title === 'string' && workspace.title !== '' ? workspace.title : folderName(pathValue)
              return h('button', {
                key: workspace.workspaceId || pathValue,
                type: 'button',
                className: 'dshpi-chip',
                title: pathValue,
                'aria-pressed': pathValue !== '' && sameFolderPath(pathValue, draft.path) ? 'true' : 'false',
                disabled: locked || props.picking,
                onClick: () => { if (pathValue !== '') props.onChange({ path: pathValue }) },
              }, titleValue)
            }))
          : null,
        h('div', { className: 'dshpi-options' },
          h(Toggle, {
            id: 'dshpi-add-subfolders',
            checked: draft.includeSubfolders,
            disabled: locked || props.picking,
            label: t('includeSubfolders'),
            onChange: (includeSubfolders) => { props.onChange({ includeSubfolders: includeSubfolders }) },
          }),
          h('span', { className: 'dshpi-hint' }, t('includeSubfoldersHint'))),
        h('div', { className: 'dshpi-field-label' }, t('addTextLabel')),
        h(PromptBlocksEditor, {
          t: t,
          idPrefix: 'dshpi-add',
          value: draft.text,
          placeholder: t('addTextPlaceholder'),
          ariaLabel: t('addTextLabel'),
          disabled: locked || props.picking,
          invalid: tooLong,
          describedBy: tooLong ? 'dshpi-add-count ' + hintId : 'dshpi-add-count',
          onChange: (value) => { props.onChange({ text: value }) },
        }),
        h('div', { className: 'dshpi-foot-row' },
          h(CharCount, { id: 'dshpi-add-count', t: t, length: length, max: props.max, empty: draft.text.trim() === '' }),
          h('div', { className: 'dshpi-actions' },
            h('button', {
              type: 'button',
              className: 'dshpi-button dshpi-button-primary',
              disabled: !canSave,
              onClick: props.onAdd,
            }, saving ? t('saving') : t('saveFolderPrompt')))),
        !locked && !props.picking && (tooLong || !canSave)
          ? h('p', {
            id: hintId,
            className: tooLong ? 'dshpi-field-error' : 'dshpi-hint',
            role: tooLong ? 'alert' : undefined,
          }, tooLong ? t('errTooLong', { max: props.max }) : t('addHint'))
          : null)
    }

    function TransferBar(props) {
      const t = props.t
      return h('div', { className: 'dshpi-transfer-bar' },
        h('div', { className: 'dshpi-transfer-copy' },
          h('span', { className: 'dshpi-transfer-title' }, t('transferTitle')),
          h('span', { className: 'dshpi-hint' }, t('transferDesc'))),
        h('div', { className: 'dshpi-transfer-actions' },
          h('button', {
            type: 'button', className: 'dshpi-button', disabled: Boolean(props.disabled), onClick: props.onExport,
          }, t('exportConfig')),
          h('button', {
            type: 'button', className: 'dshpi-button', disabled: Boolean(props.disabled), onClick: props.onImport,
          }, t('importConfig'))))
    }

    function ImportPreviewCard(props) {
      const t = props.t
      const preview = props.preview
      const busy = props.busy !== null
      const importing = props.busy === 'import'
      const globalText = preview.globalLength > 0
        ? t('importGlobalHasText', { length: preview.globalLength })
        : t('importGlobalEmpty')
      return h('section', { className: 'dshpi-import-preview', 'aria-labelledby': 'dshpi-import-title' },
        h('div', { className: 'dshpi-import-head' },
          h('h3', { id: 'dshpi-import-title', className: 'dshpi-import-title' },
            t('importTitle', { name: preview.fileName }))),
        h('p', { className: 'dshpi-import-summary' },
          t('importSummary', { global: globalText, count: preview.folders.length })),
        h('fieldset', { className: 'dshpi-import-modes' },
          h('legend', { className: 'dshpi-import-legend' }, t('importModeLegend')),
          h('label', { className: 'dshpi-import-option' },
            h('input', {
              type: 'radio', name: 'dshpi-import-mode', value: 'merge',
              checked: preview.mode === 'merge', disabled: busy,
              onChange: () => { props.onModeChange('merge') },
            }),
            h('span', { className: 'dshpi-import-option-text' },
              h('span', null, t('importMerge')),
              h('span', { className: 'dshpi-import-option-desc' }, t('importMergeDesc')))),
          h('label', { className: 'dshpi-import-option' },
            h('input', {
              type: 'radio', name: 'dshpi-import-mode', value: 'replace',
              checked: preview.mode === 'replace', disabled: busy,
              onChange: () => { props.onModeChange('replace') },
            }),
            h('span', { className: 'dshpi-import-option-text' },
              h('span', null, t('importReplace')),
              h('span', { className: 'dshpi-import-option-desc' }, t('importReplaceDesc'))))),
        h('div', { className: 'dshpi-import-actions' },
          h('button', {
            type: 'button', className: 'dshpi-button', disabled: busy, onClick: props.onCancel,
          }, t('cancelImport')),
          h('button', {
            type: 'button', className: 'dshpi-button dshpi-button-primary',
            disabled: busy, onClick: props.onConfirm,
          }, importing ? t('importing') : t('confirmImport'))))
    }

    /* ---------- page ---------- */

    function PromptInjectorSettings(props) {
      const t = props.t
      const api = props.api || defaultApi
      const workspaceState = props.useWorkspaces((snapshot) => snapshot)
      const workspaces = workspaceState && Array.isArray(workspaceState.items) ? workspaceState.items : []

      const [saved, setSaved] = useState(null)
      const [limits, setLimits] = useState(DEFAULT_LIMITS)
      const [loading, setLoading] = useState(true)
      const [loadFailed, setLoadFailed] = useState(false)
      const [globalDraft, setGlobalDraft] = useState('')
      const [folderDrafts, setFolderDrafts] = useState({})
      const [confirmKey, setConfirmKey] = useState(null)
      const [busy, setBusy] = useState(null)
      const [notice, setNotice] = useState(null)
      const [newFolder, setNewFolder] = useState({ path: '', text: '', includeSubfolders: true })
      const [picking, setPicking] = useState(false)
      const [importPreview, setImportPreview] = useState(null)
      const noticeTimer = useRef(null)
      const noticeAnchor = useRef(null)
      const importInputRef = useRef(null)

      const globalDirty = saved !== null && globalDraft !== saved.global.text
      const dirtyFolders = saved === null
        ? []
        : saved.folders.filter((record) => {
          const draft = folderDrafts[record.key]
          return draft !== undefined && (draft.text !== record.text || draft.includeSubfolders !== record.includeSubfolders)
        })
      const newFolderDirty = newFolder.path !== '' || newFolder.text !== ''
      const anyDirty = saved !== null && (globalDirty || dirtyFolders.length > 0 || newFolderDirty)

      useEffect(() => () => {
        if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
      }, [])

      useEffect(() => {
        if (notice !== null && noticeAnchor.current !== null
          && typeof noticeAnchor.current.scrollIntoView === 'function') {
          noticeAnchor.current.scrollIntoView({ block: 'nearest' })
        }
      }, [notice])

      useEffect(() => {
        if (!anyDirty || typeof window.addEventListener !== 'function') return undefined
        const onBeforeUnload = (event) => {
          event.preventDefault()
          event.returnValue = ''
        }
        window.addEventListener('beforeunload', onBeforeUnload)
        return () => { window.removeEventListener('beforeunload', onBeforeUnload) }
      }, [anyDirty])

      useEffect(() => {
        if (saved === null) return
        if (!anyDirty) {
          writeStoredDrafts(null)
          return
        }
        const stored = { folders: {} }
        if (globalDirty) stored.global = { base: saved.global.text, draft: globalDraft }
        for (const record of dirtyFolders) {
          stored.folders[record.key] = {
            baseText: record.text,
            baseIncludeSubfolders: record.includeSubfolders,
            draft: folderDrafts[record.key],
          }
        }
        if (newFolderDirty) {
          stored.newFolder = {
            path: newFolder.path,
            text: newFolder.text,
            includeSubfolders: newFolder.includeSubfolders,
          }
        }
        writeStoredDrafts(stored)
      }, [saved, globalDraft, folderDrafts, newFolder])

      const say = (kind, text) => {
        setNotice({ kind: kind, text: text })
        if (noticeTimer.current !== null) window.clearTimeout(noticeTimer.current)
        if (kind === 'success') {
          noticeTimer.current = window.setTimeout(() => { setNotice(null) }, 3500)
        } else {
          noticeTimer.current = null
        }
      }

      const applyState = (data, resetKeys, restoreStoredDrafts = false) => {
        if (!data || !data.state || !data.state.global || !Array.isArray(data.state.folders)) {
          throw makeApiError('invalid-response', 'Unexpected state response')
        }
        const state = data.state
        setSaved(state)
        if (data.limits && Number.isFinite(data.limits.maxTextLength) && Number.isFinite(data.limits.maxFolders)) {
          setLimits({ maxTextLength: data.limits.maxTextLength, maxFolders: data.limits.maxFolders })
        }
        if (restoreStoredDrafts) {
          const stored = readStoredDrafts()
          if (stored !== null) {
            const storedFolders = stored.folders !== null && typeof stored.folders === 'object' && !Array.isArray(stored.folders)
              ? stored.folders
              : {}
            const restoredFolders = {}
            for (const record of state.folders) {
              const item = storedFolders[record.key]
              const restored = item !== null && typeof item === 'object'
                && item.baseText === record.text
                && item.baseIncludeSubfolders === record.includeSubfolders
                && item.draft !== null && typeof item.draft === 'object'
                && typeof item.draft.text === 'string'
                && typeof item.draft.includeSubfolders === 'boolean'
              restoredFolders[record.key] = restored
                ? { text: item.draft.text, includeSubfolders: item.draft.includeSubfolders }
                : draftOf(record)
            }
            const restoreGlobal = stored.global !== null && typeof stored.global === 'object'
              && stored.global.base === state.global.text
              && typeof stored.global.draft === 'string'
            setGlobalDraft(restoreGlobal ? stored.global.draft : state.global.text)
            setFolderDrafts(restoredFolders)
            if (stored.newFolder !== null && typeof stored.newFolder === 'object'
              && typeof stored.newFolder.path === 'string' && typeof stored.newFolder.text === 'string') {
              setNewFolder({
                path: stored.newFolder.path,
                text: stored.newFolder.text,
                includeSubfolders: stored.newFolder.includeSubfolders !== false,
              })
            }
            return
          }
        }
        if (resetKeys === null || resetKeys.indexOf('global') >= 0) setGlobalDraft(state.global.text)
        setFolderDrafts((previous) => {
          const next = {}
          for (const record of state.folders) {
            const reset = resetKeys === null || resetKeys.indexOf(record.key) >= 0 || previous[record.key] === undefined
            next[record.key] = reset ? draftOf(record) : previous[record.key]
          }
          return next
        })
      }

      const load = async () => {
        setLoading(true)
        setLoadFailed(false)
        try {
          applyState(await api.load(), null, true)
        } catch (error) {
          console.error('prompt-injector: could not load prompts', error)
          setLoadFailed(true)
        } finally {
          setLoading(false)
        }
      }

      useEffect(() => { void load() }, [])

      const reportError = (error, context) => {
        console.error('prompt-injector: ' + context, error)
        say('error', errorText(error, t, limits))
      }

      const saveGlobal = async () => {
        if (busy !== null || charLength(globalDraft) > limits.maxTextLength) return
        setBusy('global')
        try {
          const data = await api.saveGlobal(globalDraft)
          applyState(data, ['global'])
          say('success', t('savedGlobal'))
        } catch (error) {
          reportError(error, 'could not save the global prompt')
        } finally {
          setBusy(null)
        }
      }

      const updateFolderDraft = (key, patch) => {
        setFolderDrafts((previous) => ({
          ...previous,
          [key]: { ...(previous[key] || { text: '', includeSubfolders: true }), ...patch },
        }))
      }

      const saveFolder = async (record) => {
        const draft = folderDrafts[record.key]
        if (!draft || busy !== null || charLength(draft.text) > limits.maxTextLength) return
        setBusy(record.key)
        try {
          const data = await api.saveFolder(record.path, draft.text, draft.includeSubfolders)
          const savedKey = data.folder && data.folder.key ? data.folder.key : record.key
          applyState(data, [savedKey])
          setConfirmKey(null)
          say('success', t('savedFolder'))
        } catch (error) {
          reportError(error, 'could not save a folder prompt')
        } finally {
          setBusy(null)
        }
      }

      const revertFolder = (record) => {
        setFolderDrafts((previous) => ({ ...previous, [record.key]: draftOf(record) }))
        setConfirmKey(null)
      }

      const deleteFolder = async (record) => {
        if (busy !== null) return
        setBusy('delete:' + record.key)
        try {
          const data = await api.deleteFolder(record.key)
          applyState(data, [])
          setConfirmKey(null)
          say('success', t('deletedFolder'))
        } catch (error) {
          reportError(error, 'could not delete a folder prompt')
        } finally {
          setBusy(null)
        }
      }

      const addFolder = async () => {
        if (busy !== null || charLength(newFolder.text) > limits.maxTextLength) return
        setBusy('add')
        try {
          const data = await api.saveFolder(newFolder.path.trim(), newFolder.text, newFolder.includeSubfolders)
          const key = data.folder && data.folder.key ? data.folder.key : null
          applyState(data, key === null ? [] : [key])
          setNewFolder({ path: '', text: '', includeSubfolders: true })
          setConfirmKey(null)
          say('success', t('savedFolder'))
        } catch (error) {
          reportError(error, 'could not add a folder prompt')
        } finally {
          setBusy(null)
        }
      }

      const browseFolder = async () => {
        if (picking) return
        setPicking(true)
        try {
          const picked = await props.pickDirectory()
          if (typeof picked === 'string' && picked.trim() !== '') {
            setNewFolder((previous) => ({ ...previous, path: picked }))
          }
        } catch (error) {
          reportError(error, 'could not open the folder picker')
        } finally {
          setPicking(false)
        }
      }

      const resetImportInput = () => {
        const input = importInputRef.current
        if (input !== null && input !== undefined) {
          try { input.value = '' } catch (error) { /* resetting the picker is best-effort */ }
        }
      }

      const clearImportPreview = () => {
        setImportPreview(null)
        resetImportInput()
      }

      const exportConfig = () => {
        if (busy !== null || saved === null || importPreview !== null) return
        if (anyDirty) {
          say('error', t('saveBeforeExport'))
          return
        }
        try {
          const now = new Date()
          const filename = exportFilename(now)
          const document = buildExportDocument(saved, now)
          const text = JSON.stringify(document, null, 2) + '\n'
          const download = typeof props.downloadFile === 'function' ? props.downloadFile : downloadJsonFile
          download(filename, text)
          say('success', t('exported', { name: filename }))
        } catch (error) {
          reportError(error, 'could not export prompts')
        }
      }

      const handleImportFile = async (event) => {
        const target = event && event.target
        const file = target && target.files && target.files[0]
        if (target) {
          try { target.value = '' } catch (error) { /* allow choosing the same file again */ }
        }
        if (!file || busy !== null) return
        if (anyDirty) {
          say('error', t('saveBeforeImport'))
          return
        }
        try {
          if (Number(file.size) > MAX_IMPORT_FILE_BYTES) {
            throw makeApiError('import-too-large', 'Import file is too large')
          }
          const text = await readImportFileText(file)
          let document
          try {
            document = JSON.parse(String(text).replace(/^\uFEFF/, ''))
          } catch (error) {
            throw makeApiError('invalid-import', 'Import file is not valid JSON')
          }
          const summary = summarizeImportDocument(document)
          setImportPreview({
            fileName: typeof file.name === 'string' && file.name.trim() !== '' ? file.name : 'prompt-injector.json',
            document: document,
            globalLength: summary.globalLength,
            folders: summary.folders,
            mode: 'merge',
          })
          say('success', t('importReady'))
        } catch (error) {
          setImportPreview(null)
          reportError(error, 'could not read the import file')
        }
      }

      const cancelImport = () => {
        if (busy !== null) return
        clearImportPreview()
      }

      const confirmImport = async () => {
        if (busy !== null || importPreview === null) return
        if (anyDirty) {
          say('error', t('saveBeforeImport'))
          return
        }
        const preview = importPreview
        setBusy('import')
        try {
          const data = await api.importState(preview.document, preview.mode)
          applyState(data, null)
          setImportPreview(null)
          setConfirmKey(null)
          setNewFolder({ path: '', text: '', includeSubfolders: true })
          say('success', t('imported', { count: preview.folders.length }))
        } catch (error) {
          reportError(error, 'could not import prompts')
        } finally {
          setBusy(null)
        }
      }

      if (loading) {
        return h('div', { className: 'dshpi-page' },
          h('header', { className: 'dshpi-header' },
            h('h2', { id: 'dshpi-dialog-title', className: 'dshpi-title' }, t('title')),
            h('p', { className: 'dshpi-lead' }, t('intro'))),
          h('div', { className: 'dshpi-state', role: 'status' }, t('loading')))
      }

      if (loadFailed || saved === null) {
        return h('div', { className: 'dshpi-page' },
          h('header', { className: 'dshpi-header' },
            h('h2', { id: 'dshpi-dialog-title', className: 'dshpi-title' }, t('title')),
            h('p', { className: 'dshpi-lead' }, t('intro'))),
          h('div', { className: 'dshpi-state', 'data-error': 'true', role: 'alert' },
            h('span', null, t('loadError')),
            h('button', { type: 'button', className: 'dshpi-button', onClick: () => { void load() } }, t('retry'))))
      }

      const folderCards = saved.folders.map((record, index) =>
        h(FolderCard, {
          key: record.key,
          t: t,
          index: index,
          record: record,
          draft: folderDrafts[record.key] || draftOf(record),
          max: limits.maxTextLength,
          busy: busy,
          confirming: confirmKey === record.key,
          onChange: (patch) => { updateFolderDraft(record.key, patch) },
          onSave: () => { void saveFolder(record) },
          onRevert: () => { revertFolder(record) },
          onAskDelete: () => { if (busy === null) setConfirmKey(record.key) },
          onCancelDelete: () => { if (busy === null) setConfirmKey(null) },
          onDelete: () => { void deleteFolder(record) },
        }))

      const atFolderLimit = saved.folders.length >= limits.maxFolders
      const transferDisabled = busy !== null || importPreview !== null

      return h('div', { className: 'dshpi-page' },
        h('header', { className: 'dshpi-header' },
          h('h2', { id: 'dshpi-dialog-title', className: 'dshpi-title' }, t('title')),
          h('p', { className: 'dshpi-lead' }, t('intro')),
          h('p', { className: 'dshpi-note' }, t('behaviorNote'))),
        h('div', { ref: noticeAnchor, className: notice === null ? 'dshpi-notice-anchor is-empty' : 'dshpi-notice-anchor' }, h(NoticeSlot, { notice: notice })),
        h(TransferBar, {
          t: t,
          disabled: transferDisabled,
          onExport: exportConfig,
          onImport: () => {
            const input = importInputRef.current
            if (input !== null && input !== undefined && typeof input.click === 'function') input.click()
          },
        }),
        h('input', {
          id: 'dshpi-import-file',
          ref: importInputRef,
          className: 'dshpi-file-input',
          type: 'file',
          accept: '.json,application/json',
          tabIndex: -1,
          'aria-hidden': 'true',
          onChange: (event) => { void handleImportFile(event) },
        }),
        importPreview !== null
          ? h(ImportPreviewCard, {
            t: t,
            preview: importPreview,
            busy: busy,
            onModeChange: (mode) => {
              setImportPreview((previous) => (previous === null ? previous : { ...previous, mode: mode }))
            },
            onCancel: cancelImport,
            onConfirm: () => { void confirmImport() },
          })
          : null,
        h(GlobalCard, {
          t: t,
          draft: globalDraft,
          saved: saved.global.text,
          max: limits.maxTextLength,
          busy: busy,
          onChange: (value) => { setGlobalDraft(value) },
          onRevert: () => { setGlobalDraft(saved.global.text) },
          onSave: () => { void saveGlobal() },
        }),
        h('section', { className: 'dshpi-section' },
          h('div', { className: 'dshpi-section-head' },
            h('div', { className: 'dshpi-section-heading' },
              h('h3', { className: 'dshpi-section-title' }, t('folderTitle')),
              h('span', { className: 'dshpi-count-pill', 'aria-label': t('folderTitle') + ': ' + saved.folders.length }, saved.folders.length)),
            h('p', { className: 'dshpi-card-desc' }, t('folderDesc')),
            atFolderLimit ? h('p', { className: 'dshpi-hint', role: 'status' }, t('limitNote', { max: limits.maxFolders })) : null),
          saved.folders.length === 0
            ? h('div', { className: 'dshpi-empty' },
              h('p', { className: 'dshpi-empty-title' }, t('noFoldersTitle')),
              h('p', { className: 'dshpi-empty-desc' }, t('noFoldersDesc')))
            : null,
          folderCards,
          h(AddFolderCard, {
            t: t,
            draft: newFolder,
            max: limits.maxTextLength,
            busy: busy,
            picking: picking,
            workspaces: workspaces,
            onChange: (patch) => { setNewFolder((previous) => ({ ...previous, ...patch })) },
            onBrowse: () => { void browseFolder() },
            onAdd: () => { void addFolder() },
          })),
        h('p', { className: 'dshpi-note' }, t('storageNote')))
    }

    /* ---------- top-left entry + modal ---------- */

    const DIALOG_ID = 'dshpi-dialog'

    function PromptInjectorEntry(props) {
      const t = props.t
      const closeDialog = () => {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return
        const dialog = document.getElementById(DIALOG_ID)
        if (dialog !== null && typeof dialog.close === 'function') dialog.close()
      }
      const openDialog = () => {
        if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return
        const dialog = document.getElementById(DIALOG_ID)
        if (dialog !== null && typeof dialog.showModal === 'function') dialog.showModal()
      }
      return h('div', { className: 'dshpi-entry-root' },
        h('button', {
          type: 'button',
          className: 'dshpi-entry-button',
          'aria-label': t('nav'),
          'aria-haspopup': 'dialog',
          'aria-controls': DIALOG_ID,
          title: t('nav'),
          onClick: openDialog,
        }, h(PromptGlyph, { size: 16 }), h('span', { className: 'dshpi-entry-label' }, t('nav'))),
        h('dialog', {
          id: DIALOG_ID,
          className: 'dshpi-dialog',
          'aria-labelledby': 'dshpi-dialog-title',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) closeDialog()
          },
        },
          h('button', {
            type: 'button',
            className: 'dshpi-icon-button dshpi-dialog-close',
            'aria-label': t('closeDialog'),
            title: t('closeDialog'),
            onClick: closeDialog,
          }, h(CloseGlyph)),
          h('div', { className: 'dshpi-dialog-body' }, h(PromptInjectorSettings, { ...props, embedded: true }))))
    }

    /* ---------- styles & slot registration ---------- */

    function insertStyles() {
      const style = document.createElement('style')
      style.setAttribute('data-dsh-prompt-injector', '')
      style.textContent = CSS
      document.head.appendChild(style)
      return () => { style.remove() }
    }

    async function pickDirectory(ctx) {
      const service = typeof ctx.get === 'function' ? ctx.get('uiWorkspace') : ctx.uiWorkspace
      if (!service || typeof service.pickDirectory !== 'function') {
        throw makeApiError('picker-unavailable', 'The directory picker is unavailable')
      }
      const picked = await service.pickDirectory()
      return typeof picked === 'string' ? picked : null
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, { zh: zh, en: en }), 'prompt-injector: locale')
        ctx.effect(() => insertStyles(), 'prompt-injector: styles')

        const Entry = (props) => h(PromptInjectorEntry, {
          ...props,
          t: t,
          api: defaultApi,
          pickDirectory: () => pickDirectory(ctx),
        })
        Entry.Panel = PromptInjectorSettings
        Entry.api = defaultApi
        ctx.slots.inject('conversation.header.leading', () => ctx.slots.register({
          name: 'conversation.header.leading',
        }, Entry))
      },
    }
  },
})
