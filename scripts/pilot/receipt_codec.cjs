#!/usr/bin/env node
'use strict';
// Load the page's actual pure codec, without executing its DOM application.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '../..');
function loadCodec(html = fs.readFileSync(path.join(ROOT, 'scripts/templates/shelf_page.html'), 'utf8')) {
  const matches = [...html.matchAll(/<script id="receipt-codec">([\s\S]*?)<\/script>/g)];
  if (matches.length !== 1) throw Error('Expected exactly one page receipt codec');
  const context = vm.createContext({TextEncoder, TextDecoder, atob, btoa});
  new vm.Script(matches[0][1], {filename: 'shelf_page.html#receipt-codec'}).runInContext(context, {timeout: 1000});
  return context.ReceiptCodec;
}
module.exports = {ROOT, loadCodec};
if (require.main === module) {
  try {
    const codec = loadCodec(), input = fs.readFileSync(0, 'utf8');
    if (process.argv.length !== 3 || !['encode', 'decode'].includes(process.argv[2])) throw Error('Usage: receipt_codec.cjs encode|decode < input');
    const result = process.argv[2] === 'encode' ? codec.encode(JSON.parse(input)) : JSON.stringify(codec.decode(input.trim()));
    process.stdout.write(result + '\n');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
