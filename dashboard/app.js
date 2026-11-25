// Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, a live-token comparison, the model itself, and a per-protocol detail view with the
// model's arithmetic and the protocol's farm plan. No network: every byte it shows is in data.js, and
// every farm plan it prints is the exact string board.json carries for that protocol.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var WATCH = {};
  (DATA.watchlist || []).forEach(function (s) { WATCH[s] = true; });

  var state = { tab: 'board', q: '', set: 'all', category: 'all', chain: 'all', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtFull(n) { return n === null || n === undefined || !isFinite(n) ? 'n/a' : usd.format(n); }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return n === null || n === undefined ? 'n/a' : n.toFixed(3).replace(/0$/, ''); }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined) return;
        if (k === 'text') node.textContent = v;
        else if (k === 'class') node.className = v;
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
        else if (k === 'selected' || k === 'checked') { if (v) node.setAttribute(k, k); }
        else node.setAttribute(k, v);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  /* Hash state: #board, #live, #model, #p/<slug>; board filters ride along as #board?cat=X&set=watch. */
  function readHash() {
    var h = location.hash.replace(/^#/, '');
    var q = '';
    var at = h.indexOf('?');
    if (at >= 0) { q = h.slice(at + 1); h = h.slice(0, at); }
    var params = {};
    q.split('&').forEach(function (pair) {
      var kv = pair.split('=');
      if (kv.length === 2) params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1]);
    });
    if (h.indexOf('p/') === 0) { state.tab = 'board'; state.selected = h.slice(2); }
    else if (h === 'live' || h === 'model') state.tab = h;
    else state.tab = 'board';
    if (params.cat) state.category = params.cat;
    if (params.set) state.set = params.set;
    if (params.chain) state.chain = params.chain;
    if (params.q) state.q = params.q;
    if (params.sort) state.sort = params.sort;
  }
  function writeHash() {
    var h = state.selected ? 'p/' + state.selected : state.tab;
    if (!state.selected && state.tab === 'board') {
      var parts = [];
      if (state.category !== 'all') parts.push('cat=' + encodeURIComponent(state.category));
      if (state.set !== 'all') parts.push('set=' + state.set);
      if (state.chain !== 'all') parts.push('chain=' + encodeURIComponent(state.chain));
      if (state.q) parts.push('q=' + encodeURIComponent(state.q));
      if (state.sort !== 'implied') parts.push('sort=' + state.sort);
      if (parts.length) h += '?' + parts.join('&');
    }
    if (location.hash !== '#' + h) history.replaceState(null, '', '#' + h);
  }

  function visibleRows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.set === 'watch' && !WATCH[r.slug]) return false;
      if (state.set === 'early' && WATCH[r.slug]) return false;
      if (state.category !== 'all' && (r.category || 'Uncategorized') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug + ' ' + (r.category || '')).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function sortedRows(list) {
    var key = state.sort, dir = state.dir;
    function val(r) {
      if (key === 'tvl') return r.tvl_usd;
      if (key === 'change') return r.change_7d === null ? -Infinity : r.change_7d;
      if (key === 'age') return r.age_days === null ? -1 : r.age_days;
      if (key === 'mult') return r.category_multiple;
      if (key === 'rank') return r.rank;
      return r.implied_value_usd;
    }
    return list.slice().sort(function (a, b) {
      var d = val(a) - val(b);
      if (d !== 0) return d * dir;
      return a.rank - b.rank;
    });
  }

  function radarMark() {
    /* Pure CSS rings and sweep: no image, no namespace string, nothing fetched. */
    return el('div', { 'class': 'radar-mark', 'aria-hidden': 'true' },
      el('i', { 'class': 'sweep' }), el('i', { 'class': 'dot' }));
  }

  function header() {
    return el('header', null,
      el('div', { 'class': 'masthead' },
        radarMark(),
        el('div', null,
          el('p', { 'class': 'kicker', text: 'Token launch radar · model ' + DATA.model_version }),
          el('h1', { text: 'Protocols that have not launched a token yet, ranked by what the launch would be worth' }),
          el('p', { 'class': 'lede' },
            'Every protocol in the snapshot that records no token is scored by one model: its TVL priced at the multiple the market pays for its own category, adjusted for its 7-day growth and for how long it has run tokenless. ',
            el('strong', { text: 'The watchlist is the floor, not the ceiling' }),
            ' — the board also carries the strongest pre-token protocols below it, each with the steps to farm it.'),
          el('div', { 'class': 'stats' },
            el('div', { 'class': 'stat' }, el('b', { text: String(DATA.universe_size) }), 'protocols scanned'),
            el('div', { 'class': 'stat' }, el('b', { text: String(DATA.board_size) }), 'ranked on the board'),
            el('div', { 'class': 'stat' }, el('b', { text: String(DATA.watchlist_size) }), 'on the house watchlist'),
            el('div', { 'class': 'stat' }, el('b', { text: String(DATA.early_size) }), 'early, below the floor'),
            el('div', { 'class': 'stat' }, el('b', { text: DATA.as_of }), 'snapshot date')))),
      el('p', { 'class': 'model-strip' },
        el('b', { text: 'The model: ' }),
        el('span', { 'class': 'formula', text: 'implied = TVL × category multiple × growth × maturity' }),
        ' — the category multiple is the median market-cap/TVL of the snapshot’s own token-bearing protocols in that category (global median ' + fmtMult(DATA.global_multiple) + '), shrunk toward the global median when a category has few peers. Open any row for its arithmetic and farm plan.'));
  }
  function tabs() {
    function tab(id, label) {
      return el('button', { 'class': 'tab', type: 'button', 'aria-pressed': state.tab === id ? 'true' : 'false', text: label,
        onclick: function () { state.tab = id; state.selected = null; writeHash(); render(); } });
    }
    return el('nav', { 'class': 'tabs', 'aria-label': 'Views' },
      tab('board', 'The board'), tab('live', 'Live tokens — the evidence'), tab('model', 'The model'));
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Uncategorized'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (acc, r) { return acc.concat(r.chains); }, []))).sort();
    var search = el('input', { type: 'search', placeholder: 'Search name or category…', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    function select(options, current, label, onchange) {
      var s = el('select', { 'aria-label': label }, options.map(function (o) {
        return el('option', { value: o, text: o === 'all' ? label : o, selected: o === current });
      }));
      s.value = current;
      s.addEventListener('change', function () { onchange(s.value); writeHash(); render(); });
      return s;
    }
    function seg(id, label) {
      return el('button', { type: 'button', 'aria-pressed': state.set === id ? 'true' : 'false', text: label,
        onclick: function () { state.set = id; writeHash(); render(); } });
    }
    return el('div', { 'class': 'controls' },
      search,
      el('span', { 'class': 'seg', role: 'group', 'aria-label': 'Which set' },
        seg('all', 'All rows'), seg('watch', 'Watchlist'), seg('early', 'Early only')),
      select(['all'].concat(categories), state.category, 'All categories', function (v) { state.category = v; }),
      select(['all'].concat(chains), state.chain, 'All chains', function (v) { state.chain = v; }),
      el('span', { 'class': 'count', id: 'rowcount' }));
  }

  function sortHeader(key, label, numeric) {
    var arrow = state.sort === key ? (state.dir === -1 ? ' ↓' : ' ↑') : '';
    return el('th', numeric ? { 'class': 'num' } : null,
      el('button', { type: 'button', text: label + arrow, onclick: function () {
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
        writeHash(); render();
      } }));
  }

  function boardTable() {
    var list = sortedRows(visibleRows());
    var count = document.getElementById('rowcount');
    if (count) count.textContent = list.length + ' of ' + DATA.board_size + ' rows';
    if (list.length === 0) {
      return el('div', { 'class': 'table-wrap' }, el('div', { 'class': 'empty' },
        el('p', { text: 'No protocol matches those filters.' }),
        el('button', { 'class': 'button primary', type: 'button', text: 'Clear filters', onclick: function () {
          state.q = ''; state.category = 'all'; state.chain = 'all'; state.set = 'all'; writeHash(); render();
        } })));
    }
    var body = list.map(function (r) {
      var chip = WATCH[r.slug]
        ? el('span', { 'class': 'chip watch', text: 'WATCHLIST' })
        : el('span', { 'class': 'chip early', text: 'EARLY' });
      return el('tr', { tabindex: '0', onclick: function () { openDetail(r.slug); },
          onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } },
        el('td', { 'class': 'rank', text: String(r.rank) }),
        el('td', null, el('span', { 'class': 'pname', text: r.name }), chip,
          el('span', { 'class': 'pcat', text: r.category || 'Uncategorized' })),
        el('td', { 'class': 'chains hide-s', text: r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') }),
        el('td', { 'class': 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { 'class': 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) }),
        el('td', { 'class': 'num hide-s', text: fmtAge(r.age_days) }),
        el('td', { 'class': 'num hide-s', text: fmtMult(r.category_multiple) + '×' }),
        el('td', { 'class': 'num implied', text: fmtUsd(r.implied_value_usd) }));
    });
    return el('div', { 'class': 'table-wrap' },
      el('table', null,
        el('thead', null, el('tr', null,
          sortHeader('rank', '#'), el('th', { text: 'Protocol' }), el('th', { 'class': 'hide-s', text: 'Chains' }),
          sortHeader('tvl', 'TVL', true), sortHeader('change', '7d', true),
          sortHeader('age', 'Age', true), sortHeader('mult', 'Multiple', true), sortHeader('implied', 'Implied value', true))),
        el('tbody', null, body)));
  }

  function liveView() {
    var rows = DATA.live.map(function (r) {
      var ratio = r.mcap_usd && r.tvl_usd ? r.mcap_usd / r.tvl_usd : null;
      return el('tr', null,
        el('td', null, el('span', { 'class': 'pname', text: r.name }),
          el('span', { 'class': 'pcat', text: r.category || 'Uncategorized' })),
        el('td', { 'class': 'chains', text: r.chains.slice(0, 3).join(', ') }),
        el('td', { 'class': 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { 'class': 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', { 'class': 'num', text: ratio === null ? 'n/a' : fmtMult(ratio) + '×' }),
        el('td', { 'class': 'num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'up' : 'down'), text: fmtPct(r.change_7d) }));
    });
    return el('section', { 'class': 'panel' },
      el('h2', { text: 'Live tokens: the market’s own values' }),
      el('p', { 'class': 'sub', text: 'These protocols already trade, so they are never ranked. They are the evidence the model prices from: each category’s multiple is the median market-cap/TVL across the snapshot’s token-bearing protocols in it. The largest by market cap are shown; the Model view lists every category’s multiple and peer count.' }),
      el('table', null,
        el('thead', null, el('tr', null,
          el('th', { text: 'Protocol' }), el('th', { text: 'Chains' }), el('th', { 'class': 'num', text: 'TVL' }),
          el('th', { 'class': 'num', text: 'Market cap' }), el('th', { 'class': 'num', text: 'Mcap / TVL' }), el('th', { 'class': 'num', text: '7d' }))),
        el('tbody', null, rows)));
  }

  function modelView() {
    var m = DATA.model;
    var multRows = DATA.multiples.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { 'class': 'num', text: String(c.peers) }),
        el('td', { 'class': 'num', text: c.median === null ? 'n/a' : fmtMult(c.median) + '×' }),
        el('td', { 'class': 'num implied', text: fmtMult(c.used) + '×' }));
    });
    return el('section', { 'class': 'panel' },
      el('h2', { text: 'The model, stated in full' }),
      el('p', { 'class': 'sub', text: 'One function scores every protocol on the board. No name is special-cased, no row is hand-picked, and nothing outside the snapshot is read. Model ' + DATA.model_version + ', run on the snapshot of ' + DATA.as_of + '.' }),
      el('div', { 'class': 'formula-box', text: 'implied = TVL × category multiple × (1 + clamp(7d growth, −60%, +120%) × 0.5) × (0.6 + min(age, 3y) / 3y × 0.4)' }),
      el('ul', { 'class': 'notes' },
        el('li', null, el('b', { text: 'Category multiple. ' }), 'The median market-cap/TVL of the snapshot’s token-bearing protocols in the same category, shrunk toward the global median (' + fmtMult(DATA.global_multiple) + '×) by the peer count: (n × median + ' + m.shrinkage_k + ' × global) / (n + ' + m.shrinkage_k + '), clamped to ' + m.multiple_floor + '×–' + m.multiple_cap + '×. A category with no token-bearing peers uses the global median.'),
        el('li', null, el('b', { text: 'The median, not the mean. ' }), 'A wound-down legacy version can keep a large token value on a small remaining TVL; one such protocol must not set the price of a whole category.'),
        el('li', null, el('b', { text: 'Growth. ' }), 'The 7-day TVL change, clamped so one hot week can at most double-weight a row and a bad week cannot erase it.'),
        el('li', null, el('b', { text: 'Maturity. ' }), 'Protocols that have run longer with no token score up to 1.0×; a brand-new one starts at 0.6×. An unknown listing date is scored as one year.'),
        el('li', null, el('b', { text: 'Coverage. ' }), 'Every watchlist protocol is on the board, plus the ' + DATA.early_size + ' strongest pre-token protocols below the $' + (DATA.floor_usd / 1e6) + 'M floor. Token-bearing, exchange and versioned-pool records are never ranked.'),
        el('li', null, el('b', { text: 'Honesty. ' }), '“Records no token” is what the data supports — a protocol may have a token its record does not carry. An implied value is the model’s claim about a launch that may never happen, not a price.')),
      el('h2', { text: 'Category multiples used' }),
      el('table', null,
        el('thead', null, el('tr', null,
          el('th', { text: 'Category' }), el('th', { 'class': 'num', text: 'Token-bearing peers' }),
          el('th', { 'class': 'num', text: 'Median mcap/TVL' }), el('th', { 'class': 'num', text: 'Multiple used' }))),
        el('tbody', null, multRows)));
  }

  var dialog = el('dialog', { id: 'detail', 'aria-label': 'Protocol details' });
  document.body.appendChild(dialog);
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var growthTxt = row.change_7d === null ? 'no 7d change reported' : '7d growth ' + fmtPct(row.change_7d);
    var ageTxt = row.age_days === null ? 'listing date unknown, scored as 1y' : 'tracked for ' + row.age_days + ' days';
    dialog.textContent = '';
    dialog.appendChild(el('div', null,
      el('div', { 'class': 'dlg-head' },
        el('div', null,
          el('h2', { text: row.name }),
          el('span', { 'class': 'pcat', text: (row.category || 'Uncategorized') + ' · rank #' + row.rank + ' of ' + DATA.board_size })),
        el('button', { 'class': 'close', type: 'button', text: 'Close', onclick: function () { dialog.close(); } })),
      el('div', { 'class': 'dlg-body' },
        el('div', { 'class': 'arith', text: '' },
          'TVL ' + fmtFull(row.tvl_usd) + ' × ' + fmtMult(row.category_multiple) + ' (' + (row.category || 'category') + ' multiple, ' + row.category_peers + ' token-bearing peer' + (row.category_peers === 1 ? '' : 's') + ') × ' + fmtMult(row.growth_multiplier) + ' (' + growthTxt + ') × ' + fmtMult(row.maturity_multiplier) + ' (' + ageTxt + ') ≈ ',
          el('b', { text: fmtFull(row.implied_value_usd) })),
        el('div', { 'class': 'grid' },
          cell('Implied value', fmtUsd(row.implied_value_usd)),
          cell('TVL', fmtUsd(row.tvl_usd)),
          cell('7d change', fmtPct(row.change_7d)),
          cell('Age', fmtAge(row.age_days)),
          cell('Tracked since', row.listed_at || 'unknown'),
          cell('Set', WATCH[row.slug] ? 'House watchlist' : 'Early — below the floor'),
          cell('Chains', row.chains.join(', ') || 'none listed')),
        el('h3', { text: 'How to farm it' }),
        el('ol', { 'class': 'steps' }, row.farm_steps.map(function (s) { return el('li', { text: s }); })),
        el('p', { 'class': 'fineprint', text: 'Model ' + DATA.model_version + ': the same function scores every protocol, and this plan is generated from this protocol’s own record — its category, chains, TVL and age. The implied value is an estimate of what a launch could be worth if the record held, not a price and not a promise of a token.' }))));
    if (!dialog.open) dialog.showModal();
    function cell(k, v) { return el('div', { 'class': 'cell' }, el('span', { 'class': 'k', text: k }), el('span', { 'class': 'v', text: v })); }
  }

  function footer() {
    return el('p', { 'class': 'foot', text: 'Launch Radar · model ' + DATA.model_version + ' · data: ' + DATA.source + ' · renders fully offline; no network calls. Implied values are the model’s claims, not make.fun’s and not investment advice.' });
  }

  function render() {
    app.textContent = '';
    app.appendChild(header());
    app.appendChild(tabs());
    if (state.tab === 'board') {
      app.appendChild(controls());
      app.appendChild(boardTable());
    } else if (state.tab === 'live') {
      app.appendChild(liveView());
    } else {
      app.appendChild(modelView());
    }
    app.appendChild(footer());
    app.setAttribute('aria-busy', 'false');
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  writeHash();
  render();
  window.addEventListener('hashchange', function () { readHash(); render(); });
})();
