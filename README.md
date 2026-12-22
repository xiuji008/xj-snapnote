<p align="center">
  <img src="src/assets/icon.png" alt="SnapNote 图标" width="120" />
</p>

# SnapNote

给 AI 看的截图标注工具。按一个热键，拖一下，写一句，复制走。

给 AI 提界面修改需求时，光有截图往往不够——AI 不知道你圈的是哪里、想改成什么样。SnapNote 把「一个圈 + 一句话」组合成可传递的指令：图形负责定位，编号负责对应，一句话负责说明动作。本地优先，不联网、不上传、不需要账号。

## 功能

- **跨屏截取**：拖拽框选区域、点击窗口，或直接全屏截图；支持多显示器，自动排除软件自身窗口。
- **可视化标注**：方框 / 圆框、箭头、画笔、写字，可调颜色与线宽，标注可移动、改色、删除，支持撤销 / 重做。
- **编号与说明清单**：每个标注自动编号并在图上显示徽标，右侧清单同步展示，可直接改字；动作可选「修改 / 新增 / 删除 / 替换 / 说明」。
- **一键复制**：`完成并复制` 把 Markdown 说明写入剪贴板，同时自动存入历史；另可一键复制标注图片。
- **导出与历史**：可导出 `shot.png`、`shot.original.png`、`shot.md`、`shot.json`；历史抽屉支持继续编辑、删除、在文件夹中显示。
- **资源管理器集成**：在 Windows 图片文件上右键「主页面」，直接把该图片作为标注画布打开。
- **系统托盘**：常驻托盘，菜单含「开始截取 / 历史 / 设置 / 退出」。

## 快速开始

环境要求：Windows 10/11 x64、Node.js 与 npm。

```bash
npm install
npm run dev
```

`npm run dev` 会同时启动 Vite 渲染层和 Electron 主进程。默认全局热键 `Ctrl+Shift+A`，也可点托盘「开始截取」。

## 使用流程

1. **截一下**：按 `Ctrl+Shift+A` 或点托盘「开始截取」，屏幕变暗；拖拽框选区域、点击窗口选择窗口，或点「全屏截图」，`Esc` 取消。
2. **标一下**：编辑器默认选中「框」，拖出一个框后旁边立刻出现说明输入框，写一句后按 `Enter` 或点「下一条」继续。右侧清单同步显示编号与说明。
3. **复制走**：点右下角「完成并复制」（或 `Ctrl+Enter`），Markdown 说明进入剪贴板并存入历史；需要图片时点「复制图片」或「保存文件夹」，把文字和图片一起粘给 AI。

### 快捷键（均可选）

| 快捷键 | 作用 |
| --- | --- |
| `Ctrl+Shift+A` | 开始截取（可在设置中修改） |
| `Esc` | 取消截取 / 关闭输入框 |
| `Enter` | 确认当前标注说明（`Shift+Enter` 换行） |
| `Ctrl+Enter` | 完成并复制 |
| `Ctrl+Z` / `Ctrl+Shift+Z` | 撤销 / 重做 |
| `Delete` | 删除选中的标注 |

所有关键操作都有带文字的按钮，不看快捷键也能全程用鼠标完成。

### 设置

托盘 →「设置」可调整：全局热键、默认保存目录、图片默认保存地址、默认标注颜色、默认线宽、导出 PNG 时是否隐藏编号。设置保存在应用 `userData/settings.json`。

## 构建与打包

```bash
npm run build     # TypeScript 类型检查 + Vite 构建
npm run package   # 构建并用 electron-builder 产出 Windows NSIS 安装包
```

安装包输出到 `release/`。

首版未配置代码签名，`package.json` 已设置 `win.signAndEditExecutable: false`，避免 electron-builder 下载 `winCodeSign` 时因 Windows 软链接权限不足而失败；代价是不会用 rcedit 写入 exe 图标/元数据。需要签名或写入图标时，请以管理员身份运行（或开启 Windows 开发者模式）并改回该选项。

### GitHub 自动打包与发布

[`.github/workflows/build.yml`](./.github/workflows/build.yml) 配置了 `windows-latest` 上的自动打包与发布流程（`npm ci` → `npm run build` → `electron-builder --win`），无需手动在本地打包或上传：

- 推送到 `master` / `main`，或在 Actions 页面手动运行 `workflow_dispatch`：自动构建并更新 `latest` 预发布 Release，把最新的 `SnapNote Setup x.y.z.exe` 附到发布页，可直接从仓库首页右侧 **Releases** 下载；同时上传 `SnapNote-windows-x64` 制品。
- 推送 `v*` / `V*` 标签（如 `v0.1.0` 或 `V1.0`）：发布对应的正式版 Release，自动附带安装包并生成发布说明。
- 提交 Pull Request：仅做构建校验并上传制品，不发布 Release。

流程无需配置代码签名密钥；若要启用签名，需在仓库 Secrets 中添加证书并调整 `package.json` 的 `win.signAndEditExecutable`。

## 技术栈

Electron + React 19 + TypeScript + Konva.js（`react-konva`）+ Zustand + Vite，打包使用 electron-builder。详细的架构、交互准则与方案取舍见 [`DESIGN.md`](./DESIGN.md)。

## 目录结构

```text
src/
├─ main/index.cjs          Electron 主进程：托盘、全局热键、截图窗口、IPC、历史与导出
├─ preload/index.cjs       contextBridge 暴露给渲染层的 snapnote API
├─ shared/types.ts         主进程与渲染层共享的类型定义
├─ assets/                 应用图标：icon.png / icon.ico / tray.png
└─ renderer/
   ├─ main.tsx             渲染层入口（按 hash 挂载 overlay / editor）
   ├─ components/
   │  ├─ Overlay.tsx       全屏截取层：框选、窗口高亮、全屏截图
   │  ├─ Editor.tsx        标注编辑器：画布、说明清单、历史与设置抽屉
   │  ├─ Toolbar.tsx       工具、颜色与线宽选择
   │  └─ MarkList.tsx      编号说明清单
   ├─ store/markStore.ts   Zustand 状态与撤销/重做
   ├─ utils/               截图与图片渲染辅助
   └─ styles.css
```

历史数据默认保存在系统 `userData/library/`，每条记录一个目录，包含 `shot.png`、`shot.original.png`、`shot.md`、`shot.json`。
