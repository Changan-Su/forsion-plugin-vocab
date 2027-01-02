# Words

Learn vocabulary in Forsion. A word book is a database in your vault. English, Japanese, French, German, Spanish, Italian, Portuguese, Korean and Russian are supported. Eight question types are mixed, and reviews are scheduled by how well you remember. It can find a picture online for words without one; that is off by default. AI word lists use the model you chose in Forsion, which may search the web when it needs to. Nothing else goes online.

[中文](README.md)

## How to use it

1. Click Words on the left, then "Add word book": import a list, pick an exam list, have AI make one, point to a database you already have, or start a blank one.
2. Click New. A group is 10 words. Each word has to be answered correctly twice, with other words in between, and you type the whole group once at the end.
3. Due words show up under Review, collected from all your word books.

The left panel closes while you study and comes back when you leave. New questions, right and wrong answers and the word card have short animations that never hold up your keys. They are all off when Fade only is on in Forsion or Reduce motion is on in your system. Things that move from one place to another, such as the word sliding from the question to its card or the content making room for a picture, need Forsion 2.15.17 or later; 2.15.16 shows them in place at once.

| Key | What it does |
|---|---|
| 1–4 | Pick an answer |
| Space | Show the answer; after answering, go on |
| Enter | Check what you typed; after answering, go on |
| H | Hint |
| P | Play the word |
| I | Open the details panel, where you can write notes (only after answering) |

Requires Forsion Desktop 2.15.16 or later and a local vault.

## Save from selection

Select a word or short phrase in a desktop note, a chat, or a reader that supports the selection bar. Click **Save word**. In Forsion 2.15.19, a single book saves directly if it can accept the word. With several books, the chooser preselects an available default. Choose a book if the default is unset, missing, read-only, or in an incompatible language. Look for **Saved** to confirm the word was stored. Select more books, skip the default this time, or create a book. If the button is hidden, check More and your selection menu settings.

If you see an arrow, click the label to save to an available default book or the arrow to choose books. Desktop clients without selection details (`trigger`) omit the arrow. If **Set default** opens the plugin settings list, click **Open** next to **Words**.

In **Settings → Words → Save from selection**, choose a default for this vault. **Manage word books** lets you create a book or include an existing book made by the plugin. Click a book in the sidebar to browse it. Switching the book you study leaves the default unchanged.

Each book keeps its own definitions. Progress is shared for the same word in the same language. The bundled English dictionary supplies definitions and pronunciation where available. You can fill in missing definitions before studying. Saving a selection does not send it to a model. Books are vault `.db` files. Group membership and the default are stored locally for each vault.

## Importing

Drop a file, choose one, or paste text. The plugin detects the format, guesses what each column is, then lists duplicates, words already in other books and words without a meaning. Nothing is written until you save the word book.

| Format | Notes |
|---|---|
| TXT | One word per line, or a word followed by its Chinese meaning |
| CSV / TSV | With or without a header row; UTF-8, UTF-16 and GB18030 |
| Excel | `.xlsx`, first sheet. Save old `.xls` or password-protected files as a new file first |
| Anki | Export as plain text from Anki; `.apkg` cannot be read directly |

Each import creates a new word book and never adds to an existing one. Duplicate words become one row, with empty cells filled from the later ones. Missing English meanings and phonetics are filled from the bundled dictionary, and the filled words are listed; words it does not know stay empty. Words without a meaning are not asked until you add one in the word list.

## Exam lists

Six English lists come with the plugin. Adding one creates an ordinary word book, common words first:

| List | Words |
|---|---|
| CET-4 | 3,849 |
| CET-6 | 5,407 |
| Postgraduate exam | 4,801 |
| TOEFL | 6,974 |
| IELTS | 5,040 |
| GRE | 7,504 |

