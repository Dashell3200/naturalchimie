# Languages

The interface exists in ten languages: English, Mandarin, Hindi, Spanish, Arabic, French, German, Russian, Japanese and Korean. Everyone shares the same world, so what players write is stored as is and never translated.

## How it works

- **The server does not speak.** It does not know the reader's language and sends keys with their values, such as "not enough gold, 30 needed". The browser turns them into a sentence.
- **Stored messages stay translatable.** The game's letters are saved as keys too: the same letter reads in French today and in Korean tomorrow.
- **Texts are sorted by language, then by subject**, in the ICU format, which handles the plurals of Russian or Arabic properly.
- **French is the reference.** Tests check that every language has the same texts, with the same values, and that none is unused.
- **The language** is the player's choice, else the browser's preference, else English.

## What remains

- The long original stories (dialogues, quests, descriptions, help) are still in French and shown so in every language.
- Some images contain text: see [images to translate](images-to-translate.md).
- Native speakers have not reviewed the translations yet.
