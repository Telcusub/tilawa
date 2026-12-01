# Tilawa · Quran mix player

Random ayahs, random passages, random surahs and your own Quran mixes, from 45 reciters, in your browser.
World Radio's sister app: the same 1980s Japanese receiver look, tuned to recitation.

Open the app: https://telcusub.github.io/tilawa/

## What it does

- **Mixes**: put together surahs, ayah ranges, a juz, or random picks, in any order. Example: *As-Saffat ⇄ Qaf* plays As-Saffat then Qaf, then Qaf then As-Saffat, and loops.
- **Order**: in order, vice versa (last first), both ways (in order, then vice versa), or shuffle (a new random order each round, never the same item twice in a row). Change it while playing with the ORDER key.
- **Random**: one ayah, a passage of 3 to 20 ayahs, or a whole surah, from the whole Quran, Juz Amma, Juz 28–30, Makki or Madani surahs, any juz or within one surah. Random surah plays every surah in its range once before any repeats.
- **8 presets**: your first 8 mixes. Starters: As-Saffat ⇄ Qaf, Random ayah, Random passage, Random surah, Juz Amma shuffle, Ayat al-Kursi + end of Al-Baqarah, Al-Mulk · As-Sajdah, Ya-Sin · Ar-Rahman · Al-Waqi'ah (plus Al-Kahf and the last three surahs).
- **45 reciters**: Alafasy, Abdul Basit, Husary, Minshawi, Sudais, Shuraim, Maher, Ghamdi, Shatri, Ajamy, Dossari, Qatami and more. Set one for everything, one per mix, one per item, or "a different reciter each time".
- **Mushaf window**: the ayah being recited in Uthmani script, with the Somali or English translation (or both, or Arabic only). **Read** view: the whole surah, follows the recitation, tap any ayah to play from there.
- Basmala before each surah (not Al-Fatiha or At-Tawbah), sleep timer (15 to 90 minutes, or end of surah), lock-screen and headset controls, carry on where you stopped, backup code for your mixes.
- Installable on the home screen; the app and every surah text you have opened work offline. Audio needs a connection.

## Put it online (GitHub Pages)

Upload every file in this folder to a GitHub repository (or a folder of one), then **Settings → Pages → Deploy from a branch → main / root**. No build step.

## Sources and licences

| What | From | Licence / terms |
|---|---|---|
| Recitations (one MP3 per ayah) | [EveryAyah.com](https://everyayah.com), streamed directly | Free to use; © the reciters. Not copied here. |
| Backup audio | [Al Quran Cloud CDN](https://alquran.cloud/cdn) (cdn.islamic.network) | Open CDN |
| Arabic text | Khaled Hosny's [quran-data](https://github.com/khaledhosny/quran-data) (Tanzil base), via [quran-api](https://github.com/fawazahmed0/quran-api) | Verbatim; see the source |
| Somali translation | Mahmud Muhammad Abduh, via [Tanzil](https://tanzil.net) and quran-api | Tanzil translation terms |
| English translation | Sahih International, via Tanzil and quran-api | Tanzil translation terms |
| Fonts | Amiri Quran, Chakra Petch, Share Tech Mono, Audiowide (in `fonts/`) | SIL Open Font License |

`tools/build_data.py` rebuilds `meta.js` and `data/text/*.json` from quran-api's files. `tools/make_icons.py` draws the icons.

## Privacy and security

No accounts, no tracking, no ads. Mixes and settings stay in your own browser. A Content Security Policy lets the page run only its own code and load audio only over HTTPS; the text and fonts come from this site.

## Tests

- `node --test tests/engine.test.js`: the mix engine (orders, loop, basmala, juz, random ranges, shuffle bag, reciters, resume, audio sources, every text file).
- `python3 tests/e2e.py http://127.0.0.1:8765 tone.mp3 shots/`: the whole app in headless Chromium, with the recitation servers simulated (serve the folder first, e.g. `python3 -m http.server 8765`).

## Known limits

- iPhone: the page keeps playing with the screen locked as long as Safari or the home-screen app stays in the background; if iOS pauses it, press play on the lock screen.
- Phones that only use their hardware volume buttons hide the volume slider.
