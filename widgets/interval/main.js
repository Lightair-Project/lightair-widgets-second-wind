// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Second Wind's theme, icons and helpers, shared by every widget in the pack.
var SW = (function () {
  var root = document.documentElement;
  function rgb(hex) {
    var h = String(hex || '#C6FF1A').replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16) || 0; });
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var acc = (f.accent && String(f.accent).trim()) || '#C6FF1A';
    var c = rgb(acc);
    var op = (f.plateOpacity == null ? 94 : Math.max(70, Math.min(100, +f.plateOpacity))) / 100;
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--accent', acc);
    set('--ai', lum(c) > 0.3 ? '#1C1E21' : '#F4F6F0');
    set('--plate', 'rgba(28,30,33,' + op + ')');
    set('--plate2', '#2A2D31');
    set('--ink', '#F4F6F0');
    set('--fs', String((+f.textSize || 100) / 100));
    var names = ['#C6FF1A', '#5BC0EB', '#FFD23F', '#FF9FB2', '#B8A4FF'];
    names.forEach(function (v, i) { set('--n' + (i + 1), v); });
  }
  Kit.onFields(theme);

  var paths = {
    follow: '<circle cx="20" cy="15" r="7"/><path d="M6 41c0-8 6-13 14-13s14 5 14 13"/><path d="M38 13v12M32 19h12"/>',
    sub: '<polygon points="24,5 29.5,17.5 43,19 33,28.5 36,42 24,35 12,42 15,28.5 5,19 18.5,17.5"/>',
    paid: '<circle cx="24" cy="24" r="18"/><path d="M24 12v24M30 18c-2-3-12-3-12 2s12 3 12 8-10 5-12 2"/>',
    cheer: '<polygon points="24,5 42,19 24,43 6,19"/><path d="M6 19h36M17 19l7-14 7 14M17 19l7 24M31 19l-7 24"/>',
    raid: '<path d="M12 5v39"/><path d="M12 8h27l-7 9 7 9H12"/>',
    redeem: '<rect x="7" y="21" width="34" height="22"/><rect x="4" y="14" width="40" height="7"/><path d="M24 14v29M24 14c-5-9-14-5-9 0M24 14c5-9 14-5 9 0"/>',
    at: '<circle cx="24" cy="24" r="6"/><path d="M30 18v9c0 4 8 4 8-3 0-8-6-15-15-15S9 16 9 24s6 15 15 15c4 0 7-1 9-3"/>'
  };

  function icon(name, size, strokeWidth) {
    var sz = size || 26;
    var sw = strokeWidth || 4.5;
    return '<svg class="sw-ic" width="' + sz + '" height="' + sz + '" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (paths[name] || '') + '</svg>';
  }

  function heartIcon(size) {
    var w = size || 30, h = Math.round(w * 28 / 30);
    return '<svg class="sw-ic" width="' + w + '" height="' + h + '" viewBox="0 0 32 30" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 27C5 19 3 13 3 9a6.5 6.5 0 0 1 13-1 6.5 6.5 0 0 1 13 1c0 4-2 10-13 18z"/></svg>';
  }

  function nameColour(n) {
    var s = String(n || ''), h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 37 + s.charCodeAt(i)) >>> 0;
    return 'var(--n' + (h % 5 + 1) + ')';
  }

  function mmss(totalSec, padMin) {
    var t = Math.max(0, Math.floor(totalSec));
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    var mm = (h || padMin) && m < 10 ? '0' + m : String(m);
    var ss = s < 10 ? '0' + s : String(s);
    return (h ? h + ':' : '') + mm + ':' + ss;
  }

  return { icon: icon, heartIcon: heartIcon, nameColour: nameColour, mmss: mmss };
})();

// Second Wind interval timer: work / rest rounds persisted in storage with start, pause, skip and reset.
var CIRC = 516;

function cfg(f) {
  return {
    work: Math.max(5, Math.floor(+f.work || 40)),
    rest: Math.max(5, Math.floor(+f.rest || 20)),
    rounds: Math.max(1, Math.min(12, Math.floor(+f.rounds || 8)))
  };
}

function phaseLenMs(phase, c) {
  return (phase === 'rest' ? c.rest : c.work) * 1000;
}

function readState(f) {
  var c = cfg(f);
  var phase = Kit.get('phase', 'work');
  if (phase !== 'work' && phase !== 'rest' && phase !== 'done') phase = 'work';
  var round = Math.max(1, Math.min(c.rounds, Math.floor(+Kit.get('round', 1))));
  var running = !!Kit.get('running', false);
  var endAt = Kit.get('endAt', null);
  var rem = Kit.get('remaining', null);
  var len = phaseLenMs(phase, c);

  if (phase === 'done') {
    return { phase: 'done', round: c.rounds, rounds: c.rounds, ms: 0, len: len, running: false, cfg: c };
  }

  var ms;
  if (running && endAt) {
    ms = endAt - Date.now();
    if (ms <= 0) {
      // Advance phases if time elapsed while running
      var over = -ms;
      while (over >= 0 && phase !== 'done') {
        if (phase === 'work') {
          if (round >= c.rounds) {
            phase = 'done';
            ms = 0;
            running = false;
            break;
          }
          phase = 'rest';
        } else {
          phase = 'work';
          round++;
        }
        len = phaseLenMs(phase, c);
        if (over < len) {
          ms = len - over;
          break;
        }
        over -= len;
      }
      Kit.put('phase', phase);
      Kit.put('round', round);
      if (phase === 'done') {
        Kit.put('running', false);
        Kit.put('remaining', 0);
        Kit.put('endAt', null);
      } else {
        Kit.put('endAt', Date.now() + ms);
        Kit.put('remaining', ms);
      }
    }
  } else {
    ms = rem != null ? Math.max(0, Math.min(len, +rem)) : len;
  }
  return { phase: phase, round: round, rounds: c.rounds, ms: Math.max(0, ms), len: len, running: running, cfg: c };
}

