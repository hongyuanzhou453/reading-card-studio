# 宣传短视频录制（R022）

用代码驱动一个“虚拟鼠标”走完一节课，录成 1080p 横版或 1080×1920 竖版视频。鼠标带光晕和点击波纹，镜头会推近到正在讲的部分，底部有中文字幕，首尾有标题卡。

## 用法

```bash
# 1) 生成演示页（把一节课放进当前模板；输出在 tmp/promo/，不进仓库）
python3 scripts/promo/make_demo_page.py deliverables/web/shelf_companies_v0_1.html \
  "content/private/series/投行变脸/BL-01/demo_lesson.json" tmp/promo/lesson.html
# 2) 录制：场景名 + wide|tall (+ 可选角标)
node scripts/promo/record_demo.cjs bl01 wide --tag "内部样片 · 未发布"
node scripts/promo/record_demo.cjs bl01 tall --tag "内部样片 · 未发布"
# 输出：tmp/promo/out/bl01_wide.mp4、bl01_tall.mp4
```

需要在沙箱外运行（Chrome + ffmpeg）。

## 文件

- `stage.html` / `stage.js`：舞台。窗口框、鼠标、镜头缩放、字幕、标题卡。
- `record_demo.cjs`：本地 HTTP 服务 + Playwright + Chrome 屏幕流 → ffmpeg H.264。
- `scenes/<名字>.cjs`：每条视频一个脚本。可用动作：
  - `move(选择器)`：鼠标沿弧线移过去
  - `click(选择器)`：真实点击，带波纹
  - `zoom(选择器, 倍数)`：镜头推近；`zoom(null, 1)` 拉回
  - `scroll(选择器, 距顶)`：页面滚动
  - `cap(字幕)`：显示字幕；`cap(null)` 收起
  - `card({k, h, p})`：标题卡
  - `wait(ms)`：停留
- 选择器写法：`".choice@1"` 表示第 2 个匹配，`".ph|ate into"` 表示包含这段文字的元素。

## 规则

- 封面卡和标题卡不出现评级和目标价数字（D-020）。
- 未批准的材料必须加 `--tag "内部样片 · 未发布"`，并且不对外发布。
- 字幕一句一个点，不超过 18 个字；用 `<b>` 标出关键词。