Lists, phonetics and Chinese meanings come from the open dictionary [ECDICT](https://github.com/skywind3000/ECDICT). They are not official syllabuses from the exam boards. The bundled dictionary has about 26,000 words: everything in the six lists plus the 20,000 most common words.

## Word books

- Books made by the plugin live in `Plugins/<plugin folder>/` in your vault by default. When installed from the Store that folder name starts with `market-`; to put new books somewhere else, change Working folder in the plugin settings. Existing books are not moved and keep working where they are. Books are ordinary databases: rename them, move them, add your own columns. Your columns show up in the details panel.
- When you point to an existing database, only three columns are added: Status, Next review and Missed.
- Those three columns are written once, when you finish or leave a group. If you close the window halfway, they are written the next time you open Words. Marking a word "Too easy" or "Learn again from the start" in the word list writes them right away. They stay empty for words you have not learned.
- Changing Status in the table counts: "Too easy" retires a word, "New" starts it over. Clearing the cell or using an option of your own does not change your progress, and the plugin will not overwrite it.
- To bring back a "Too easy" word, change only its Status. If status and date change together, the row is treated as an older copy of the table and ignored.
- If sync or a backup restores an older table, your progress does not go back with it. Those cells are updated the next time you answer the word.
- If you send a word book to someone, the progress in those three columns goes with it.

## Have AI make a word book

"Add word book → Have AI make one" opens a page with a chat on the left and the word list on the right. Say what the words are for, how many and how hard. You can attach a PDF, a Word file or a note, and it picks words from there.

- The list is not in a word book yet. Untick words, change the title, or go on talking ("too easy", "more verbs"), then press "Save as word book". Words added after that go into the same book with one click.
- A word you unticked stays unticked, even when the AI brings it up again. Words you already learned are left out unless you ask for them.
- English phonetics come from the bundled dictionary, and words it does not have are marked so you can check them. Meanings and examples are written by the model and can be wrong.
- Ask about a word and a word card appears under the answer. You can pin it to Home or add it to your "My words" book, which is created the first time.
- This chat can read files and search the web. Beyond that it only picks words, changes the list and explains words. It cannot change your files or run commands.
- "New list" starts another chat. The old one stays in the Tangu chat list.

It also works in Tangu: pick Words in the mode menu of the message box and the list opens on the right. The chat inside the plugin's own page needs Forsion 2.15.17 or later; in 2.15.16 "Have AI make one" opens a chat in Tangu instead.

## Home widgets

"Add widget" on Home has three: "Words · Today" (how many to review and to learn, click to start), "Word of the day" and "Word book progress".

## Word packs

"Make a word pack" in a word book's menu (the "⋯" under its cover) gives you a zip you can send to someone.

- Included: words, meanings, phonetics, examples, your own pictures, picture files that belong to the word book, and the columns of your own that you switch on.
- Left out: status, next review, missed counts, your notes, columns you didn't switch on, pictures found online, and pictures given as web addresses. Up to 480 pictures are included; those longer than 1000 pixels on a side or over 300 KB are made smaller. GIFs keep their size, and one over 10 MB is left out.
- Limits: 50,000 words, 20 columns of your own, 10 MB of text, 50 MB in total. A word can have 200 characters, a phonetic 2,000 and any other cell 20,000; the rest is cut off. You are told how many pictures were left out and how many cells were cut.
- Making a pack of the same book again keeps its ID and raises the version, so people who have it can tell it is a new version.

To use a pack, choose the whole zip under Add word book → Import. Choosing only the `.vocab.json` inside also works, but without the pictures. Learning status and web picture addresses in a pack are ignored. A column of the author's own that is named like Status, Next review or Missed gets a 2 after its name and is treated as plain text.

The zip uses Forsion's content add-on format. Packs you subscribe to in the Workshop (not open yet) and any `.vocab.json` you put in the vault yourself are listed at the bottom of the Word books page. "Add" makes your own copy, pictures included, so unsubscribing later doesn't affect it. When the author publishes a new version, only the new words are listed and you decide whether to add them. Existing words, your changes and words you deleted are left alone. If a `.vocab.json` in the vault can't be read, the reason is shown in the same place.

Which books you packed and which packs you added is recorded in `packs.json`, one file per vault, at `~/.forsion/tangu/plugin-data/<plugin folder>/vaults/<vault ID>/packs.json`. The plugin folder is `vocab` when installed with `install.sh`. If that file is damaged, the plugin leaves it alone and stops making and adding packs. Rename or delete it and reload the plugin to start over: new packs then get new IDs, and packs you already added show up as not added.

A `.vocab.json` looks like this:

```json
{
  "kind": "forsion-vocab-book", "v": 1,
  "uid": "riverwords01", "rev": 1, "name": "River words", "lang": "en",
  "cols": ["Lesson"],
  "words": [{ "w": "canal", "mean": "n. a man-made waterway", "ph": "kəˈnæl", "ex": "A boat on the canal.", "pic": "img/canal.webp", "own": { "Lesson": "1" } }]
}
```

`uid` is 6 to 32 lowercase letters and digits and never changes for the same book. `rev` must grow with every version. `lang` is one of en, ja, fr, de, es, it, pt, ko, ru. Only `w` is required for a word. Pictures go into `img/` in the same folder, named with English letters, digits, underscores and hyphens (60 characters at most), as PNG, JPG, GIF or WebP.

## Where progress is stored

Progress is kept in the plugin's own data folder on this computer, by language and word. The same word in several books shares one record, and deleting a book does not lose it. In French, `le canal` and `canal` are the same word.

- Progress is saved after each word, so closing the window halfway loses nothing.
- On another computer, the plugin picks up from the three columns in the table.
- Each answer adds a line under `answers/` (except when you try one question), one file per month, used only by the Progress page. Losing it does not affect learning or reviews.
- If the progress file cannot be read, the plugin stops and names the file. It does not treat your words as new.

## Question types

Turn them on or off in Practice types. Changes apply from the next group. You can try one question of each type first; tries are not recorded.

| Type | What you do | Default | Words it works for |
|---|---|---|---|
| Word to meaning | See the word, pick the meaning. Always first for new words | On, cannot be turned off | Words with a meaning |
| Sound to meaning | Hear it, pick the meaning | On | Languages this computer has a voice for |
| Picture to word | See a picture, pick the word | On | Words with a picture |
| Meaning to word | See the meaning, pick the word | Off | Words with a meaning |
| Type the word | See the meaning, type it letter by letter. For new words it comes at the end of a group | On | Words with a meaning |
| Fill the blank | Type the word inside its example sentence | Off | Words that appear exactly once in their example |
| Dictation | Hear it, type it. Space plays it again | Off | Languages this computer has a voice for |
| Read aloud | Read an example sentence and see whether the word was heard | Off | English, Japanese and Korean words with an example, once on-device speech recognition is downloaded |

On a new word's second round, words with a picture get picture to word, and the rest take turns through the types that are on. The bundled exam lists have no example sentences, so they cannot be used for fill the blank or read aloud.

Read aloud does not count as an answer. If the word was not heard you are only asked to read it again, and you can skip it. The word still gets a real question later, and only that one affects your progress. Download on-device speech recognition first under Settings → Models → Voice. The microphone opens only when you click Start reading or press Space, and closes by itself when you finish or after 15 seconds. Recordings are recognized on this computer, use no quota, and are dropped when you move on. Recognition can mishear, especially with an accent or a very short word.

## Marking and scheduling

- In English, one wrong letter counts as close. In French, case and accents are ignored and the article is optional. In Japanese, kanji and kana are both accepted.
- A word you missed or asked the answer for comes back tomorrow. One you got with a hint or one wrong letter comes back sooner than the rest. Intervals use the default FSRS-4.5 parameters, in whole days.
- A word counts as Known when its interval reaches 21 days.
- 20 new words and up to 100 reviews a day by default. Change this in settings.

## Word test

Click Test at the bottom of the home page or in the left panel. Pick the words (learned from the current book, or, from all your books, learned today or most missed), one or more question types (all but read aloud) and the number of questions (10, 20 or all). At the end you see how many you got right, the score for each type, and the words you missed.

- Only words you have learned are tested, and not the ones marked "too easy". There are no hints, and each answer goes straight to the next question. One wrong letter counts as wrong.
- With several types, every word is asked once before any word is asked again, and each time with a different type.
- A missed word comes back tomorrow and its miss count goes up by one. How well you remember it is unchanged, and a word that was due earlier stays that way. Correct answers change nothing.
- Misses are saved as you go. Use the back arrow to stop early and get a score for the questions you answered. Skipping counts as wrong.
- "Practice the missed ones" is practice only and does not change the review schedule.

## Progress

Click Progress at the bottom of the home page or at the end of the left panel:

- How much of the current book you have learned, and today's new words, reviews and minutes (one question counts for a minute at most, so time away adds little).
- Correct answers by question type over the last 30 days. Practice and tests are included, only fully correct answers count, and read aloud is left out. The lowest type that has words to practice gets a Practice button, which starts with words you recently missed in that type.
- Your five most missed words. "Practice these" starts a group with just those.
- The days you studied this month and your current streak.
- How many words are due on each of the next 7 days, starting tomorrow. Words still due today are not included.

Both practice buttons are practice only and do not change the review schedule. The numbers are worked out each time you open the page and are not stored. If the answer log can't be read, the page says so instead of showing 0.

## Pictures

The word card and the details panel can show a picture. For each word, the first of these that exists is used:

1. Your own choice: a picture you added, one you switched to, or "No picture".
2. The picture column in the word book: an image in the vault (path relative to the word book, or from the vault root) or an https address. The importer recognizes this column.
3. A picture found earlier and stored on this computer.
4. Only when there is none of the above and "Find a picture online for words without one" is on, a search is made.

If a picture doesn't fit, point at it and click Change. You can edit the scene and search again, pick another one, use your own picture, or have none. For a word without a picture, use the "⋯" menu at the top right of the card or on its row in the word list.

### Searching online

Off by default. While it is off, no picture is searched and no model is used. While it is on:

- At the start of a group, the words without a picture go to the model you are using in Forsion, together with their meanings and examples. It writes one short English scene for each, and that scene is searched. The model then picks a photo by title and tags, or none if nothing fits. This uses a little model quota.
- The photo library only receives the scene, either the model's or the one you typed under Change. If the model can't write one, nothing is searched; the word itself is never sent.
- The model can't see the photos, only their titles and tags, so some will be a poor fit.
- With a Pixabay key, [Pixabay](https://pixabay.com/) is searched. Without one, [Openverse](https://openverse.org/) is, which allows 10 searches a day without an account, shared with Forsion's cover search. When searches run out, the key stops working or the keychain can't be read, you are told once and it pauses. Studying goes on as usual.
- The key is kept in the system keychain. Pictures and scenes are kept in the plugin's own data folder and work offline. Pictures found online can be cleared in the settings; your own pictures and "No picture" choices stay.
- Source, license and author are shown under the picture. Click them to open the original page.

If the picture column of a word book holds a web address, the picture is read straight from that address when shown, whatever this switch says.

## Sound

The plugin uses your system voices and picks one for the book's language.

Read aloud is on by default. Each question reads the word once, as soon as you can see it; if the question does not show the word (typing, picture to word and so on), it waits until you answer, so nothing is given away. The speaker button at the top of the study page turns it on and off at any time, and so does the setting. Sound to meaning and dictation always play, because the sound is the question.

If there is no voice for that language, the speaker buttons, sound to meaning and dictation are left out.

## Known limits

- Desktop only.
- Long AI lists take a while: about a minute for 50 words, which arrive in batches.
- Opening a book with thousands of words as a table is slow (about 4 seconds for 5,500 words). Browsing words inside the plugin uses its own list and is not affected.

## Development

```bash
node tools/build.mjs            # joins src/ into main.js; commit the result
node --test test/*.test.mjs     # unit tests
GENESIS_DESKTOP=<desktop folder with dependencies installed> node test/motion.cjs   # animation checks in a headless browser; needs desktop 2.15.17 or later; add --zoom=1.1 for interface zoom
python3 -I tools/make-dict.py <ecdict.csv> src/assets/dict.tsv.gz   # rebuild the dictionary
./install.sh                    # installs into the Forsion on this computer
```

The walk-throughs in a real window are `test/ui.cjs` (studying, word books) and `test/words.cjs` (Words mode, word list, Home). Set `PLUGIN_DIR=market-<uuid>` to install under a Store folder name. `test/store.cjs` installs the published version from the live Store. With a real model, `test/live.mjs` checks the two picture prompts and `test/live-words.mjs` checks Words mode. Run them inside the Forsion workspace.

Words mode has two halves. `tangu-plugins/vocab/` runs in the engine: the rules for the model are in `modes/words.md`, the tools in `index.mjs`, the storage of lists in `list.mjs`. `src/words.js` is the interface. `tangu-plugins/vocab/core.mjs` is generated from `src/core.js` by `tools/build.mjs`, so do not edit it. When any file of the engine half changes, existing chats become read-only; click the mode name to start another.

Question types are rows in the `KINDS` table in `src/core.js`. To add one, add a row there and its drawing in `BODY` in `src/ui.js`.

Apache-2.0. Third-party content is listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
