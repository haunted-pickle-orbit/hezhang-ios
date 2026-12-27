const { test } = require('node:test');
const assert = require('node:assert/strict');
const { File } = require('node:buffer');
require('../src/files.js');

function read(body, name = '账单.csv') {
  return globalThis.BillFiles.read(new File([body], name));
}

test('支付宝 CSV 保留前导说明、合计、空字段、换行、引号与长单号', async () => {
  const result = await read('\uFEFF支付宝交易记录明细\r\n\r\n交易时间,交易分类,商品说明,金额,交易订单号,备注\r\n' +
    '2026-01-03 10:38:01,餐饮美食,"包子,豆浆\n""热饮""",8.00,="0012345678901234567890",\r\n' +
    '合计,1笔,,"8.00",,\r\n');
  assert.equal(result.sourceHint, '支付宝');
  assert.deepEqual(result.rows, [
    ['支付宝交易记录明细'], [''], ['交易时间', '交易分类', '商品说明', '金额', '交易订单号', '备注'],
    ['2026-01-03 10:38:01', '餐饮美食', '包子,豆浆\n"热饮"', '8.00', '0012345678901234567890', ''],
    ['合计', '1笔', '', '8.00', '', ''],
  ]);
});

test('支持 GB18030 编码的支付宝 CSV', async () => {
  const data = Buffer.from('d6a7b8b6b1a62cbdbbd2d7cab1bce40d0acffbb7d12c32302e3030', 'hex');
  const result = await read(data, '支付宝账单.CSV');
  assert.equal(result.sourceHint, '支付宝');
  assert.deepEqual(result.rows, [['支付宝', '交易时间'], ['消费', '20.00']]);
});

test('微信旧版表头、制表符与中文文件名', async () => {
  const { rows, sourceHint } = await read('交易时间\t商品\t金额(元)\t当前状态\r2026-01-02\t米饭\t¥2.00\t支付成功');
  assert.equal(sourceHint, '微信');
  assert.deepEqual(rows[1], ['2026-01-02', '米饭', '¥2.00', '支付成功']);
  assert.equal((await read('日期,收支,金额', '微信账单(1).csv')).sourceHint, '微信');
  assert.equal((await read('日期,收支,金额')).sourceHint, '');
});

test('空文件、截断的引号、非账单和过大文件给出可读错误', async () => {
  await assert.rejects(read(''), /空/);
  await assert.rejects(read('  \r\n'), /没有/);
  await assert.rejects(read('日期,"未闭合'), /引号/);
  await assert.rejects(read('%PDF-1.3', '流水.pdf'), /个人对账/);
  await assert.rejects(read('PK', '错误.xlsx'), /重新下载/);
  await assert.rejects(read('a,'.repeat(257)), /太大/);
  await assert.rejects(globalThis.BillFiles.read({
    size: 17 * 1024 * 1024,
    arrayBuffer() { throw new Error('不应读取'); },
  }), /太大/);
});

test('不解压就能识别需要密码的归档和过大的表格', async () => {
  const stub = Buffer.alloc(98);
  stub.writeUInt32LE(0x04034b50);
  stub.writeUInt32LE(0x02014b50, 30);
  stub.writeUInt32LE(0x06054b50, 76);
  stub.writeUInt16LE(1, 84);
  stub.writeUInt16LE(1, 86);
  stub.writeUInt32LE(46, 88);
  stub.writeUInt32LE(30, 92);
  stub.writeUInt16LE(1, 38);
  await assert.rejects(read(stub, '账单.zip'), /密码解压/);
  stub.writeUInt16LE(0, 38);
  stub.writeUInt32LE(21 * 1024 * 1024, 54);
  await assert.rejects(read(stub, '账单.xlsx'), /太大/);
  stub.writeUInt16LE(8000, 86);
  await assert.rejects(read(stub, '账单.xlsx'), /太大/);
});
