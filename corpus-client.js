/* ChessMaster corpus client: reads the published puzzle and evaluation files in small pieces.
   No server, keys or accounts. If the files cannot be reached every call resolves to null and the site keeps its built-in content. */
(function (root) {
  'use strict';
  var PIECES = 'PNBRQKpnbrqk', PROMO = ['', 'n', 'b', 'r', 'q'], CASTLE = 'KQkq', MATE = 30000;
  function sq(i) { return String.fromCharCode(97 + (i & 7), 49 + (i >> 3)); }
  function unpackMove(v) { return sq(v & 63) + sq((v >> 6) & 63) + (PROMO[v >> 12] || ''); }
  function Reader(bytes) { this.b = bytes; this.v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength); this.p = 0; }
  Reader.prototype = {
    u8: function () { return this.v.getUint8(this.p++); },
    u16: function () { var x = this.v.getUint16(this.p, true); this.p += 2; return x; },
    i16: function () { var x = this.v.getInt16(this.p, true); this.p += 2; return x; },
    u32: function () { var x = this.v.getUint32(this.p, true); this.p += 4; return x; },
    str: function (n) { var s = ''; while (n--) s += String.fromCharCode(this.u8()); return s; },
    u48: function () { var hi = this.v.getUint16(this.p), lo = this.v.getUint32(this.p + 2); this.p += 6; return hi * 4294967296 + lo; }
  };
  /* Column layout written by chessmaster-next/scripts/corpus/serving/export-static.ts */
  function decodeChunk(bytes) {
    var r = new Reader(bytes), i, k, c, version = r.u8(); if (version !== 1) throw new Error('Unsupported chunk');
    var n = r.u16(), tb = r.u8(), out = [], len = [], occ = [], cnt = [], flags = [], ep = [], half = [], full = [], ml = [];
    for (i = 0; i < n; i++) { out.push({ id: '', themes: [], openings: [], moves: [] }); len.push(r.u8()); }
    for (i = 0; i < n; i++) out[i].id = r.str(len[i]);
    for (i = 0; i < n; i++) out[i].rating = r.u16();
    for (i = 0; i < n; i++) out[i].popularity = r.u8() - 100;
    for (c = 0; c < tb; c++) for (i = 0; i < n; i++) { var b = r.u8(); for (k = 0; b; k++, b >>= 1) if (b & 1) out[i].themes.push(c * 8 + k); }
    for (i = 0; i < n; i++) cnt.push(r.u8());
    for (i = 0; i < n; i++) for (k = 0; k < cnt[i]; k++) out[i].openings.push(r.u16());
    for (i = 0; i < n; i++) flags.push(r.u8());
    for (i = 0; i < n; i++) ep.push(r.u8());
    for (i = 0; i < n; i++) half.push(r.u8());
    for (i = 0; i < n; i++) full.push(r.u16());
    for (i = 0; i < n; i++) occ.push([]);
    for (k = 0; k < 8; k++) for (i = 0; i < n; i++) occ[i].push(r.u8());
    for (i = 0; i < n; i++) {
      var rows = [], j = 0, byte = 0;
      for (k = 0; k < 8; k++) { var row = '', gap = 0; for (c = 0; c < 8; c++) { if (occ[i][k] & (1 << c)) { if (gap) { row += gap; gap = 0; } if (!(j & 1)) byte = r.u8(); row += PIECES[(j & 1) ? byte >> 4 : byte & 15]; j++; } else gap++; } rows.push(row + (gap || '')); }
      var castle = ''; for (k = 0; k < 4; k++) if (flags[i] & (2 << k)) castle += CASTLE[k];
      out[i].fen = rows.join('/') + ' ' + (flags[i] & 1 ? 'b' : 'w') + ' ' + (castle || '-') + ' ' + (ep[i] === 255 ? '-' : sq(ep[i])) + ' ' + half[i] + ' ' + full[i];
    }
    for (i = 0; i < n; i++) ml.push(r.u8());
    for (i = 0; i < n; i++) for (k = 0; k < ml[i]; k++) out[i].moves.push(unpackMove(r.u16()));
    if (r.p !== bytes.length) throw new Error('Damaged chunk');
    return out;
  }
  /* Same position identity as the importer: placement, side, castling, capturable en-passant square. */
  function normalizeFen(fen) {
    var f = fen.trim().split(/\s+/), castling = f[2] || '-', ep = f[3] || '-', c = '';
    for (var i = 0; i < 4; i++) if (castling.indexOf(CASTLE[i]) >= 0) c += CASTLE[i];
    if (ep !== '-') { var row = (f[0].split('/')[f[1] === 'w' ? 3 : 4] || '').replace(/\d/g, function (d) { return '........'.slice(0, +d); }), x = ep.charCodeAt(0) - 97, pawn = f[1] === 'w' ? 'P' : 'p'; if (row[x - 1] !== pawn && row[x + 1] !== pawn) ep = '-'; }
    return f[0] + ' ' + f[1] + ' ' + (c || '-') + ' ' + ep;
  }
  function findEval(bytes, slot, tail) {
    var r = new Reader(bytes), start = 16, i, sizes = []; for (i = 0; i < 4; i++) sizes.push(r.u32());
    for (i = 0; i < slot; i++) start += sizes[i];
    var end = start + sizes[slot]; r.p = start;
    while (r.p < end) {
      var t = r.u48(), depth = r.u8(), head = r.u8(), n = head & 15, pv = head >> 4;
      if (t !== tail) { r.p += n * 4 + pv * 2; continue; }
      var lines = []; for (i = 0; i < n; i++) { var mv = unpackMove(r.u16()), s = r.i16(); lines.push({ move: mv, cp: Math.abs(s) >= MATE ? null : s, mate: s >= MATE ? s - MATE : s <= -MATE ? s + MATE : null }); }
      return { depth: depth, lines: lines, source: 'corpus' };
    }
    return null;
  }
  function hasBit(bits, stride, row, i) { return !!(bits[row * stride + (i >> 3)] & (1 << (i & 7))); }

  function create(opts) {
    var base = opts.base, get = opts.fetch, manifest = null, manifestP = null, failedAt = 0, chunks = new Map(), evals = new Map(), bitsP = {}, cloudOff = 0;
    function load(path) {
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 15000);
      return get(base + path, { signal: ctl.signal }).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + path);
        if (/\.json$/.test(path)) return res.json();
        return new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer().then(function (b) { return new Uint8Array(b); });
      }).finally(function () { clearTimeout(timer); });
    }
    function cached(map, key, max, make) { var p = map.get(key); if (p) { map.delete(key); map.set(key, p); return p; } p = make(); map.set(key, p); p.catch(function () { map.delete(key); }); if (map.size > max) map.delete(map.keys().next().value); return p; }
    function ready() {
      if (manifest) return Promise.resolve(manifest);
      if (manifestP) return manifestP;
      if (Date.now() - failedAt < 5000 || typeof DecompressionStream === 'undefined') return Promise.resolve(null);
      manifestP = load('manifest.json').then(function (m) { if (m.format !== 1) throw new Error('Unknown format'); manifest = m; return m; }).catch(function () { failedAt = Date.now(); return null; }).finally(function () { manifestP = null; });
      return manifestP;
    }
    function v(path) { return manifest.version + '/' + path; }
    function chunk(i) { return cached(chunks, i, 6, function () { return load(v('p/' + i + '.bin')).then(decodeChunk).then(function (ps) { ps.forEach(function (p) { p.themes = p.themes.map(function (t) { return manifest.themes[t]; }); }); return ps; }); }); }
    function bits(name) { return bitsP[name] || (bitsP[name] = load(v(name + '.bin')).catch(function (e) { delete bitsP[name]; throw e; })); }
    function openings() { return cached(evals, 'openings', 40, function () { return load(v('openings.json')); }); }
    /* q: {min,max,theme,opening,minPopularity,skip:function(id),rand}. Resolves to a puzzle, or null when nothing matches. */
    function pick(q) {
      var rand = q.rand || Math.random;
      return ready().then(function (m) {
        if (!m) throw new Error('offline');
        return Promise.all([q.theme ? bits('themes') : null, q.opening ? bits('openings') : null, q.opening ? openings() : null]).then(function (x) {
          var stride = Math.ceil(m.chunks.length / 8), ti = m.themes.indexOf(q.theme), oi = q.opening ? x[2].findIndex(function (o) { return o[0] === q.opening; }) : -1, list = [], i;
          if ((q.theme && ti < 0) || (q.opening && oi < 0)) return null;
          for (i = 0; i < m.chunks.length; i++) if (m.chunks[i][1] >= q.min && m.chunks[i][0] <= q.max && (!q.theme || hasBit(x[0], stride, ti, i)) && (!q.opening || hasBit(x[1], stride, oi, i))) list.push(i);
          function tryNext(left) {
            if (!list.length || !left) return null;
            var at = list.splice(Math.floor(rand() * list.length), 1)[0];
            return chunk(at).then(function (ps) {
              var ok = ps.filter(function (p) { return p.rating >= q.min && p.rating <= q.max && (!q.theme || p.themes.indexOf(q.theme) >= 0) && (!q.opening || p.openings.indexOf(x[2][oi][2]) >= 0) && p.popularity >= (q.minPopularity === undefined ? -100 : q.minPopularity) && !(q.skip && q.skip(p.id)); });
              return ok.length ? ok[Math.floor(rand() * ok.length)] : tryNext(left - 1);
            });
          }
          return tryNext(40);
        });
      });
    }
    /* The same puzzle for everyone on a given day. */
    function daily(day) { var s = 7; for (var i = 0; i < day.length; i++) s = (s * 31 + day.charCodeAt(i)) % 2147483647; return pick({ min: 1300, max: 1800, minPopularity: 90, rand: function () { s = (s * 16807) % 2147483647; return s / 2147483647; } }); }
    function stored(fen) {
      if (!root.crypto || !root.crypto.subtle) return Promise.resolve(null);
      return ready().then(function (m) {
        if (!m || !m.evaluations) return null;
        return root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeFen(fen))).then(function (h) {
          var r = new Reader(new Uint8Array(h)), bucket = r.v.getUint16(0) >> 2; r.p = 2; var tail = r.u48(), file = bucket >> 2;
          return cached(evals, file, 40, function () { return load(v('e/' + file + '.bin')); }).then(function (b) { return findEval(b, bucket & 3, tail); });
        });
      }).catch(function () { return null; });
    }
    /* Lichess serves the whole evaluation database this archive was made from; used only when the local files lack the position. */
    function cloud(fen) {
      if (Date.now() < cloudOff) return Promise.resolve(null);
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 4000);
      return get('https://lichess.org/api/cloud-eval?multiPv=3&fen=' + encodeURIComponent(fen), { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (res) {
        if (res.status === 404) return null;
        if (!res.ok) { cloudOff = Date.now() + 120000; return null; }
        return res.json().then(function (d) { return { depth: d.depth, source: 'lichess', lines: d.pvs.map(function (p) { return { move: p.moves.split(' ')[0].replace(/^e([18])h\1$/, 'e$1g$1').replace(/^e([18])a\1$/, 'e$1c$1'), raw: p.moves.split(' ')[0], cp: p.mate === undefined ? p.cp : null, mate: p.mate === undefined ? null : p.mate }; }) }; });
      }).then(function (e) { if (e) { var king = fen.split(' ')[1] === 'w' ? 'K' : 'k', on = pieceAt(fen, 'e' + (king === 'K' ? 1 : 8)) === king; e.lines.forEach(function (l) { if (!on) l.move = l.raw; delete l.raw; }); } return e; }).catch(function () { cloudOff = Date.now() + 30000; return null; }).finally(function () { clearTimeout(timer); });
    }
    function pieceAt(fen, s) { var row = fen.split('/')[8 - +s[1]].split(' ')[0].replace(/\d/g, function (d) { return '........'.slice(0, +d); }); return row[s.charCodeAt(0) - 97]; }
    function evaluate(fen, useCloud) { return stored(fen).then(function (e) { return e || (useCloud ? cloud(fen) : null); }); }
    return { ready: ready, pick: pick, daily: daily, evaluate: evaluate, openings: openings, chunk: function (i) { return ready().then(function (m) { return m && chunk(i); }); } };
  }
  root.CMCorpus = { create: create, decodeChunk: decodeChunk, findEval: findEval, normalizeFen: normalizeFen };
  if (root.document) { var me = root.document.currentScript; root.CMCorpus.live = create({ base: new URL('corpus/', me ? me.src : root.location.href).href, fetch: root.fetch.bind(root) }); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
