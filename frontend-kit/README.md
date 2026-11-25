# Read the Research Frontend Kit (`@zhouyang/rtr-ui-kit`)

零外部依赖、零构建门槛、100% 离线可用的投研阅读与图表交互前端套件，沉淀自本项目的 C-012（设计系统与时间线）、C-013（微交互动效）与 C-014/014b/014c（柱线双轴图、多期对比表、瀑布图）模块。

双击打开 [gallery.html](./gallery.html) 即可离线体验全部组件、浅/深双主题、Macro/Company 双家族与窄屏自适应效果。

## 目录结构

```text
frontend-kit/
├── package.json              # 包元信息与 exports（ESM / IIFE / CSS / Tokens / Schemas）
├── tokens/tokens.json        # 浅/深双色设计令牌 + 字体/间距/圆角/动效令牌
├── schemas/                  # Exhibit / Timeline / Surfaces JSON Schema 契约
├── src/
│   ├── css/01..05-*.css      # 分层源码样式（tokens, surfaces, timeline, exhibits, motion）
│   └── js/*.mjs              # SSR 安全纯 ES 模块（dom, theme, surfaces, timeline, exhibits, motion, index）
├── dist/
│   ├── rtr-ui.css            # 合并后的单文件 CSS
│   └── rtr-ui.iife.js        # 合并后的单文件 IIFE（暴露 window.RTR）
├── types/index.d.ts          # 完整 TypeScript 类型定义
├── helpers/
│   ├── html_inline.cjs       # Node 单文件离线 HTML 生成器
│   └── html_inline.py        # Python 标准库单文件离线 HTML 生成器
├── examples/sample-data.json # 全组件合成演示数据（无版权/隐私依赖）
├── scripts/bundle.cjs        # 从 src/ 构建 dist/ 并支持 --check 校验
├── skill/SKILL.md            # 跨项目 Antigravity Skill 源稿
└── test/                     # Node 单元测试与 Playwright 离线浏览器检查
```

## 三种常见调用方式

### 1. Python 脚本直出单文件离线 HTML 看板

```python
from pathlib import Path
import sys

sys.path.insert(0, "/Users/zhouhongyuan/Desktop/English/frontend-kit/helpers")
from html_inline import build_standalone_html

html = build_standalone_html(
    title="Research Dashboard",
    family="macro",  # "macro" | "company"
    theme="system",  # "system" | "light" | "dark"
    data={"exhibit": exhibit_dict},
    body_html='<main class="rtr-wrap" id="app"></main>',
    boot_js="""
      var payload = JSON.parse(document.getElementById("rtr-data").textContent);
      RTR.mount(document.getElementById("app"), [
        RTR.createExhibit(payload.exhibit)
      ]);
      RTR.initMotion(document);
    """,
)
Path("out/dashboard.html").write_text(html, encoding="utf-8")
```

### 2. 静态网页 / Node 脚本引入 IIFE

```html
<meta name="color-scheme" content="light dark">
<link rel="stylesheet" href="./dist/rtr-ui.css">
<body class="rtr-page rtr-root" data-family="company">
  <main class="rtr-wrap" id="app"></main>
  <script src="./dist/rtr-ui.iife.js"></script>
  <script>
    var tl = RTR.createTimeline(timelineData);
    var ex = RTR.createExhibit(exhibitData);
    RTR.mount(document.getElementById("app"), [tl, ex]);
    RTR.initMotion(document);
  </script>
</body>
```

### 3. React / Next.js / TypeScript ES Module 挂载

```tsx
"use client";
import { useEffect, useRef } from "react";
import "@zhouyang/rtr-ui-kit/css";
import { createExhibit, initMotion, type ExhibitData } from "@zhouyang/rtr-ui-kit";

export function ResearchExhibit({ data }: { data: ExhibitData }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const fig = createExhibit(data, { family: "company" });
    const motion = initMotion(host);
    if (fig) host.appendChild(fig);
    return () => {
      motion.destroy();
      fig?.destroy();
      host.innerHTML = "";
    };
  }, [data]);

  return <div ref={hostRef} className="rtr-root" data-family="company" />;
}
```

## 主题、家族与动效开关

- **浅/深色主题**：`RTR.setTheme("system" | "light" | "dark")` 或 `RTR.toggleTheme()`。配合 `<head>` 中的 `FOUC_INLINE_SCRIPT` 可消除首屏闪烁。
- **双家族色**：在任意容器或 `body` 上设置 `data-family="macro"`（蓝 + 圆角）或 `data-family="company"`（紫 + 方角）。
- **录屏慢放**：URL 携带 `?rec=1` 或调用 `RTR.setRecordingSpeed(true)`，全部动效时长自动 ×1.7。
- **减少动态**：自动尊重系统 `prefers-reduced-motion: reduce`。

## 构建与校验

```sh
node frontend-kit/scripts/bundle.cjs --check
node frontend-kit/test/test_unit.cjs
PYTHONDONTWRITEBYTECODE=1 python3 -B frontend-kit/helpers/html_inline.py --dry-run
node frontend-kit/test/check_gallery_browser.cjs --out tmp/rtr_ui_kit_check
```
