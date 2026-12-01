/* Ruqyah: the authentic ayahs and duas behind the RUQYAH key.
   Dua audio (dua/*.mp3) and Arabic text: Hisn al-Muslim (Sa'id ibn Wahf al-Qahtani), from the open
   Adhkar-json collection (github.com/Alsarmad/Adhkar-json), which carries the hisnmuslim.com recordings.
   The number of each dua is its number in that collection. Every dua here is in Sahih al-Bukhari or Sahih Muslim,
   or graded authentic (sahih or hasan) by al-Albani. */
var DUAS = {
  86: { t: 'In the name of Allah, with whose name nothing can harm',
    ar: 'بِسْمِ اللَّهِ الَّذِي لاَ يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلاَ فِي السّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ',
    en: 'In the name of Allah, with whose name nothing on earth or in the heavens can cause harm, and He is the All-Hearing, the All-Knowing.',
    n: 'Say it 3 times, morning and evening.', ref: 'Abu Dawud, at-Tirmidhi · sahih (al-Albani)' },
  97: { t: 'Refuge in the perfect words of Allah',
    ar: 'أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ شَرِّ مَا خَلَقَ',
    en: 'I seek refuge in the perfect words of Allah from the evil of what He has created.',
    n: 'Say it 3 times in the evening.', ref: 'Muslim' },
  113: { t: 'Refuge from His anger, and from the devils',
    ar: 'أَعُوذُ بِكَلِمَاتِ اللَّهِ التَّامَّاتِ مِنْ غَضَبِهِ وَعِقَابِهِ، وَشَرِّ عِبَادِهِ، وَمِنْ هَمَزَاتِ الشَّياطِينِ وَأَنْ يَحْضُرُونِ',
    en: 'I seek refuge in the perfect words of Allah from His anger and His punishment, from the evil of His servants, and from the whisperings of the devils and from their coming to me.',
    n: 'For fear and unease, above all at night.', ref: 'Abu Dawud, at-Tirmidhi · hasan (al-Albani)' },
  146: { t: 'The refuge the Prophet ﷺ sought for al-Hasan and al-Husayn',
    ar: 'أُعِيذُكُمَا بِكَلِمَاتِ اللَّهِ التَّامَّةِ مِنْ كُلِّ شَيْطَانٍ وَهَامَّةٍ، وَمِنْ كُلِّ عَيْنٍ لاَمَّةٍ',
    en: 'I seek refuge for you both in the perfect words of Allah from every devil and every harmful creature, and from every evil eye.',
    n: 'The Prophet ﷺ said this over al-Hasan and al-Husayn. For one person: uʿīdhuka; for yourself: aʿūdhu.', ref: 'al-Bukhari' },
  243: { t: 'For pain in the body',
    ar: 'ضَعْ يَدَكَ عَلَى الَّذِي تَألَّمَ مِنْ جَسَدِكَ وَقُلْ: بِسْمِ اللَّهِ، ثَلاَثاً، وَقُلْ سَبْعَ مَرَّاتٍ: أَعُوذُ بِاللَّهِ وَقُدْرَتِهِ مِنْ شَرِّ مَا أَجِدُ وَأُحَاذِرُ',
    en: 'Put your hand where it hurts and say "In the name of Allah" three times, then seven times: I seek refuge in Allah and His power from the evil of what I feel and what I fear.',
    n: 'Bismillah 3 times, then the refuge 7 times.', ref: 'Muslim' },
  148: { t: 'Asking Allah to cure the sick',
    ar: 'أَسْأَلُ اللَّهَ الْعَظيمَ رَبَّ الْعَرْشِ الْعَظِيمِ أَنْ يَشْفيَكَ',
    en: 'I ask Allah the Almighty, Lord of the Mighty Throne, to cure you.',
    n: 'Say it 7 times by the one who is ill.', ref: 'Abu Dawud, at-Tirmidhi · sahih (al-Albani)' },
  147: { t: 'Comfort for the sick',
    ar: 'لاَ بأْسَ طَهُورٌ إِنْ شَاءَ اللَّهُ',
    en: 'No harm: it is a purification, if Allah wills.',
    n: 'What the Prophet ﷺ said when visiting the sick.', ref: 'al-Bukhari' },
};

