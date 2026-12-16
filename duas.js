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

/* The one-tap Ruqyah program, in the order it plays. Each part: [item, kind, why it is here, source, repeat].
   kind  'Sunnah'     an authentic hadith ties it to ruqyah or protection;
         'Narration'  named in the hadith of Abu Layla (Ibn Majah 3549): the Prophet ﷺ recited these over a man
                      who was afflicted, and he stood up healed. Its chain is weak (al-Albani; Darussalam), but most
                      ruqyah lists come from it, so it is kept and labelled as such;
         'Scholars'   recited in ruqyah by scholars (the sihr ayahs as listed by Shaykh Ibn Baz, the healing ayahs,
                      the evil-eye ayah), with no hadith naming them;
         'Dua'        an authentic dua (above).
   repeat 2 or 3 marks the second and third time through Al-Ikhlas, Al-Falaq and An-Nas (Sunnah: three times).
   Sources checked on sunnah.com and IslamQA (answers 12918: treating sihr). */
var RUQYAH_PARTS = [
  [{ k: 's', s: 1 }, 'Sunnah', 'Al-Fatiha: a Companion recited it over a man who had been stung, and the Prophet ﷺ said: "How did you know that it is a ruqyah?"', 'al-Bukhari 5736, 5749'],
  [{ k: 'r', s: 2, a: 1, b: 4 }, 'Narration', 'The first four ayahs of Al-Baqarah', 'Ibn Majah 3549'],
  [{ k: 'r', s: 2, a: 102, b: 102 }, 'Scholars', 'Al-Baqarah on sihr (magic)', ''],
  [{ k: 'r', s: 2, a: 163, b: 164 }, 'Narration', 'Two ayahs from the middle of Al-Baqarah: "Your God is one God…"', 'Ibn Majah 3549'],
  [{ k: 'r', s: 2, a: 255, b: 255 }, 'Sunnah', 'Ayat al-Kursi: a guardian from Allah stays with you and no devil comes near you until morning', 'al-Bukhari 2311'],
  [{ k: 'r', s: 2, a: 284, b: 284 }, 'Narration', 'With the two after it, the last three ayahs of Al-Baqarah', 'Ibn Majah 3549'],
  [{ k: 'r', s: 2, a: 285, b: 286 }, 'Sunnah', 'The last two ayahs of Al-Baqarah: whoever recites them at night, they suffice him; recited in a house three nights, no devil comes near it', 'al-Bukhari 5009; at-Tirmidhi 2882'],
  [{ k: 'r', s: 3, a: 18, b: 18 }, 'Narration', 'Ali \'Imran: "Allah bears witness that there is no god but Him…"', 'Ibn Majah 3549'],
  [{ k: 'r', s: 7, a: 54, b: 54 }, 'Narration', 'Al-A\'raf: "Indeed, your Lord is Allah…"', 'Ibn Majah 3549'],
  [{ k: 'r', s: 7, a: 106, b: 122 }, 'Scholars', 'Musa and the magicians (against sihr)', 'Ibn Baz'],
  [{ k: 'r', s: 10, a: 79, b: 82 }, 'Scholars', 'Musa and the magicians: "Allah will make it come to nothing"', 'Ibn Baz'],
  [{ k: 'r', s: 20, a: 65, b: 69 }, 'Scholars', 'Musa and the magicians: "the magician will not succeed"', 'Ibn Baz'],
  [{ k: 'r', s: 23, a: 116, b: 118 }, 'Narration', 'The end of Al-Mu\'minun: "Exalted is Allah, the True King…"', 'Ibn Majah 3549; Ahmad'],
  [{ k: 'r', s: 37, a: 1, b: 10 }, 'Narration', 'The first ten ayahs of As-Saffat', 'Ibn Majah 3549'],
  [{ k: 'r', s: 46, a: 29, b: 32 }, 'Scholars', 'Al-Ahqaf: the jinn who listened to the Quran', ''],
  [{ k: 'r', s: 55, a: 33, b: 36 }, 'Scholars', 'Ar-Rahman: "O company of jinn and men…"', ''],
  [{ k: 'r', s: 59, a: 22, b: 24 }, 'Narration', 'The last three ayahs of Al-Hashr', 'Ibn Majah 3549'],
  [{ k: 'r', s: 68, a: 51, b: 52 }, 'Scholars', 'Al-Qalam on the evil eye', ''],
  [{ k: 'r', s: 72, a: 1, b: 9 }, 'Scholars', 'The opening of Al-Jinn (its ayah 3 is named in Ibn Majah 3549)', ''],
  [{ k: 'r', s: 9, a: 14, b: 14 }, 'Scholars', 'Ayahs of healing: "…and heal the hearts of a believing people"', ''],
  [{ k: 'r', s: 10, a: 57, b: 57 }, 'Scholars', 'Ayahs of healing: "a healing for what is in the hearts"', ''],
  [{ k: 'r', s: 16, a: 69, b: 69 }, 'Scholars', 'Ayahs of healing: "in it is healing for people"', ''],
  [{ k: 'r', s: 17, a: 82, b: 82 }, 'Scholars', 'Ayahs of healing: "We send down of the Quran that which is healing and mercy for the believers"', ''],
  [{ k: 'r', s: 26, a: 80, b: 80 }, 'Scholars', 'Ayahs of healing: "And when I am ill, it is He who cures me"', ''],
  [{ k: 'r', s: 41, a: 44, b: 44 }, 'Scholars', 'Ayahs of healing: "it is guidance and healing for those who believe"', ''],
  [{ k: 's', s: 109 }, 'Sunnah', 'Al-Kafirun: "Recite it, then sleep at its end, for it is freedom from shirk"', 'Abu Dawud 5055 · sahih (al-Albani)'],
  [{ k: 's', s: 112 }, 'Sunnah', 'Al-Ikhlas, Al-Falaq and An-Nas, three times: the Prophet ﷺ recited them into his hands each night and wiped his body, three times; "say them three times morning and evening, they will suffice you against everything"', 'al-Bukhari 5017; at-Tirmidhi 3575'],
  [{ k: 's', s: 113 }, 'Sunnah', 'Al-Falaq: once it and An-Nas were revealed, the Prophet ﷺ used them to seek refuge from the jinn and the evil eye, and left all else', 'at-Tirmidhi 2058'],
  [{ k: 's', s: 114 }, 'Sunnah', 'An-Nas', 'al-Bukhari 5017'],
  [{ k: 's', s: 112 }, 'Sunnah', '', '', 2], [{ k: 's', s: 113 }, 'Sunnah', '', '', 2], [{ k: 's', s: 114 }, 'Sunnah', '', '', 2],
  [{ k: 's', s: 112 }, 'Sunnah', '', '', 3], [{ k: 's', s: 113 }, 'Sunnah', '', '', 3], [{ k: 's', s: 114 }, 'Sunnah', '', '', 3],
  [{ k: 'd', d: 86 }, 'Dua', '', ''], [{ k: 'd', d: 97 }, 'Dua', '', ''], [{ k: 'd', d: 113 }, 'Dua', '', ''],
  [{ k: 'd', d: 146 }, 'Dua', '', ''], [{ k: 'd', d: 243 }, 'Dua', '', ''], [{ k: 'd', d: 148 }, 'Dua', '', ''], [{ k: 'd', d: 147 }, 'Dua', '', ''],
];
var RUQYAH = { id: 'ruqyah-player', name: 'Ruqyah', items: RUQYAH_PARTS.map((p) => p[0]), order: 'fwd', loop: true, rec: '' };
if (typeof module !== 'undefined') module.exports = { DUAS, RUQYAH, RUQYAH_PARTS };
