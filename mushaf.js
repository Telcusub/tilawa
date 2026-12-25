/* The printed mushaf pages. No app code in here: it knows which page an ayah is on, reads a page file and draws it.

   A page file (data/mushaf/001.bin to 604.bin) holds the King Fahd Complex's own vector artwork of that page,
   so what you see is the printed page itself at any size, not a font's version of it. Layout of the file, all
   numbers varints, lengths in 1/20 of the page's 345 x 550 units:
     'T' 'M' 1 | marks: n, (x y) centre of each ayah medallion
     | ayahs: n, (surah ayah boxes (x y w h)*) | shapes: n, (steps, bits 0 line / 1 curve, zigzag steps)
     | ink: n, (shape x y, zigzag steps from the one before) | medallion numbers: the same
   mushafnames.js says which of the ink outlines are the Name of Allah and the names of the prophets, so they can have a colour. */
(function (root) {
  const M = typeof module !== 'undefined' ? Object.assign({}, require('./meta.js'), require('./mushafplan.js'), require('./mushafnames.js')) : root;
  const PLAN = M.MUSHAF_PLAN, COUNT = M.SURAH.map((x) => x[4]), PAGES = 604;
  const steps = (s) => { let n = 0; return s.split(' ').map((x) => (n += parseInt(x, 36))); };
  const FIRST = steps(PLAN.p), QUARTER = steps(PLAN.q);
  const HEAD = PLAN.h.split(' ').map((x, i) => { const [p, line, y] = x.split('.').map((v) => parseInt(v, 36)); return { s: i + 1, p, line, y: y / 2 }; });
  const NAME = PLAN.n.split('|');
  const START = []; { let g = 1; for (const c of COUNT) { START.push(g); g += c; } }
  const no = (s, a) => START[s - 1] + Math.max(1, a) - 1;
  const last = (list, g) => { let lo = 0, hi = list.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (list[m] <= g) lo = m; else hi = m - 1; } return lo; };
  const ayah = (g) => { const i = last(START, g); return [i + 1, g - START[i] + 1]; };
  const pageOf = (s, a) => last(FIRST, no(s, a)) + 1;
  const firstOf = (p) => ayah(FIRST[p - 1]);
  const lastOf = (p) => ayah(p < PAGES ? FIRST[p] - 1 : START[113] + COUNT[113] - 1);
  const quarterOf = (g) => last(QUARTER, g);                         // 0 to 239
  function quartersOn(p) {
    const a = FIRST[p - 1], b = p < PAGES ? FIRST[p] - 1 : 6236, out = [];
    QUARTER.forEach((g, q) => { if (g >= a && g <= b) { const [s, y] = ayah(g); out.push({ q, s, a: y }); } });
    return out;
  }
  const headsOn = (p) => HEAD.filter((h) => h.p === p);

  function decode(buf) {
    const b = new Uint8Array(buf); let i = 3;
    if (b[0] !== 84 || b[1] !== 77 || b[2] !== 1) throw new Error('not a page file');
    const v = () => { let n = 0, k = 0, c; do { c = b[i++]; n += (c & 127) * 2 ** k; k += 7; } while (c > 127); return n; };
    const z = () => { const n = v(); return n & 1 ? -(n + 1) / 2 : n / 2; };
    const marks = [], ayahs = [], shapes = [];
    for (let n = v(); n > 0; n--) marks.push([v() / 20, v() / 20]);
    for (let n = v(); n > 0; n--) { const o = { s: v(), a: v(), r: [] }; for (let k = v(); k > 0; k--) o.r.push([v() / 20, v() / 20, v() / 20, v() / 20]); ayahs.push(o); }
    for (let n = v(); n > 0; n--) {
      const c = v(), at = i; i += (c + 7) >> 3;
      const pts = []; let x = 0, y = 0;
      for (let k = 0; k < c; k++) for (let j = (b[at + (k >> 3)] >> (k & 7)) & 1 ? 3 : 1; j > 0; j--) { x += z(); y += z(); pts.push(x, y); }
      shapes.push({ c, bits: b.subarray(at, at + ((c + 7) >> 3)), pts });
    }
    const layer = () => { const out = []; let x = 0, y = 0; for (let n = v(); n > 0; n--) { const k = v(); x += z(); y += z(); out.push([k, x, y]); } return out; };
    const ink = layer(), nums = layer();
    return { marks, ayahs, shapes, ink, nums, end: i === b.length };
  }
  /* the ink outlines of a page that are a name: [Allah, the prophets] */
  const NAMES = (M.MUSHAF_NAMES || '').split('|');
  function namesOn(p) {
    return [0, 1].map((k) => {
      const out = []; let i = 0;
      for (const x of ((NAMES[p - 1] || '').split(',')[k] || '').split(' ')) if (x) { const [d, n] = x.split('.'); i += parseInt(d, 36); out.push(i); for (let j = n ? parseInt(n, 36) : 1; j > 1; j--) out.push(++i); }
      return out;
    });
  }
  function path(pg, layer) {
    const p = new Path2D();
    for (const [k, x, y] of layer) {
      const { c, bits, pts } = pg.shapes[k]; let j = 0;
      p.moveTo(x, y);
      for (let n = 0; n < c; n++) {
        if ((bits[n >> 3] >> (n & 7)) & 1) { p.bezierCurveTo(x + pts[j], y + pts[j + 1], x + pts[j + 2], y + pts[j + 3], x + pts[j + 4], y + pts[j + 5]); j += 6; }
        else { p.lineTo(x + pts[j], y + pts[j + 1]); j += 2; }
      }
      p.closePath();
    }
    return p;
  }
  /* The part of the page that holds the text. Pages 1 and 2 are printed small in the middle of the sheet. */
  const crop = (p) => (p < 3 ? { x: 57, y: 87, w: 231, h: 376.2 } : { x: 3, y: 3, w: 334, h: 544 });
  const LINE = 35.9;                                                 // from one line of text to the next
  const MEDAL = 'M-346 946C-409 928 -466 899 -518 858C-568 818 -614 770 -654 715C-712 633 -757 529 -788 402C-820 276 -836 171 -839 88C-842 -21 -832 -138 -806 -264C-780 -390 -740 -497 -686 -583C-640 -657 -580 -723 -507 -781C-433 -839 -353 -871 -266 -878C-262 -896 -254 -913 -242 -931C-230 -948 -213 -962 -192 -971C-184 -975 -173 -979 -159 -982C-145 -985 -129 -984 -111 -979C-114 -1020 -103 -1052 -79 -1073C-54 -1094 -28 -1105 0 -1105C28 -1105 54 -1094 78 -1073C102 -1052 113 -1020 111 -979C129 -984 144 -985 158 -982C173 -979 184 -975 193 -971C214 -962 230 -948 242 -931C255 -913 262 -896 265 -878C352 -871 432 -839 506 -781C579 -723 639 -657 686 -583C740 -497 780 -390 805 -264C831 -138 842 -21 840 88C837 171 820 276 788 402C756 529 712 633 654 715C615 770 570 818 518 858C466 899 408 928 345 946C305 992 253 1030 189 1059C124 1090 61 1105 0 1104C-61 1105 -124 1090 -188 1059C-252 1031 -305 993 -346 946ZM-74 -986C-74 -964 -69 -944 -59 -923C-49 -903 -44 -892 -44 -891C-92 -940 -136 -955 -177 -936C-201 -924 -218 -905 -226 -878C-188 -876 -150 -867 -114 -852C-77 -836 -48 -811 -27 -776C-10 -747 -1 -714 -1 -676C-2 -634 -14 -596 -39 -561C-64 -526 -100 -509 -146 -509C-175 -509 -200 -518 -222 -536C-244 -554 -255 -579 -256 -613C-257 -651 -242 -682 -211 -704C-265 -721 -326 -709 -392 -667C-366 -663 -343 -654 -322 -638C-286 -609 -271 -568 -278 -515C-332 -510 -388 -496 -443 -473C-499 -451 -550 -422 -596 -387C-649 -345 -692 -290 -724 -223C-757 -156 -777 -84 -784 -5C-790 73 -783 148 -762 220C-742 292 -708 354 -662 405C-610 460 -552 503 -487 535C-420 567 -351 587 -278 596C-274 637 -282 671 -302 700C-324 729 -354 744 -392 744C-326 789 -265 803 -211 786C-229 775 -241 759 -249 737C-259 713 -259 688 -249 663C-231 615 -196 591 -145 591C-91 591 -50 616 -22 667C-6 696 0 728 -3 764C-6 800 -15 832 -31 858C-53 900 -89 929 -139 946C-183 959 -229 962 -278 958C-240 991 -196 1017 -146 1035C-94 1054 -46 1063 0 1063C45 1063 94 1054 146 1035C198 1016 241 990 277 958C228 962 183 959 141 946C90 929 53 900 30 858C15 832 6 800 2 764C-1 728 6 696 21 667C49 616 90 591 144 591C195 591 230 615 248 663C258 689 258 714 248 737C241 759 229 775 212 786C265 803 326 789 393 744C354 744 323 729 302 700C283 671 275 637 278 596C351 587 420 567 486 535C552 504 611 460 662 405C708 354 741 292 762 220C783 148 790 73 783 -5C777 -84 758 -156 725 -223C692 -290 649 -345 597 -387C550 -422 499 -451 443 -473C387 -496 332 -510 278 -515C271 -568 286 -609 322 -638C342 -654 366 -663 393 -667C326 -709 265 -721 212 -704C242 -681 257 -650 256 -613C255 -579 243 -554 221 -536C200 -518 175 -509 146 -509C100 -509 64 -526 39 -561C14 -596 1 -634 1 -676C1 -714 10 -747 28 -776C48 -811 77 -836 113 -852C150 -867 187 -876 225 -878C218 -904 202 -923 177 -936C136 -955 92 -940 45 -891C45 -892 50 -903 59 -923C69 -944 73 -964 73 -986C73 -1012 66 -1032 50 -1046C34 -1059 18 -1066 0 -1066C-18 -1066 -35 -1059 -51 -1046C-66 -1032 -74 -1012 -74 -986ZM65 838C101 896 162 924 248 922C311 921 370 905 424 875C477 845 525 807 567 760C628 695 677 615 714 522C752 428 777 336 791 247C773 296 747 345 713 394C680 443 642 482 601 513C561 542 516 567 467 588C418 609 367 623 316 631C319 673 341 698 382 707C416 713 448 708 477 689C507 671 521 662 521 662C511 688 496 710 478 728C460 745 444 759 431 768C388 797 344 816 298 824C252 833 212 829 177 812C150 800 136 780 136 753C162 765 185 760 204 737C220 720 223 699 213 676C204 657 192 645 179 640C166 634 154 632 144 632C105 632 74 651 54 689C27 736 31 786 65 838ZM248 -840C165 -841 104 -814 65 -756C48 -730 39 -704 38 -678C38 -651 43 -628 54 -608C74 -571 104 -553 145 -553C171 -553 192 -564 209 -588C225 -611 224 -635 205 -658C193 -671 181 -677 166 -677C152 -676 142 -675 136 -673C136 -698 150 -717 177 -732C212 -748 253 -752 298 -744C344 -735 388 -716 431 -686C444 -677 460 -664 478 -645C496 -627 511 -606 521 -581C501 -598 476 -612 444 -620C412 -628 384 -627 360 -616C335 -604 320 -581 316 -548C369 -541 421 -526 472 -503C523 -480 570 -453 612 -422C652 -392 688 -353 719 -304C750 -255 774 -207 791 -159C780 -239 758 -323 725 -412C693 -501 651 -578 599 -644C554 -698 502 -744 442 -782C383 -819 318 -838 248 -840ZM-65 838C-31 785 -28 736 -55 689C-74 651 -105 632 -145 632C-154 632 -166 634 -179 640C-193 645 -204 657 -213 676C-223 699 -220 720 -203 737C-183 760 -161 765 -136 753C-137 780 -150 800 -177 812C-212 829 -253 833 -299 824C-345 816 -389 797 -432 768C-445 759 -460 745 -478 728C-496 710 -510 688 -521 662C-521 662 -506 671 -478 689C-449 708 -417 713 -383 707C-342 698 -319 673 -314 631C-367 623 -418 609 -467 588C-516 567 -561 542 -602 513C-643 482 -680 443 -714 394C-747 345 -772 296 -791 247C-778 336 -752 428 -715 522C-677 615 -628 695 -567 760C-525 807 -477 845 -423 875C-370 905 -311 921 -249 922C-164 924 -102 896 -65 838ZM-249 -840C-319 -838 -384 -819 -443 -782C-503 -744 -554 -698 -599 -644C-650 -578 -693 -501 -726 -412C-758 -323 -780 -239 -792 -159C-775 -207 -751 -255 -720 -304C-688 -353 -652 -392 -611 -422C-570 -453 -524 -480 -473 -503C-422 -526 -369 -541 -314 -548C-320 -581 -336 -604 -361 -616C-384 -627 -412 -628 -444 -620C-476 -612 -502 -598 -521 -581C-510 -606 -496 -627 -478 -645C-460 -664 -445 -677 -432 -686C-389 -716 -345 -735 -299 -744C-253 -752 -212 -748 -177 -732C-150 -717 -137 -698 -136 -673C-143 -678 -154 -679 -169 -678C-183 -676 -195 -669 -204 -658C-223 -635 -225 -611 -209 -588C-193 -564 -172 -553 -145 -553C-104 -553 -74 -571 -55 -608C-43 -628 -38 -651 -39 -678C-39 -704 -48 -730 -65 -756C-105 -814 -166 -841 -249 -840Z';
  let medal = null;
  function paint(canvas, pg, p, opt) {
    const c = crop(p), k = canvas.width / c.w, g = canvas.getContext('2d');
    if (!pg.inkPath) {                   // the same outlines in three heaps: the text, the Name of Allah, the prophets
      const names = namesOn(p), of = new Map(); names.forEach((l, k) => l.forEach((i) => of.set(i, k)));
      pg.inkPath = path(pg, pg.ink.filter((_, i) => !of.has(i))); pg.namePath = names.map((l) => path(pg, l.map((i) => pg.ink[i]).filter(Boolean)));
      pg.numPath = path(pg, pg.nums);
    }
    medal = medal || new Path2D(MEDAL);
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    const at = (s, x, y) => g.setTransform(k * s, 0, 0, k * s, k * (x - c.x), k * (y - c.y));
    at(0.05, 0, 0); g.fillStyle = opt.ink; g.fill(pg.inkPath, 'evenodd');
    pg.namePath.forEach((n, k) => { g.fillStyle = (k ? opt.prophet : opt.allah) || opt.ink; g.fill(n, 'evenodd'); });
    g.fillStyle = opt.num; g.fill(pg.numPath, 'evenodd');
    g.fillStyle = opt.gold; for (const [x, y] of pg.marks) { at(p < 3 ? 0.0078 : 0.01, x, y); g.fill(medal, 'evenodd'); }
  }
  const api = { PAGES, NAME, pageOf, firstOf, lastOf, no, ayah, quarterOf, quartersOn, headsOn, namesOn, decode, paint, crop, LINE };
  if (typeof module !== 'undefined') module.exports = api; else root.Mushaf = api;
})(typeof window !== 'undefined' ? window : this);
