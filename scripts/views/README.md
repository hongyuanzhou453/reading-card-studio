# scripts/views · 智润讲座的买方判断

把 `/Volumes/NAMEZY/智润` 里的讲座音频转成带时间戳的转写稿，抽出买方判断（view/v1），再和研报因素表配对。规范见 [view/v1](../../docs/specs/view_v1.md)。智润课程按 [D-024](../../docs/decisions/D-024-zhirun-into-eng-cloud-asr.md) 并入英语练习室作素材层；它是付费课程，所有产物只放 `content/private/views/`（R0z，内部用）。

命令都从 English 仓库根目录运行。智润文件夹只读；换盘后用 `--zhirun-root` 或环境变量 `ZHIRUN_ROOT` 指新路径。

| 脚本 | 做什么 | 依赖 |
|---|---|---|
| `build_manifest.py` | 扫描智润文件夹，写 `manifest.json`：每段音频的 id、实体、时长、指纹、优先级（P1 研报库覆盖好的公司，P2 其他公司与市场评论，P3 基础课） | python3、ffprobe |
| `transcribe_gemini.py` | **默认转写**（D-024）：Gemini 语音转写模型 `gemini-3.5-transcribe`，词级时间戳，20 分钟一段、在停顿处切开；可续跑，原始回复缓存在 `tmp/views/gemini/`；`--alt` 写比对副本；`--engine prompt`／`cli` 是通用模型的备用做法 | python3 标准库、ffmpeg、`GEMINI_API_KEY` |
| `transcribe_dashscope.py` | 千问 Qwen3-ASR（阿里云百炼）整段转写：上传到百炼临时存储、异步任务、句级时间戳；也可选 fun-asr | python3 标准库、ffmpeg、`DASHSCOPE_API_KEY` |
| `import_transcript.py` | 导入别的工具导出的文稿或字幕（百度网盘、飞书妙记、剪映……）：SRT、VTT、LRC、带时间的 TXT／Word、JSON；`--id auto` 按文件名找讲座 | python3 标准库 |
| `tx_common.py`、`zh_norm.py` | 上面三个脚本共用：清单与选择、音频切段、词合成句、HTTP（key 不打印）；比对用的文字规范化（数字、语气词、标点） | — |
| `check_transcripts.py` | 转写稿机械核对：引擎记录、指纹、时间戳顺序、不超过音频长度、语音覆盖率、字速、时间粒度；`--alt` 查比对副本 | python3 |
| `compare_transcripts.py` | 同一音频的两份转写比对：相似度（数字写法、语气词不算差异）、时间漂移、`--terms auto` 术语召回；新引擎验收与抽查用 | python3 |
| `asr_batch.py` | FunASR 本地识别。按 D-024 **不在 Mac 上跑**；只留给 Claude 在云端做金标准与抽查 | ASR 虚拟环境 |
| `list_factor_names.py`、`check_dictionary.py`、`factor_canon.py` | 因素词典：列出全部因素写法、核对词典与实体表；35 个规范因素 | python3 |
| `check_views.py` | 判断行机械核对：字段与枚举、原话在转写稿对应时间段逐字出现、转述长度与重合、两面写条件 | python3 |
| `pair_views.py` | 判断行 × `content/private/series/投行变脸/**/factors.json` 配对，写 `pairs/<实体>.{json,md}` | python3 |

## 转写（D-024：交给云端模型）

```bash
export GEMINI_API_KEY=...                                   # 只放在终端环境变量里；建议用已开通计费的项目
python3 -B scripts/views/transcribe_gemini.py --status
python3 -B scripts/views/transcribe_gemini.py --ids ZR-MKT-10 --alt          # 试点：和金标准比对
python3 -B scripts/views/compare_transcripts.py content/private/views/transcripts/ZR-MKT-10.json \
    content/private/views/transcripts/alt/ZR-MKT-10.gemini-gemini-3.5-transcribe.json --terms auto --min-sim 0.85
python3 -B scripts/views/transcribe_gemini.py --priority P1 --limit 3        # 批量
python3 -B scripts/views/check_transcripts.py
```

- 长线执行交给 Gemini：任务卡 [G-019](../../docs/library/gemini/G-019_智润讲座云端转写_长线.md)。
- 费用（定价页，2026-10）：转写模型约 US$0.005/音频分钟；P1 约 US$15，全部 109 小时约 US$33。免费层的数据可能被用于改进产品。
- 千问：`export DASHSCOPE_API_KEY=...` 后把命令换成 `transcribe_dashscope.py`。百度网盘：导出字幕或带时间的文稿，`import_transcript.py <文件> --id auto --source baidu-netdisk`。
- 金标准：`transcripts/ZR-MU-01..03.json`、`ZR-MKT-10.json`（Claude 云端 FunASR，美光三期另有 57 行判断行）。这四份不替换，别的引擎的结果都用 `--alt`。
- 离线测试（不联网、不要 key）：`python3 -B -m unittest discover -s scripts/views/tests -v`。

## 试点（C-015，2026-10-27）

- 美光三期 ZR-MU-01–03 已转写（Claude 云端 FunASR，标点模型用 ct-punc，按视频音轨解码），并做了金标准判断行 `rows/ZR-MU-0*.json`（57 行）与配对 `pairs/MU.*`。`asr_batch.py` 端到端实跑 ZR-MKT-10：见 C-015 方案第 4 节。
- 注入测试：check_views 对 10 类人为错误（改原话、平移时间、照抄原话当转述、非法极性、两面缺条件、超出音频、重复 id、误读点编号越界、英文术语写成中文、未知实体）全部报错。
- FunASR 虚拟环境（只 Claude 云端用）：`python3 -m venv ~/.venvs/zr-asr && ~/.venvs/zr-asr/bin/pip install torch torchaudio funasr modelscope`；云端实测内存峰值 ct-punc-c 约 3.5 GB、ct-punc 约 5.4 GB。
