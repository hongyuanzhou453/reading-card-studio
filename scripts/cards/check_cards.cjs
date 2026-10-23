#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const TYPES = ['cover', 'timeline', 'quiz', 'answer', 'expression', 'entry'];
const STANCES = ['tailwind', 'headwind', 'manageable', 'easing', 'neutral'];
const GRADES = ['L1', 'L2', 'L3', 'A', 'B', 'C'];
const BANNED = ['拙劣', '打脸', '翻车', '割韭菜', '神预测', '独家', '重磅', '爆款', '华尔街级'];
const ADVICE = ['要不要买', '抄底', '建议买入', '建议卖出', '可以买', '赶紧上车'];
const EMOJI = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/u;
const RATING = /买入|卖出|增持|减持|超配|低配|(?<![A-Za-z])(?:Buy|Sell|Overweight|Underweight)(?![A-Za-z])/i;
const CURRENCY = '(?:港元|美元|元|HK\\$|US\\$|\\$|HKD|USD|RMB|CNY)';
const NUMBER = '[0-9]+(?:[.,][0-9]+)*';
const PRICE = new RegExp(`${NUMBER}${CURRENCY}|${CURRENCY}${NUMBER}`, 'i');

function countChars(text) { return Array.from(text.replace(/\s/gu, '')).length; }
function isObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function strings(value, field = '', result = []) {
  if (typeof value === 'string') result.push({ field, text: value });
  else if (Array.isArray(value)) value.forEach((v, i) => strings(v, `${field}[${i}]`, result));
  else if (isObject(value)) Object.entries(value).forEach(([k, v]) => strings(v, field ? `${field}.${k}` : k, result));
  return result;
}
function dateKey(date) {
  if (typeof date !== 'string' || !/^[0-9]{4}-[0-9]{2}(?:-[0-9]{2})?$/.test(date)) return null;
  const [year, month, day = 1] = date.split('-').map(Number);
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days[month - 1]) return null;
  return year * 10000 + month * 100 + day;
}
function trapCodes() {
  const md = fs.readFileSync(path.join(ROOT, 'docs/curriculum/traps.md'), 'utf8');
  return new Set([...md.matchAll(/^\|\s*(T(?:0[1-9]|1[0-9]|20))\s*\|/gm)].map(m => m[1]));
}
function financial(text) { return RATING.test(text) || PRICE.test(text) || text.includes('目标价'); }

