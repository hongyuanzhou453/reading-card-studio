// PNG 导出：621×828 @ 2x → 1242×1656（小红书 3:4）
// 依赖 vendor/html-to-image.js（全局 htmlToImage）
/* global htmlToImage, rcsApplyNumbering */

const RCS_CARD_W = 621;
const RCS_CARD_H = 828;

// eslint-disable-next-line no-unused-vars
function rcsSlug(s) {
  return String(s || 'card')
    .toLowerCase()
    .replace(/[^a-z0-9一-龥]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'card';
}

function rcsDownload(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function rcsDownloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// 不用 htmlToImage.toPng：其内部 img.decode() 在部分环境会挂起。
// 改走 toSvg → <img> onload → canvas 2x 光栅化，稳定且矢量文字 2x 清晰。
const RCS_RASTER_TIMEOUT_MS = 20_000;

async function rcsCardToPng(cardEl) {
  if (!cardEl || !cardEl.isConnected) throw new Error('卡片已从页面移除，导出中止');
  const svg = await htmlToImage.toSvg(cardEl, {
    width: RCS_CARD_W,
    height: RCS_CARD_H,
    style: { margin: '0', transform: 'none' },
  });
  const img = new Image();
  // 加超时：光栅化卡住时必须抛错，否则 finally 里的页码恢复永远不执行
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`光栅化超时（${RCS_RASTER_TIMEOUT_MS / 1000}s）`)), RCS_RASTER_TIMEOUT_MS);
    img.onload = () => { clearTimeout(t); resolve(); };
    img.onerror = () => { clearTimeout(t); reject(new Error('SVG 光栅化失败')); };
    img.src = svg;
  });
  const canvas = document.createElement('canvas');
  canvas.width = RCS_CARD_W * 2;
  canvas.height = RCS_CARD_H * 2;
  canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/png');
}

// eslint-disable-next-line no-unused-vars
async function rcsExportCard(cardEl, filename) {
  cardEl.classList.add('is-exporting'); // 隐藏编辑态虚线框与光标
  try {
    rcsDownload(await rcsCardToPng(cardEl), filename);
  } finally {
    cardEl.classList.remove('is-exporting');
  }
}

// ---------- 纯原生零依赖 ZIP 归档生成器 ----------
// PNG 图像内部已是 Deflate 压缩，此处走 STORE 模式打包，速度极快且零外部 npm 依赖
const RCS_CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = ((c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1));
  }
  RCS_CRC32_TABLE[i] = c >>> 0;
}

