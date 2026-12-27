import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function makePage(path) {
  let location = new URL(path, 'https://example.invalid');
  const replacements = [], listeners = new Map();
  function element() {
    const classes = new Set(), handlers = new Map();
    return {
      value: '', textContent: '', options: [], style: {}, showModal() { this.open = true; },
      addEventListener(name, callback) { handlers.set(name, callback); },
      dispatch(name) { handlers.get(name)(); }, setAttribute() {},
      append(child) { this.options.push(child); },
      classList: {
        toggle(name, active) { if (active) classes.add(name); else classes.delete(name); },
        contains(name) { return classes.has(name); },
      },
    };
  }
  const ids = new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => [id, element()]));
  const row = { code: 'US', name: 'Baseline', nameEn: 'Baseline', currency: 'USD',
    precision: 2, net: 5, cny: 5, fx: 1, method: 'direct', original: 5, originalTax: 'exclusive' };
  ids.get('dataset').textContent = JSON.stringify({ rows: [row], currencyCount: 1, currencyNames: { USD: 'USD' } });
  ids.get('sort').options = ['asc', 'desc', 'country'].map(value => ({ value }));
  const navMarkup = html.match(/<nav class="nav"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const nav = [...navMarkup.matchAll(/<a\b([^>]*?)href="(#[^"]+)"([^>]*)>/g)].map(([, first, href, last]) => {
    const link = Object.assign(element(), { getAttribute: key => key === 'href' ? href : null });
    link.classList.toggle('active', /class="active"/.test(first + last));
    return link;
  });
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)[1];
  const context = {
    document: {
      getElementById: id => ids.get(id) || null, createElement: element, addEventListener() {},
      querySelector: selector => selector === 'link[rel="canonical"]' ? { href: canonical } : null,
      querySelectorAll: selector => selector === '.nav a' ? nav : [],
    },
    window: { addEventListener: (name, callback) => listeners.set(name, callback) },
    get location() { return location; }, URL, URLSearchParams,
    history: { replaceState(_state, _title, url) { replacements.push(String(url)); location = new URL(url); } },
  };
  runInNewContext(app, context);
  return {
    active: () => nav.filter(link => link.classList.contains('active')).map(link => link.getAttribute('href')),
    restore(target) { location = new URL(target, location); listeners.get('popstate')(); },
    location: () => location, replacements, ids,
  };
}

test('direct links highlight the requested section', () => {
  for (const hash of ['#prices', '#storage', '#methodology']) {
    const page = makePage('/?q=Baseline' + hash);
    assert.deepEqual(page.active(), [hash]);
    assert.equal(page.location().hash, hash);
    assert.equal(page.replacements.length, 0);
  }
});

test('history restoration keeps the original URLs while reloading the filters', () => {
  const page = makePage('/#prices');
  for (const [target, query, active] of [
    ['/?q=Baseline#storage', 'Baseline', '#storage'],
    ['/?q=no-match#methodology', 'no-match', '#methodology'],
    ['/?q=Baseline', 'Baseline', '#prices'],
  ]) {
    page.restore(target);
    assert.equal(page.location().href, new URL(target, 'https://example.invalid').href);
    assert.equal(page.ids.get('search').value, query);
    assert.equal(page.ids.get('result-count').textContent, (query === 'no-match' ? 0 : 1) + ' 个结果');
    assert.deepEqual(page.active(), [active]);
  }
  assert.equal(page.replacements.length, 0);
});

test('a new unanchored visit retains the existing URL normalization', () => {
  const page = makePage('/?q=Baseline');
  assert.equal(page.location().hash, '#prices');
  assert.equal(page.location().searchParams.get('q'), 'Baseline');
  assert.equal(page.replacements.length, 1);
});

test('filtering after a section link or history restore highlights prices', () => {
  const page = makePage('/?lang=en#storage');
  for (const hash of ['#storage', '#methodology']) {
    if (hash === '#methodology') page.restore('/?lang=en' + hash);
    assert.deepEqual(page.active(), [hash]);
    const search = page.ids.get('search');
    search.value = 'Baseline';
    search.dispatch('input');
    assert.equal(page.location().hash, '#prices');
    assert.equal(page.location().searchParams.get('lang'), 'en');
    assert.equal(page.location().searchParams.get('q'), 'Baseline');
    assert.deepEqual(page.active(), ['#prices']);
  }
});

test('sharing a local preview uses the published snapshot and keeps the selected view', () => {
  for (const base of ['file:///example/snapshot/index.html', 'http://localhost:8877/index.html']) {
    const query = '?q=Baseline&currency=USD&tax=original&sort=desc&compare=US&preview=only-here';
    const page = makePage(base + query + '#storage');
    const { ids } = page;
    ids.get('share').dispatch('click');
    assert.equal(ids.get('share-dialog').open, true);
    const link = new URL(ids.get('share-url').value);
    assert.equal(link.origin + link.pathname, 'https://majiayu000.github.io/chatgpt-pro-max-pricing/');
    assert.equal(link.hash, '#prices');
    assert.deepEqual(Object.fromEntries(link.searchParams), {
      q: 'Baseline', currency: 'USD', sort: 'desc', tax: 'original', compare: 'US',
    });
    assert.equal(page.location().href, base + query + '#storage');
    assert.equal(page.replacements.length, 0);
    const restored = makePage(link.href);
    assert.equal(restored.ids.get('result-count').textContent, '1 个结果');
    assert.equal(restored.ids.get('compare-title').textContent, '地区对比 · 1 / 4');
  }
});
