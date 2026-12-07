# EPUB import feasibility

Research for [#94](https://github.com/Pitchtrain/app/issues/94), child of map
[#92](https://github.com/Pitchtrain/app/issues/92) (Reading library redesign).
Date: 2026-12-07. Nothing here is implemented.

## Answer

Feasible for DRM-free EPUB 2 and EPUB 3 files, with **no new runtime
dependency**: `jszip` (already used by `app/journal/zip.ts`) opens the
container, and the browser's `DOMParser` reads the XML files. The parser is
about 150-250 lines of app code.

Two facts shape the design more than parsing does:

1. **Whole books do not fit in localStorage.** Measured novels hold 0.7-3.2
   million characters of plain text, so 1.5-6.4 MB as UTF-16. The browser
   limit for localStorage is 5 MiB per origin, shared with all other settings.
   One import of _War and Peace_ is over the limit. Two average novels use most
   of it. EPUB texts need IndexedDB, which the app already uses for the
   Journal (`app/journal/db.ts`), or a hard size cap on import.
2. **A spine file is not a chapter.** Publishers and Project Gutenberg often put
   several chapters in one XHTML file (_Pride and Prejudice_: 61 chapters in 17
   spine files; _Moby-Dick_: 135 chapters in 13 files). To get one text per
   chapter, split at the targets of the table of contents, not at spine items.

Splitting a book into one Library text per chapter works for the
teleprompter. Median chapters hold 7,500-22,000 characters, which is 15-40
times a current Sample text (median 568 bytes), but the teleprompter already
renders any body as paragraphs. The long tail (up to ~55,000 characters per
chapter) is still a normal scroll.

DRM-protected files cannot be read. Detect them from
`META-INF/encryption.xml` before decoding any chapter and show a clear error.

## 1. Parsing options

### Option A: jszip + DOMParser (recommended)

- The OCF container is a plain ZIP. The spec allows only stored and Deflate
  entries: "OCF ZIP containers MUST include only stored (uncompressed) and
  Deflate-compressed ZIP entries within the ZIP archive." ZIP64 is allowed
  ([EPUB 3.3 §4.3.2](https://www.w3.org/TR/epub-33/#sec-zip-container-zipreqs)).
  ZIP encryption is forbidden: "OCF ZIP containers MUST NOT use the encryption
  features defined by the ZIP format" (same section). jszip 3.10 reads stored
  and Deflate entries, and the app already loads archives with
  `JSZip.loadAsync(await file.arrayBuffer())` in `importJournal`.
- The `mimetype` file comes first and must not be compressed
  ([§4.3.3](https://www.w3.org/TR/epub-33/#sec-zip-container-mime)). All six
  test books follow this. A cheap check: `mimetype` contains
  `application/epub+zip`. Treat this as a hint, not a hard gate; some
  real-world files get it wrong.
- XHTML content documents "use the XML syntax" of HTML
  ([§1.4 definitions](https://www.w3.org/TR/epub-33/#dfn-xhtml-content-document)),
  so `new DOMParser().parseFromString(xml, "application/xhtml+xml")` works.
  On malformed XML, `DOMParser` returns a document with a `<parsererror>`
  element instead of throwing
  ([MDN DOMParser.parseFromString](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString)).
  Retry once with `"text/html"`; that parser is lenient and still gives a
  `<body>`.
- Cost: no bundle growth. jszip is already in the bundle.
- Test cost: Vitest runs in Node (`vitest.config.ts` sets no DOM
  environment), and Node has no `DOMParser`. Unit tests of the parser need
  `jsdom` or `happy-dom` as a dev dependency, with
  `// @vitest-environment jsdom` on that test file only.

### Option B: epub.js (`epubjs` on npm)

- Latest npm release 0.3.93, last published 2023-09-26. The GitHub repo
  (`futurepress/epub.js`) last had a commit on 2026-03-24 and has about 519
  open issues (GitHub API, 2026-12-07).
- It is a renderer, not a text extractor. Its README says it renders content
  into a sandboxed iframe, and needs JSZip for archived `.epub` files
  ([README](https://github.com/futurepress/epub.js)).
- Runtime dependencies: `jszip`, `localforage`, `@xmldom/xmldom`, `core-js`,
  `lodash`, `marks-pane`, `event-emitter`, `path-webpack` (`npm view epubjs`).
- Size: `dist/epub.min.js` is 223,875 bytes, 63,569 bytes gzipped (measured
  from unpkg, 0.3.93).
- Verdict: too big and too stale for the job. We would use only its
  container/spine parsing, which is the easy part.

### Option C: smaller parsers

- `@lingo-reader/epub-parser` 0.4.7 (published 2026-11-22) depends on `jszip`,
  `fflate` and `@lingo-reader/shared`. It is active but young (0.x) and would
  add `fflate` on top of jszip.
- `epub2` (needs `adm-zip`, Node-only) and `@gxl/epub-parser` (needs `jsdom`)
  are Node libraries. They do not fit a browser-only PWA.
- `foliate-js` (MIT, last push 2026-05-01) is a full reader library, like
  epub.js. It is not published as a small text extractor.

No library removes the work that matters here: TOC-based chapter splitting,
footnote stripping, and DRM detection. These are app decisions.

## 2. Getting readable plain text

Steps, each from the spec:

1. Read `META-INF/container.xml`. Its `rootfile/@full-path` is the package
   document path, "relative to the root directory" and not to `META-INF`
   ([§4.2.6.3.1](https://www.w3.org/TR/epub-33/#sec-container.xml-rootfile-elem)).
   Use the first `rootfile`.
2. Parse the package document (`.opf`). Take the title from `dc:title`. Map
   the `manifest` items by `id`. Resolve each `href` against the `.opf`
   directory.
3. Walk `spine/itemref` in order. The spine "represents the default reading
   order" ([§3.1.2](https://www.w3.org/TR/epub-33/#sec-spine-plane)).
   `linear="no"` marks "auxiliary content … such as notes, descriptions, and
   answer keys" ([itemref](https://www.w3.org/TR/epub-33/#sec-itemref-elem)).
   Skip non-linear items. None of the six test books had any.
4. Chapter titles come from the EPUB 3 navigation document: the manifest item
   with `properties="nav"`, whose `nav[epub:type="toc"]` is required ("MUST
   include exactly one toc nav element",
   [§7.2](https://www.w3.org/TR/epub-33/#sec-nav-content-req)). EPUB 2 files have
   only the NCX (`application/x-dtbncx+xml`, "The legacy NCX",
   [§3.2](https://www.w3.org/TR/epub-33/#sec-core-media-types)). Gutenberg's
   _Pride and Prejudice_ download is EPUB 2 with only an NCX, so the NCX
   fallback is required, not optional.
5. For each spine document, walk `<body>`:
   - Emit a blank line (`\n\n`) after block elements (`p`, `div`, headings,
     `li`, `blockquote`). The teleprompter splits a body into paragraphs on
     `/\n{2,}/` (`ReadingTeleprompter.tsx`), so this gives the right layout.
   - Drop `script`, `style`, images, and elements whose `epub:type` contains
     `noteref`, `footnote`, `footnotes`, `endnotes` or `pagebreak`. The
     [EPUB Structural Semantics Vocabulary 1.1](https://www.w3.org/TR/epub-ssv-11/)
     defines `noteref` as "A reference to a note, typically appearing as a
     superscripted number or symbol in the main body of text", `footnote` as
     "Ancillary information … that provides additional context", used "On the
     aside element", and `pagebreak` as a page separator whose name is a page
     number. All of these would be read aloud as noise.
   - Collapse whitespace inside a paragraph.
   - Older and Gutenberg files often lack `epub:type`. Their footnote markers
     stay in the text as `[1]` or superscripts. Accept this: the user can edit
     the text after import.
6. Front and back matter (cover, title page, Gutenberg licence) is spine
   content too. A minimum length of about 2,000 characters filtered it well
   in the measurements below, but the import should let the user deselect
   chapters rather than guess.

### Splitting into chapters

Split at the TOC targets. Each target is `file.xhtml` or `file.xhtml#id`.
While walking the spine in order, start a new chapter at a file start that is
a target, or at an element whose `id` is a target fragment. Use the TOC label
as the chapter title. Nested TOCs (for example _War and Peace_ "Book One" >
"Chapter 1") also list part headings, which become near-empty segments. The
measurements below split at every TOC entry and then dropped segments under
2,000 characters; merging a short segment into the next one keeps its heading.

## 3. DRM

- OCF signals encryption only through `META-INF/encryption.xml`, which
  "Contains information about the encryption of publication resources"
  ([§4.2.1](https://www.w3.org/TR/epub-33/#sec-container-metainf)). Encrypted
  data replaces the plain file in the ZIP. jszip will happily return it, and
  the result is binary garbage, not an exception.
- The same file is "mandatory when EPUB creators use font obfuscation". Font
  obfuscation is not DRM. Its algorithm URI is
  `http://www.idpf.org/2008/embedding`
  ([§4.4](https://www.w3.org/TR/epub-33/#sec-font-obfuscation)). Adobe's older
  obfuscation uses `http://ns.adobe.com/pdf/enc#RC`. Calibre treats exactly
  these two URIs as harmless and raises `DRMError` for any other algorithm
  ([calibre `epub_input.py`](https://github.com/kovidgoyal/calibre/blob/master/src/calibre/ebooks/conversion/plugins/epub_input.py),
  `process_encryption`; and
  [`metadata/epub.py`](https://github.com/kovidgoyal/calibre/blob/master/src/calibre/ebooks/metadata/epub.py),
  `Encryption.is_encrypted`).
- Readium LCP stores its licence at `META-INF/license.lcpl` and marks each
  protected resource in `encryption.xml` with
  `http://www.w3.org/2001/04/xmlenc#aes256-cbc` and a `RetrievalMethod` of
  type `http://readium.org/2014/01/lcp#EncryptedContentKey`
  ([LCP spec §2.1-2.2, §3.2](https://readium.org/lcp-specs/releases/lcp/latest)).
  LCP leaves the package document, the navigation document, the NCX and the
  cover unencrypted. **So a DRM book shows a readable title and full chapter
  list, but every chapter is ciphertext.** Detection must run before the
  import preview, or the user picks chapters that cannot be read.
- Adobe ADEPT also lists encrypted resources in `encryption.xml` (and puts its
  licence in `META-INF/rights.xml`, which OCF reserves "to store information
  about digital rights", §4.2.1). The rule above catches it.

Rule for Pitchtrain: parse `encryption.xml` if present. If any
`CipherReference/@URI` that is a spine document has an `EncryptionMethod`
algorithm other than the two obfuscation URIs, refuse with a message such as
"This book is copy-protected (DRM). Pitchtrain can only import DRM-free EPUB
files." Also refuse if `META-INF/license.lcpl` exists. Ignore font entries:
the importer never reads fonts.

Not EPUB, so out of scope: Kindle formats (AZW/KFX). Store-bought books from
Apple Books, Kobo and Google Play are usually DRM-protected. Project Gutenberg,
Standard Ebooks and many publishers' DRM-free sales are not.

## 4. Lengths

Measured on 2026-12-07 from Project Gutenberg EPUB downloads
(`.epub3.images`, or `.epub.noimages` where the images file was too large to
serve). Text is the plain text of all spine items with the rules in §2.
"Chapters" are TOC segments (split at every TOC entry) with at least 2,000
characters.

| Book (Gutenberg id)                | EPUB bytes | Spine items | Plain text chars | As UTF-16 | Chapters | Chapter median chars | Chapter max chars |
| ---------------------------------- | ---------: | ----------: | ---------------: | --------: | -------: | -------------------: | ----------------: |
| Alice in Wonderland (11)           |    189,251 |          15 |          161,917 |   0.32 MB |       13 |               12,379 |            16,953 |
| Die Verwandlung (22367)            |     99,770 |           3 |          140,145 |   0.28 MB |        4 |               41,731 |            41,773 |
| Pride and Prejudice (1342, EPUB 2) |    609,131 |          17 |          733,181 |   1.47 MB |       63 |               10,631 |            29,026 |
| Le comte de Monte-Cristo I (17989) |    417,780 |          34 |          739,279 |   1.48 MB |       32 |               21,688 |            54,971 |
| Moby-Dick (2701)                   |    699,716 |          13 |        1,233,185 |   2.47 MB |      132 |                7,571 |            48,100 |
| War and Peace (2600)               |  1,832,425 |         368 |        3,210,451 |   6.42 MB |      366 |                8,495 |            24,289 |

Notes:

- The table counts the Gutenberg licence and front matter too, so a real
  import is slightly smaller.
- localStorage stores strings as UTF-16 code units, so 2 bytes per character.
  MDN: "Browsers can store up to 5 MiB of local storage, and 5 MiB of session
  storage per origin"
  ([Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)).
  Today `saveReadingSettings` writes the whole Library as one JSON value, so
  one large book makes every later save throw `QuotaExceededError`.
- IndexedDB quota is a share of disk (Chromium up to 60% of disk, Firefox 10%
  or 10 GiB in best-effort mode, Safari around 60%; same MDN page). A book is
  tiny there.
- Compared with the existing content: Sample texts are 312-1,224 bytes
  (median 568, 40 files in `content/`). A median chapter is 15-40 times that.

## 5. One text per chapter for the teleprompter

Workable, with conditions:

- **Size per text.** 3,700-55,000 characters per chapter (p10 to max across
  books). The teleprompter renders `body.trim().split(/\n{2,}/)` as one
  element per paragraph, so a 55,000-character chapter is a few hundred
  paragraphs. That is fine for the DOM. Whether the scroll speed and reading
  session length suit a 30-60 minute chapter is a product question, not a
  technical one.
- **Count per book.** 4-366 chapters. A book import adds many Library texts at
  once. The Library list, filters and random-text pick need a way to group or
  hide them: a shared book origin (title, author) on each text fits the
  metadata model being designed in the map.
- **Split source.** Split at TOC targets, not spine files (§2). Fall
  back to one text per spine item when there is no usable TOC.
- **Storage.** Chapters as separate texts do not change the total: a whole
  book is still 0.3-6.4 MB. They only help if texts live in IndexedDB (one
  record per text) instead of one localStorage JSON value. The Journal ZIP
  export (`buildReadingArchive`, `manifest.json`) would then also carry
  megabytes of text in `manifest.json`; storing each text as its own file in
  the archive would be cleaner.
- **Alternative to consider.** Keep one Library item per book with chapters
  inside it, and let Reading mode pick a chapter. This avoids flooding the
  Library, at the cost of a second level in the data model.

## Sources

- W3C, [EPUB 3.3](https://www.w3.org/TR/epub-33/) (Recommendation): §1.4,
  §3.1.2, §3.2, §4.2.1, §4.2.6.3.1, §4.2.6.3.2, §4.3.2, §4.3.3, §4.4, §7.2,
  itemref.
- W3C, [EPUB Structural Semantics Vocabulary 1.1](https://www.w3.org/TR/epub-ssv-11/):
  notes, references, pagination.
- Readium, [LCP specification](https://readium.org/lcp-specs/releases/lcp/latest).
- calibre source:
  [`epub_input.py`](https://github.com/kovidgoyal/calibre/blob/master/src/calibre/ebooks/conversion/plugins/epub_input.py),
  [`metadata/epub.py`](https://github.com/kovidgoyal/calibre/blob/master/src/calibre/ebooks/metadata/epub.py).
- [futurepress/epub.js](https://github.com/futurepress/epub.js) README; npm
  registry data for `epubjs`, `@lingo-reader/epub-parser`, `epub2`,
  `@gxl/epub-parser`; GitHub API for repo activity; unpkg for bundle size.
- MDN, [Storage quotas and eviction criteria](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria),
  [DOMParser.parseFromString](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString).
- Repo: `app/journal/zip.ts`, `app/reading.ts`, `app/types.ts`,
  `app/features/home/components/ReadingTeleprompter.tsx`, `vitest.config.ts`,
  `content/`.
- Measurements: six Project Gutenberg EPUBs (ids above), parsed with a
  throwaway Python script (zipfile + ElementTree) applying the rules in §2.
