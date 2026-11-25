---
name: rtr-frontend-kit
description: >-
  Reuse the offline-first Read the Research UI Kit (@zhouyang/rtr-ui-kit) across projects to build
  financial/scientific dashboards, interactive bar-line/table/waterfall exhibits, viewpoint-shift timelines,
  source sheets, figure strips, and light/dark HTML reports without npm/build dependencies.
---

# Read the Research Frontend Kit (`rtr-frontend-kit`)

当需要在其他项目（如 `研究管理/` 离线看板、`Finer` 投研输出、Python/Node 脚本直出 HTML 报告或 Next.js/React 前端）中复用本项目前端组件时，优先调用本地组件包 `/Users/zhouhongyuan/Desktop/English/frontend-kit/`。

## 1. 核心资产入口

- **合并产物（静态 HTML / 单文件直出）**：
  - CSS：`/Users/zhouhongyuan/Desktop/English/frontend-kit/dist/rtr-ui.css`
  - IIFE JS（暴露 `window.RTR`）：`/Users/zhouhongyuan/Desktop/English/frontend-kit/dist/rtr-ui.iife.js`
- **ES 模块与 TS 类型（React / Next.js / Vite）**：
  - ESM 入口：`/Users/zhouhongyuan/Desktop/English/frontend-kit/src/js/index.mjs`
  - TS 类型：`/Users/zhouhongyuan/Desktop/English/frontend-kit/types/index.d.ts`
- **单文件离线构建助手**：
  - Python 标准库：`/Users/zhouhongyuan/Desktop/English/frontend-kit/helpers/html_inline.py`（函数 `build_standalone_html(...)`）
  - Node 零依赖：`/Users/zhouhongyuan/Desktop/English/frontend-kit/helpers/html_inline.cjs`（函数 `buildStandaloneHtml(...)`）
- **数据契约与示例**：
  - Schemas：`/Users/zhouhongyuan/Desktop/English/frontend-kit/schemas/{exhibit,timeline,surfaces}.schema.json`
  - 全组件演示数据：`/Users/zhouhongyuan/Desktop/English/frontend-kit/examples/sample-data.json`
  - 离线交互画廊：`/Users/zhouhongyuan/Desktop/English/frontend-kit/gallery.html`

## 2. 按场景选用调用模板

### 场景 A：Python 脚本直出单文件离线 HTML 看板

```python
from pathlib import Path
import sys

sys.path.insert(0, "/Users/zhouhongyuan/Desktop/English/frontend-kit/helpers")
from html_inline import build_standalone_html

html = build_standalone_html(
    title="Report Title",
    family="macro",  # or "company"
    theme="system",  # "system" | "light" | "dark"
    data={"timeline": timeline_dict, "exhibits": [exhibit_dict]},
    boot_js="""
      var d = JSON.parse(document.getElementById("rtr-data").textContent);
      RTR.mount(document.getElementById("app"), [
        RTR.createTimeline(d.timeline),
        RTR.createExhibitGroup(d.exhibits)
      ]);
      RTR.initMotion(document);
      RTR.initReadingProgress();
    """,
)
Path("output.html").write_text(html, encoding="utf-8")
```

### 场景 B：Node / 原生 HTML 引入 IIFE

```html
<meta name="color-scheme" content="light dark">
<link rel="stylesheet" href="dist/rtr-ui.css">
<body class="rtr-page rtr-root" data-family="company">
  <main class="rtr-wrap" id="app"></main>
  <script src="dist/rtr-ui.iife.js"></script>
  <script>
    RTR.mount(document.getElementById("app"), [
      RTR.createFigureStrip({ items: [...] }),
      RTR.createSourceSheet({ variant: "guide", title: "...", sentences: [...] }),
      RTR.createExhibit(exhibitJson)
    ]);
    RTR.initMotion(document);
  </script>
</body>
```

### 场景 C：React / Next.js 客户端组件挂载

所有 JS 模块均为 SSR-safe（顶层不触碰 `window`/`document`），在 `"use client"` 组件的 `useEffect` 内挂载并在 cleanup 调用 `.destroy()`：

```tsx
"use client";
import { useEffect, useRef } from "react";
import { createExhibit, createTimeline, initMotion } from "/Users/zhouhongyuan/Desktop/English/frontend-kit/src/js/index.mjs";

// 在 <div ref={hostRef} className="rtr-root" data-family="macro" /> 中挂载并清理 destroy()
```

## 3. 核心数据结构速查

1. **Exhibit（`type`: `"bar-line"` | `"table"` | `"waterfall"`）**：必填 `id`（`^ex...`）、`number`、`page`、`title`、`units`、`source`、`frame`（含 `title/units/key/note/source` 五字段）。`bar-line` 含 `categories` 与 `series`；`table` 含 `row_label`、`rows`、`periods`、`columns`、`values`；`waterfall` 含 `unit` 与 `steps`（`kind: "total" | "step"`）。
2. **Timeline**：必填 `factor`、`points`（每项含 `YYYY-MM-DD` 的 `date`、`stance`: `tailwind | headwind | manageable | easing | neutral`、`label`；若 `stance === "neutral"` 且含非空 `condition`，自动渲染为 `↕ Two edges`）。
3. **Surfaces**：`createShelfMark`、`createSectionHeader`、`createFigureStrip`、`createVoiceStrip`、`createSourceSheet`（`variant`: `official | company | guide | private`）、`attachGlossary(root, termsDict)`。

## 4. 约束与验收

- **禁止引入外网 CDN**：不要额外注入 Google Fonts 或外部脚本链接，确保离线可用。
- **禁止改动源包**：外部项目调用时只引用或拷贝 `dist/` / `helpers/`，不得把业务私有数据写回 `English/frontend-kit/`。
- **修改 `frontend-kit/src/` 后必跑**：
  1. `node frontend-kit/scripts/bundle.cjs`
  2. `node frontend-kit/scripts/bundle.cjs --check`
  3. `node frontend-kit/test/test_unit.cjs`
  4. `node frontend-kit/test/check_gallery_browser.cjs --out tmp/rtr_ui_kit_check`
