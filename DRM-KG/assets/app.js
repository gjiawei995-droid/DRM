/* ============================================================
   DRM 知识图谱 · 前端
   数据：data/manifest.json + data/M01.json / M02.json / M03.json
   由 build/build_kg.py 生成，可直接部署到 GitHub Pages
   ============================================================ */

/* 配色按三档语义分组：
   M01 文献与材料层：paper / catalyst / metal / support / method / year / mode
   M02 技术路线层：route / property（catalyst · metal · support 复用 M01 色）
   M03 催化剂—条件—性能—失活：catalyst / condition / metric / deact / intermediate（不从文献层起步）
   深色背景下保持高区分度，图例与节点使用同一颜色。 */
const TYPES = {
  paper:        { label: '文献',        color: '#8ea9c1' },
  catalyst:     { label: '催化剂',      color: '#ff6b5b' },
  metal:        { label: '活性金属',    color: '#4cc96a' },
  support:      { label: '载体',        color: '#1fc8b8' },
  method:       { label: '制备方法',    color: '#e0a96d' },
  year:         { label: '发表年份',    color: '#7fa8d9' },
  mode:         { label: '反应模式',    color: '#38c6d9' },
  route:        { label: '技术路线',    color: '#ffd23f' },
  property:     { label: '材料属性档',  color: '#8d9eff' },
  condition:    { label: '反应条件',    color: '#3fa9f5' },
  metric:       { label: '性能指标',    color: '#f06292' },
  deact:        { label: '失活行为',    color: '#ff5a5a' },
  intermediate: { label: '关键中间体',  color: '#c77ddc' }
};

const TYPE_ORDER = ['mode', 'year', 'paper', 'metal', 'support', 'method', 'catalyst',
                    'route', 'property', 'condition', 'metric', 'intermediate', 'deact'];

const MODULES = {
  M01: {
    no: 'M01',
    title: '文献与材料基本信息关联网',
    parts: '文献 → 研究体系 / 年份 / 反应模式 → 活性金属 · 载体 · 制备方法',
    question: '谁在研究什么体系？催化剂由哪些金属、载体、方法构成，属于哪种反应模式与年代？',
    filters: ['mode', 'decade']
  },
  M02: {
    no: 'M02',
    title: '催化剂与技术路线',
    parts: '催化剂 → 技术路线 R1–R4 / 组分 / 载量 · 粒径 · 比表面 · 焙烧档',
    question: '催化剂被归到哪条技术路线？同一路线上，金属、载体、制备方法与材料属性档如何组合？',
    filters: ['route', 'support', 'metal']
  },
  M03: {
    no: 'M03',
    title: '催化剂—条件—性能—失活',
    parts: '催化剂 → 温度 / 反应时间 / 用量 / 空速 / 压力 / 进料 → 转化率 · H₂/CO · 稳定性 → 积碳 · 烧结 · 中间体',
    question: '哪类催化剂在什么条件下跑出什么性能？性能与积碳、烧结、关键中间体如何关联？',
    filters: ['support', 'metal']
  }
};

const ROUTE_LABEL = {
  R1: 'R1 单金属负载型', R2: 'R2 双金属 / 合金',
  R3: 'R3 贵金属体系', R4: 'R4 钙钛矿 / 尖晶石 / 水滑石衍生'
};

/* ---------------- 状态 ---------------- */
const state = {
  module: null,
  mode: 'all',
  decade: 'all',
  route: 'all',
  support: 'all',
  metal: 'all',
  hidePaper: true,
  hiddenTypes: new Set(),
  hiddenEntities: new Set(),
  relFilter: null,
  selected: null,
  neighbors: new Set(),
  pins: {},
  rotate: false,
  labels: true,
  userMoved: false,
  fitPending: false,
  q: '',
  limit: 36
};

const $ = (s) => document.querySelector(s);
const cache = {};        // module -> { nodes, links, nodeById, deg, routeOf }
let manifest = null;
let G = null;
let current = { nodes: [], links: [] };

/* ---------------- 数据加载 ---------------- */
function fetchJSON(url) {
  return fetch(url, { cache: 'no-cache' }).then(r => {
    if (!r.ok) throw new Error(url + ' ' + r.status);
    return r.json();
  });
}

function loadModule(key) {
  if (cache[key]) return Promise.resolve(cache[key]);
  $('#loadbar').classList.add('on');
  $('#loadbar').textContent = '正在加载 ' + key + ' 数据…';
  return fetchJSON('data/' + key + '.json').then(d => {
    const nodeById = {};
    d.nodes.forEach(n => { nodeById[n.id] = n; });
    const deg = {};
    d.links.forEach(l => {
      deg[l.source] = (deg[l.source] || 0) + 1;
      deg[l.target] = (deg[l.target] || 0) + 1;
    });
    const routeOf = {};      // catalystId -> 'R1'…
    d.links.forEach(l => {
      if (l.rel === '所属路线') routeOf[l.source] = l.target;
    });
    cache[key] = { nodes: d.nodes, links: d.links, nodeById, deg, routeOf };
    $('#loadbar').classList.remove('on');
    return cache[key];
  }).catch(e => {
    $('#loadbar').classList.remove('on');
    showFatal('数据加载失败：' + e.message);
    throw e;
  });
}

