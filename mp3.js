/* MP3 helpers for gapless playback. parse() takes one MP3 file and returns just its audio frames
   (ID3 tags and the Xing/Info header frame removed) with the exact duration, so several ayah files
   can be joined into one continuous stream and the app knows where each ayah starts. */
(function (root) {
  const KBPS1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];   // MPEG-1 Layer III
  const KBPS2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];       // MPEG-2 / 2.5 Layer III
  const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

  function header(b, i) {
    if (b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
    const ver = (b[i + 1] >> 3) & 3, layer = (b[i + 1] >> 1) & 3;
    if (ver === 1 || layer !== 1) return null;                        // Layer III only
    const bri = b[i + 2] >> 4, sri = (b[i + 2] >> 2) & 3, pad = (b[i + 2] >> 1) & 1;
    if (bri === 0 || bri === 15 || sri === 3) return null;
    const mpeg1 = ver === 3, kbps = (mpeg1 ? KBPS1 : KBPS2)[bri], sr = RATES[ver][sri], spf = mpeg1 ? 1152 : 576;
    return { ver, sr, spf, mpeg1, mono: (b[i + 3] >> 6) === 3, len: Math.floor((spf / 8) * kbps * 1000 / sr) + pad };
  }

  function parse(input) {
    const b = input instanceof Uint8Array ? input : new Uint8Array(input);
    let start = 0, end = b.length;
    while (end - start > 10 && b[start] === 0x49 && b[start + 1] === 0x44 && b[start + 2] === 0x33) {   // "ID3"
      const size = ((b[start + 6] & 0x7f) << 21) | ((b[start + 7] & 0x7f) << 14) | ((b[start + 8] & 0x7f) << 7) | (b[start + 9] & 0x7f);
      start += 10 + size + (b[start + 5] & 0x10 ? 10 : 0);
    }
    if (end - start > 128 && b[end - 128] === 0x54 && b[end - 127] === 0x41 && b[end - 126] === 0x47) end -= 128;   // "TAG"
    let first = -1;
    for (let i = start; i + 4 <= end && i < start + 65536; i++) {      // the first frame followed by another valid frame
      const h = header(b, i);
      if (!h) continue;
      if (i + h.len === end) { first = i; break; }
      const h2 = i + h.len + 4 <= end ? header(b, i + h.len) : null;
      if (h2 && h2.sr === h.sr) { first = i; break; }
    }
    if (first < 0) return null;
    const h = header(b, first);
    const side = h.mpeg1 ? (h.mono ? 17 : 32) : (h.mono ? 9 : 17), at = first + 4 + side;
    const tag = String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);
    const vbri = String.fromCharCode(b[first + 36], b[first + 37], b[first + 38], b[first + 39]);
    let dataStart = first, frames = 0, samples = 0;
    if (tag === 'Xing' || tag === 'Info' || vbri === 'VBRI') dataStart = first + h.len;   // header frame: silent, and would mislead the decoder about the length
    let j = dataStart, last = dataStart;
    while (j + 4 <= end) {
      const f = header(b, j);
      if (!f || f.sr !== h.sr) {                                       // junk: look for the next frame nearby
        let k = j + 1;
        while (k + 4 <= end && k < j + 4096 && !(header(b, k) && header(b, k).sr === h.sr)) k++;
        if (k + 4 > end || k >= j + 4096) break;
        j = k; continue;
      }
      if (j + f.len > end) break;                                      // cut-off last frame
      frames++; samples += f.spf; j += f.len; last = j;
    }
    if (!frames) return null;
    return { data: b.subarray(dataStart, last), dur: samples / h.sr, sr: h.sr, mono: h.mono, ver: h.ver, frames, key: h.ver + '-' + h.sr + '-' + (h.mono ? 1 : 2) };
  }

  const api = { parse, header };
  if (typeof module !== 'undefined') module.exports = api;
  else root.MP3 = api;
})(typeof window !== 'undefined' ? window : this);
