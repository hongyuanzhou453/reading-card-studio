#!/usr/bin/env node
'use strict';

const assert = require('assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { spawnSync } = require('child_process');
const C = require('./check_cards.cjs');
const R = require('./render_cards.cjs');
const P = require('./render_poster.cjs');
const snapshot = require('./tokens.json');
const valid = require('./fixtures/valid.json');
const negative = require('./fixtures/invalid_cases.json');
const clone = value => JSON.parse(JSON.stringify(value));
const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const accepted = data => assert.deepEqual(C.checkCards(data), { ok: true, errors: [] });
const reportDir = path.join(C.ROOT, 'tmp/codex_runs/E-047');
const artifacts = path.join(reportDir, 'test-artifacts');
fs.mkdirSync(artifacts, { recursive: true });
const runDir = fs.mkdtempSync(path.join(artifacts, 'run-'));
function patched(base, patches) {
  const data = clone(base);
  for (const patch of patches) {
    const parent = patch.path.slice(0, -1).reduce((v, k) => v[k], data);
    const key = patch.path.at(-1);
    if (patch.op === 'remove') Reflect.deleteProperty(parent, key);
    else { assert.equal(patch.op, 'set'); parent[key] = patch.value; }
  }
  return data;
}
function cli(script, args) {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, script), ...args], { cwd: C.ROOT, encoding: 'utf8', timeout: 10000 });
  if (result.error) throw result.error;
  return result;
}
test('完整虚构样例通过 API 与 CLI', () => {
  accepted(valid);
  const result = cli('check_cards.cjs', [path.join(__dirname, 'fixtures/valid.json')]);
  assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /0 error/);
  assert.equal(valid.institution, '示例银行'); assert.match(valid.source_line, /Example Bank.*Sample Co\./);
});
test('至少14个具名反例，名字唯一', () => {
  assert.ok(negative.cases.length >= 14); assert.equal(new Set(negative.cases.map(c => c.name)).size, negative.cases.length);
});
test('README完整样例与合法fixture一致，本地文档链接有效', () => {
  const readme = fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8');
  const sample = readme.match(/```json\n([\s\S]*?)\n```/);
  assert.ok(sample); assert.deepEqual(JSON.parse(sample[1]), valid);
  for (const link of readme.matchAll(/\]\(([^)]+)\)/g)) assert.ok(fs.existsSync(path.resolve(__dirname, link[1])), link[1]);
});
for (const [i, fixture] of negative.cases.entries()) test(`反例 ${fixture.name}：API + CLI exit 1`, () => {
  const data = patched(valid, fixture.patches), result = C.checkCards(data);
  assert.equal(result.ok, false);
  const expected = result.errors.find(e => e.code === fixture.expected.code && e.field === fixture.expected.field);
  assert.ok(expected, JSON.stringify(result.errors));
  const file = path.join(runDir, `invalid-${String(i + 1).padStart(3, '0')}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
  const command = cli('check_cards.cjs', [file]);
  assert.equal(command.status, 1, command.stderr);
  assert.ok(command.stderr.includes(fixture.expected.field), command.stderr);
  assert.ok(command.stderr.includes(expected.card ? `卡片${expected.card}` : '顶层'), command.stderr);
});
test('顶层与 cards 错误类型可控报错', () => {
  for (const data of [null, [], false, 4, 'text']) assert.equal(C.checkCards(data).ok, false);
  for (const cards of [null, {}, 'six', 6]) assert.equal(C.checkCards({ ...valid, cards }).ok, false);
});
test('JSON语法错误与缺文件 CLI exit 1', () => {
  const file = path.join(runDir, 'malformed.json'); fs.writeFileSync(file, '{');
  assert.equal(cli('check_cards.cjs', [file]).status, 1);
  assert.equal(cli('check_cards.cjs', [path.join(runDir, 'absent.json')]).status, 1);
  assert.equal(cli('check_cards.cjs', []).status, 1);
});
test('无效文案在渲染器创建目录或找浏览器前失败', async () => {
  const input = path.join(runDir, 'invalid-render.json'), out = path.join(runDir, 'must-not-exist');
  fs.writeFileSync(input, JSON.stringify({ ...valid, schema: 'bad' }));
  await assert.rejects(R.render([input, '--out', out]), /schema/);
  assert.equal(fs.existsSync(out), false);
  const command = cli('render_cards.cjs', [input, '--out', out]);
  assert.equal(command.status, 1); assert.equal(fs.existsSync(out), false);
});
test('非法参数不触发浏览器', () => {
  for (const args of [[], ['--out'], ['a', '--out'], ['a', '--bad', 'b'], ['a', 'b'], ['a', '--out', '--oops'], ['a', '--out', 'b', 'c']]) assert.throws(() => R.options(args), /用法/);
  assert.equal(R.options(['/tmp/example.json']).out, '/tmp/cards');
});
test('非空白字符按 Unicode 码点计数', () => {
  assert.equal(C.countChars(' a \t中\n𠀀\r\n'), 3); assert.equal(C.countChars('😀'), 1);
});
const limits = [
  [['cards', 0, 'title'], 22], [['cards', 0, 'contrast', 0], 16], [['cards', 1, 'nodes', 0, 'text'], 20],
  [['cards', 2, 'question'], 40], [['cards', 2, 'options', 0], 15], [['cards', 3, 'text'], 80],
  [['cards', 4, 'en'], 40], [['cards', 4, 'zh'], 30], [['cards', 4, 'example'], 120], [['cards', 5, 'text'], 40], [['post'], 300]
];
for (const [keys, limit] of limits) test(`字数等于上限通过 ${keys.join('.')}=${limit}`, () => {
  const data = patched(valid, [{ op: 'set', path: keys, value: 'x '.repeat(limit) }]);
  if (keys.includes('nodes')) data.cards[1].nodes[0].reason = 'x';
  accepted(data);
});
test('有效日历、月/日比较和闰年', () => {
  assert.equal(C.dateKey('2024-02-29'), 20240229); assert.equal(C.dateKey('2000-02-29'), 20000229);
  assert.equal(C.dateKey('1900-02-29'), null); assert.equal(C.dateKey('2026-04-31'), null);
  assert.equal(C.dateKey('2026-01'), C.dateKey('2026-01-01'));
  const data = clone(valid); data.cards[1].nodes[1].date = '2026-01-02'; accepted(data);
});
for (const grade of C.GRADES) test(`等级 ${grade} 的逻辑转向门槛`, () => {
  const data = clone(valid); data.grade = grade; data.cards[1].nodes.forEach(n => { n.stance = 'headwind'; });
  const result = C.checkCards(data);
  if (grade.startsWith('L')) assert.ok(result.errors.some(e => e.code === 'turn' && e.message === '时间线没有逻辑转向'));
  else accepted(data);
});
// R024: L3 two-sided node.
const twoSided = (data, grade) => { data.grade = grade; data.cards[1].nodes.forEach(n => { n.stance = 'headwind'; }); data.cards[1].nodes[1].stance = 'neutral'; data.cards[1].nodes[1].condition = '短期可能增收，长期或伤稀缺'; return data; };
test('L3 两面节点（condition）成立', () => accepted(twoSided(clone(valid), 'L3')));
for (const grade of ['L1', 'L2']) test(`${grade} 不接受两面节点代替转向`, () => assert.ok(C.checkCards(twoSided(clone(valid), grade)).errors.some(e => e.code === 'turn')));
test('L3 只有两面节点、没有表态节点不成立', () => { const data = twoSided(clone(valid), 'L3'); data.cards[1].nodes.forEach(n => { n.stance = 'neutral'; }); assert.ok(C.checkCards(data).errors.some(e => e.code === 'turn')); });
test('condition 只能在 neutral 节点', () => { const data = clone(valid); data.cards[1].nodes[0].stance = 'headwind'; data.cards[1].nodes[0].condition = '两面'; assert.ok(C.checkCards(data).errors.some(e => e.code === 'condition')); });
test('condition 超过30字报错', () => { const data = twoSided(clone(valid), 'L3'); data.cards[1].nodes[1].condition = '长'.repeat(31); assert.ok(C.checkCards(data).errors.some(e => e.code === 'length')); });
test('渲染两面节点显示 Two edges', () => { const timelineHtml = data => R.buildHtml(data)[1].html; assert.ok(timelineHtml(twoSided(clone(valid), 'L3')).includes('↕ Two edges')); assert.ok(!timelineHtml(clone(valid)).includes('↕ Two edges')); });
for (const stance of ['tailwind', 'manageable', 'easing']) test(`${stance} + headwind 构成转向`, () => {
  const data = clone(valid); data.cards[1].nodes[0].stance = stance; data.cards[1].nodes[2].stance = 'neutral'; accepted(data);
});
test('5节点上限通过', () => {
  const data = clone(valid); data.cards[1].nodes.push({ date: '2026-09', text: '需求仍稳', reason: '需求', stance: 'tailwind' }, { date: '2026-10', text: '判断维持', reason: '维持', stance: 'neutral' }); accepted(data);
});
test('T01–T20 必须来自 traps.md', () => {
  assert.equal(C.trapCodes().size, 20);
  for (const trap of C.trapCodes()) { const data = clone(valid); data.cards[3].trap = trap; accepted(data); }
});
test('同节点的“该行”或中文机构名允许评级及价格', () => {
  for (const credit of ['该行', valid.institution]) {
    const data = clone(valid); Object.assign(data.cards[1].nodes[0], { text: `${credit}维持Buy，32港元`, reason: '维持' }); accepted(data);
  }
});
test('同卡跨字段归属有效，其他卡不能代替归属', () => {
  const data = clone(valid); data.cards[2].question = '该行维持什么评级？'; data.cards[2].options[0] = 'Buy'; accepted(data);
  data.cards[2].question = '维持什么评级？'; data.cards[3].text = '该行观点'; assert.ok(C.checkCards(data).errors.some(e => e.code === 'attribution' && e.card === 3));
});
test('所有非封面卡都执行归属检查', () => {
  for (const [i, key] of [[2, 'question'], [3, 'text'], [4, 'example'], [5, 'text']]) {
    const data = clone(valid); data.cards[i][key] = '该行维持Buy'; accepted(data);
  }
});
test('英文评级忽略大小写且不误伤 buyer / seller', () => {
  for (const word of ['buy', 'SELL', 'overWEIGHT', 'UNDERweight']) assert.ok(C.financial(word));
  for (const word of ['buyer', 'seller', 'buyback', 'shellfish']) assert.equal(C.financial(word), false);
});
test('目标价数字覆盖小数、千分位、前后币种；按卡定义要求紧挨', () => {
  for (const text of ['HK$32.50', '1,200美元', 'usd32', '目标价维持']) assert.ok(C.financial(text));
  assert.equal(C.financial('32 USD'), false);
});
test('归属不豁免投资建议说法', () => {
  const data = clone(valid); data.cards[3].text = '该行建议买入'; assert.ok(C.checkCards(data).errors.some(e => e.code === 'advice'));
});
test('非空白字符串之外的节点内容不被静默接受', () => {
  for (const key of ['text', 'reason', 'date']) {
    const data = clone(valid); data.cards[1].nodes[0][key] = { text: 'not a string' }; assert.equal(C.checkCards(data).ok, false);
  }
});
function sourceTokens(html) {
  const values = {};
  for (const root of html.matchAll(/:root\s*\{([^}]*)\}/g)) {
    for (const match of root[1].matchAll(/(--[a-z-]+)\s*:\s*([^;]+);/g)) values[match[1]] = match[2].trim();
  }
  return values;
}
function assertTokens(html) {
  const actual = sourceTokens(html);
  for (const [name, value] of Object.entries(snapshot.tokens)) assert.equal(value, actual[name], `请同步 scripts/cards/tokens.json：${name} 与 ${snapshot.source} 不一致`);
}
test('14个令牌快照与 shelf_page.html 当前值完全一致', () => {
  assert.equal(Object.keys(snapshot.tokens).length, 14); assert.equal(snapshot.copied_at, '2026-10-22');
  assertTokens(fs.readFileSync(path.join(C.ROOT, snapshot.source), 'utf8'));
});
test('上游令牌漂移时测试失败并提示同步', () => {
  const source = fs.readFileSync(path.join(C.ROOT, snapshot.source), 'utf8');
  assert.throws(() => assertTokens(source.replace('--company: #6b2d5c', '--company: #000000')), /请同步 scripts\/cards\/tokens.json/);
});
const htmlFiles = R.buildHtml(valid);
test('恰好6份确定文件名与尺寸的HTML', () => {
  assert.equal(htmlFiles.length, 6); assert.deepEqual(htmlFiles.map(f => f.html_file), C.TYPES.map((t, i) => `0${i + 1}-${t}.html`));
  for (const file of htmlFiles) {
    assert.match(file.html, /width: 1242px; height: 1656px/); assert.match(file.html, /width=1242/);
    fs.writeFileSync(path.join(runDir, file.html_file), file.html);
  }
});
test('每张HTML带来源、固定免责、pending角标和家族信息', () => {
  for (const file of htmlFiles) {
    const body = file.html.split('<body')[1];
    for (const text of [R.DISCLAIMER, R.PENDING, R.escape(valid.source_line), valid.shelf_code, R.escape(valid.shelf_name)]) assert.ok(body.includes(text));
    assert.match(body, /data-family="companies"/); assert.match(body, /class="source"/);
  }
});
test('approved 无内部角标；macro 用宏观令牌', () => {
  const data = clone(valid); data.approval = 'approved'; data.family = 'macro';
  for (const file of R.buildHtml(data)) {
    assert.equal(file.html.includes(R.PENDING), false); assert.match(file.html, /data-family="macro"/);
    assert.match(file.html, /body\[data-family="macro"\].*--family: var\(--macro\)/);
  }
});
test('生成HTML包含令牌原值和本地中文字体回退', () => {
  for (const [key, value] of Object.entries(snapshot.tokens)) assert.ok(htmlFiles[0].html.includes(`${key}: ${value};`));
  for (const key of ['--font-ui', '--font-serif', '--font-mono']) assert.ok(R.withChinese(snapshot.tokens[key]).includes('"PingFang SC"'));
  assert.match(R.css(), /\.source \{ font: .*var\(--card-mono\)/);
});
test('小测不暴露答案索引，答案卡显示正确字母与trap', () => {
  const quizBody = htmlFiles[2].html.split('<body')[1], answerBody = htmlFiles[3].html.split('<body')[1];
  assert.equal(quizBody.includes('answer_index'), false); assert.equal(quizBody.includes('answer-letter'), false);
  for (const letter of ['A', 'B', 'C']) assert.ok(quizBody.includes(`>${letter}</span>`));
  assert.match(answerBody, /data-field="cards\[2\].answer_index">B<\/p>/); assert.ok(answerBody.includes(valid.cards[3].trap));
  for (const index of [0, 2]) { const data = clone(valid); data.cards[2].answer_index = index; assert.ok(R.buildHtml(data)[3].html.includes(`answer_index">${'ABC'[index]}</p>`)); }
});
test('reason高亮、方向符号与入口文案', () => {
  for (const node of valid.cards[1].nodes) assert.ok(htmlFiles[1].html.includes(`>${node.reason}</mark>`));
  for (const [stance, label] of Object.entries(R.DIRECTIONS)) {
    const data = clone(valid); data.grade = 'A'; data.cards[1].nodes[0].stance = stance;
    assert.ok(R.buildHtml(data)[1].html.includes(`>${label}</span>`));
  }
  assert.ok(htmlFiles[5].html.includes('3 道题 · 15 分钟'));
});
test('没有按方向写红绿规则、图片或网络资源', () => {
  for (const file of htmlFiles) {
    assert.doesNotMatch(file.html, /<img|<script|<link|@font-face|@import|(?:src|href)=["']https?:/i);
    assert.doesNotMatch(file.html, /#1f7a4a|#a83b2e|\bred\b|\bgreen\b/i);
    assert.ok(file.html.includes('Content-Security-Policy')); assert.ok(file.html.includes('default-src &#39;none&#39;'));
  }
});
test('所有数据转义，不能注入HTML或替换固定免责句', () => {
  const data = clone(valid); data.cards[0].title = '<b> & "问题"？'; data.cards[4].example = '</p><script>x</script>';
  data.disclaimer = 'Other text'; const files = R.buildHtml(data);
  assert.ok(files[0].html.includes('&lt;b&gt; &amp; &quot;问题&quot;？'));
  assert.ok(files[4].html.includes('&lt;script&gt;')); assert.doesNotMatch(files[4].html, /<script>/);
  for (const f of files) { assert.ok(f.html.includes(R.DISCLAIMER)); assert.equal(f.html.includes('Other text'), false); }
});
test('buildHtml 自己也拦截非法文案', () => { assert.throws(() => R.buildHtml({ ...valid, grade: 'D' }), /grade/); });
test('品牌配置只有一处入口，六张卡顶部显示同一账号名', () => {
  const brand = R.readBrand();
  assert.equal(typeof brand.handle, 'string'); assert.equal(typeof brand.status, 'string'); assert.equal(typeof brand.note, 'string');
  for (const file of R.buildHtml(valid)) {
    const header = file.html.match(/<header[\s\S]*?<\/header>/)[0];
    assert.equal(header.includes('data-field="brand.handle"'), Boolean(brand.handle));
    if (brand.handle) assert.ok(header.includes(`>${R.escape(brand.handle)}</span>`));
    assert.ok(header.includes(R.PENDING));
  }
});
test('账号名为空或只有空白时完全不输出水印节点', () => {
  for (const handle of ['', ' \n\t']) for (const file of R.buildHtml(valid, { handle })) {
    assert.equal(file.html.includes('data-field="brand.handle"'), false);
    assert.ok(file.html.includes(R.PENDING));
  }
});
test('品牌文字转义，品牌待定状态不改变卡片的审批角标', () => {
  const brand = { handle: '<b> A & "B" </b>', status: 'pending', note: '仅供配置，不显示' };
  for (const file of R.buildHtml({ ...valid, approval: 'approved' }, brand)) {
    assert.ok(file.html.includes(R.escape(brand.handle))); assert.doesNotMatch(file.html, /<b>/);
    assert.equal(file.html.includes(brand.note), false); assert.equal(file.html.includes(R.PENDING), false);
  }
});
test('品牌handle类型错误直接报错，不静默变成对象或数字', () => {
  for (const brand of [null, [], {}, { handle: 0 }, { handle: false }]) {
    assert.throws(() => R.buildHtml(valid, brand), /brand.json/);
    assert.throws(() => P.buildHtml(fs.readFileSync(P.INPUT, 'utf8'), brand), /brand.json/);
  }
});
const trapsMarkdown = fs.readFileSync(P.INPUT, 'utf8');
test('海报从四张Markdown表准确读出20条和五个字段', () => {
  const rows = P.parseTraps(trapsMarkdown);
  assert.equal(rows.length, 20); assert.deepEqual(rows.map(row => row.id), Array.from(C.trapCodes()));
  for (const row of rows) { assert.deepEqual(Object.keys(row), P.KEYS); for (const key of P.KEYS) assert.ok(row[key].trim()); }
  assert.deepEqual(rows[0], { id: 'T01', en: 'Slower growth is not a fall', zh: '增速放缓不等于下降', question: '这是增速还是总量？是否仍大于零？', signals: 'slowed, slipped, eased' });
  assert.equal(rows[19].id, 'T20'); assert.equal(rows[19].zh, '评级、目标价不等于事实');
});
test('海报解析支持CRLF、对齐分隔符和转义竖线', () => {
  const markdown = trapsMarkdown.replace(/\|---\|/g, '|:---:|').replace('slowed, slipped, eased', 'slowed \\| eased').replace(/\n/g, '\r\n');
  const rows = P.parseTraps(markdown); assert.equal(rows.length, 20); assert.equal(rows[0].signals, 'slowed | eased');
});
test('海报表头损坏、分隔符缺失、行列损坏必须报错', () => {
  const first = trapsMarkdown.split('\n').find(line => line.startsWith('| T01 |'));
  for (const markdown of [
    trapsMarkdown.replace('| 英文名 |', '| 英文名称 |'),
    trapsMarkdown.replace('|---|---|---|---|---|---|', '|---|---|'),
    trapsMarkdown.replace('|---|---|---|---|---|---|\n', ''),
    trapsMarkdown.replace(first, first.slice(0, -1)),
    trapsMarkdown.replace(first, `${first} 多一列 |`),
    trapsMarkdown.replace(first, '| T01 | 名称 |'),
    first,
    '| 编号 | 英文名 | 中文名 | 检查问题 | 常见信号词 | 现有课程 |'
  ]) assert.throws(() => P.parseTraps(markdown), /误读表解析失败/);
});
test('海报19或21条、编号重复、越界、错序全部拒绝', () => {
  const lines = trapsMarkdown.split('\n'), first = lines.find(line => line.startsWith('| T01 |'));
  for (const markdown of [
    lines.filter(line => !line.startsWith('| T20 |')).join('\n'),
    trapsMarkdown.replace(first, `${first}\n${first}`),
    trapsMarkdown.replace('| T02 |', '| T01 |'),
    trapsMarkdown.replace('| T20 |', '| T21 |'),
    trapsMarkdown.replace('| T01 |', '| T02 |').replace('| T02 | Percentage', '| T01 | Percentage')
  ]) assert.throws(() => P.parseTraps(markdown), /误读表解析失败/);
});
test('海报五个必填字段任意为空均报错', () => {
  const first = trapsMarkdown.split('\n').find(line => line.startsWith('| T01 |'));
  const cells = first.split('|');
  for (let i = 1; i <= 5; i++) {
    const broken = [...cells]; broken[i] = ' ';
    assert.throws(() => P.parseTraps(trapsMarkdown.replace(first, broken.join('|'))), /误读表解析失败/);
  }
  for (const value of ['', null, {}, '不是表格']) assert.throws(() => P.parseTraps(value), /误读表解析失败/);
});
test('坏表的海报CLI退出1，且不创建目录、不寻找浏览器', () => {
  const source = fs.readFileSync(path.join(__dirname, 'render_poster.cjs'), 'utf8');
  const script = path.join(runDir, 'invalid-poster.cjs'), out = path.join(runDir, 'invalid-poster-out');
  fs.writeFileSync(script, source.replace("const C = require('./check_cards.cjs');", `const C = require(${JSON.stringify(path.join(__dirname, 'check_cards.cjs'))});`)
    .replace("const R = require('./render_cards.cjs');", `const R = require(${JSON.stringify(path.join(__dirname, 'render_cards.cjs'))}); R.playwright = () => { throw Error('不应寻找浏览器'); };`)
    .replace("const SNAPSHOT = require('./tokens.json');", `const SNAPSHOT = require(${JSON.stringify(path.join(__dirname, 'tokens.json'))});`)
    .replace("fs.readFileSync(opt.input, 'utf8')", "'不是表格'"));
  const result = cli(script, ['--out', out]);
  assert.equal(result.status, 1); assert.match(result.stderr, /误读表解析失败/);
  assert.doesNotMatch(result.stderr, /不应寻找浏览器/); assert.equal(fs.existsSync(out), false);
});
const posterFiles = P.buildHtml(trapsMarkdown);
test('两张海报固定分组、尺寸、标题、五个原文字段与免责', () => {
  assert.deepEqual(posterFiles.map(file => file.png_file), ['traps-T01-T10.png', 'traps-T11-T20.png']);
  const rows = P.parseTraps(trapsMarkdown);
  for (const [i, file] of posterFiles.entries()) {
    assert.equal(file.ids.length, 10); assert.equal((file.html.match(/class="trap-entry"/g) || []).length, 10);
    assert.match(file.html, /width: 1242px; height: 1656px/); assert.ok(file.html.includes(`20 种误读 · ${i + 1}/2`));
    assert.ok(file.html.includes(R.DISCLAIMER));
    for (const row of rows.slice(i * 10, (i + 1) * 10)) for (const value of Object.values(row)) assert.ok(file.html.includes(R.escape(value)), `${row.id}: ${value}`);
    for (const row of rows.slice((1 - i) * 10, (2 - i) * 10)) assert.equal(file.html.includes(`data-field="traps.${row.id}"`), false);
    fs.writeFileSync(path.join(runDir, file.html_file), file.html);
  }
});
test('海报账号名在底部，空值隐藏；数据转义且不加载外部资源', () => {
  const brand = { handle: '<script> & "账号"' };
  for (const file of P.buildHtml(trapsMarkdown.replace('Slower growth is not a fall', '<b>fall</b>'), brand)) {
    assert.match(file.html, /<footer[^>]*>[\s\S]*data-field="brand.handle"/);
    assert.ok(file.html.includes(R.escape(brand.handle))); assert.doesNotMatch(file.html, /<script|<b>|<img|<link|@font-face|@import|(?:src|href)=["']https?:/i);
    for (const [key, value] of Object.entries(snapshot.tokens)) assert.ok(file.html.includes(`${key}: ${value};`));
  }
  assert.ok(P.buildHtml(trapsMarkdown.replace('Slower growth is not a fall', '<b>fall</b>'))[0].html.includes('&lt;b&gt;fall&lt;/b&gt;'));
  for (const handle of ['', ' \t\n']) for (const file of P.buildHtml(trapsMarkdown, { handle })) assert.equal(file.html.includes('data-field="brand.handle"'), false);
});
test('海报参数固定源文件，默认私有输出，拒绝额外参数', () => {
  assert.equal(P.options([]).input, P.INPUT); assert.equal(P.options([]).out, P.OUTPUT);
  assert.equal(P.options(['--out', runDir]).out, runDir);
  for (const args of [['bad.md'], ['--out'], ['--out', '--bad'], ['--bad', runDir], ['--out', runDir, 'extra']]) assert.throws(() => P.options(args), /用法/);
});
test('海报拼图为离线2×1，尺寸1242×828', () => {
  const html = P.contactHtml([Buffer.from('first'), Buffer.from('second')]);
  assert.equal((html.match(/<img /g) || []).length, 2); assert.match(html, /repeat\(2,621px\)/);
  assert.match(html, /width:1242px;height:828px/); assert.match(html, /data:image\/png;base64,/);
  assert.throws(() => P.contactHtml([]), /恰好 2 张/);
});
function measure({ rect, scrollHeight = 100, clientHeight = 100, scrollWidth = 100, clientWidth = 100, textRect } = {}) {
  const box = (left, top, width, height) => ({ left, top, right: left + width, bottom: top + height, width, height });
  const frame = box(0, 0, 1242, 1656), inside = box(10, 10, 100, 100);
  const root = { textContent: 'value', className: 'card', tagName: 'ARTICLE', childNodes: [], scrollHeight: 1656, clientHeight: 1656, scrollWidth: 1242, clientWidth: 1242, getBoundingClientRect: () => frame, closest: () => null };
  const child = { textContent: 'value', className: '', tagName: 'P', parentElement: root, scrollHeight, clientHeight, scrollWidth, clientWidth, getBoundingClientRect: () => rect || inside, getAttribute: () => 'cards[0].title', childNodes: textRect ? [{ nodeType: 3, textContent: 'value' }] : [] };
  child.closest = () => child; root.querySelectorAll = () => [child];
  const document = { querySelector: () => root, createRange: () => ({ selectNodeContents() {}, getClientRects: () => [textRect] }) };
  return vm.runInNewContext(`(${R.inspectLayout.toString()})()`, { document, getComputedStyle: () => ({ display: 'block' }) });
}
test('溢出算法：正常卡尺寸且无溢出', () => { const m = measure(); assert.equal(m.width, 1242); assert.equal(m.height, 1656); assert.equal(m.overflow, false); });
test('溢出算法：自身竖向scroll溢出，精确字段', () => { const m = measure({ scrollHeight: 101 }); assert.ok(m.overflow_fields.some(f => f.field === 'cards[0].title' && f.reason === 'scrollHeight>clientHeight')); });
test('溢出算法：横向scroll溢出', () => { assert.ok(measure({ scrollWidth: 101 }).overflow_fields.some(f => f.reason === 'scrollWidth>clientWidth')); });
test('溢出算法：包围盒超出卡片', () => { assert.ok(measure({ rect: { left: 0, top: 1600, right: 100, bottom: 1700 } }).overflow_fields.some(f => f.reason === 'bounding_box_outside_card')); });
test('溢出算法：文字超出自身容器', () => { assert.ok(measure({ textRect: { left: 10, top: 10, right: 140, bottom: 40 } }).overflow_fields.some(f => f.reason === 'text_outside_container')); });
test('字体报告使用CDP实际字体，不把CSS字体栈当作实际字体', async () => {
  const calls = [];
  const session = { async send(name) { calls.push(name); if (name === 'DOM.getDocument') return { root: { nodeId: 1 } }; if (name === 'DOM.querySelectorAll') return { nodeIds: [2] }; if (name === 'CSS.getPlatformFontsForNode') return { fonts: [{ familyName: 'PingFang SC', glyphCount: 3, isCustomFont: false }] }; return {}; }, async detach() {} };
  const result = await R.platformFonts({ locator: () => ({ evaluateAll: async () => [{ field: 'cards[0].title', css_stack: 'Public Sans, sans-serif' }] }) }, { newCDPSession: async () => session });
  assert.deepEqual(result.actual, ['PingFang SC']); assert.ok(calls.includes('CSS.getPlatformFontsForNode'));
});
test('缩略拼图是离线3×2，图片尺寸从PNG头读取', () => {
  const png = Buffer.alloc(24); Buffer.from([137,80,78,71,13,10,26,10]).copy(png); png.write('IHDR', 12); png.writeUInt32BE(1242, 16); png.writeUInt32BE(1656, 20);
  assert.deepEqual(R.pngSize(png), { width: 1242, height: 1656 }); assert.throws(() => R.pngSize(Buffer.alloc(24)), /PNG/);
  const html = R.contactHtml(Array(6).fill(png)); assert.equal((html.match(/<img /g) || []).length, 6);
  assert.match(html, /repeat\(3,414px\)/); assert.match(html, /repeat\(2,552px\)/); assert.match(html, /data:image\/png;base64,/);
});
async function main() {
  const results = [];
  for (const { name, fn } of tests) {
    try { await fn(); results.push({ name, ok: true }); console.log(`ok ${results.length} - ${name}`); }
    catch (error) { results.push({ name, ok: false, error: error.stack }); console.error(`FAIL ${name}\n${error.stack}`); }
  }
  const passed = results.filter(r => r.ok).length;
  const report = { generated_at: new Date().toISOString(), passed, total: results.length, negative_fixtures: negative.cases.length, browser_started: false, artifacts: runDir, tests: results };
  fs.writeFileSync(path.join(reportDir, 'test_results.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`${passed}/${results.length} passed；${negative.cases.length} 个反例；未启动浏览器`);
  process.exitCode = passed === results.length ? 0 : 1;
}
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
