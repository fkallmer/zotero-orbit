# Changelog

All notable changes to Orbit. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/) as far as a 0.x plugin can.

## [Unreleased]

### Added

- **Co-citation in the paper graph.** Up to ten works that at least three of
  the papers citing this one also cite appear as **Cited alongside**:
  purple marks joined to the seed by a dashed line without an arrow, since
  neither cites the other. The card says how many of the citing works read
  cite both; up to the 200 most-cited citing works are read. This also gives a
  paper without a reference list in OpenAlex its neighbours, e.g.
  10.1068/htec302. The legend entry is a filter like the others and is left
  out when nothing was found. Two extra OpenAlex requests per graph, cached.

## [0.3.5] — 2026-12-28

### Changed

- **Orbit runs on Zotero 11, and only there.** Zotero 10 stays on 0.3.4.
  Zotero 11 uses Firefox 153 as its base and can have several main windows,
  each with library tabs of its own.

### Fixed

- **Menus act on the window they were opened in.** With several Zotero
  windows open, "Update Citation Tallies", "Update field-weighted impact" and
  "Citation graph" used whichever window had been used last, not the one the
  menu belonged to.
  Opening an item from the item pane or a graph now selects it in the same
  window.
- **"Citation graph" on a collection graphs the collection that was
  right-clicked.** Zotero 11 no longer selects a collection on right-click,
  so the menu would have graphed the selected one. The entry is hidden on rows
  that are not collections.
- **Every Orbit menu entry has an icon again.** Two pointed at a file Zotero 11
  no longer has. Tallies, field-weighted impact and the citation graph now
  each have one of Orbit's own.
- **Item menu entries are hidden when nothing they can work on is
  selected.** They were meant to be, but the check never took effect.

## [0.3.4] — 2026-12-03

### Changed

- **Google Scholar searches by DOI first.** An item with a DOI is searched by
  that DOI, and by title only when the DOI finds nothing. The title search
  missed books whose title Scholar holds without the subtitle or volume label.
  A DOI hit must match the title too, with some tolerance: if its link carries
  the DOI, one title may hold the other, so a shortened book title passes;
  if not, both titles must largely agree, since the search also finds papers
  that only cite the DOI. A chapter's link
  does not count for its book. Stored Scholar "not found" verdicts are dropped
  once, so automatic updates search those items again.

### Fixed

- **Releases no longer carry a contact address of their own.** Releases
  0.3.1 to 0.3.3 were built with the builder's address for the Crossref and
  OpenAlex polite pools, and sent it whenever **Settings → Orbit → Contact
  address** was empty. From 0.3.4 an empty setting sends no address; enter
  your own to keep the faster pools.
- **Google Scholar no longer takes a longer title that merely contains the
  item's.** A title-search hit may add a subtitle, but it now has to start
  with the item's title. "Modern electrodynamics" (Zangwill) had matched
  "Fields, networks, computational methods, and systems in modern
  electrodynamics: a tribute to Leopold B. Felsen" and stored that book's count.
- **Google Scholar looks past the top hit.** A search now asks for five
  results and takes the one whose title fits best, so the work is found even
  when Scholar ranks a longer title containing it first. Still one request.
- **Google Scholar no longer takes a review for the work it reviews.** A hit
  must name one of the item's authors in its byline, unless it links to the
  item's DOI or Scholar cut the author list short. Physics Today's review of
  Zangwill's "Modern Electrodynamics", by JS Russ, carries the same title and
  no citations, and had stored 0 for the book. The title search now runs as a
  person would type it, title and first author's surname without quotes or
  Scholar's title and author filters, which let unrelated works through anyway.
- **Google Scholar finds a work it holds under a shortened title.** A hit
  whose title is the start of the item's, at least four words long, counts
  when it links to the item's DOI or its byline, given in full, names every
  author of the item. One author in common is not enough: Colton's 2003
  survey "Inverse Acoustic and Electromagnetic", cited 8848 times, is not his
  and Kress's book "Inverse Acoustic and Electromagnetic Scattering Theory".

## [0.3.3] — 2026-11-21

### Added

