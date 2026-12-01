/* Tally: a tiny, anonymous counter shared by AYA's apps (Tilawa, World Radio and the ones after them).

   It tells GoatCounter (goatcounter.com, open source, no cookies) that the app was opened, or that
   something started playing. Each count carries only: a short name for what happened ("play/ruqyah"),
   a title, the page that linked here, and the screen width. GoatCounter shows roughly where a count
   came from, such as the country. No cookies, no ID, no names; nothing is stored on the device except the on/off choice.

   Nothing is sent when:
   - the person switches counting off (Tally.on = false), or the browser asks sites not to track
     (Global Privacy Control);
   - the app runs from a computer at home or a test copy (localhost, 127.x, 192.168.x, file:),
     unless the address has ?tally=test (the automated tests use that, with the network faked);
   - the same thing was counted less than 20 seconds ago (a double tap).

   The request is the one GoatCounter's own count.js makes (GET/POST /count?p=…&t=…&r=…&s=…&e=…&rnd=…),
   sent with navigator.sendBeacon so it never holds up the app. It goes to https:, which the apps'
   Content-Security-Policy already allows for connect-src; no outside script is loaded.

   Use:  Tally.start('telcusub'); Tally.visit(); Tally.event('play/ruqyah', 'Play: Ruqyah'); */
var Tally = (function () {
  var site = '', KEY = 'tally-off', recent = {}, sent = [];
  var local = /(^localhost$|^127\.|^10\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\.|^0\.0\.0\.0$|^\[?::1\]?$)/;

  function isOn() {
    try { return localStorage.getItem(KEY) !== '1'; } catch (e) { return true; }
  }
  function why() {                       // the reason not to send, or '' to send
    if (!site) return 'not started';
    if (!isOn()) return 'switched off';
    if (navigator.globalPrivacyControl === true) return 'browser asks not to be tracked';
    var test = /[?&]tally=test\b/.test(location.search);
    if (!test && (location.protocol === 'file:' || local.test(location.hostname))) return 'local copy';
    return '';
  }
  function send(data, key) {
    if (why()) return false;
    var now = Date.now();
    if (recent[key] && now - recent[key] < 20000) return false;
    recent[key] = now;
    data.s = (window.screen && screen.width) || '';
    if (navigator.webdriver) data.b = 153;            // a robot browser: GoatCounter leaves it out
    data.rnd = Math.random().toString(36).slice(2, 7); // some browsers cache otherwise
    var q = [];
    for (var k in data) if (data[k] !== '' && data[k] !== null && data[k] !== undefined && data[k] !== false) q.push(encodeURIComponent(k) + '=' + encodeURIComponent(data[k]));
    var url = 'https://' + site + '.goatcounter.com/count?' + q.join('&');
    sent.push(url);
    try { if (navigator.sendBeacon && navigator.sendBeacon(url)) return true; } catch (e) {}
    try { fetch(url, { method: 'POST', mode: 'no-cors', keepalive: true, credentials: 'omit', cache: 'no-store' }).catch(function () {}); return true; } catch (e) {}
    return false;
  }
  return {
    start: function (code) { site = String(code || '').replace(/[^a-z0-9-]/gi, ''); },
    visit: function (path, title) {
      return send({ p: path || location.pathname || '/', t: title || document.title, r: document.referrer }, 'visit');
    },
    event: function (name, title) {
      return send({ p: String(name), t: title || String(name), e: true }, 'e:' + name);
    },
    get on() { return isOn(); },
    set on(v) { try { if (v) localStorage.removeItem(KEY); else localStorage.setItem(KEY, '1'); } catch (e) {} },
    why: why,
    sent: sent                           // what was sent this session (the tests read it)
  };
})();
if (typeof module !== 'undefined') module.exports = { Tally };
