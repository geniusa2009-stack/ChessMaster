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
    vi: function () { var x = 0, m = 1, b; do { b = this.b[this.p++]; x += (b & 127) * m; m *= 128; } while (b > 127); return x; },
    u24: function () { var x = this.b[this.p] | this.b[this.p + 1] << 8 | this.b[this.p + 2] << 16; this.p += 3; return x; },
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
  /* Two 32-bit hashes of a text; corpus-builder/src/common.rs has the same function. */
  function hash64(s) {
    var a = 0xdeadbeef, b = 0x41c6ce57, bytes = new TextEncoder().encode(s), i;
    for (i = 0; i < bytes.length; i++) { a = Math.imul(a ^ bytes[i], 2654435761); b = Math.imul(b ^ bytes[i], 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return [a >>> 0, b >>> 0];
  }
  function toScore(move, s) { return { move: move, cp: Math.abs(s) >= MATE ? null : s, mate: s >= MATE ? s - MATE : s <= -MATE ? s + MATE : null }; }
  /* Evaluation file: n positions with up to three moves, m positions with the best move, both sorted by hash, stored in columns. */
  function findEval2(b, fp) {
    var r = new Reader(b), n = r.u32(), m = r.u32(), i, x = 0, at = -1, first = 0, total = 0, k;
    for (i = 0; i < n; i++) { x += r.vi(); if (x === fp) at = i; }
    for (i = 0, x = 0; i < m; i++) { x += r.vi(); if (x === fp && at < 0) at = n + i; }
    var counts = r.p, depths = counts + n, moves = depths + n + m;
    if (at < 0) return null;
    for (i = 0; i < n; i++) { if (i === at) first = total; total += b[counts + i]; }
    k = at < n ? b[counts + at] : 1; if (at >= n) first = total + at - n; total += m;
    if (moves + total * 4 !== b.length) throw new Error('Damaged evaluations');
    var lines = []; for (i = first; i < first + k; i++) lines.push(toScore(unpackMove(b[moves + i] | b[moves + total + i] << 8), (b[moves + 2 * total + i] | b[moves + 3 * total + i] << 8) << 16 >> 16));
    return { depth: b[depths + at], lines: lines, source: 'corpus' };
  }
  /* Opening statistics: for each position the played moves with results (all players, then 2000+), average rating and sample games. */
  function findNode(b, fp) {
    var r = new Reader(b), i, n;
    while (r.p < b.length) {
      var f = r.u32(), node = { total: r.vi(), moves: [], games: [] };
      for (n = r.u8(); n--;) { var m = { move: unpackMove(r.u16()), all: [r.vi(), r.vi(), r.vi()], strong: [r.vi(), r.vi(), r.vi()] }; m.rating = r.vi(); node.moves.push(m); }
      for (n = r.u8(), i = 0; i < n; i++) node.games.push(r.u24());
      if (f === fp) return node;
    }
    return null;
  }
  function openGames(b) {
    var n = new DataView(b.buffer, b.byteOffset).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + n))), at = 4 + n, i, ev;
    h.at = h.n.map(function (k) { var a = at; at += k * 2; return a; }); ev = at; h.ev = h.n.map(function (k, j) { var a = ev; if (h.e[j] === '1') ev += k; return a; });
    if (ev !== b.length || h.id.length !== h.n.length * 8) throw new Error('Damaged games'); h.bytes = b; return h;
  }
  function gameFrom(h, i, pack, no, meta) {
    var g = { ref: pack.v + ':' + no, id: h.id.substr(i * 8, 8), white: h.w[i], black: h.b[i], we: h.we[i], be: h.be[i], result: ['1-0', '½-½', '0-1'][+h.r[i]], opening: meta.openings[h.o[i]][0], eco: meta.openings[h.o[i]][1], date: pack.month + '-' + ('0' + h.d[i]).slice(-2), time: h.t[i], plies: h.n[i], analysed: h.e[i] === '1', sacrifice: h.k[i] };
    g.load = function () {
      var b = h.bytes, k; g.moves = []; g.evals = [];
      for (k = 0; k < g.plies; k++) { var x = b[h.at[i] + 2 * k], y = b[h.at[i] + 2 * k + 1]; g.moves.push(unpackMove((x & 63) | (y & 63) << 6 | (x >> 6) << 12 | (y >> 6) << 14)); if (g.analysed) { var v = b[h.ev[i] + k] << 24 >> 24; g.evals.push(v === -128 ? null : v > 126 ? 10000 : v < -126 ? -10000 : Math.round(600 * Math.atanh(Math.max(-.9999, Math.min(.9999, v / 126))))); } }
      return g;
    };
    return g;
  }
  function hasBit(bits, stride, row, i) { return !!(bits[row * stride + (i >> 3)] & (1 << (i & 7))); }

  function create(opts) {
    var base = opts.base, get = opts.fetch, manifest = null, manifestP = null, failedAt = 0, chunks = new Map(), evals = new Map(), bitsP = {}, cloudOff = 0;
    // Keep the existing cache. Reserve the manifest and cap new shards at
    // 128 x 512 KiB. A failed store must never fail the online read.
    var store = opts.caches ? opts.caches.open('cm-corpus').catch(function () { return null; }) : Promise.resolve(null);
    var writes = Promise.resolve(), pendingManifest;
    function offline() { return !!(root.navigator && root.navigator.onLine === false); }
    async function paths() {
      const c = await store;
      if (!c) return [];
      return (await c.keys()).map(k => typeof k === 'string' ? k : k.url).filter(k => k.startsWith(base)).map(k => k.slice(base.length));
    }
    async function save(c, url, bytes) {
      if (!c || bytes.byteLength > 524288) return;
      writes = writes.then(async function () {
        const keys = (await paths()).filter(p => p !== 'manifest.json' && base+p !== url);
        // If the initial metadata write hit quota, retry it before storing
        // dependent shards. Never overwrite a newer tab's manifest here.
        if (pendingManifest && url !== base+'manifest.json') {
          if (!await c.match(base+'manifest.json')) await c.put(base+'manifest.json', new Response(pendingManifest));
          pendingManifest = null;
        }
        await c.put(url, new Response(bytes));
        if (url === base+'manifest.json') pendingManifest = null;
        if (keys.length >= 128 && !url.endsWith("/manifest.json")) {
          const remove = keys.slice(0, keys.length - 127);
          await Promise.all(remove.map(p => c.delete(base+p)));
        }
      }).catch(function () { /* quota or denied storage: continue online */ });
      return writes;
    }
    async function load(path, decode) {
      var url = base + path, fixed = path !== 'manifest.json', c = await store;
      async function read(b) {
        if (/\.json$/.test(path)) {
          const obj = JSON.parse(new TextDecoder().decode(b));
          if (!fixed && (obj.format !== 1 || typeof obj.version !== 'string' || !obj.version || !Array.isArray(obj.chunks)
              || (obj.puzzles && obj.chunks.reduce((n,c)=>n+c[2],0)!==obj.puzzles.total))) throw Error('Invalid manifest');
          return obj;
        }
        const stream = new Response(b).body.pipeThrough(new DecompressionStream('gzip'));
        const x = new Uint8Array(await new Response(stream).arrayBuffer());
        return decode ? decode(x) : x;
      }
      async function saved() {
        const r = c && await c.match(url).catch(() => null);
        if (!r) return undefined;
        try { return await read(await r.arrayBuffer()); }
        catch (_) { await c.delete(url).catch(() => {}); }
      }
      if (fixed || offline()) {
        const found = await saved();
        if (found !== undefined) return found;
        if (offline()) throw Error('Not downloaded');
      }
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), fixed ? 30000 : 7000);
      try {
        const res = await get(url, { signal: ctl.signal });
        if (!res.ok) throw Error('HTTP ' + res.status + ' ' + path);
        const bytes = await res.arrayBuffer();
        const value = await read(bytes);
        if (!fixed && bytes.byteLength <= 524288) pendingManifest = bytes;
        await save(c, url, bytes);
        return value;
      } catch (error) {
        if (!fixed) {
          const previous = await saved();
          if (previous !== undefined) return previous;
        }
        throw error;
      } finally { clearTimeout(timer); }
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
    function chunk(i) { return cached(chunks, i, 6, function () { return load(v('p/' + i + '.bin'), decodeChunk).then(function (ps) { ps.forEach(function (p) { p.themes = p.themes.map(function (t) { return manifest.themes[t]; }); }); return ps; }); }); }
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
          if (offline() && !q.daily) return paths().then(function (available) {
            const have = new Set(available);
            list = list.filter(i => have.has(v('p/'+i+'.bin')));
            return tryNext(40);
          });
          return tryNext(40);
        });
      });
    }
    /* The same puzzle for everyone on a given day. */
    function daily(day) { var s = 7; for (var i = 0; i < day.length; i++) s = (s * 31 + day.charCodeAt(i)) % 2147483647; return pick({ min: 1300, max: 1800, minPopularity: 90, daily: true, rand: function () { s = (s * 16807) % 2147483647; return s / 2147483647; } }); }
    function stored(fen) {
      return ready().then(function (m) {
        if (m && m.evals) { var h = hash64(normalizeFen(fen)); return cached(evals, 'v' + (h[0] >>> 20), 24, function () { return load(m.evals.v + '/v/' + (h[0] >>> 20) + '.bin'); }).then(function (b) { return findEval2(b, h[1]); }); }
        if (!m || !m.evaluations || !root.crypto || !root.crypto.subtle) return null;
        return root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalizeFen(fen))).then(function (h) {
          var r = new Reader(new Uint8Array(h)), bucket = r.v.getUint16(0) >> 2; r.p = 2; var tail = r.u48(), file = bucket >> 2;
          return cached(evals, file, 40, function () { return load(v('e/' + file + '.bin')); }).then(function (b) { return findEval(b, bucket & 3, tail); });
        });
      }).catch(function () { return null; });
    }
    /* Lichess serves the whole evaluation database this archive was made from; used only when the local files lack the position. */
    function cloud(fen) {
      if (offline() || Date.now() < cloudOff) return Promise.resolve(null);
      var ctl = new AbortController(), timer = setTimeout(function () { ctl.abort(); }, 4000);
      return get('https://lichess.org/api/cloud-eval?multiPv=3&fen=' + encodeURIComponent(fen), { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }).then(function (res) {
        if (res.status === 404) return null;
        if (!res.ok) { cloudOff = Date.now() + 120000; return null; }
        return res.json().then(function (d) { return { depth: d.depth, source: 'lichess', lines: d.pvs.map(function (p) { return { move: p.moves.split(' ')[0].replace(/^e([18])h\1$/, 'e$1g$1').replace(/^e([18])a\1$/, 'e$1c$1'), raw: p.moves.split(' ')[0], cp: p.mate === undefined ? p.cp : null, mate: p.mate === undefined ? null : p.mate }; }) }; });
      }).then(function (e) { if (e) { var king = fen.split(' ')[1] === 'w' ? 'K' : 'k', on = pieceAt(fen, 'e' + (king === 'K' ? 1 : 8)) === king; e.lines.forEach(function (l) { if (!on) l.move = l.raw; delete l.raw; }); } return e; }).catch(function () { cloudOff = Date.now() + 30000; return null; }).finally(function () { clearTimeout(timer); });
    }
    function pieceAt(fen, s) { var row = fen.split('/')[8 - +s[1]].split(' ')[0].replace(/\d/g, function (d) { return '........'.slice(0, +d); }); return row[s.charCodeAt(0) - 97]; }
    function evaluate(fen, useCloud) { return stored(fen).then(function (e) { return e || (useCloud ? cloud(fen) : null); }); }
    /* ---- games of whole months: opening statistics from every game, and a searchable library ---- */
    var files = new Map(), metaP = {};
    function packs() { return ready().then(function (m) { return (m && m.packs) || []; }); }
    function meta(p) { return metaP[p.v] || (metaP[p.v] = load(p.v + '/games.bin', function (b) { return JSON.parse(new TextDecoder().decode(b)); }).catch(function (e) { delete metaP[p.v]; throw e; })); }
    function gameAt(p, no) { return Promise.all([meta(p), cached(files, p.v + 'g' + Math.floor(no / p.perFile), 10, function () { return load(p.v + '/g/' + Math.floor(no / p.perFile) + '.bin', openGames); })]).then(function (x) { return gameFrom(x[1], no % p.perFile, p, no, x[0]); }); }
    function game(ref) { var x = ref.split(':'); return packs().then(function (ps) { var p = ps.find(function (q) { return q.v === x[0]; }); return p ? gameAt(p, +x[1]).then(function (g) { return g.load(); }) : null; }); }
    function explore(fen) {
      var h = hash64(normalizeFen(fen));
      return packs().then(function (ps) { return Promise.all(ps.map(function (p) { return cached(files, p.v + 'x' + (h[0] >>> 20), 10, function () { return load(p.v + '/x/' + (h[0] >>> 20) + '.bin'); }).then(function (b) { return [p, findNode(b, h[1])]; }); })); }).then(function (all) {
        var out = null; all.forEach(function (x) { if (!x[1]) return; out = out || { total: 0, moves: [], games: [] }; out.total += x[1].total; x[1].games.forEach(function (g) { out.games.push(x[0].v + ':' + g); });
          x[1].moves.forEach(function (m) { var o = out.moves.find(function (y) { return y.move === m.move; }), n = m.all[0] + m.all[1] + m.all[2]; if (!o) { out.moves.push(m); return; } var k = o.all[0] + o.all[1] + o.all[2]; o.rating = Math.round((o.rating * k + m.rating * n) / (k + n)); for (var i = 0; i < 3; i++) { o.all[i] += m.all[i]; o.strong[i] += m.strong[i]; } }); });
        if (out) out.moves.sort(function (a, b) { return b.all[0] + b.all[1] + b.all[2] - a.all[0] - a.all[1] - a.all[2]; }); return out;
      });
    }
    /* q: {opening (name or its beginning), player, min, max, result: '1-0'|'½-½'|'0-1', sacrifice, fen, limit, rand}. Reads at most `reads` game files. */
    function findGames(q) {
      var rand = q.rand || Math.random, limit = q.limit || 10, min = q.min || 0, max = q.max || 4000, reads = 8;
      function fits(g) { var a = (g.we + g.be) >> 1; return a >= min && a <= max && (!q.result || g.result === q.result) && (!q.sacrifice || g.sacrifice > 0) && (!q.opening || g.opening === q.opening || g.opening.indexOf(q.opening + ':') === 0 || g.opening.indexOf(q.opening + ',') === 0) && (!q.player || g.white.toLowerCase() === who || g.black.toLowerCase() === who); }
      function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
      var who = (q.player || '').trim().toLowerCase();
      return packs().then(function (ps) {
        if (!ps.length) return null;
        if (offline() && !q.fen) return paths().then(async function (available) {
          const have = new Set(available), out = [];
          for (const path of available.reverse()) {
            const match = /^([^/]+)\/g\/(\d+)\.bin$/.exec(path);
            if (!match || !have.has(match[1]+'/games.bin')) continue;
            const p = ps.find(pack => pack.v === match[1]);
            if (!p) continue;
            try {
              const first = Number(match[2])*p.perFile;
              for (let no = first; no < Math.min(p.library,first+p.perFile); no++) {
                const g = await gameAt(p,no);
                if (fits(g)) out.push(g);
                if (out.length === limit) return {downloaded:out};
              }
            } catch (_) { /* another downloaded block can still be used */ }
          }
          return {downloaded:out};
        });
        if (q.fen) return explore(q.fen).then(function (n) { return n ? n.games.map(function (r) { var x = r.split(':'); return [ps.find(function (p) { return p.v === x[0]; }), +x[1]]; }) : []; });
        if (who) return Promise.all(ps.map(function (p) { var s = hash64(who)[0] >>> 22; return cached(files, p.v + 'p' + s, 10, function () { return load(p.v + '/pl/' + s + '.bin', function (b) { return JSON.parse(new TextDecoder().decode(b)); }); }).then(function (x) { return (Object.prototype.hasOwnProperty.call(x, who) ? x[who].slice(1) : []).map(function (no) { return [p, no]; }); }); })).then(function (x) { return [].concat.apply([], x); });
        if (q.sacrifice && !q.opening) return Promise.all(ps.map(function (p) { return meta(p).then(function (m) { return shuffle(m.sacrifices.slice()).slice(0, 600).map(function (no) { return [p, no]; }); }); })).then(function (x) { return [].concat.apply([], x); });
        return Promise.all(ps.map(function (p) { return meta(p).then(function (m) {
          var ranges = q.opening ? m.openings.filter(function (o) { return o[0] === q.opening || o[0].indexOf(q.opening + ':') === 0 || o[0].indexOf(q.opening + ',') === 0; }).map(function (o) { return [o[2], o[2] + o[3]]; }) : [[0, p.library]], list = [];
          m.files.forEach(function (f, i) { if (f[0] > max || f[1] < min) return; var a = i * p.perFile, z = Math.min(a + p.perFile, p.library); ranges.forEach(function (r) { var s = Math.max(a, r[0]), e = Math.min(z, r[1]); if (s < e) list.push([p, i, s, e]); }); });
          return shuffle(list); }); })).then(function (x) { return { blocks: shuffle([].concat.apply([], x)) }; });
      }).then(function (found) {
        if (!found) return null; if (found.downloaded) return found.downloaded; var out = [], seen = {};
        function add(g) { if (!seen[g.id] && fits(g)) { seen[g.id] = 1; out.push(g); } }
        if (!found.blocks) { found = found.slice(0, 1200); var by = {}; found.forEach(function (x) { var k = x[0].v + '/' + Math.floor(x[1] / x[0].perFile); (by[k] = by[k] || []).push(x); });
          var keys = Object.keys(by); if (q.sacrifice && !who && !q.fen) keys.sort(function (a, b) { return by[b].length - by[a].length; });
          return (function next(i, left) { if (i >= keys.length || !left || out.length >= limit) return out; return Promise.all(by[keys[i]].map(function (x) { return gameAt(x[0], x[1]); })).then(function (gs) { gs.forEach(add); return next(i + 1, left - 1); }); })(0, q.sacrifice ? reads : 14); }
        return (function next(i) { var b = found.blocks[i]; if (!b || i >= reads || out.length >= limit) return out; var nos = [], n; for (n = b[2]; n < b[3]; n++) nos.push(n); return Promise.all(shuffle(nos).map(function (no) { return gameAt(b[0], no); })).then(function (gs) { var room = Math.max(3, Math.ceil(limit / 3)); gs.filter(fits).slice(0, room).forEach(add); return next(i + 1); }); })(0);
      }).then(function (o) { return o && o.slice(0, limit); });
    }
    function directory() { return packs().then(function (ps) { return Promise.all(ps.map(meta)); }); }
    /* kind: m = middlegame to judge, w = winning endgame, d = drawn endgame. [fen, White's score, best move, depth] */
    function exercise(kind, rand) {
      return ready().then(function (m) { if (!m || !m.evals) return null; var n = m.evals.exercises[{ m: 'middlegame', w: 'won', d: 'drawn' }[kind]], no = Math.floor((rand || Math.random)() * n), f = Math.floor(no / 1000);
        return cached(evals, 't' + kind + f, 24, function () { return load(m.evals.v + '/t/' + kind + f + '.bin', function (b) { return JSON.parse(new TextDecoder().decode(b)); }); }).then(function (l) { var x = l[no % 1000], s = toScore(unpackMove(x[2]), x[1]); return { fen: x[0] + ' 0 1', move: s.move, cp: s.cp, mate: s.mate, depth: x[3] }; }); });
    }
    function openingLibrary() { return ready().then(function (m) { return m && m.openingLibrary ? cached(evals, 'oplib', 40, function () { return load(m.openingLibrary, function (b) { return JSON.parse(new TextDecoder().decode(b)); }); }) : null; }); }
    return { paths: paths, reconnect: function () { failedAt = cloudOff = 0; }, explore: explore, findGames: findGames, game: game, directory: directory, exercise: exercise, openingLibrary: openingLibrary, ready: ready, pick: pick, daily: daily, evaluate: evaluate, openings: openings, chunk: function (i) { return ready().then(function (m) { return m && chunk(i); }); } };
  }
  root.CMCorpus = { create: create, decodeChunk: decodeChunk, findEval: findEval, findEval2: findEval2, findNode: findNode, hash64: hash64, normalizeFen: normalizeFen };
  if (root.document) { var me = root.document.currentScript; root.CMCorpus.live = create({ base: new URL('corpus/', me ? me.src : root.location.href).href, fetch: root.fetch.bind(root), caches: (function () { try { return root.caches; } catch (_) { return null; } })() }); }
})(typeof globalThis !== 'undefined' ? globalThis : this);