function draw() {
  var f = Kit.fields();
  var st = readState(f);
  var secLeft = Math.ceil(st.ms / 1000);
  var clk = SW.mmss(secLeft, false);

  var clockEl = document.getElementById('clock');
  clockEl.textContent = clk;
  clockEl.classList.toggle('long', clk.length > 4);
  document.getElementById('leftLab').textContent = f.leftLabel || 'LEFT';

  var phaseEl = document.getElementById('phase');
  var arcEl = document.getElementById('arc');
  var workWord = f.workLabel || 'WORK';
  var restWord = f.restLabel || 'REST';
  var doneWord = f.doneLabel || 'DONE';

  phaseEl.classList.remove('rest', 'done');
  if (st.phase === 'rest') {
    phaseEl.textContent = restWord;
    phaseEl.classList.add('rest');
    arcEl.setAttribute('stroke', '#5BC0EB');
  } else if (st.phase === 'done') {
    phaseEl.textContent = doneWord;
    phaseEl.classList.add('done');
    arcEl.setAttribute('stroke', '#7BE0A2');
  } else {
    phaseEl.textContent = workWord;
    arcEl.setAttribute('stroke', 'var(--accent)');
  }

  var frac = st.phase === 'done' ? 1 : Math.max(0, Math.min(1, st.ms / Math.max(1, st.len)));
  arcEl.setAttribute('stroke-dasharray', Math.round(frac * CIRC) + ' ' + CIRC);

  document.getElementById('roundLine').textContent =
    (f.roundLabel || 'ROUND') + ' ' + st.round + ' ' + (f.ofLabel || 'OF') + ' ' + st.rounds;

  var bars = [];
  for (var n = 1; n <= st.rounds; n++) {
    var cls = st.phase === 'done' || n < st.round ? 'done' : n === st.round ? 'cur' : '';
    bars.push('<div class="bar ' + cls + '"></div>');
  }
  document.getElementById('bars').innerHTML = bars.join('');

  var nextLab = f.nextLabel || 'NEXT:';
  var nextVal;
  if (st.phase === 'done') {
    nextVal = f.finishLabel || 'FINISH';
  } else if (st.phase === 'work') {
    nextVal = st.round >= st.rounds ? (f.finishLabel || 'FINISH') : restWord + ' ' + SW.mmss(st.cfg.rest, false);
  } else {
    nextVal = workWord + ' ' + SW.mmss(st.cfg.work, false);
  }
  document.getElementById('nextLine').textContent = nextLab + ' ' + nextVal;
}

lightair.on('button', function (name) {
  var f = Kit.fields();
  var st = readState(f);
  if (name === 'start') {
    if (st.phase === 'done') {
      var len = phaseLenMs('work', st.cfg);
      Kit.put('phase', 'work');
      Kit.put('round', 1);
      Kit.put('running', true);
      Kit.put('remaining', len);
      Kit.put('endAt', Date.now() + len);
    } else if (!st.running) {
      var ms = st.ms > 0 ? st.ms : st.len;
      Kit.put('running', true);
      Kit.put('endAt', Date.now() + ms);
    }
  } else if (name === 'pause' && st.running) {
    Kit.put('running', false);
    Kit.put('remaining', st.ms);
    Kit.put('endAt', null);
  } else if (name === 'skip') {
    var nextPhase = st.phase, nextRound = st.round;
    if (st.phase === 'work') {
      if (st.round >= st.rounds) nextPhase = 'done';
      else nextPhase = 'rest';
    } else if (st.phase === 'rest') {
      nextPhase = 'work';
      nextRound = Math.min(st.rounds, st.round + 1);
    }
    var nLen = nextPhase === 'done' ? 0 : phaseLenMs(nextPhase, st.cfg);
    Kit.put('phase', nextPhase);
    Kit.put('round', nextRound);
    Kit.put('remaining', nLen);
    if (nextPhase === 'done' || !st.running) {
      Kit.put('running', false);
      Kit.put('endAt', null);
    } else {
      Kit.put('endAt', Date.now() + nLen);
    }
  } else if (name === 'reset') {
    Kit.put('running', false);
    Kit.put('phase', 'work');
    Kit.put('round', 1);
    Kit.put('remaining', null);
    Kit.put('endAt', null);
  }
  draw();
});

lightair.on('load', draw);
lightair.on('storage', draw);
Kit.onFields(draw);
setInterval(draw, 250);
