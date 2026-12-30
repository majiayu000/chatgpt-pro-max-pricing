import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const index = read('index.html');
const data = JSON.parse(index.match(/<script id="dataset" type="application\/json">([\s\S]*?)<\/script>/)[1]);

test('the price section links to a script-independent evidence table included in the sitemap', () => {
  const section = index.split('id="prices"')[1].split('id="storage"')[0];
  assert.ok(/<a\b[^>]*href="snapshot\.html"/.test(section), 'price section lacks a static table link');
  assert.ok(read('sitemap.xml').includes('<loc>https://majiayu000.github.io/chatgpt-pro-max-pricing/snapshot.html</loc>'));
  assert.doesNotMatch(read('snapshot.html'), /<script\b/i);
});

test('published static rows carry every region, tax basis, source and missing amount', () => {
  const staticPage = read('snapshot.html');
  const expected = new Map(data.rows.map(row => [row.code, row]));
  const rows = [...staticPage.matchAll(/<tr><th scope="row">([^<]*) \(([A-Z]{2})\)<\/th>(.*?)<\/tr>/g)];
  assert.equal(rows.length, expected.size);
  const basis = { direct: '原价未含税', override: '接口税前金额', calculated: '按税率计算', missing: '待核实' };
  for (const [, , code, cols] of rows) {
    const row = expected.get(code);
    assert.ok(row, code);
    expected.delete(code);
    const cells = [...cols.matchAll(/<td>(.*?)<\/td>/g)].map(match => match[1]);
    assert.deepEqual(cells, [
      row.currency, row.original.toFixed(row.precision) + (row.originalTax === 'inclusive' ? '（含税）' : '（未含税）'),
      row.net === null ? '待核实' : row.net.toFixed(row.precision),
      row.cny === null ? '待核实' : row.cny.toFixed(2), basis[row.method],
      '<a href="' + row.source + '">' + code + ' 官方配置</a>',
    ], code);
  }
  assert.equal(expected.size, 0);
});

test('checked-in table matches its generator and preserves literal names', async () => {
  const { renderSnapshot } = await import('../scripts/build-snapshot.mjs');
  assert.equal(read('snapshot.html'), renderSnapshot(data));
  const base = { ...data.rows[0], name: 'A & B <zone>', original: 0, net: 0, cny: 0, precision: 2 };
  const fixture = renderSnapshot({ ...data, rows: [base] });
  assert.ok(fixture.includes('A &amp; B &lt;zone&gt;'));
  assert.ok(fixture.includes('<td>0.00</td><td>0.00</td>'));
});