function rcsCrc32(uint8Array) {
  let crc = 0xffffffff;
  for (let i = 0; i < uint8Array.length; i++) {
    crc = (crc >>> 8) ^ RCS_CRC32_TABLE[(crc ^ uint8Array[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function rcsDataUrlToUint8Array(dataUrl) {
  const base64 = dataUrl.split(',')[1];
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// files: Array<{ name: string, data: Uint8Array }>
// 返回 Blob (application/zip)
// eslint-disable-next-line no-unused-vars
function rcsCreateZip(files) {
  const enc = new TextEncoder();
  const fileEntries = [];
  let offset = 0;

  for (const { name, data } of files) {
    const nameBytes = enc.encode(name);
    const dataBytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    const crc = rcsCrc32(dataBytes);
    const size = dataBytes.length;

    // DOS 时间戳 (当前时间)
    const d = new Date();
    const dosTime = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
    const dosDate = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;

    // Local file header: 30 bytes + name length
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const view = new DataView(localHeader.buffer);
    view.setUint32(0, 0x04034b50, true); // signature
    view.setUint16(4, 20, true);         // version needed
    view.setUint16(6, 0x0800, true);     // flags (UTF-8)
    view.setUint16(8, 0, true);          // compression (0 = STORE)
    view.setUint16(10, dosTime, true);
    view.setUint16(12, dosDate, true);
    view.setUint32(14, crc, true);
    view.setUint32(18, size, true);      // compressed size
    view.setUint32(22, size, true);      // uncompressed size
    view.setUint16(26, nameBytes.length, true);
    view.setUint16(28, 0, true);         // extra field length
    localHeader.set(nameBytes, 30);

    fileEntries.push({
      nameBytes,
      dataBytes,
      crc,
      size,
      dosTime,
      dosDate,
      offset,
      localHeader,
    });

    offset += localHeader.length + size;
  }

  // Central Directory
  const centralRecords = [];
  let cdSize = 0;
  for (const entry of fileEntries) {
    const cdRecord = new Uint8Array(46 + entry.nameBytes.length);
    const view = new DataView(cdRecord.buffer);
    view.setUint32(0, 0x02014b50, true); // signature
    view.setUint16(4, 20, true);         // version made by
    view.setUint16(6, 20, true);         // version needed
    view.setUint16(8, 0x0800, true);     // flags (UTF-8)
    view.setUint16(10, 0, true);         // compression
    view.setUint16(12, entry.dosTime, true);
    view.setUint16(14, entry.dosDate, true);
    view.setUint32(16, entry.crc, true);
    view.setUint32(20, entry.size, true);
    view.setUint32(24, entry.size, true);
    view.setUint16(28, entry.nameBytes.length, true);
    view.setUint16(30, 0, true);         // extra length
    view.setUint16(32, 0, true);         // comment length
    view.setUint16(34, 0, true);         // disk number start
    view.setUint16(36, 0, true);         // internal attrs
    view.setUint32(38, 0, true);         // external attrs
    view.setUint32(42, entry.offset, true); // local header offset
    cdRecord.set(entry.nameBytes, 46);

    centralRecords.push(cdRecord);
    cdSize += cdRecord.length;
  }

  // End of Central Directory (EOCD): 22 bytes
  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(4, 0, true);        // disk number
  eocdView.setUint16(6, 0, true);        // disk with CD
  eocdView.setUint16(8, fileEntries.length, true);  // entries on disk
  eocdView.setUint16(10, fileEntries.length, true); // total entries
  eocdView.setUint32(12, cdSize, true);  // CD size
  eocdView.setUint32(16, offset, true);  // CD offset
  eocdView.setUint16(20, 0, true);       // comment length

  const blobParts = [];
  for (const entry of fileEntries) {
    blobParts.push(entry.localHeader);
    blobParts.push(entry.dataBytes);
  }
  for (const cd of centralRecords) {
    blobParts.push(cd);
  }
  blobParts.push(eocd);

  return new Blob(blobParts, { type: 'application/zip' });
}

// 批量导出 ZIP 打包：一键下载包含全部卡片的 .zip 文件，避免触发浏览器多文件拦截弹窗
// eslint-disable-next-line no-unused-vars
async function rcsExportZip(container, titleSlug, mode, onProgress) {
  rcsApplyNumbering(container, mode);
  const cards = Array.from(container.querySelectorAll('.card'))
    .filter((c) => mode === 'full' || c.dataset.set !== 'full');
  const prefix = mode === 'full' ? 'full' : 'pub';
  const files = [];

  for (let i = 0; i < cards.length; i++) {
    onProgress && onProgress(i + 1, cards.length);
    if (!container.contains(cards[i])) throw new Error('卡片已被重新渲染，导出中止（请勿在导出时重新排版）');
    const card = cards[i];
    card.classList.add('is-exporting');
    let dataUrl;
    try {
      dataUrl = await rcsCardToPng(card);
    } finally {
      card.classList.remove('is-exporting');
    }
    const name = `${prefix}-${String(i + 1).padStart(2, '0')}-${card.dataset.kind}-${titleSlug}.png`;
    files.push({ name, data: rcsDataUrlToUint8Array(dataUrl) });
  }

  const zipBlob = rcsCreateZip(files);
  const zipName = `${mode === 'full' ? '完整版' : '公开套图'}-${cards.length}张-${titleSlug}.zip`;
  rcsDownloadBlob(zipBlob, zipName);
  return cards.length;
}

// mode: 'public'（不含答案卡）| 'full'（含答案卡）
// 两套各自从 01 开始连续编号——导出前按 mode 重排页码。
// eslint-disable-next-line no-unused-vars
async function rcsExportSet(container, titleSlug, mode, onProgress) {
  rcsApplyNumbering(container, mode);
  const cards = Array.from(container.querySelectorAll('.card'))
    .filter((c) => mode === 'full' || c.dataset.set !== 'full');
  const prefix = mode === 'full' ? 'full' : 'pub';
  for (let i = 0; i < cards.length; i++) {
    onProgress && onProgress(i + 1, cards.length);
    // 卡片被重新渲染过就中止，避免导出一半是旧版、一半是新版
    if (!container.contains(cards[i])) throw new Error('卡片已被重新渲染，导出中止（请勿在导出时重新排版）');
    const name = `${prefix}-${String(i + 1).padStart(2, '0')}-${cards[i].dataset.kind}-${titleSlug}.png`;
    // eslint-disable-next-line no-await-in-loop
    await rcsExportCard(cards[i], name);
    // 给浏览器下载队列留间隔，避免多文件下载被吞
    // eslint-disable-next-line no-await-in-loop
    await new Promise((r) => setTimeout(r, 450));
  }
  return cards.length;
}

// Web Share API 批量存图至系统相册（手机端/移动端免去解压 ZIP）
// eslint-disable-next-line no-unused-vars
async function rcsShareOrSaveDeck(files, title = '精读卡片套图') {
  if (typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const fileObjects = files.map((f) => new File([f.data], f.name, { type: 'image/png' }));
      if (navigator.canShare({ files: fileObjects })) {
        await navigator.share({
          title,
          text: `Reading Card Studio · ${title}`,
          files: fileObjects,
        });
        return { shared: true };
      }
    } catch (err) {
      if (err.name !== 'AbortError') console.warn('Web Share 失败，降级为 ZIP:', err);
    }
  }
  return { shared: false };
}

// 竖向长图无损拼接导出：将卡片直接拼接为小红书/知乎信息流长图
// eslint-disable-next-line no-unused-vars
async function rcsExportLongStrip(container, titleSlug, onProgress) {
  if (typeof rcsApplyNumbering === 'function') {
    rcsApplyNumbering(container, 'public');
  }
  const cards = Array.from(container.querySelectorAll('.card'))
    .filter((c) => c.dataset.set !== 'full'); // 默认拼接公开套图
  if (!cards.length) throw new Error('没有可供拼接的卡片');

  const isDarkTheme = cards[0]?.dataset.theme === 'bloomberg';
  const stripBg = isDarkTheme ? '#11161b' : '#f7f4ed';

  const cardImages = [];
  for (let i = 0; i < cards.length; i++) {
    onProgress && onProgress(i + 1, cards.length);
    if (!container.contains(cards[i])) throw new Error('卡片已被重新渲染，导出中止');
    const card = cards[i];
    card.classList.add('is-exporting');
    let dataUrl;
    try {
      dataUrl = await rcsCardToPng(card);
    } finally {
      card.classList.remove('is-exporting');
    }
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('长图单张载入失败'));
      img.src = dataUrl;
    });
    cardImages.push(img);
  }

  if (typeof rcsStitchCardBitmaps !== 'function') {
    throw new Error('未加载长图拼接引擎 briefing.js');
  }

  const masterCanvas = await rcsStitchCardBitmaps(cardImages, {
    width: RCS_CARD_W * 2,
    height: RCS_CARD_H * 2,
    gap: 32,
    padding: 36,
    bg: stripBg,
  });

  if (masterCanvas && typeof masterCanvas.toDataURL === 'function') {
    const stripDataUrl = masterCanvas.toDataURL('image/png');
    const filename = `长图条-${cards.length}张-${titleSlug || 'deck'}.png`;
    rcsDownload(stripDataUrl, filename);
  }

  return { count: cards.length, canvas: masterCanvas };
}

// 双语精读执行简报 Markdown 导出
// eslint-disable-next-line no-unused-vars
function rcsExportExecutiveBriefing(data, article, titleSlug) {
  if (typeof rcsGenerateExecutiveBriefing !== 'function') {
    throw new Error('未加载执行简报引擎 briefing.js');
  }
  const md = rcsGenerateExecutiveBriefing(data, article);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const filename = `双语执行简报-${titleSlug || 'briefing'}.md`;
  rcsDownloadBlob(blob, filename);
  return md;
}
