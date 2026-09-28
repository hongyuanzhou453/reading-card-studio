// 假的 DeepSeek 兼容服务器：在没有 key 的情况下验证整条请求链路。
// 用法：node mock-upstream.js  → 监听 4871，把工坊的「API 地址」指向 http://127.0.0.1:4871
const http = require('http');
const fs = require('fs');

const SAMPLE = new Function(
  fs.readFileSync('/Users/zhouhongyuan/Desktop/English/reading-card-studio/public/js/sample.js', 'utf8')
  + '; return {D: RCS_SAMPLE_DATA, A: RCS_SAMPLE_ARTICLE};')();

// 场景由 model 名触发，方便前端不改代码就切换
const SCENARIOS = {
  ok: (body) => {
    // 回一份合法 deck（去掉 source/level/read_time，模拟「模型不生成这三项」）
    const d = JSON.parse(JSON.stringify(SAMPLE.D));
    delete d.source; delete d.level; delete d.read_time;
    return { content: JSON.stringify(d), finish_reason: 'stop' };
  },
  truncated: () => ({ content: JSON.stringify(SAMPLE.D).slice(0, 900), finish_reason: 'length' }),
  fenced: () => {
    const d = JSON.parse(JSON.stringify(SAMPLE.D));
    return { content: '```json\n' + JSON.stringify(d) + '\n```', finish_reason: 'stop' };
  },
  prose: () => ({ content: '好的，这是你要的精读拆解：\n\n' + JSON.stringify(SAMPLE.D) + '\n\n希望有帮助！', finish_reason: 'stop' }),
  garbage: () => ({ content: 'I cannot help with that request.', finish_reason: 'stop' }),
  empty: () => ({ content: '', finish_reason: 'stop' }),
  // 改写原文：校验器必须拦住
  rewritten: () => {
    const d = JSON.parse(JSON.stringify(SAMPLE.D));
    d.segments[0].en = d.segments[0].en.replace('capital expenditure', 'CAPEX spending');
    return { content: JSON.stringify(d), finish_reason: 'stop' };
  },
  // 一致性复查的返回：一条真引文 + 一条编造引文
  consis: () => ({
    content: JSON.stringify({ findings: [
      { category: '术语定义冲突', path_a: 'background', quote_a: SAMPLE.D.background.slice(0, 24),
        path_b: 'confusables.0.cn', quote_b: SAMPLE.D.confusables[0].cn.slice(0, 24), why: '真发现，引文可核对' },
      { category: '立场强度冲突', path_a: 'summary_cn', quote_a: '这段引文是编的稿子里没有',
        path_b: 'hedging.ladder.0.cn', quote_b: SAMPLE.D.hedging.ladder[0].cn.slice(0, 24), why: '假发现，应被丢弃' },
    ] }),
    finish_reason: 'stop',
  }),
};

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    let payload = {};
    try { payload = JSON.parse(body); } catch { /* ignore */ }
    const key = req.headers.authorization || '';
    // 模拟鉴权失败
    if (/invalid/.test(key)) {
      res.writeHead(401, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Authentication Fails' } }));
    }
    const scen = String(payload.model || 'ok').replace(/^mock-/, '');
    const fn = SCENARIOS[scen] || SCENARIOS.ok;
    const { content, finish_reason } = fn(payload);
    // 回显收到的参数，供测试断言请求构造是否正确
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      choices: [{ message: { role: 'assistant', content }, finish_reason }],
      usage: { prompt_tokens: 4300, completion_tokens: 6300 },
      _received: {
        model: payload.model, max_tokens: payload.max_tokens,
        temperature: payload.temperature, response_format: payload.response_format,
        msgCount: (payload.messages || []).length,
        sysLen: (payload.messages || [])[0]?.content?.length || 0,
        hasAuth: !!key,
      },
    }));
  });
});
server.listen(4871, '127.0.0.1', () => console.log('mock upstream → http://127.0.0.1:4871'));