- **OpenAlex finds items without a DOI by title.** Books, reports and older
  papers with no DOI or arXiv id are searched in OpenAlex by title and author.
  The title must be the same and an author must agree on surname and initial.
  Papers must also agree on the year; books and chapters may match another
  edition, since OpenAlex often holds only an older one, and the tooltip says
  when a count came from a title match. The work found is stored in Extra as
  `OpenAlex: W…` (Cita's format), so the search runs once, and from then on
  the item pane, the graph and the collection analysis use it too.
  `OpenAlex: none` turns the search off for an item and removes the count it
  brought. A title search costs OpenAlex ten times a DOI lookup, so an item
  with no match is searched again only when its retry is due. Reviews,
  errata, editorials and similar records never count as the work: a review of
  a textbook carries its title and authors, and OpenAlex may credit it with
  the book's citations. Measured on one library: 9 of 32 items without an
  identifier found, all checked by hand; on 55 items with a DOI, the title
  search picked the DOI's own work in 54 cases, and the one miss, a reprint of
  a paper, is excluded by the year rule for papers.

## [0.3.2] — 2026-11-21

### Fixed

- **Counts are saved again.** 0.3.1 read its list of items to skip with a
  function Zotero does not provide (`structuredClone`). Every lookup that
  touched the list failed, and with it the counts fetched for that item, so
  updates reported "updated 0 items".
- **One failing database no longer costs an item all its counts.** Each
  database is now looked up on its own. Before, an error in one lookup threw
  away the counts already fetched from the others.
- **Lookup errors are logged with their message and stack.** They were logged
  as `{}`, which hid the cause.
- **Google Scholar no longer stores "not found" when Google blocks it.** Google
  now puts a check in front of Scholar searches: a JavaScript page
  ("Verifying...") or, as seen from a university network, an "unusual traffic"
  CAPTCHA. Any page Orbit did not recognise counted as "no result" and was
  stored. Now "not found" needs Scholar's own no-results notice or a top hit
  that is a different work; anything else is a temporary failure. The Scholar
  "not found" verdicts stored so far are dropped once, on the first start of
  this version.
- **Google Scholar waits less.** Zotero retried a blocked Scholar request on its
  own for up to several minutes per item. Orbit now handles the back-off
  itself.

### Added

- **Getting past Google's check.** In an update you start yourself, a
  JavaScript check is passed in a hidden browser, and a CAPTCHA opens in
  Zotero's viewer; once solved, the count is read from that page. If it is not
  solved, Scholar is skipped for the rest of that update. Automatic updates
  and lookups for newly added items never open a window and back off instead.
  Follows a fix proposed for Justin Ribeiro's Google Scholar plugin (MPL-2.0).

## [0.3.1] — 2026-11-18

### Changed

- **Clearer cluster names.** A cluster is named after the narrower of the
  OpenAlex topic or subfield that at least half of its items share, so a broad
  group reads "Molecular Biology" rather than a topic a third of it carries.
  Names are unique and at most 45 characters. Networks analysed before keep
  their topic names until analysed again; their duplicates are resolved on
  load.
- **Readable large networks.** In a crowded collection graph every mark
  shrinks by the same share (never below half), discs turn slightly
  translucent with thinner rings, small marks are drawn over large ones, and
  the ranked gaps over everything. Small collections look as before.
- **The citing step shows its progress** page by page, with the works found so
  far, instead of standing still for minutes per group.
- **The gaps list follows the cluster filter.** Picking clusters in the legend
  narrows the list, and the numbered marks, to the works those clusters lean
  on, ranked again among them. Every row carries dots in the colours of the
  clusters that cite it, and with clusters picked, a light wash of the
  picked cluster's colour behind it. Unticking "Only works of the picked
  clusters" keeps every work in the list and washes only those mostly cited
  by the picked clusters. The
  chosen view and order survive picking clusters.
- **The OpenAlex budget shows during an analysis**, under the progress bar, so
  a long run can be watched spending it.

### Added

- **Rate-limit notice.** When a source makes Orbit wait, the progress window
  says which one and for how long, counting down; for Semantic Scholar without
  an API key it suggests adding one.

- **The Citations column shows what is still to come.** During an update,
  rows waiting their turn show "…" beside their old counts, and each row
  drops it as it is done.
- **No count is no longer a blank.** A row Orbit looked up and found nothing
  for shows "–", and its tooltip names the sources that reported it missing,
  or says it had no DOI or other identifier to look up.

### Fixed

- A cached network without a cluster assignment is analysed again rather than
  breaking the graph.

### Internal

- All 93 ESLint warnings fixed with real types for Zotero and Gecko values.
- The release checklist names the update-channel step that 0.3.0 missed.

## [0.3.0] — 2026-11-18

The collection release: Orbit now reads a whole collection, or a whole
library, as one citation network — and because it knows what you already
hold, it can say what is missing and file it for you.

### Added

- **Collection and library graphs.** Right-click a collection, or use
  `Tools → Citation graph for this library`, to draw every item in it as one
  network: the works they share, how they cite each other, and — with an
  OpenAlex API key — the works that cite several of them.
- **Clusters.** Items are grouped by the references they share (bibliographic
  coupling, Leiden algorithm via `networkanalysis-ts`) and each group is named
  after its most common OpenAlex topic, with no two clusters sharing a name.
  Clicking a cluster in the legend shows only it; more clicks add others.
- **Gaps list.** Works several of your items cite but your library does not
  hold, ranked by how many of your items lean on them, discounted for fame.
  Each shows its authors, which of your items cite it, and can be sorted by
  score, year, citations or reference count; the top ten are numbered in the
  graph.
- **Most referenced view.** Every work at least two of your items cite, held
  or not, including your own items that others in the collection cite.
- **OpenAlex budget display.** The size dialog and the graph show what is left
  of today's OpenAlex budget and when it resets.
- **Import by DOI.** One click (with confirmation) files a missing work into
  the analysed collection through Zotero's own DOI lookup. Works already in the
  library are added to the collection instead of imported twice.
- **Add to library from a paper graph.** A work's card in a single-paper graph
  offers the same DOI import, and asks which collection (or none) it goes into,
  starting with the one open in Zotero.
- **Export and hand-off.** VOSviewer JSON, GraphML (keeps citation direction,
  for Gephi), the gaps as CSV and RIS, and links that open the collection in
  Local Citation Network and Inciteful.
- **Library matching by arXiv ID and PMID**, not only by DOI — read from the
  DOI field, Archive ID, arxiv.org URLs and `DOI:`/`arXiv:`/`PMID:` lines in
  Extra, including the category Zotero's arXiv translator appends.
- **Probable matches by title.** When no identifier matches, an exactly equal
  normalized title, a year within one, and a shared author (surname and
  initial) mark a work as _probably_ held — a dashed collar in the graph, ○ in
  the item pane. Any conflicting identifier rules a match out.
- **OpenAlex API key** setting, sent as a bearer header and never in a URL.
- **Collection size limit** setting: above N items (300 by default), cap,
  ask first with a request estimate, or always analyse everything.
- **Save buttons** for the OpenAlex key and the collection settings.

### Changed

- The contact address now only buys Crossref's faster pool; OpenAlex no longer
  documents one, and its limits are set by the API key instead.
- The record cache holds up to 6,000 entries (was 2,000).
- Network marks are sized on a logarithmic scale of their reference count.
- Hover, zoom and pan redraw only what changed, and labels follow their marks
  while the view moves.
- The selected row in the item list keeps a readable citation count.

### Fixed

- The library graph always came up empty, and a collection graph drew only its
  first item.
- An item added while the library index was being built could stay unmarked
  until the next unrelated edit.
- Items whose type has no DOI field were left out of the library index
  entirely.

### Security

- CSV exports write titles that a spreadsheet would run as a formula as text.
- Build tooling: adm-zip 0.6.1, brace-expansion 5.0.13 and minimatch 11 close
  the open Dependabot alerts. None of these ship in the plugin.

## [0.2.22] — 2026-08-25

First release under the Orbit name, forked from
[Citation Tally](https://github.com/daeh/zotero-citation-tally).

### Added

- OpenAlex and Google Scholar as citation sources, beside Crossref, Semantic
  Scholar and INSPIRE.
- An item pane section with the OpenAlex record: citations per year, the
  field-weighted citation impact and its percentile, open access, journal
  metrics, authors with ORCIDs, institutions, funding, retraction warnings,
  and the reference list from Semantic Scholar.
- A sortable field-weighted citation impact column.
- A citation graph tab for one paper: what it cites and what cites it, with
  selectable axes and the citations among its neighbours.

[Unreleased]: https://github.com/fkallmer/zotero-orbit/compare/v0.3.5...HEAD
[0.3.5]: https://github.com/fkallmer/zotero-orbit/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/fkallmer/zotero-orbit/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/fkallmer/zotero-orbit/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/fkallmer/zotero-orbit/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/fkallmer/zotero-orbit/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/fkallmer/zotero-orbit/compare/v0.2.22...v0.3.0
[0.2.22]: https://github.com/fkallmer/zotero-orbit/releases/tag/v0.2.22
