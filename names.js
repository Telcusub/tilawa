/* The Name of Allah and the names of the prophets in the text of the Quran. No app code in here: given an ayah, it says
   which words are a name and where the name starts in the word. The page builder (tools/build_names.py) and the app both use it.

   Allah (1): every «الله», with what is joined to it (لله، بالله، فالله، تالله), and «اللهم»: 2,704 places, the 2,699 of the
   well-known count and the 5 «اللهم». Words that only look alike (اللهو، اللهب، ظلله، خلاله) are not in it.

   Prophets (2): the 25 named in the Quran, and their other names there: أحمد (61:6), المسيح, ذا النون (21:87), إل ياسين (37:130)
   and إسرائيل where Yaqub himself is meant (3:93, 19:58). Not: «صالح» meaning righteous, «هودا» meaning Jews, «يحيى» meaning
   lives, بني إسرائيل (a people), and the Harun of 19:28, who by the hadith in Sahih Muslim 2135 was named after the prophet.

   The letters before a name take its colour only when they are joined to it in writing: the و of «والله» does not. */
(function (root) {
  const at = (s) => new Set(s.split(' '));
  const ONLY = {                         // words that are a prophet's name only in these ayahs
    Hud: at('7:65 11:50 11:53 11:58 11:60 11:89 26:124'),
    Salih: at('7:73 7:75 7:77 11:61 11:62 11:66 11:89 26:142 27:45'),
    Yahya: at('3:39 6:85 19:7 19:12 21:90'),
    Israil: at('3:93 19:58'), Nun: at('21:87'), Ilyasin: at('37:130'), Kifl: at('21:85 38:48'), Ahmad: at('61:6'),
  };
  const NOT = { Harun: at('19:28') };
  /* spelled in bare letters, as the word stands in the text: و then ي (يا) or a joined ب ل */
  const PRE = '(?:و)?(?:ي|ب|ل)?', NAME = {
    Adam: 'ا?ادم', Idris: 'ادريس', Nuh: 'نوحا?', Hud: 'هودا?', Salih: 'صلحا?', Ibrahim: 'ابرهي?م', Lut: 'لوطا?', Ismail: 'اسمعيل', Ishaq: 'اسحق', Yaqub: 'يعقوب',
    Yusuf: 'يوسف', Ayyub: 'ايوب', Shuayb: 'شعيبا?', Musa: 'موسي', Harun: 'هرون', Dawud: 'داود', Sulayman: 'سليمن', Ilyas: 'الياس', Alyasa: 'اليسع', Yunus: 'يونس',
    Zakariyya: 'زكريا', Yahya: 'يحيي', Isa: 'عيسي', Muhammad: 'محمد', Ahmad: 'احمد', Masih: 'المسيح', Israil: 'اسرايل', Nun: 'ذا النون', Kifl: 'ذا الكفل', Ilyasin: 'ال ياسين',
  };
  const RE = Object.entries(NAME).map(([n, r]) => [n, new RegExp(`^${PRE}${r}$`)]);
  const ALLAH = /^(?:و|ا(?=ب)|ا(?=ال))?(?:الله|ف?الله|[بت]الله|ف?لله|اللهم)$/;
  const LETTER = /[\u0621-\u064A\u0671\u06CC\u06D2]/, SMALL = /[\u06E5\u06E6]/;
  const bare = (w) => { let o = ''; for (const c of w) if (LETTER.test(c) && !SMALL.test(c) && c !== 'ـ') o += 'أإآٱء'.includes(c) ? 'ا' : c === 'ى' || c === 'ی' || c === 'ے' || c === 'ئ' ? 'ي' : c === 'ؤ' ? 'و' : c; return o; };
  const words = (t) => t.split(/ (?!\u0670)/);
  /* how much of the word comes before the name without being joined to it: a leading و, or the asking أ of «أبالله» and «ءالله» */
  const lead = (w, k) => { const m = /^(?:و[\u064B-\u0652]*)?/.exec(w)[0].length, q = k === 1 ? /^(?:أ[\u064B-\u0652]*(?=ب)|ء[\u064B-\u0652]*(?=ا))/.exec(w.slice(m)) : null; return m + (q ? q[0].length : 0); };
  /* [{ i: word number from 0 (signs like ۞ count as words here), k: 1 Allah or 2 a prophet, n: which, c: characters before the name }] */
  function find(s, a, text) {
    const w = words(text), b = w.map(bare), key = s + ':' + a, out = [];
    b.forEach((x, i) => {
      if (!x) return;
      if (ALLAH.test(x) && x.includes('لله')) { out.push({ i, k: 1, n: 'Allah', c: lead(w[i], 1) }); return; }
      for (const [n, r] of RE) {
        const two = NAME[n].includes(' ');
        if (!r.test(two ? x + ' ' + b[i + 1] : x)) continue;
        if (n === 'Israil' && /بني$/.test(b[i - 1] || '')) continue;        // 3:93 has both: بني إسرائيل, then Yaqub
        if ((ONLY[n] && !ONLY[n].has(key)) || (NOT[n] && NOT[n].has(key))) continue;
        out.push({ i, k: 2, n, c: lead(w[i], 2) });
        if (two) out.push({ i: i + 1, k: 2, n: '', c: 0 });
        break;
      }
    });
    return out;
  }
  const api = { find, words, bare };
  if (typeof module !== 'undefined') module.exports = api; else root.Names = api;
})(typeof window !== 'undefined' ? window : this);
