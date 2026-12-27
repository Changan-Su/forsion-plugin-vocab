# Third-party notices

## ECDICT

`src/assets/dict.tsv.gz` (also embedded in `main.js`) is a subset of [ECDICT](https://github.com/skywind3000/ECDICT), commit `39cfb9672c0906b63569e0453c2e6abfb9ab182a`: words with exam tags and the 20,000 most common words, with phonetics and meanings shortened and normalized by `tools/make-dict.py`.

> MIT License
>
> Copyright (c) 2025 Linwei
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Photo libraries

No photos are bundled. When the user turns on online picture search, photos are fetched from one of these services and stored on the user's computer. The source, license and author are shown under each picture, with a link to the original page.

- [Pixabay](https://pixabay.com/), with the user's own API key, under the [Pixabay Content License](https://pixabay.com/service/license-summary/). Search results are cached for 24 hours and photos are stored locally, as the [API documentation](https://pixabay.com/api/docs/) asks.
- [Openverse](https://openverse.org/), without an account. Each photo keeps its own Creative Commons license or public domain mark.

`test/fixtures/stock.json` holds titles, categories and page addresses of files on [Wikimedia Commons](https://commons.wikimedia.org/), used to test how the model picks a photo. It contains no images.

## Lucide

The `back`, `ear` and `keyboard` icons in `src/ui.js` are drawn from [Lucide](https://lucide.dev), ISC License.

> Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2022.
>
> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

## FSRS

Review intervals follow the published FSRS-4.5 formulas and default parameters by the [Open Spaced Repetition](https://github.com/open-spaced-repetition) project. No FSRS source code is included.

## Forsion

The two background pictures, `src/assets/paper-light.webp` and `src/assets/ink-tide.webp`, are smaller copies of the ones in [Forsion](https://github.com/Changan-Su/Forsion), Apache License 2.0.
