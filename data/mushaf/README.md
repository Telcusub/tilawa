# The pages of the Madinah mushaf

`001.bin` to `604.bin` are the 604 pages of the Madinah mushaf (Hafs 'an 'Asim, 1441H, calligraphy by Uthman Taha) as vector outlines.
`mushaf.js` reads and draws them; the file layout is described at the top of that file and in `tools/build_mushaf.py`, which made them.

- **Artwork:** King Fahd Glorious Quran Printing Complex, Madinah. The Complex offers its digital copy of the printed mushaf free of charge for
  personal, institutional, publishing, media, **website and software** use: <https://qurancomplex.gov.sa/mushaf-printing>.
  The artwork belongs to the Complex. Printing mushafs inside Saudi Arabia, or importing them there for sale, is governed by royal decrees.
- **SVG pages and the position of every ayah:** [quran-ws/quran-svg](https://github.com/quran-ws/quran-svg), CC BY 4.0. Changed here: stored in a
  compact form (1/20 of a page unit), ayah areas split into line boxes, the page number and header outside page 17's frame left out.
- **Page, line and quarter plan** (`mushafplan.js`): [Quran.ws quran-text](https://www.npmjs.com/package/@quran.ws/text), CC BY 4.0, and
  [quran-meta](https://github.com/quran-center/quran-meta), MIT.

Checked when they were made:

- every page, drawn by `mushaf.js`, against the Complex's artwork, pixel by pixel: no page differs by more than 8 clearly different pixels out of about 727,000;
- the ayahs on every page and line against two independent sources (quran-text and the QCF4 page data): no differences;
- the letters of all 6,236 ayahs against the text this app already used: the same, apart from how one hamza is encoded in 2:72;
- the 199 printed ۞ signs against the 240 quarters: all match (the other 41 quarters open a surah).
- the names coloured by the app (`mushafnames.js`): all 3,232 words found on their pages, each drawn from its own outlines and compared with the word's glyph; no outline is
  used twice. With and without the colours, no page's letters differ by more than 1 pixel in 1.6 million.

The text of the Quran must never be altered. If you find a mistake, please open an issue.