function showFatal(msg) {
  const ov = $('#overlay');
  ov.style.display = 'flex';
  ov.querySelector('h3').textContent = '数据未能加载';
  ov.querySelector('p').innerHTML = msg +
    '<br><br>若直接双击打开 index.html（file:// 协议），浏览器会拦截本地 JSON 读取。' +
    '请在本目录执行 <code>python3 -m http.server 8000</code> 后访问 http://localhost:8000 。';
}

/* ---------------- 小工具 ---------------- */
const typeColor = t => (TYPES[t] || { color: '#888' }).color;
const typeLabel = t => (TYPES[t] || { label: t }).label;
function hex2rgb(h) {
  const v = h.replace('#', '');
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}
function fade(hex, a) {
  const [r, g, b] = hex2rgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function decadeOf(y) {
  const n = parseInt(y, 10);
  if (!n || isNaN(n)) return null;
  if (n < 2000) return '2000 前';
  if (n < 2010) return '2000–2009';
  if (n < 2015) return '2010–2014';
  if (n < 2020) return '2015–2019';
  if (n < 2025) return '2020–2024';
  return '2025 至今';
}
const DECADES = ['2000 前', '2000–2009', '2010–2014', '2015–2019', '2020–2024', '2025 至今'];

/* ---------------- 图实例 ---------------- */
function boot() {
  G = ForceGraph3D({ controlType: 'orbit' })(document.getElementById('graph'))
    .backgroundColor('#060a10')
    .showNavInfo(false)
    .nodeRelSize(3.4)
    .nodeOpacity(0.95)
    .nodeResolution(8)
    .linkOpacity(0.24)
    .linkWidth(0.4)
    .warmupTicks(24)
    .cooldownTicks(300)
    .d3AlphaDecay(0.021)
    .d3VelocityDecay(0.34)
    .onEngineStop(() => {
      if (state.fitPending && !state.userMoved) { state.fitPending = false; frameGraph(650); }
    });

  G.controls().addEventListener('start', () => { state.userMoved = true; });
  G.d3Force('charge').strength(-260).distanceMax(520);
  G.d3Force('link').distance(72);
  G.d3Force('center', (alpha) => {
    const ns = (G.graphData() || {}).nodes || [];
    for (let i = 0; i < ns.length; i++) {
      const n = ns[i];
      if (n.fx !== undefined) continue;
      n.vx -= n.x * 0.004 * alpha;
      n.vy -= n.y * 0.004 * alpha;
      n.vz -= n.z * 0.022 * alpha;
    }
  });
  bindGraphEvents();
}

function reheat() {
  if (!G) return;
  try {
    const d = G.graphData();
    if (!d || !d.nodes || !d.nodes.length) return;
    G.graphData({ nodes: d.nodes, links: d.links });
  } catch (e) { /* 忽略重热失败，避免打断动画循环 */ }
}

function resize() {
  if (!G) return;
  const el = document.getElementById('graph');
  G.width(el.clientWidth).height(el.clientHeight);
}
function sizeStage() {
  const h = document.querySelector('header').offsetHeight;
  document.documentElement.style.setProperty('--stageH', Math.max(520, window.innerHeight - h - 6) + 'px');
  resize();
}
window.addEventListener('resize', sizeStage);

/* ---------------- 子图计算 ---------------- */
function data() { return cache[state.module]; }

function matchFilter(n, kind) {
  const p = n.props || {};
  if (kind === 'mode') return n.type === 'paper' && p['反应模式'] === state.mode;
  if (kind === 'decade') return n.type === 'paper' && decadeOf(p['年份']) === state.decade;
  if (kind === 'route') return n.type === 'catalyst' && data().routeOf[n.id] === state.route;
  if (kind === 'support') {
    if (n.type === 'support') return n.name === state.support;
    if (state.module === 'M03' && n.type === 'catalyst') return (p['载体'] || '') === state.support;
    return false;
  }
  if (kind === 'metal') {
    if (n.type === 'metal') return n.name === state.metal;
    if (state.module === 'M03' && n.type === 'catalyst') return (p['活性金属'] || '').split('、').indexOf(state.metal) >= 0;
    return false;
  }
  return true;
}

function activeFilters() {
  const mod = MODULES[state.module];
  return (mod ? mod.filters : []).filter(k => {
    if (k === 'mode') return state.mode !== 'all';
    if (k === 'decade') return state.decade !== 'all';
    if (k === 'route') return state.route !== 'all';
    if (k === 'support') return state.support !== 'all';
    if (k === 'metal') return state.metal !== 'all';
    return false;
  });
}

function baseSubgraph() {
  const d = data();
  const acts = activeFilters();
  let allowed = new Set(d.nodes.map(n => n.id));

  if (acts.length) {
    const seeds = new Set(d.nodes.filter(n => acts.every(k => matchFilter(n, k))).map(n => n.id));
    if (!seeds.size) return { nodes: [], links: [] };
    // 允许“任一条命中”以支持多条件放宽：这里采用逐条求交后再扩一跳
    const keep = new Set(seeds);
    d.links.forEach(l => {
      if (seeds.has(l.source)) keep.add(l.target);
      if (seeds.has(l.target)) keep.add(l.source);
    });
    allowed = new Set([...allowed].filter(id => keep.has(id)));
  }

  const q = state.q.trim().toLowerCase();
  if (q.length >= 2) {
    const hit = new Set();
    const d2 = data();
    d2.nodes.forEach(n => {
      const p = n.props || {};
      const hay = (n.name + ' ' + (p['标题'] || '') + ' ' + (p['DOI'] || '') + ' ' + (p['催化剂'] || '')).toLowerCase();
      if (hay.indexOf(q) >= 0) hit.add(n.id);
    });
    if (hit.size) {
      const keep = new Set(hit);
      d.links.forEach(l => {
        if (hit.has(l.source)) keep.add(l.target);
        if (hit.has(l.target)) keep.add(l.source);
      });
      allowed = new Set([...allowed].filter(id => keep.has(id)));
    }
  }

  const nodes = d.nodes.filter(n => {
    if (!allowed.has(n.id)) return false;
    if (state.hidePaper && n.type === 'paper') return false;
    if (state.hiddenTypes.has(n.type)) return false;
    if (state.hiddenEntities.has(n.id)) return false;
    return true;
  });
  const ids = new Set(nodes.map(n => n.id));
  const links = d.links.filter(l => ids.has(l.source) && ids.has(l.target));
  return { nodes, links };
}

/* ---------------- 面板渲染 ---------------- */
function renderModules() {
  const box = $('#mods');
  box.innerHTML = '';
  Object.entries(MODULES).forEach(([key, m]) => {
    const b = document.createElement('button');
    b.className = 'mod' + (state.module === key ? ' on' : '');
    b.disabled = !window.__ready;
    b.innerHTML = `<span class="no">${m.no}</span>
      <span><span class="m-title">${m.title}</span>
      <span class="m-desc">${m.parts}<br>${m.question}</span></span>`;
    b.addEventListener('click', () => setModule(key));
    box.appendChild(b);
  });
}

function renderStats() {
  const n = (state.module && data()) ? data().nodes : [];
  const c = (t) => n.filter(x => x.type === t).length;
  if (!state.module) { $('#stats').innerHTML = ''; return; }
  const items = [];
  if (c('paper')) items.push(`<div class="st"><b>${c('paper')}</b>篇文献</div>`);
  if (c('catalyst')) items.push(`<div class="st"><b>${c('catalyst')}</b>个催化剂</div>`);
  items.push(`<div class="st"><b>${n.length}</b>个实体</div>`);
  $('#stats').innerHTML = items.join('');
}

function chip(label, on, fn, cls) {
  const b = document.createElement('button');
  b.className = 'chip' + (on ? ' on' : '') + (cls ? ' ' + cls : '');
  b.textContent = label;
  b.addEventListener('click', fn);
  return b;
}

function renderFilters() {
  const box = $('#filterBox');
  box.innerHTML = '';
  if (!state.module || !data()) { $('#filterHint').textContent = '选择档位后可用。'; return; }
  const d = data();

  const line = (title, items, cur, set) => {
    if (!items.length) return;
    const wrap = document.createElement('div');
    const t = document.createElement('div');
    t.style.cssText = 'font-size:10.5px;color:#6d8296;letter-spacing:.08em;margin:10px 0 6px;';
    t.textContent = title;
    wrap.appendChild(t);
    const cs = document.createElement('div');
    cs.className = 'chips';
    items.forEach(([val, label]) => {
      cs.appendChild(chip(label, cur === val, () => { set(val); state.selected = null; state.neighbors = new Set(); renderAll(); }));
    });
    wrap.appendChild(cs);
    box.appendChild(wrap);
  };

  if (state.module === 'M03') {
    const cats = d.nodes.filter(n => n.type === 'catalyst');
    const cnt = {};
    cats.forEach(n => {
      const sp = (n.props['载体'] || '').trim();
      if (sp) cnt['s:' + sp] = (cnt['s:' + sp] || 0) + 1;
      (n.props['活性金属'] || '').split('、').filter(Boolean).forEach(m => { cnt['m:' + m] = (cnt['m:' + m] || 0) + 1; });
    });
    const top = k => Object.entries(cnt).filter(([x]) => x[0] === k)
      .sort((x, y) => y[1] - x[1]).slice(0, 12).map(([x]) => [x.slice(2), x.slice(2)]);
    line('载体（Top12）', [['all', '全部载体']].concat(top('s')), state.support, v => { state.support = v; });
    line('活性金属（Top12）', [['all', '全部金属']].concat(top('m')), state.metal, v => { state.metal = v; });
  }
  if (state.module === 'M01') {
    const modes = d.nodes.filter(n => n.type === 'mode').map(n => n.name);
    const syncPaper = () => {
      if ((state.mode !== 'all' || state.decade !== 'all') && state.hidePaper) {
        state.hidePaper = false;
        $('#btnPaper').classList.add('on');
      }
    };
    line('反应模式', [['all', '全部模式']].concat(modes.map(m => [m, m.replace(' DRM', '')])), state.mode,
      v => { state.mode = v; syncPaper(); });
    line('发表年份', [['all', '全部年份']].concat(DECADES.map(x => [x, x])), state.decade,
      v => { state.decade = v; syncPaper(); });
  }
  if (state.module === 'M02') {
    const routes = d.nodes.filter(n => n.type === 'route')
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(n => [n.id, ROUTE_LABEL[n.id] || n.name]);
    line('技术路线', [['all', '全部路线']].concat(routes), state.route, v => { state.route = v; });
    const sups = d.nodes.filter(n => n.type === 'support')
      .sort((a, b) => (d.deg[b.id] || 0) - (d.deg[a.id] || 0)).slice(0, 14)
      .map(n => [n.name, n.name]);
    line('载体（按连接度 Top14）', [['all', '全部载体']].concat(sups), state.support, v => { state.support = v; });
    const mets = d.nodes.filter(n => n.type === 'metal')
      .sort((a, b) => (d.deg[b.id] || 0) - (d.deg[a.id] || 0)).slice(0, 14)
      .map(n => [n.name, n.name]);
    line('活性金属（Top14）', [['all', '全部金属']].concat(mets), state.metal, v => { state.metal = v; });
  }

  const acts = activeFilters().length;
  const q = state.q.trim();
  $('#filterHint').textContent = acts || q
    ? `已收敛：命中实体及其直接关联，共 ${baseSubgraph().nodes.length} 个实体。再次点“全部”恢复。`
    : '每个条件都会保留命中实体及其一跳邻居，便于顺着关系看上下文。';
}

function renderRelStruct() {
  const box = $('#relStruct');
  if (!state.module || !data()) { box.innerHTML = '<p class="empty">请选择档位。</p>'; return; }
  const { links } = baseSubgraph();
  const counts = {};
  links.forEach(l => { counts[l.rel] = (counts[l.rel] || 0) + 1; });
  const arr = Object.entries(counts).sort((a, b) => b[1] - a[1]);
  if (!arr.length) { box.innerHTML = '<p class="empty">当前筛选下没有关系。</p>'; return; }
  box.innerHTML = '';
  const list = document.createElement('div');
  list.className = 'rel-list';
  arr.forEach(([rel, c]) => {
    const b = document.createElement('button');
    b.className = 'rel' + (state.relFilter === rel ? ' on' : '');
    b.innerHTML = `<span>${rel}</span><span class="n">${c}</span>`;
    b.addEventListener('click', () => {
      state.relFilter = state.relFilter === rel ? null : rel;
      renderAll();
    });
    list.appendChild(b);
  });
  box.appendChild(list);
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = '点选一种关系，可在图中单独高亮该关系的连线。';
  box.appendChild(hint);
}

function renderEntityTree() {
  const box = $('#entityTree');
  if (!state.module || !data()) { box.innerHTML = '<p class="empty">请选择档位。</p>'; return; }
  const d = data();
  const q = state.q.trim().toLowerCase();
  const byType = {};
  d.nodes.forEach(n => {
    if (q.length >= 2 && (n.name + ' ' + ((n.props || {})['标题'] || '')).toLowerCase().indexOf(q) < 0) return;
    (byType[n.type] = byType[n.type] || []).push(n);
  });

  box.innerHTML = '';
  const types = TYPE_ORDER.filter(t => byType[t]);
  if (!types.length) { box.innerHTML = '<p class="empty">没有匹配的实体。</p>'; return; }

  types.forEach(t => {
    const list = byType[t].slice().sort((a, b) => (d.deg[b.id] || 0) - (d.deg[a.id] || 0));
    const det = document.createElement('details');
    det.className = 'tgroup';
    if (t === 'paper') det.open = false;
    det.innerHTML = `<summary>
        <span class="caret">▸</span>
        <span class="dot" style="background:${typeColor(t)}"></span>
        <span class="tname">${typeLabel(t)}</span>
        <span class="tcount">${list.length}</span>
      </summary>`;

    const acts = document.createElement('div');
    acts.className = 'tacts';
    const bAll = document.createElement('button'); bAll.textContent = '显示全部';
    const bNone = document.createElement('button'); bNone.textContent = '隐藏全部';
    bAll.addEventListener('click', (e) => {
      e.preventDefault();
      state.hiddenTypes.delete(t);
      list.forEach(n => state.hiddenEntities.delete(n.id));
      renderAll();
    });
    bNone.addEventListener('click', (e) => {
      e.preventDefault();
      state.hiddenTypes.add(t);
      renderAll();
    });
    acts.appendChild(bAll); acts.appendChild(bNone);
    det.appendChild(acts);

    const chips = document.createElement('div');
    chips.className = 'chips';
    const limit = (t === 'paper') ? Math.min(state.limit, list.length) : Math.min(list.length, 120);
    list.slice(0, limit).forEach(n => {
      const on = !state.hiddenTypes.has(t) && !state.hiddenEntities.has(n.id);
      const b = document.createElement('button');
      b.className = 'chip' + (on ? ' on' : '');
      b.innerHTML = `<span>${n.name}</span>`;
      b.title = `连接度 ${d.deg[n.id] || 0}`;
      b.addEventListener('click', () => {
        if (state.hiddenTypes.has(t)) {
          state.hiddenTypes.delete(t);
          list.forEach(x => state.hiddenEntities.delete(x.id));
        } else if (state.hiddenEntities.has(n.id)) {
          state.hiddenEntities.delete(n.id);
        } else {
          state.hiddenEntities.add(n.id);
        }
        renderAll();
      });
      chips.appendChild(b);
    });
    det.appendChild(chips);
    if (list.length > limit) {
      const more = document.createElement('button');
      more.className = 'more';
      more.textContent = `展开更多（还有 ${list.length - limit} 个，按连接度排序）`;
      more.addEventListener('click', (e) => {
        e.preventDefault();
        state.limit = t === 'paper' ? state.limit + 120 : list.length;
        renderEntityTree();
      });
      det.appendChild(more);
    }
    box.appendChild(det);
  });
}

/* ---------------- 标签层 ---------------- */
const labelsEl = document.getElementById('labels');
let labelItems = [];
let fitTimer = null;

function labelSet() {
  const n = current.nodes.length;
  if (n <= 40) return new Set(current.nodes.map(x => x.id));
  const maxLabels = n > 400 ? 26 : 34;
  return new Set(current.nodes.slice().sort((a, b) => b.__deg - a.__deg).slice(0, maxLabels).map(x => x.id));
}

function rebuildLabels() {
  labelsEl.innerHTML = '';
  labelItems = [];
  if (!state.module) return;
  const keep = labelSet();
  current.nodes.filter(n => state.labels && (keep.has(n.id) || n.id === state.selected || state.neighbors.has(n.id)))
    .sort((a, b) => b.__deg - a.__deg)
    .forEach(n => {
      const el = document.createElement('div');
      el.className = 'nlabel' + (state.selected && !state.neighbors.has(n.id) ? ' dim' : '')
        + (n.id === state.selected ? ' hi' : '');
      el.textContent = n.name.length > 26 ? n.name.slice(0, 26) + '…' : n.name;
      labelsEl.appendChild(el);
      labelItems.push({ n, d: el });
    });
}

function tickLabels() {
  if (labelItems.length && G) {
    const cam = G.camera();
    if (cam && cam.projectionMatrix) {
      const W = G.width(), H = G.height();
      const w = cam.matrixWorldInverse.elements, m = cam.projectionMatrix.elements;
      const placed = [];
      for (let i = 0; i < labelItems.length; i++) {
        const it = labelItems[i], n = it.n, el = it.d;
        if (n.x === undefined) { el.style.display = 'none'; continue; }
        const cx = w[0] * n.x + w[4] * n.y + w[8] * n.z + w[12];
        const cy = w[1] * n.x + w[5] * n.y + w[9] * n.z + w[13];
        const cz = w[2] * n.x + w[6] * n.y + w[10] * n.z + w[14];
        const cw = w[3] * n.x + w[7] * n.y + w[11] * n.z + w[15];
        const px = m[0] * cx + m[4] * cy + m[8] * cz + m[12] * cw;
        const py = m[1] * cx + m[5] * cy + m[9] * cz + m[13] * cw;
        const pw = m[3] * cx + m[7] * cy + m[11] * cz + m[15] * cw;
        if (pw <= 0.001) { el.style.display = 'none'; continue; }
        const sx = (px / pw * 0.5 + 0.5) * W, sy = (-py / pw * 0.5 + 0.5) * H;
        if (sx < -140 || sx > W + 140 || sy < -60 || sy > H + 60) { el.style.display = 'none'; continue; }
        const wlab = Math.min(170, el.textContent.length * 11 + 6);
        let clash = false;
        for (let k = 0; k < placed.length; k++) {
          const r = placed[k];
          if (Math.abs(r.x - sx) < (r.w + wlab) / 2 + 6 && Math.abs(r.y - sy) < 15) { clash = true; break; }
        }
        if (clash) { el.style.display = 'none'; continue; }
        placed.push({ x: sx, y: sy, w: wlab });
        el.style.display = 'block';
        el.style.transform = 'translate(' + sx.toFixed(1) + 'px,' + (sy + 9).toFixed(1) + 'px) translate(-50%,0)';
      }
    }
  }
  requestAnimationFrame(tickLabels);
}
requestAnimationFrame(tickLabels);

function frameGraph(ms) {
  const ns = current.nodes;
  if (!ns.length || !G) return;
  const pts = ns.filter(n => n.x !== undefined);
  if (!pts.length) return;
  let cx = 0, cy = 0, cz = 0;
  pts.forEach(n => { cx += n.x; cy += n.y; cz += n.z; });
  cx /= pts.length; cy /= pts.length; cz /= pts.length;
  // 用 85 分位半径而不是包围盒，避免少量“飞出去”的节点把镜头推太远
  const dists = pts.map(n => Math.hypot(n.x - cx, n.y - cy, n.z - cz)).sort((a, b) => a - b);
  const q = dists[Math.min(dists.length - 1, Math.floor(dists.length * 0.86))];
  const r = Math.max(45, q * 1.15);
  const c = { x: cx, y: cy, z: cz };
  const cam = G.camera();
  const fov = (cam && cam.fov) ? cam.fov : 50;
  G.cameraPosition({ x: c.x, y: c.y, z: c.z + r / Math.sin(fov * Math.PI / 360) }, c, ms === undefined ? 800 : ms);
}

function scheduleFit() {
  clearTimeout(fitTimer);
  state.userMoved = false;
  fitTimer = setTimeout(() => { if (!state.userMoved) frameGraph(700); }, 900);
  setTimeout(() => { if (!state.userMoved) frameGraph(500); }, 2800);
}

/* ---------------- 图渲染 ---------------- */
function nodeTooltip(n) {
  const entries = Object.entries(n.props || {}).filter(([, v]) => v).slice(0, 4);
  return `<div class="tt-name">${n.name}</div>
    <div class="tt-type">${typeLabel(n.type)} · ${(n.m || []).join(' / ')}</div>
    ${entries.map(([k, v]) => `<div class="tt-row"><span class="k">${k}</span><span class="v">${String(v).slice(0, 40)}</span></div>`).join('')}`;
}

function renderGraph() {
  const { nodes, links } = baseSubgraph();
  const usedIds = new Set(nodes.map(n => n.id));
  // 必须克隆：3d-force-graph 会把 source/target 字符串替换成节点对象，直接传缓存对象会污染原始数据
  const linksOut = links
    .filter(l => usedIds.has(l.source) && usedIds.has(l.target))
    .map(l => ({ source: l.source, target: l.target, rel: l.rel }));

  const deg = {};
  linksOut.forEach(l => {
    deg[l.source] = (deg[l.source] || 0) + 1;
    deg[l.target] = (deg[l.target] || 0) + 1;
  });

  const nodesOut = nodes.filter(n => (deg[n.id] || 0) > 0).map(n => ({
    id: n.id, name: n.name, type: n.type, m: n.m, props: n.props,
    __deg: deg[n.id] || 0,
    ...(state.pins[n.id] ? { fx: state.pins[n.id].x, fy: state.pins[n.id].y, fz: state.pins[n.id].z } : {})
  }));

  current = { nodes: nodesOut, links: linksOut };

  G.nodeVal(n => Math.sqrt(n.__deg + 1.2) * (n.type === 'paper' ? 0.5 : n.type === 'catalyst' ? 1.05 : 0.85))
    .nodeColor(n => {
      const base = typeColor(n.type);
      if (state.selected && !state.neighbors.has(n.id)) return fade(base, 0.16);
      return base;
    })
    .nodeLabel(n => nodeTooltip(n))
    .linkColor(l => {
      const s = typeof l.source === 'object' ? l.source.id : l.source;
      const t = typeof l.target === 'object' ? l.target.id : l.target;
      if (state.relFilter) return l.rel === state.relFilter ? 'rgba(240,179,87,.85)' : 'rgba(120,140,160,.05)';
      if (state.selected && (s === state.selected || t === state.selected)) return 'rgba(240,179,87,.8)';
      return n_colorLinkDefault;
    })
    .linkWidth(l => {
      if (state.relFilter) return l.rel === state.relFilter ? 1.1 : 0.15;
      const s = typeof l.source === 'object' ? l.source.id : l.source;
      const t = typeof l.target === 'object' ? l.target.id : l.target;
      if (state.selected && (s === state.selected || t === state.selected)) return 1.0;
      return 0.35;
    })
    .linkDirectionalParticles(l => {
      if (state.relFilter && l.rel === state.relFilter) return 3;
      const s = typeof l.source === 'object' ? l.source.id : l.source;
      const t = typeof l.target === 'object' ? l.target.id : l.target;
      if (state.selected && (s === state.selected || t === state.selected)) return 2;
      return 0;
    })
    .linkDirectionalParticleWidth(1.3)
    .linkDirectionalParticleColor(() => '#f0d29a');

  G.graphData({ nodes: nodesOut, links: linksOut });

  const m = MODULES[state.module];
  const actCount = activeFilters().length + (state.q.trim().length >= 2 ? 1 : 0);
  const hasPaperNode = nodesOut.some(n => n.type === 'paper');
  $('#stageTitle').innerHTML = `<b>${m.no} · ${m.title}</b>节点 ${nodesOut.length} · 关系 ${linksOut.length}` +
    (actCount ? ' · 已筛选' : '') + (hasPaperNode && state.hidePaper ? ' · 已隐藏文献节点' : '');

  const typesInView = TYPE_ORDER.filter(t => nodesOut.some(n => n.type === t));
  $('#legendItems').innerHTML = typesInView
    .map(t => `<span class="it"><i style="background:${typeColor(t)}"></i>${typeLabel(t)}</span>`).join('');
  $('#legend').style.display = typesInView.length ? 'block' : 'none';

  const ov = $('#overlay');
  if (!nodesOut.length) {
    ov.style.display = 'flex';
    ov.querySelector('h3').textContent = '当前筛选下没有可视实体';
    ov.querySelector('p').textContent = '放宽筛选，或在 ③ 中重新显示被隐藏的实体类型。';
  } else {
    ov.style.display = 'none';
  }

  rebuildLabels();
  state.fitPending = true;
  scheduleFit();
}

const n_colorLinkDefault = 'rgba(126,152,178,.30)';

/* 只更新高亮，不重建图数据（大图时更流畅） */
function updateHighlight() {
  if (!G || !current.nodes.length) return;
  G.nodeColor(n => {
    const base = typeColor(n.type);
    if (state.selected && !state.neighbors.has(n.id)) return fade(base, 0.16);
    return base;
  });
  G.linkColor(l => {
    const s = typeof l.source === 'object' ? l.source.id : l.source;
    const t = typeof l.target === 'object' ? l.target.id : l.target;
    if (state.relFilter) return l.rel === state.relFilter ? 'rgba(240,179,87,.85)' : 'rgba(120,140,160,.05)';
    if (state.selected && (s === state.selected || t === state.selected)) return 'rgba(240,179,87,.8)';
    return n_colorLinkDefault;
  });
  G.linkWidth(l => {
    if (state.relFilter) return l.rel === state.relFilter ? 1.1 : 0.15;
    const s = typeof l.source === 'object' ? l.source.id : l.source;
    const t = typeof l.target === 'object' ? l.target.id : l.target;
    if (state.selected && (s === state.selected || t === state.selected)) return 1.0;
    return 0.35;
  });
  rebuildLabels();
}

function renderAll() {
  renderModules();
  renderStats();
  renderFilters();
  renderRelStruct();
  renderEntityTree();
  if (state.module && data() && G) renderGraph();
  updateDetail();
}

/* ---------------- 交互 ---------------- */
function setModule(key) {
  state.module = key;
  state.relFilter = null;
  state.selected = null;
  state.neighbors = new Set();
  state.hiddenTypes = new Set();
  state.hiddenEntities = new Set();
  state.pins = {};
  state.mode = 'all'; state.decade = 'all';
  state.route = 'all'; state.support = 'all'; state.metal = 'all';
  state.hidePaper = (key !== 'M01');
  $('#btnPaper').classList.toggle('on', !state.hidePaper);
  $('#btnGen').disabled = false;
  loadModule(key).then(() => {
    const hasPaper = (cache[key].nodes || []).some(n => n.type === 'paper');
    $('#btnPaper').style.display = hasPaper ? '' : 'none';
    renderAll();
    if (window.innerWidth <= 1080) {
      setTimeout(() => document.querySelector('.stage').scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
    }
    state.fitPending = true;
    reheat();
  });
}

function bindGraphEvents() {
  G.onNodeClick(n => {
    state.selected = n.id;
    state.neighbors = new Set([n.id]);
    current.links.forEach(l => {
      const s = typeof l.source === 'object' ? l.source.id : l.source;
      const t = typeof l.target === 'object' ? l.target.id : l.target;
      if (s === n.id) state.neighbors.add(t);
      if (t === n.id) state.neighbors.add(s);
    });
    updateHighlight();
    updateDetail();
  });

  G.onNodeRightClick(n => {
    if (!n) return;
    if (state.pins[n.id]) {
      delete state.pins[n.id];
      n.fx = undefined; n.fy = undefined; n.fz = undefined;
    } else {
      state.pins[n.id] = { x: n.x, y: n.y, z: n.z };
      n.fx = n.x; n.fy = n.y; n.fz = n.z;
    }
    reheat();
  });

  G.onBackgroundClick(() => {
    state.selected = null;
    state.neighbors = new Set();
    updateHighlight();
    updateDetail();
  });
}

function updateDetail() {
  const box = $('#detail');
  const d = state.module && data();
  if (!state.selected || !d || !d.nodeById[state.selected]) { box.classList.remove('show'); return; }
  const n = d.nodeById[state.selected];
  box.classList.add('show');
  $('#dName').textContent = n.name;
  $('#dType').textContent = typeLabel(n.type) + ' · ' + (n.m || []).join(' / ');
  $('#dDot').style.background = typeColor(n.type);

  const props = Object.entries(n.props || {}).filter(([, v]) => v !== '' && v !== null);
  $('#dProps').innerHTML = props.length
    ? props.map(([k, v]) => `<div class="pr"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')
    : '<div class="pr"><span class="v">该实体无附加属性。</span></div>';

  const rows = [];
  d.links.forEach(l => {
    if (l.source === n.id) rows.push({ rel: l.rel, other: l.target, dir: '→' });
    if (l.target === n.id) rows.push({ rel: l.rel, other: l.source, dir: '←' });
  });
  const shown = rows.slice(0, 60);
  $('#dRel').innerHTML = shown.length
    ? shown.map(r => `<div class="row"><span class="rr">${r.dir} ${r.rel}</span><span>${(d.nodeById[r.other] || {}).name || r.other}</span></div>`).join('') +
      (rows.length > 60 ? `<div class="row"><span class="rr">…</span><span>另有 ${rows.length - 60} 条</span></div>` : '')
    : '<div class="row"><span>无</span></div>';
}

$('#dClose').addEventListener('click', () => {
  state.selected = null;
  state.neighbors = new Set();
  updateHighlight();
  updateDetail();
});

$('#btnGen').addEventListener('click', () => {
  if (!state.module) return;
  state.fitPending = true;
  renderGraph();
});

$('#btnFit').addEventListener('click', () => frameGraph(700));

$('#btnLabels').addEventListener('click', (e) => {
  state.labels = !state.labels;
  e.currentTarget.classList.toggle('on', state.labels);
  rebuildLabels();
});

$('#btnPaper').addEventListener('click', (e) => {
  state.hidePaper = !state.hidePaper;
  e.currentTarget.classList.toggle('on', !state.hidePaper);
  renderAll();
});

$('#btnRotate').addEventListener('click', (e) => {
  state.rotate = !state.rotate;
  const c = G.controls();
  c.autoRotate = state.rotate;
  c.autoRotateSpeed = 0.5;
  e.currentTarget.classList.toggle('on', state.rotate);
});

$('#btnReset').addEventListener('click', () => {
  state.mode = 'all'; state.decade = 'all';
  state.route = 'all'; state.support = 'all'; state.metal = 'all';
  state.relFilter = null;
  state.hiddenTypes = new Set();
  state.hiddenEntities = new Set();
  state.selected = null;
  state.neighbors = new Set();
  state.pins = {};
  state.q = '';
  state.hidePaper = false;
  $('#q').value = '';
  $('#btnPaper').classList.add('on');
  renderAll();
});

let qTimer = null;
$('#q').addEventListener('input', (e) => {
  state.q = e.target.value;
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { state.selected = null; state.neighbors = new Set(); renderAll(); }, 260);
});

document.getElementById('graph').addEventListener('contextmenu', e => e.preventDefault());

/* ---------------- 启动 ---------------- */
function loadLib(i) {
  const SRCS = [
    'https://fastly.jsdelivr.net/npm/3d-force-graph@1.79.1/dist/3d-force-graph.min.js',
    'https://cdn.jsdelivr.net/npm/3d-force-graph@1.79.1/dist/3d-force-graph.min.js'
  ];
  if (typeof ForceGraph3D === 'function') return finish();
  if (i >= SRCS.length) {
    const ov = $('#overlay');
    ov.style.display = 'flex';
    ov.querySelector('h3').textContent = '3D 渲染库未能加载';
    ov.querySelector('p').textContent = '请检查网络后刷新；左侧实体与关系统计仍可查看。';
    return;
  }
  const sc = document.createElement('script');
  sc.src = SRCS[i];
  sc.onload = () => loadLib(i + 1);
  sc.onerror = () => loadLib(i + 1);
  document.head.appendChild(sc);
}

function finish() {
  boot();
  window.__ready = true;
  $('#btnGen').disabled = !state.module;
  renderAll();
  const ov = $('#overlay');
  ov.querySelector('h3').textContent = '选择档位，展开它的关系结构';
  ov.querySelector('p').innerHTML = 'M01 文献与材料基本信息关联网 · M02 催化剂与技术路线 · M03 催化剂—条件—性能—失活<br>M03 以催化剂为起点直接连条件与性能，可按类型、实体与 metadata 逐层收敛。';
  setTimeout(sizeStage, 200);
}

fetchJSON('data/manifest.json').then(mf => {
  manifest = mf;
  const px = (mf.modules.M01.types.paper || 0);
  const cx = (mf.modules.M01.types.catalyst || 0);
  $('#tagScale').textContent = px + ' 篇文献 · ' + cx + ' 个归一催化剂实体';
  return loadModule('M01');
}).then(() => {
  state.module = 'M01';
  renderAll();
  loadLib(0);
}).catch(() => {});
