// Builds ../redesign.html from products.csv + template.html. Run: node build/build.js
const fs = require('fs'), path = require('path');
const dir = __dirname;

function parseCsv(t) {
  const rows = []; let r = [], c = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else if (ch === '\n') { r.push(c.replace(/\r$/, '')); rows.push(r); r = []; c = ''; }
    else c += ch;
  }
  if (c || r.length) { r.push(c); rows.push(r); }
  return rows;
}
const decode = s => s.replace(/&amp;/g, '&').replace(/&#8217;|&#039;|&rsquo;/g, "'").replace(/&#8211;/g, '-').replace(/&quot;|&#8221;|&#8220;/g, '"').replace(/&nbsp;/g, ' ');

const rows = parseCsv(fs.readFileSync(path.join(dir, 'products.csv'), 'utf8').replace(/^﻿/, ''));
const h = rows.shift();
const all = rows.filter(r => r.length > 5).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] || ''])));

const variations = {};
all.filter(p => p.Type === 'variation').forEach(v => {
  const id = v.Parent.replace('id:', '');
  const price = parseFloat(v['Sale price'] || v['Regular price']);
  if (!isNaN(price)) (variations[id] = variations[id] || []).push(price);
});

const products = all.filter(p => p.Type !== 'variation').map(p => {
  const cats = p.Categories.split(',').map(x => x.trim()).filter(Boolean);
  const first = cats.find(x => x.includes('>')) || cats[0] || '';
  const [d, s] = first.split('>').map(x => x.trim());
  let reg = parseFloat(p['Regular price']), sale = parseFloat(p['Sale price']);
  let from = null;
  if (p.Type === 'variable') {
    const v = variations[p.ID] || [];
    if (v.length) { const mn = Math.min(...v), mx = Math.max(...v); reg = mn; from = mx > mn ? mx : null; }
  }
  return {
    id: p.ID, n: decode(p.Name), d: (d && d !== 'Uncategorized') ? d : 'Food', s: s || '',
    p: isNaN(reg) ? null : reg, to: from, sale: isNaN(sale) ? null : sale,
    out: p['In stock?'] !== '1', img: p.Images.split(',')[0].trim(), feat: p['Is featured?'] === '1'
  };
});

async function grab(url) {
  const ua = { headers: { 'User-Agent': 'Mozilla/5.0' } };
  for (let a = 0; a < 2; a++) {
    try { const res = await fetch(url, ua); if (res.ok) return 'data:image/jpeg;base64,' + Buffer.from(await res.arrayBuffer()).toString('base64'); }
    catch (e) { }
  }
  return null;
}
const thumb = (u, size) => u.replace(/-scaled(\.\w+)$/, '$1').replace(/(\.\w+)$/, `-${size}x${size}$1`);

async function pool(items, n, fn) {
  let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k]); } }));
}

const wanted = [/glucose/i, /olekoko/i, /plantain/i, /peanut butter/i, /margarine/i, /broken rice/i, /tilapia/i, /kips/i,
  /carrot/i, /shakeb|shea ?bu|hemp/i, /chapter 2000/i, /virgin cream/i, /ever sheen/i, /ingram/i, /gold/i, /jra/i];

(async () => {
  const cache = fs.existsSync(path.join(dir, 'imgcache.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'imgcache.json'))) : {};
  const featIds = new Set();
  const pickFor = (d, count) => {
    const list = products.filter(p => p.d === d && p.img);
    const out = [];
    wanted.forEach(rx => { const m = list.find(p => rx.test(p.n) && !out.includes(p)); if (m) out.push(m); });
    list.forEach(p => { if (out.length < count && !out.includes(p)) out.push(p); });
    return out.filter(p => list.includes(p)).slice(0, count);
  };
  const featured = [...pickFor('Food', 8), ...pickFor('Fashion', 4), ...pickFor('Beauty', 8)];
  featured.forEach(p => { p.f = 1; });

  await pool(products, 8, async p => {
    if (!p.img) return;
    const k = 's' + p.id; if (!cache[k]) cache[k] = await grab(thumb(p.img, 150)) || await grab(p.img.replace(/-scaled/, '-150x150'));
    p.t = cache[k];
    if (p.f) { const k2 = 'm' + p.id; if (!cache[k2]) cache[k2] = await grab(thumb(p.img, 300)); p.b = cache[k2]; }
    if (p.hero) { const k3 = 'h' + p.id; if (!cache[k3]) cache[k3] = await grab(thumb(p.img, 768)); p.h = cache[k3]; }
  });
  fs.writeFileSync(path.join(dir, 'imgcache.json'), JSON.stringify(cache));

  // write images to ../img and point the page at them (keeps the page small and lets the browser lazy-load)
  const imgDir = path.join(dir, '..', 'img');
  fs.rmSync(imgDir, { recursive: true, force: true }); fs.mkdirSync(imgDir, { recursive: true });
  const save = (name, uri) => { fs.writeFileSync(path.join(imgDir, name), Buffer.from(uri.split(',')[1], 'base64')); return 'img/' + name; };
  products.forEach(p => {
    if (!p.t) return;
    p.t = save('s' + p.id + '.jpg', p.t);
    if (p.f && p.b) p.b = save('m' + p.id + '.jpg', p.b);
  });
  fs.copyFileSync(path.join(dir, 'logo.jpg'), path.join(imgDir, 'logo.jpg'));
  fs.copyFileSync(path.join(dir, 'hero.jpg'), path.join(imgDir, 'hero1.jpg'));
  fs.copyFileSync(path.join(dir, 'hero2.jpg'), path.join(imgDir, 'hero2.jpg'));
  if (fs.existsSync(path.join(dir, 'hero3.jpg'))) {
    fs.copyFileSync(path.join(dir, 'hero3.jpg'), path.join(imgDir, 'hero3.jpg'));
    const distImgDir = path.join(dir, '..', 'dist', 'img');
    fs.mkdirSync(distImgDir, { recursive: true });
    fs.copyFileSync(path.join(dir, 'hero3.jpg'), path.join(distImgDir, 'hero3.jpg'));
  }

  const data = products.filter(p => p.t).map(p => {
    const o = { id: p.id, n: p.n, d: p.d, s: p.s, p: p.p, t: p.t };
    if (p.to) o.to = p.to; if (p.sale) o.sale = p.sale; if (p.out) o.out = 1; if (p.f) { o.f = 1; o.b = p.b || p.t; if (p.hero) o.h = p.h || p.b || p.t; }
    return o;
  });
  const tpl = fs.readFileSync(path.join(dir, 'template.html'), 'utf8');
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const page = tpl.replace(/__LOGO__/g, 'img/logo.jpg').replace(/__HERO2__/g, 'img/hero2.jpg').replace(/__HERO__/g, 'img/hero1.jpg').replace('/*__DATA__*/[]', json);
  fs.writeFileSync(path.join(dir, '..', 'redesign.html'), page);
  fs.mkdirSync(path.join(dir, '..', 'dist'), { recursive: true });
  fs.writeFileSync(path.join(dir, '..', 'dist', 'index.html'), page);
  const kb = Math.round(fs.statSync(path.join(dir, '..', 'redesign.html')).size / 1024);
  console.log('products', data.length, 'of', products.length, 'featured', featured.length, 'page KB', kb, 'image files', fs.readdirSync(imgDir).length);
})();