function checkCards(data) {
  const errors = [];
  const fail = (field, code, message) => {
    const match = field.match(/^cards\[([0-9]+)\]/);
    errors.push({ card: match ? Number(match[1]) + 1 : null, field, code, message });
  };
  const text = (obj, key, field, max) => {
    const v = obj[key];
    if (typeof v !== 'string' || !v.trim()) { fail(field, 'required', '必须为非空字符串'); return false; }
    if (max && countChars(v) > max) fail(field, 'length', `非空白字符 ${countChars(v)} > ${max}`);
    return true;
  };
  const enumeration = (v, allowed, field) => {
    if (!allowed.includes(v)) fail(field, 'enum', `只允许 ${allowed.join('/')}`);
  };
  const fixedArray = (v, count, field) => {
    if (!Array.isArray(v) || v.length !== count) { fail(field, 'count', `必须恰好 ${count} 项`); return false; }
    return true;
  };
  if (!isObject(data)) { fail('$', 'object', '顶层必须为对象'); return { ok: false, errors }; }
  if (data.schema !== 'cards/v1') fail('schema', 'schema', '必须为 cards/v1');
  for (const key of ['series', 'issue', 'grade', 'institution', 'family', 'shelf_code', 'shelf_name', 'approval', 'source_line', 'post']) {
    text(data, key, key, key === 'post' ? 300 : undefined);
  }
  enumeration(data.grade, GRADES, 'grade');
  enumeration(data.family, ['companies', 'macro'], 'family');
  enumeration(data.approval, ['pending', 'approved'], 'approval');
  fixedArray(data.cards, 6, 'cards');
  const traps = trapCodes();
  if (Array.isArray(data.cards)) data.cards.forEach((card, i) => {
    const field = `cards[${i}]`;
    if (!isObject(card)) { fail(field, 'object', '卡片必须为对象'); return; }
    if (card.type !== TYPES[i]) fail(`${field}.type`, 'order', `第 ${i + 1} 张必须为 ${TYPES[i] || '无（仅允许6张）'}`);
    // Validate by position so a forged type cannot bypass this card's required fields.
    switch (TYPES[i]) {
      case 'cover':
        text(card, 'title', `${field}.title`, 22);
        fixedArray(card.contrast, 2, `${field}.contrast`);
        if (Array.isArray(card.contrast)) card.contrast.forEach((v, j) => text(card.contrast, j, `${field}.contrast[${j}]`, 16));
        for (const s of strings({ title: card.title, contrast: card.contrast }, field)) {
          if (financial(s.text)) fail(s.field, 'cover_financial', '封面禁用评级词、目标价字样与紧挨币种的数字');
        }
        break;
      case 'timeline': {
        if (!Array.isArray(card.nodes) || card.nodes.length < 3 || card.nodes.length > 5) fail(`${field}.nodes`, 'timeline_count', '必须为3–5个节点');
        let previous = null, twoSided = false;
        if (Array.isArray(card.nodes)) card.nodes.forEach((node, j) => {
          const nf = `${field}.nodes[${j}]`;
          if (!isObject(node)) { fail(nf, 'object', '节点必须为对象'); return; }
          text(node, 'date', `${nf}.date`);
          const current = dateKey(node.date);
          if (current === null) fail(`${nf}.date`, 'date', '必须为有效日历日期 YYYY-MM 或 YYYY-MM-DD');
          else {
            if (previous !== null && current <= previous) fail(`${nf}.date`, 'date_order', '日期必须严格升序（月份按当月1日比较）');
            previous = current;
          }
          const hasText = text(node, 'text', `${nf}.text`, 20);
          const hasReason = text(node, 'reason', `${nf}.reason`);
          if (hasText && hasReason && !node.text.includes(node.reason)) fail(`${nf}.reason`, 'reason', 'reason 必须为 text 的子串');
          enumeration(node.stance, STANCES, `${nf}.stance`);
          // R024: an L3 node states both edges of one report's condition (only on a neutral node).
          if (Object.hasOwn(node, 'condition') && text(node, 'condition', `${nf}.condition`, 30)) {
            if (node.stance !== 'neutral') fail(`${nf}.condition`, 'condition', 'condition 只能写在两面（neutral）节点上');
            else twoSided = true;
          }
          attribution(node, nf);
        });
        if (['L1', 'L2', 'L3'].includes(data.grade)) {
          const stances = Array.isArray(card.nodes) ? card.nodes.filter(isObject).map(n => n.stance) : [];
          const turn = stances.includes('headwind') && stances.some(s => ['tailwind', 'manageable', 'easing'].includes(s));
          // SOP v1.2: L3 is a condition inside one report; it needs one two-sided node and one node that takes a side.
          const condition = data.grade === 'L3' && twoSided && stances.some(s => s !== 'neutral');
          if (!turn && !condition) fail(`${field}.nodes`, 'turn', '时间线没有逻辑转向');
        }
        break;
      }
      case 'quiz':
        text(card, 'question', `${field}.question`, 40);
        fixedArray(card.options, 3, `${field}.options`);
        if (Array.isArray(card.options)) card.options.forEach((v, j) => text(card.options, j, `${field}.options[${j}]`, 15));
        if (!Number.isInteger(card.answer_index) || card.answer_index < 0 || card.answer_index > 2) fail(`${field}.answer_index`, 'answer_index', '必须为0–2的整数');
        break;
      case 'answer':
        text(card, 'text', `${field}.text`, 80);
        if (text(card, 'trap', `${field}.trap`) && !traps.has(card.trap)) fail(`${field}.trap`, 'trap', '必须为 traps.md 中的 T01–T20');
        break;
      case 'expression':
        for (const [key, max] of [['en', 40], ['zh', 30], ['example', 120]]) text(card, key, `${field}.${key}`, max);
        break;
      case 'entry': text(card, 'text', `${field}.text`, 40); break;
    }
    if (i > 1) attribution(card, field);
  });
  function attribution(value, field) {
    const parts = strings(value, field);
    const credited = parts.some(s => s.text.includes('该行') || (typeof data.institution === 'string' && data.institution.trim() && s.text.includes(data.institution)));
    if (!credited) for (const s of parts) {
      if (financial(s.text)) fail(s.field, 'attribution', '评级或目标价必须在同一节点/卡片写明“该行”或 institution');
    }
  }
  for (const s of strings(data)) {
    for (const word of BANNED) if (s.text.includes(word)) fail(s.field, 'banned', `禁用词：${word}`);
    for (const word of ADVICE) if (s.text.includes(word)) fail(s.field, 'advice', `投资建议说法：${word}`);
    if (EMOJI.test(s.text)) fail(s.field, 'emoji', '不允许指定 Unicode 范围内的表情符号');
  }
  return { ok: errors.length === 0, errors };
}
function formatErrors(errors) {
  return errors.map(e => `ERROR ${e.card ? `卡片${e.card}` : '顶层'} ${e.field} [${e.code}] ${e.message}`).join('\n');
}
function readChecked(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const result = checkCards(data);
  if (!result.ok) throw Error(formatErrors(result.errors));
  return data;
}
function main(argv = process.argv.slice(2)) {
  try {
    if (argv.length !== 1) throw Error('用法：node scripts/cards/check_cards.cjs <cards.json>');
    readChecked(argv[0]);
    console.log('PASS cards/v1：6张卡片，0 error');
    return 0;
  } catch (error) { console.error(error.message); return 1; }
}
module.exports = { ROOT, TYPES, STANCES, GRADES, BANNED, ADVICE, countChars, strings, dateKey, trapCodes, financial, checkCards, formatErrors, readChecked, main };
if (require.main === module) process.exitCode = main();
