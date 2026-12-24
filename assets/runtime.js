/* Standalone host for the game pages: loads each game's data files, then runs its scripts.
   Gives the pages the small `dash` and `claude` objects they were written against. */
(function () {
  'use strict';
  var site = window.SITE;
  var root = document.getElementById('dash-root');
  var store = {}, status = {}, calcs = {}, draws = {}, listeners = [];
  var seen = new WeakSet();
  var KEY = 'betdge:' + site.game + ':saves';

  function readSaves() {
    try {
      var o = JSON.parse(localStorage.getItem(KEY) || '{}');
      return Object.keys(o).map(function (id) { return Object.assign({id: id}, o[id]); });
    } catch (e) { return []; }
  }
  function writeSaves(change) {
    var o = {};
    try { o = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { o = {}; }
    change(o);
    localStorage.setItem(KEY, JSON.stringify(o));
    store.saves = readSaves();
    setTimeout(refreshAll, 0);
  }
  var db = {
    collection: function () {
      return {
        doc: function (id) {
          return {
            set: function (v) { return Promise.resolve().then(function () { writeSaves(function (o) { o[id] = v; }); }); },
            update: function (v) { return Promise.resolve().then(function () { writeSaves(function (o) { if (!o[id]) throw new Error('missing'); Object.assign(o[id], v); }); }); },
            delete: function () { return Promise.resolve().then(function () { writeSaves(function (o) { delete o[id]; }); }); }
          };
        }
      };
    }
  };
  var claude = {
    use: function (name) {
      if (name === 'db') return Promise.resolve(db);
      if (name === 'user') return Promise.resolve({id: function () { return Promise.resolve('me'); }});
      return Promise.reject(new Error(name + ' is not available on this site'));
    }
  };

  function visible(el) { return !el.closest('[hidden]'); }
  function drawOne(el) {
    var fn = draws[el.getAttribute('data-draw')];
    if (!fn || !visible(el)) return;
    seen.add(el);
    try { fn(el); } catch (err) { console.error('drawing ' + el.getAttribute('data-draw') + ' failed', err); }
  }
  function drawIn(scope, onlyNew) {
    var els = [];
    if (scope.nodeType === 1 && scope.hasAttribute('data-draw')) els.push(scope);
    if (scope.querySelectorAll) els = els.concat(Array.prototype.slice.call(scope.querySelectorAll('[data-draw]')));
    els.forEach(function (el) { if (!onlyNew || !seen.has(el)) drawOne(el); });
  }
  function refreshAll() {
    listeners.forEach(function (fn) { try { fn(); } catch (err) { console.error(err); } });
    drawIn(root, false);
  }

  var dash = {
    colors: ['var(--team-a)', 'var(--team-b)', 'var(--series-3)', 'var(--series-4)', 'var(--color-fg-muted)'],
    data: function (id) {
      if (calcs[id]) {
        var ins = calcs[id].inputs.map(function (i) { return dash.data(i); });
        var bad = ins.filter(function (d) { return d.status !== 'ok'; })[0];
        if (bad) return {status: bad.status, data: null};
        try { return {status: 'ok', data: calcs[id].fn.apply(null, ins.map(function (d) { return d.data; }))}; }
        catch (err) { console.error(err); return {status: 'error', data: null, message: String(err)}; }
      }
      if (id in store) return {status: 'ok', data: store[id], refreshing: false, truncated: false, meta: null};
      return {status: status[id] || 'missing', data: []};
    },
    calc: function (id, def) { calcs[id] = def; },
    draw: function (name, fn) {
      if (typeof fn === 'function') draws[name] = fn;
      Array.prototype.slice.call(root.querySelectorAll('[data-draw="' + name + '"]')).forEach(drawOne);
    },
    onData: function (fn) { listeners.push(fn); fn(); },
    refresh: function () {},
    params: function () { return {}; },
    setParams: function () {},
    resetParams: function () {},
    setLink: function (id) { try { history.replaceState(null, '', '#' + id); } catch (e) { location.hash = id; } }
  };
  window.dash = dash; window.claude = claude;

  // a section that was hidden draws when it is shown; anything the pages add later draws once
  new MutationObserver(function (list) {
    list.forEach(function (m) {
      if (m.type === 'attributes') { if (!m.target.hidden) drawIn(m.target, false); return; }
      Array.prototype.forEach.call(m.addedNodes, function (n) { if (n.nodeType === 1) drawIn(n, true); });
    });
  }).observe(root, {attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true});
  var timer = null, lastW = window.innerWidth;
  window.addEventListener('resize', function () {
    if (window.innerWidth === lastW) return;
    lastW = window.innerWidth; clearTimeout(timer); timer = setTimeout(refreshAll, 150);
  });

  function get(url, type) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open('GET', url + (site.v ? '?v=' + site.v : ''));      // build stamp: never an old cached copy with a new page
      x.onload = function () { if (x.status >= 200 && x.status < 300) resolve(x.responseText); else reject(new Error(url + ' ' + x.status)); };
      x.onerror = function () { reject(new Error(url)); };
      x.send();
    });
  }
  site.datasets.forEach(function (id) { status[id] = 'loading'; });
  Promise.all(site.datasets.map(function (id) {
    return get('data/' + id + '.json').then(function (t) { store[id] = JSON.parse(t).rows; }, function () { status[id] = 'error'; });
  })).then(function () {
    store.saves = readSaves();
    return site.scripts.reduce(function (p, name) {
      return p.then(function () { return get(name); }).then(function (code) {
        new Function('dash', 'd3', 'claude', code + '\n//# sourceURL=' + name)(dash, window.d3, claude);
      });
    }, Promise.resolve());
  }).then(function () { document.documentElement.setAttribute('data-ready', '1'); }, function (err) {
    console.error(err);
    var p = document.createElement('p'); p.className = 'site-error'; p.textContent = "This page couldn't load."; root.prepend(p);
  });
  var pick = document.getElementById('site-game');
  if (pick) pick.addEventListener('change', function () { location.href = '../' + pick.value + '/'; });
})();
