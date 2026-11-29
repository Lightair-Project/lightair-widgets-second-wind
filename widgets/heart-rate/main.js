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

// Second Wind heart rate: live BPM from lightair.data.heart_rate with 5 colour-coded training zones,
// ring ease (400ms), and session average / max tracking.
var COL = ['#5BC0EB', '#7BE0A2', '#FFD23F', '#FF8C42', '#FF4D6D'];
var CIRC = 478;

document.getElementById('heart').innerHTML = SW.heartIcon(30);

function zoneNames(f) {
  return [
    f.z1Name || 'EASY',
    f.z2Name || 'BURN',
    f.z3Name || 'TEMPO',
    f.z4Name || 'HARD',
    f.z5Name || 'MAX'
  ];
}

function record(bpm) {
  if (!(bpm > 0)) return;
  var sum = (+Kit.get('sum', 0)) + bpm;
  var count = (+Kit.get('count', 0)) + 1;
  var max = Math.max(+Kit.get('max', 0), bpm);
  Kit.put('sum', sum);
  Kit.put('count', count);
  Kit.put('max', max);
}

function draw() {
  var f = Kit.fields();
  var raw = window.lightair && lightair.data ? lightair.data.heart_rate : null;
  var bpm = typeof raw === 'number' && raw > 0 ? Math.round(raw) : 0;
  var maxHr = Math.max(120, +f.maxHr || 190);
  var names = zoneNames(f);

  document.getElementById('title').textContent = f.title || 'HEART RATE';
  document.getElementById('unit').textContent = f.unit || 'BPM';

  var bpmEl = document.getElementById('bpm');
  var arcEl = document.getElementById('arc');
  var zNumEl = document.getElementById('zoneNum');
  var zNameEl = document.getElementById('zoneName');
  var statsEl = document.getElementById('stats');
  var zonesEl = document.getElementById('zones');

  var avgLab = f.avgLabel || 'AVG';
  var maxLab = f.maxLabel || 'MAX';
  var sum = +Kit.get('sum', 0);
  var count = +Kit.get('count', 0);
  var maxVal = +Kit.get('max', 0);

  if (bpm > 0 && count === 0) {
    sum = bpm;
    count = 1;
    maxVal = bpm;
  }

  var zone = 0;
  if (bpm > 0) {
    var frac = Math.max(0, Math.min(1, bpm / maxHr));
    var pct = frac * 100;
    zone = pct < 60 ? 1 : pct < 70 ? 2 : pct < 80 ? 3 : pct < 90 ? 4 : 5;
    var zCol = COL[zone - 1];
    bpmEl.textContent = String(bpm);
    bpmEl.classList.toggle('two', bpm < 100);
    arcEl.setAttribute('stroke', zCol);
    arcEl.setAttribute('stroke-dasharray', Math.round(frac * CIRC) + ' ' + CIRC);
    zNumEl.textContent = (f.zoneLabel || 'ZONE') + ' ' + zone;
    zNumEl.style.color = zCol;
    zNameEl.textContent = names[zone - 1];
  } else {
    bpmEl.textContent = '--';
    bpmEl.classList.add('two');
    arcEl.setAttribute('stroke', COL[0]);
    arcEl.setAttribute('stroke-dasharray', '0 ' + CIRC);
    zNumEl.textContent = (f.zoneLabel || 'ZONE') + ' --';
    zNumEl.style.color = '#F4F6F0';
    zNameEl.textContent = 'READY';
  }

  var avgTxt = count > 0 ? String(Math.round(sum / count)) : '--';
  var maxTxt = maxVal > 0 ? String(Math.round(maxVal)) : '--';
  statsEl.innerHTML = Kit.esc(avgLab + ' ' + avgTxt) + '<br>' + Kit.esc(maxLab + ' ' + maxTxt);

  zonesEl.innerHTML = [1, 2, 3, 4, 5].map(function (n) {
    var on = n === zone;
    var col = COL[n - 1];
    var bg = on ? col : 'var(--plate2)';
    return '<div class="sw-cond z' + (on ? ' on' : '') + '" style="background:' + bg + ';border-color:' + col + '">Z' + n + '</div>';
  }).join('');
}

lightair.on('load', function (api) {
  var bpm = api.data && api.data.heart_rate;
  if (bpm > 0 && !(+Kit.get('count', 0))) record(Math.round(bpm));
  draw();
});
lightair.on('data', function (d) {
  if (d && d.key === 'heart_rate') {
    if (typeof d.value === 'number' && d.value > 0) record(Math.round(d.value));
    draw();
  }
});
lightair.on('button', function (name) {
  if (name === 'resetStats') {
    Kit.put('sum', 0);
    Kit.put('count', 0);
    Kit.put('max', 0);
    draw();
  }
});
lightair.on('storage', draw);
Kit.onFields(draw);
