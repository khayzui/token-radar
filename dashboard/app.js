// LAUNCH RADAR dashboard. Reads window.RADAR (written beside dashboard/ by main.ts) and renders the
// ranked pre-token board, a per-protocol detail drawer, the market comps the multiples come from,
// and the model itself. No network: every byte shown is in data.js. The page recomputes each row's
// implied value and signal score from the snapshot figures, so the code on screen and the numbers
// in board.json are visibly the same arithmetic.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('app');
  var drawer = document.getElementById('drawer');

  var params = new URLSearchParams(location.search);
  var shot = params.get('shot');
  var state = { tab: 'board', q: '', verdict: 'all', category: 'all', chain: 'all', watchlistOnly: false, sortKey: 'rank', sortDir: 1, selected: null };
  if (shot === 'detail') state.selected = DATA.rows[0] ? DATA.rows[0].slug : null;
  if (shot === 'filtered') { state.verdict = 'FARM NOW'; state.sortKey = 'signal_score'; state.sortDir = -1; }
  if (shot === 'comps') state.tab = 'comps';

  var compByCat = {};
  DATA.comps.forEach(function (c) { compByCat[c.category] = c; });
  var rowBySlug = {};
  DATA.rows.forEach(function (r) { rowBySlug[r.slug] = r; });

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(3) + 'x'; }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  // The model, recomputed in the page from the same inputs main.ts used.
  function priceOf(row) {
    var m = DATA.model;
    var comp = compByCat[row.category || 'Uncategorized'];
    var multiple = comp ? comp.multiple : clamp(DATA.global_multiple, m.multiple_min, m.multiple_max);
    var momentum = 1 + (clamp(row.change_7d === null ? 0 : row.change_7d, m.momentum_floor, m.momentum_cap) / 100) * m.momentum_weight;
    var age = row.age_days === null ? m.unknown_age_days : row.age_days;
    var maturity = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var breadth = 1 + Math.min(Math.max(row.chains.length - 1, 0), m.breadth_max_chains) * m.breadth_per_chain;
    var peers = comp ? comp.peers : 0;
    function blend(catQ, gQ) { return clamp((peers * clamp(catQ, m.multiple_min, m.multiple_max) + m.shrink_k * gQ) / (peers + m.shrink_k), m.multiple_min, m.multiple_max); }
    function at(mult) { return Math.max(1, Math.round(row.tvl_usd * mult * momentum * maturity * breadth)); }
    return {
      multiple: multiple, peers: peers, momentum: momentum, maturity: maturity, breadth: breadth,
      implied: at(multiple), low: at(blend(comp ? comp.p25 : DATA.global_p25, DATA.global_p25)), high: at(blend(comp ? comp.p75 : DATA.global_p75, DATA.global_p75)),
    };
  }
  function scoreParts(row) {
    var comp = compByCat[row.category || 'Uncategorized'];
    var size = clamp(((Math.log10(Math.max(row.tvl_usd, 1)) - 6.7) / 2.8) * 30, 0, 30);
    var momentum = row.change_7d === null ? 8 : clamp(((clamp(row.change_7d, -30, 30) + 30) / 60) * 20, 0, 20);
    var maturity = row.age_days === null ? 10 : row.age_days < 90 ? 6 : row.age_days < 180 ? 12 : row.age_days <= 900 ? 20 : 16;
    var breadth = row.chains.length >= 6 ? 15 : row.chains.length >= 3 ? 12 : row.chains.length === 2 ? 8 : 4;
    var precedent = !comp || comp.peers === 0 ? 3 : 6 + 9 * clamp(comp.live_share, 0, 1);
    return [
      { label: 'Size (TVL)', pts: size, max: 30 },
      { label: 'Momentum 7d', pts: momentum, max: 20 },
      { label: 'Maturity', pts: maturity, max: 20 },
      { label: 'Chain breadth', pts: breadth, max: 15 },
      { label: 'Token precedent', pts: precedent, max: 15 },
    ];
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined || child === false) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }
  function badgeClass(v) { return v === 'FARM NOW' ? 'badge farm' : v === 'WATCH' ? 'badge watch' : 'badge long'; }
  function scoreClass(s) { return s >= 68 ? 'scorebar' : s >= 45 ? 'scorebar mid' : 'scorebar low'; }

  // ---- header + KPIs ----
  document.getElementById('top-meta').innerHTML =
    'Snapshot <b>' + DATA.as_of + '</b> · sealed DefiLlama fetch<br>Model <b>' + DATA.model_version + '</b> · watchlist floor <b>' + fmtUsd(DATA.floor_usd) + '</b>';
  var boardTotal = DATA.rows.reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
  var top10 = DATA.rows.slice(0, 10).reduce(function (a, r) { return a + r.implied_value_usd; }, 0);
  var kpis = [
    { label: 'Protocols scanned', value: String(DATA.protocols_scanned), sub: 'every protocol in the snapshot' },
    { label: 'Watchlist covered', value: DATA.watchlist_size + '/' + DATA.watchlist_size, sub: 'the house floor, in full' },
    { label: 'Pre-token ranked', value: String(DATA.board_size), sub: DATA.early_size + ' found below the floor' },
    { label: 'Farm now', value: String(DATA.farm_now_size), sub: 'signal score 68+', hot: true },
    { label: 'Board implied value', value: fmtUsd(boardTotal), sub: 'top 10 hold ' + Math.round((top10 / boardTotal) * 100) + '%' },
    { label: 'Live comps priced', value: String(DATA.comps.reduce(function (a, c) { return a + c.peers; }, 0)), sub: 'market median ' + fmtMult(DATA.global_multiple) + ' mcap/TVL' },
  ];
  var kpiWrap = document.getElementById('kpis');
  kpis.forEach(function (k) {
    kpiWrap.appendChild(el('div', { class: 'kpi' + (k.hot ? ' hot' : '') },
      el('div', { class: 'k-label', text: k.label }),
      el('div', { class: 'k-value', text: k.value }),
      el('div', { class: 'k-sub', text: k.sub })));
  });
  document.getElementById('foot').textContent =
    'Source: ' + DATA.source + ' · A protocol here "records no token" in DefiLlama\'s record; that is not proof it has none. ' +
    'Implied value is this radar\'s claim if the record holds — not a prediction that a token will launch, and not financial advice. Farm only what you can afford to lose.';

  // ---- tabs ----
  var tabs = document.getElementById('tabs');
  tabs.addEventListener('click', function (e) {
    var t = e.target.closest('[data-tab]');
    if (!t) return;
    state.tab = t.getAttribute('data-tab');
    render();
  });

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { seen[r.category || 'Uncategorized'] = true; });
    return Object.keys(seen).sort();
  }
  function chains() {
    var seen = {};
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { seen[c] = true; }); });
    return Object.keys(seen).sort();
  }

  function filteredRows() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.verdict !== 'all' && r.verdict !== state.verdict) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) === -1) return false;
      if (state.watchlistOnly && !r.on_watchlist) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
    var k = state.sortKey;
    rows.sort(function (a, b) {
      var va = a[k], vb = b[k];
      if (va === null || va === undefined) va = -Infinity;
      if (vb === null || vb === undefined) vb = -Infinity;
      if (typeof va === 'string') return state.sortDir * va.localeCompare(vb);
      return state.sortDir * (va - vb) || a.rank - b.rank;
    });
    return rows;
  }

  function sortHeader(label, key) {
    var active = state.sortKey === key;
    return el('th', {
      class: 'sortable', onclick: function () {
        if (state.sortKey === key) state.sortDir = -state.sortDir;
        else { state.sortKey = key; state.sortDir = key === 'rank' || key === 'name' ? 1 : -1; }
        render();
      },
    }, label, active ? el('span', { class: 'arrow', text: state.sortDir === 1 ? ' ▲' : ' ▼' }) : null);
  }

  function renderBoard(panel) {
    var formula = el('div', { class: 'formula-strip', html:
      'Implied value = <b>TVL × category multiple</b> (median mcap/TVL of live-token peers, shrunk to the market median ' + fmtMult(DATA.global_multiple) + ') × <b>momentum</b> × <b>maturity</b> × <b>chain breadth</b>. ' +
      'Every row is recomputed in this page from the snapshot figures — open a protocol to see its build-up.' });
    var controls = el('div', { class: 'controls' });
    var search = el('input', { type: 'search', placeholder: 'Search protocol, slug, category…', value: state.q, oninput: function (e) { state.q = e.target.value; renderTable(); } });
    controls.appendChild(search);
    ['all', 'FARM NOW', 'WATCH', 'LONG SHOT'].forEach(function (v) {
      controls.appendChild(el('button', {
        class: 'chip' + (state.verdict === v ? ' active' + (v === 'WATCH' ? ' warn' : v === 'LONG SHOT' ? ' bad' : '') : ''),
        text: v === 'all' ? 'All verdicts' : v,
        onclick: function () { state.verdict = v; render(); },
      }));
    });
    var catSel = el('select', { onchange: function (e) { state.category = e.target.value; render(); } });
    catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
    categories().forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c, selected: state.category === c ? 'selected' : null })); });
    controls.appendChild(catSel);
    var chainSel = el('select', { onchange: function (e) { state.chain = e.target.value; render(); } });
    chainSel.appendChild(el('option', { value: 'all', text: 'All chains' }));
    chains().forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c, selected: state.chain === c ? 'selected' : null })); });
    controls.appendChild(chainSel);
    var wlBox = el('input', { type: 'checkbox', onchange: function (e) { state.watchlistOnly = e.target.checked; render(); } });
    if (state.watchlistOnly) wlBox.checked = true;
    controls.appendChild(el('label', { class: 'toggle' }, wlBox, 'Watchlist only'));
    var count = el('span', { class: 'result-count', id: 'result-count' });
    controls.appendChild(count);

    var tableWrap = el('div', { id: 'table-wrap' });
    panel.appendChild(formula);
    panel.appendChild(controls);
    panel.appendChild(tableWrap);
    renderTable();

    function renderTable() {
      var rows = filteredRows();
      var c = document.getElementById('result-count');
      if (c) c.textContent = rows.length + ' of ' + DATA.board_size + ' protocols';
      tableWrap.innerHTML = '';
      if (rows.length === 0) {
        tableWrap.appendChild(el('div', { class: 'empty', text: 'No protocol matches these filters. Loosen one and the radar fills again.' }));
        return;
      }
      var table = el('table');
      var thead = el('thead');
      thead.appendChild(el('tr', null,
        sortHeader('Rank', 'rank'), sortHeader('Protocol', 'name'), el('th', { text: 'Category' }),
        el('th', { text: 'Chains' }), sortHeader('TVL', 'tvl_usd'), sortHeader('7d', 'change_7d'),
        sortHeader('Implied value', 'implied_value_usd'), sortHeader('Signal', 'signal_score'), el('th', { text: 'Verdict' })));
      table.appendChild(thead);
      var tbody = el('tbody');
      rows.slice(0, 120).forEach(function (r) {
        var bar = el('span', { class: scoreClass(r.signal_score) }, el('i', { style: 'width:' + r.signal_score + '%' }));
        var tr = el('tr', { class: state.selected === r.slug ? 'selected' : '', onclick: function () { state.selected = r.slug; render(); } },
          el('td', { class: 'rank' + (r.rank <= 10 ? ' top' : ''), text: '#' + r.rank }),
          el('td', null, el('span', { class: 'pname', text: r.name }), r.on_watchlist ? el('span', { class: 'wl', text: 'WATCHLIST' }) : null, el('span', { class: 'pslug', text: r.slug })),
          el('td', { text: r.category || 'Uncategorized' }),
          el('td', { class: 'chains', text: r.chains.length ? r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') : '—' }),
          el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
          el('td', { class: 'num ' + (r.change_7d === null ? 'faint' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
          el('td', null, el('span', { class: 'implied', text: fmtUsd(r.implied_value_usd) }), el('span', { class: 'range', text: fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) })),
          el('td', null, bar, el('span', { class: 'num', text: String(r.signal_score) })),
          el('td', null, el('span', { class: badgeClass(r.verdict), text: r.verdict })));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      tableWrap.appendChild(table);
      if (rows.length > 120) tableWrap.appendChild(el('div', { class: 'empty', text: 'Showing the first 120 — narrow the filters to see the rest.' }));
    }
  }

  function renderComps(panel) {
    var grid = el('div', { class: 'grid2' });
    var left = el('div', { class: 'card' });
    left.appendChild(el('h3', { text: 'Category multiples — what the market pays per $1 of TVL' }));
    left.appendChild(el('p', { html: 'Each multiple is the <b>median mcap/TVL of the snapshot\'s live-token protocols</b> in that category, shrunk toward the market median <b>' + fmtMult(DATA.global_multiple) + '</b> when a category has few traded peers. The board prices every pre-token protocol at its own category\'s multiple.' }));
    var t = el('table');
    t.appendChild(el('thead', null, el('tr', null, el('th', { text: 'Category' }), el('th', { text: 'Peers' }), el('th', { text: 'Median' }), el('th', { text: 'p25–p75' }), el('th', { text: 'Applied' }))));
    var tb = el('tbody');
    DATA.comps.forEach(function (c) {
      tb.appendChild(el('tr', null,
        el('td', { text: c.category }), el('td', { class: 'num', text: String(c.peers) }),
        el('td', { class: 'num', text: fmtMult(c.median) }),
        el('td', { class: 'num muted', text: fmtMult(c.p25) + ' – ' + fmtMult(c.p75) }),
        el('td', { class: 'num', text: fmtMult(c.multiple) })));
    });
    t.appendChild(tb);
    left.appendChild(t);
    left.appendChild(el('p', { class: 'faint', text: 'Categories with no live-token peer are priced at the market median and flagged on their rows.' }));

    var right = el('div', { class: 'card' });
    right.appendChild(el('h3', { text: 'Live tokens — the market\'s own values, kept apart' }));
    right.appendChild(el('p', { text: 'These protocols already trade, so the radar never ranks them: it shows their real market caps as the comparable set the board is priced from.' }));
    var t2 = el('table');
    t2.appendChild(el('thead', null, el('tr', null, el('th', { text: 'Protocol' }), el('th', { text: 'Category' }), el('th', { text: 'TVL' }), el('th', { text: 'Mcap' }), el('th', { text: 'Multiple' }), el('th', { text: '7d' }))));
    var tb2 = el('tbody');
    DATA.live.forEach(function (r) {
      tb2.appendChild(el('tr', null,
        el('td', null, el('span', { class: 'pname', text: r.name })),
        el('td', { text: r.category || '—' }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { class: 'num', text: fmtMult(r.multiple) }),
        el('td', { class: 'num ' + (r.change_7d === null ? 'faint' : r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) })));
    });
    t2.appendChild(tb2);
    right.appendChild(t2);
    grid.appendChild(left);
    grid.appendChild(right);
    panel.appendChild(grid);
  }

  function renderModel(panel) {
    var m = DATA.model;
    var grid = el('div', { class: 'grid2' });
    var left = el('div', { class: 'card' });
    left.appendChild(el('h3', { text: 'The value model — ' + DATA.model_version }));
    left.appendChild(el('div', { class: 'formula', text:
      'multiple  = shrink(category median mcap/TVL, market median, k=' + m.shrink_k + ')\n' +
      'momentum  = 1 + clamp(change_7d, ' + m.momentum_floor + ', ' + m.momentum_cap + ') / 100 × ' + m.momentum_weight + '\n' +
      'maturity  = ' + m.maturity_floor + ' + ' + m.maturity_range + ' × min(age_days, ' + m.maturity_days + ') / ' + m.maturity_days + '\n' +
      'breadth   = 1 + min(chains − 1, ' + m.breadth_max_chains + ') × ' + m.breadth_per_chain + '\n' +
      'implied   = TVL × multiple × momentum × maturity × breadth' }));
    left.appendChild(el('p', { html: 'The multiple is not a house guess: it is the <b>median market-cap-to-TVL ratio of the live-token protocols in the same snapshot</b>, taken category by category and shrunk toward the market median (' + fmtMult(DATA.global_multiple) + ') when a category has few traded peers. The p25–p75 spread of the same peers gives every row its implied range.' }));
    left.appendChild(el('p', { text: 'Momentum prices the seven-day TVL trend, maturity prices how long the protocol has run with no token, and breadth prices how many chains would carry its holder base. Unreported growth is treated as neutral, never invented; an unknown listing date is priced at ' + m.unknown_age_days + ' days and flagged.' }));
    left.appendChild(el('p', { text: 'The board covers the whole watchlist and adds every other pre-token protocol that is not a product of a traded token (bridges, liquid staking, wrapped products, exchange products and versioned pools are excluded by the same rule the watchlist uses). Live-token protocols are never ranked; they appear only as comps.' }));

    var right = el('div', { class: 'card' });
    right.appendChild(el('h3', { text: 'Signal score & verdicts' }));
    right.appendChild(el('p', { html: 'The <b>Signal Score (0–100)</b> grades launch readiness separately from value: size 30, seven-day momentum 20, maturity 20, chain breadth 15, and category token precedent 15 (whether peers in the category already trade). <b>FARM NOW</b> at 68+, <b>WATCH</b> at 45–67, <b>LONG SHOT</b> below 45. Farm plans size down and hold longer as the verdict weakens.' }));
    var t = el('table', { class: 'const' });
    var rows = [
      ['Shrinkage k (peer weight)', m.shrink_k],
      ['Multiple clamp', fmtMult(m.multiple_min) + ' – ' + fmtMult(m.multiple_max)],
      ['Momentum weight', m.momentum_weight],
      ['Maturity floor / range', m.maturity_floor + ' / ' + m.maturity_range],
      ['Maturity horizon (days)', m.maturity_days],
      ['Unknown age priced at (days)', m.unknown_age_days],
      ['Breadth per extra chain', m.breadth_per_chain],
      ['Market median multiple', fmtMult(DATA.global_multiple)],
      ['Market p25 – p75', fmtMult(DATA.global_p25) + ' – ' + fmtMult(DATA.global_p75)],
    ];
    var tb = el('tbody');
    rows.forEach(function (r) { tb.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { text: String(r[1]) }))); });
    t.appendChild(tb);
    right.appendChild(t);
    right.appendChild(el('div', { class: 'note', text: 'Honesty note: "pre-token" means DefiLlama\'s record carries no token for the protocol. A protocol may still have a token its record does not carry, and no score here predicts whether or when a token launches.' }));
    grid.appendChild(left);
    grid.appendChild(right);
    panel.appendChild(grid);
  }

  function parseStep(s) {
    var costAt = s.lastIndexOf(' Cost: ');
    var timeAt = s.lastIndexOf(' Time: ');
    if (costAt === -1 || timeAt === -1) return { text: s, cost: null, time: null };
    return { text: s.slice(0, costAt), cost: s.slice(costAt + 7, timeAt), time: s.slice(timeAt + 7).replace(/\.$/, '') };
  }

  function renderDrawer() {
    var row = state.selected ? rowBySlug[state.selected] : null;
    if (!row) { drawer.hidden = true; drawer.innerHTML = ''; return; }
    drawer.hidden = false;
    drawer.innerHTML = '';
    var p = priceOf(row);
    var parts = scoreParts(row);
    var comp = compByCat[row.category || 'Uncategorized'];
    drawer.appendChild(el('button', { class: 'close', text: 'Close ✕', onclick: function () { state.selected = null; render(); } }));
    drawer.appendChild(el('h2', { text: row.name }));
    drawer.appendChild(el('div', { class: 'sub', text:
      '#' + row.rank + ' of ' + DATA.board_size + ' · ' + (row.category || 'Uncategorized') + ' · ' +
      (row.chains.length ? row.chains.join(', ') : 'no chains listed') + ' · listed ' + (row.listed_at || 'unknown') + ' (' + fmtAge(row.age_days) + ')' +
      (row.on_watchlist ? ' · on the house watchlist' : ' · found below the watchlist floor') }));
    drawer.appendChild(el('div', { class: 'verdict-line' },
      el('span', { class: badgeClass(row.verdict), text: row.verdict }),
      el('span', { class: 'big-score', text: String(row.signal_score) }),
      el('span', { class: 'muted', text: 'signal score / 100' })));

    var sec1 = el('div', { class: 'dsec' });
    sec1.appendChild(el('h3', { text: 'Implied value build-up' }));
    var bt = el('table', { class: 'buildup' });
    var btb = el('tbody');
    function brow(label, value) { btb.appendChild(el('tr', null, el('td', { text: label }), el('td', { text: value }))); }
    brow('TVL (snapshot)', fmtUsd(row.tvl_usd));
    brow('× Category multiple' + (comp ? ' (' + row.category + ', ' + comp.peers + ' live peers, median ' + fmtMult(comp.median) + ')' : ' (market median — no live peers)'), fmtMult(p.multiple));
    brow('× Momentum (7d ' + fmtPct(row.change_7d) + ')', p.momentum.toFixed(3) + 'x');
    brow('× Maturity (' + fmtAge(row.age_days) + ' with no token)', p.maturity.toFixed(3) + 'x');
    brow('× Chain breadth (' + row.chains.length + ' chain' + (row.chains.length === 1 ? '' : 's') + ')', p.breadth.toFixed(3) + 'x');
    btb.appendChild(el('tr', { class: 'total' }, el('td', { text: '= Implied value' }), el('td', { text: fmtUsd(p.implied) + (p.implied === row.implied_value_usd ? ' ✓' : '') })));
    bt.appendChild(btb);
    sec1.appendChild(bt);
    var lo = Math.log10(Math.max(p.low, 1)), hi = Math.log10(Math.max(p.high, 2)), mid = Math.log10(Math.max(p.implied, 1));
    var leftPct = clamp(((lo - (lo - 0.4)) / (hi - lo + 0.8)) * 100, 0, 100);
    var widthPct = clamp(((hi - lo) / (hi - lo + 0.8)) * 100, 4, 100);
    var pinPct = clamp(((mid - (lo - 0.4)) / (hi - lo + 0.8)) * 100, 0, 100);
    sec1.appendChild(el('div', { class: 'rangebar' },
      el('span', { class: 'band', style: 'left:' + leftPct + '%;width:' + widthPct + '%' }),
      el('span', { class: 'pin', style: 'left:' + pinPct + '%' })));
    sec1.appendChild(el('div', { class: 'range-labels' },
      el('span', { text: 'p25 ' + fmtUsd(p.low) }), el('span', { text: 'implied ' + fmtUsd(p.implied) }), el('span', { text: 'p75 ' + fmtUsd(p.high) })));
    sec1.appendChild(el('p', { class: 'faint', text: 'Range from the p25–p75 spread of the same comparable multiples. ✓ = this page\'s recomputation matches board.json.' }));
    drawer.appendChild(sec1);

    var sec2 = el('div', { class: 'dsec' });
    sec2.appendChild(el('h3', { text: 'Signal score breakdown' }));
    parts.forEach(function (part) {
      sec2.appendChild(el('div', { class: 'sbar-row' },
        el('span', { text: part.label }),
        el('span', { class: 'sbar' }, el('i', { style: 'width:' + (part.pts / part.max) * 100 + '%' })),
        el('span', { class: 'num', text: Math.round(part.pts) + '/' + part.max })));
    });
    drawer.appendChild(sec2);

    var sec3 = el('div', { class: 'dsec' });
    sec3.appendChild(el('h3', { text: 'Risk check' }));
    var flags = el('ul', { class: 'flags' });
    if (row.risk_flags.length === 0) flags.appendChild(el('li', { class: 'ok', text: 'No risk flags on this record: growth reported, track record established, multi-chain, priced from live peers.' }));
    row.risk_flags.forEach(function (f) { flags.appendChild(el('li', { text: '⚠ ' + f })); });
    sec3.appendChild(flags);
    drawer.appendChild(sec3);

    var peers = DATA.live.filter(function (l) { return (l.category || 'Uncategorized') === (row.category || 'Uncategorized'); });
    if (peers.length > 0) {
      var sec4 = el('div', { class: 'dsec' });
      sec4.appendChild(el('h3', { text: 'Live peers pricing this row' }));
      var pt = el('table', { class: 'peers' });
      var ptb = el('tbody');
      peers.slice(0, 6).forEach(function (l) {
        ptb.appendChild(el('tr', null,
          el('td', { text: l.name }), el('td', { class: 'num', text: 'TVL ' + fmtUsd(l.tvl_usd) }),
          el('td', { class: 'num', text: 'mcap ' + fmtUsd(l.mcap_usd) }), el('td', { class: 'num', text: fmtMult(l.multiple) })));
      });
      pt.appendChild(ptb);
      sec4.appendChild(pt);
      drawer.appendChild(sec4);
    }

    var sec5 = el('div', { class: 'dsec' });
    sec5.appendChild(el('h3', { text: 'Farm plan — ' + row.verdict.toLowerCase() + ' sizing' }));
    var steps = el('ol', { class: 'steps' });
    row.farm_steps.forEach(function (s) {
      var parsed = parseStep(s);
      var meta = el('div', { class: 'meta' });
      if (parsed.cost) meta.appendChild(el('span', { class: 'm', text: 'Cost: ' + parsed.cost }));
      if (parsed.time) meta.appendChild(el('span', { class: 'm', text: 'Time: ' + parsed.time }));
      steps.appendChild(el('li', null, el('span', { class: 'n' }), el('div', { class: 'txt' }, parsed.text, meta)));
    });
    sec5.appendChild(steps);
    drawer.appendChild(sec5);
    drawer.scrollTop = 0;
  }

  function render() {
    app.setAttribute('aria-busy', 'false');
    Array.prototype.forEach.call(tabs.children, function (b) {
      b.className = 'tab' + (b.getAttribute('data-tab') === state.tab ? ' active' : '');
    });
    app.innerHTML = '';
    var panel = el('section', { class: 'panel' });
    app.appendChild(panel);
    if (state.tab === 'board') renderBoard(panel);
    else if (state.tab === 'comps') renderComps(panel);
    else renderModel(panel);
    renderDrawer();
  }
  render();
})();