/* The one-tap Ruqyah program. 'w' says why each part is here; 'ref' is where that comes from. */
var RUQYAH_PARTS = [
  [{ k: 's', s: 1 }, 'Sunnah', 'Al-Fatiha: a Companion recited it as ruqyah and the Prophet ﷺ approved', 'al-Bukhari, Muslim'],
  [{ k: 'r', s: 2, a: 1, b: 5 }, 'Scholars', 'Opening of Al-Baqarah', ''],
  [{ k: 'r', s: 2, a: 102, b: 102 }, 'Scholars', 'Al-Baqarah on magic', ''],
  [{ k: 'r', s: 2, a: 163, b: 164 }, 'Scholars', 'Al-Baqarah on Allah\'s oneness and signs', ''],
  [{ k: 'r', s: 2, a: 255, b: 257 }, 'Sunnah', 'Ayat al-Kursi: protection until morning', 'al-Bukhari'],
  [{ k: 'r', s: 2, a: 284, b: 286 }, 'Sunnah', 'The last ayahs of Al-Baqarah: "they will suffice him"', 'al-Bukhari, Muslim'],
  [{ k: 'r', s: 3, a: 18, b: 19 }, 'Scholars', 'Ali \'Imran', ''],
  [{ k: 'r', s: 7, a: 54, b: 56 }, 'Scholars', 'Al-A\'raf', ''],
  [{ k: 'r', s: 7, a: 117, b: 122 }, 'Scholars', 'Musa and the magicians', ''],
  [{ k: 'r', s: 10, a: 81, b: 82 }, 'Scholars', 'Musa and the magicians', ''],
  [{ k: 'r', s: 20, a: 69, b: 69 }, 'Scholars', 'Musa and the magicians', ''],
  [{ k: 'r', s: 23, a: 115, b: 118 }, 'Scholars', 'End of Al-Mu\'minun', ''],
  [{ k: 'r', s: 37, a: 1, b: 10 }, 'Scholars', 'Opening of As-Saffat', ''],
  [{ k: 'r', s: 46, a: 29, b: 32 }, 'Scholars', 'The jinn who listened (Al-Ahqaf)', ''],
  [{ k: 'r', s: 55, a: 33, b: 36 }, 'Scholars', 'Ar-Rahman', ''],
  [{ k: 'r', s: 59, a: 21, b: 24 }, 'Scholars', 'End of Al-Hashr', ''],
  [{ k: 'r', s: 72, a: 1, b: 9 }, 'Scholars', 'Opening of Al-Jinn', ''],
  [{ k: 's', s: 109 }, 'Scholars', 'Al-Kafirun', ''],
  [{ k: 's', s: 112 }, 'Sunnah', 'Al-Ikhlas: recited by the Prophet ﷺ with the two below, blowing into his hands', 'al-Bukhari, Muslim'],
  [{ k: 's', s: 113 }, 'Sunnah', 'Al-Falaq', 'al-Bukhari, Muslim'],
  [{ k: 's', s: 114 }, 'Sunnah', 'An-Nas', 'al-Bukhari, Muslim'],
  [{ k: 'd', d: 86 }, 'Dua', '', ''], [{ k: 'd', d: 97 }, 'Dua', '', ''], [{ k: 'd', d: 113 }, 'Dua', '', ''],
  [{ k: 'd', d: 146 }, 'Dua', '', ''], [{ k: 'd', d: 243 }, 'Dua', '', ''], [{ k: 'd', d: 148 }, 'Dua', '', ''], [{ k: 'd', d: 147 }, 'Dua', '', ''],
];
var RUQYAH = { id: 'ruqyah-player', name: 'Ruqyah', items: RUQYAH_PARTS.map((p) => p[0]), order: 'fwd', loop: true, rec: '' };
if (typeof module !== 'undefined') module.exports = { DUAS, RUQYAH, RUQYAH_PARTS };
