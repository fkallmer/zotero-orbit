import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  buildScholarDoiUrl,
  buildScholarUrl,
  extractResultAuthors,
  extractResultLink,
  extractResultTitle,
  hasCitationResults,
  hasRecaptcha,
  hitAuthorAgreement,
  hitNamesAllAuthors,
  hitTitleSimilarity,
  isCutOffTitle,
  parseScholarCount,
  resultLinksToDoi,
  SCHOLAR_RESULTS_PER_PAGE,
  splitScholarResults,
  stripTitleMarkup,
  TITLE_MATCH_THRESHOLD,
  titleSimilarity,
} from '../src/modules/googleScholarClient.core.ts'
import { stripCitationLines } from '../src/utils/extraField.ts'

describe('stripTitleMarkup', () => {
  it('removes the markup Zotero stores in titles', () => {
    assert.equal(stripTitleMarkup('Effects of <i>E. coli</i> on H<sub>2</sub>O'), 'Effects of E. coli on H2O')
  })

  it('collapses the whitespace the markup leaves behind', () => {
    assert.equal(stripTitleMarkup('A  <b>bold</b>\n  claim'), 'A bold claim')
  })
})

describe('buildScholarUrl', () => {
  const base = { endpoint: 'https://scholar.google.com', title: 'Attention is all you need', authors: [] }

  it('searches the title unquoted, over all fields, the way a person types it', () => {
    const url = new URL(buildScholarUrl(base))
    assert.equal(url.searchParams.get('q'), 'Attention is all you need')
    assert.equal(url.searchParams.get('as_occt'), null)
    assert.equal(url.searchParams.get('num'), String(SCHOLAR_RESULTS_PER_PAGE))
  })

  it("adds only the first author's surname to the terms", () => {
    const authors = ['Vaswani', 'Shazeer', 'Parmar']
    const url = new URL(buildScholarUrl({ ...base, authors, matchAuthors: true }))
    assert.equal(url.searchParams.get('q'), 'Attention is all you need Vaswani')
    assert.equal(url.searchParams.get('as_sauthors'), null)
  })

  it('builds the search for Modern electrodynamics as typed by hand', () => {
    const url = new URL(
      buildScholarUrl({ ...base, title: 'Modern electrodynamics', authors: ['Zangwill'], matchAuthors: true }),
    )
    assert.equal(url.searchParams.get('q'), 'Modern electrodynamics Zangwill')
  })

  it('omits the author when not requested', () => {
    const url = new URL(buildScholarUrl({ ...base, authors: ['Vaswani'] }))
    assert.equal(url.searchParams.get('q'), 'Attention is all you need')
  })

  it('brackets the publication year when a date range is requested', () => {
    const url = new URL(buildScholarUrl({ ...base, year: 2017, dateRange: true }))
    assert.equal(url.searchParams.get('as_ylo'), '2015')
    assert.equal(url.searchParams.get('as_yhi'), '2019')
  })

  it('ignores a date range when the item has no usable year', () => {
    const url = new URL(buildScholarUrl({ ...base, dateRange: true }))
    assert.equal(url.searchParams.get('as_ylo'), null)
  })

  it('tolerates an endpoint with or without a trailing slash', () => {
    const withSlash = buildScholarUrl({ ...base, endpoint: 'https://scholar.google.de/' })
    const without = buildScholarUrl({ ...base, endpoint: 'https://scholar.google.de' })
    assert.equal(withSlash, without)
    assert.ok(withSlash.startsWith('https://scholar.google.de/scholar?'))
  })

  it('escapes a title that would otherwise break the query string', () => {
    const url = new URL(buildScholarUrl({ ...base, title: 'Law & Order: "policy" #3' }))
    assert.equal(url.searchParams.get('q'), 'Law & Order: "policy" #3')
  })

  it('refuses to search with an empty title', () => {
    assert.throws(() => buildScholarUrl({ ...base, title: '   ' }), /without a title/)
  })
})

describe('buildScholarDoiUrl', () => {
  it('searches the quoted DOI in full text, without title or author restrictions', () => {
    const url = new URL(buildScholarDoiUrl('https://scholar.google.com', '10.1007/978-3-658-07790-7'))
    assert.equal(url.pathname, '/scholar')
    assert.equal(url.searchParams.get('q'), '"10.1007/978-3-658-07790-7"')
    assert.equal(url.searchParams.get('as_occt'), null)
    assert.equal(url.searchParams.get('as_sauthors'), null)
    assert.equal(url.searchParams.get('num'), String(SCHOLAR_RESULTS_PER_PAGE))
  })

  it('refuses to search with an empty DOI', () => {
    assert.throws(() => buildScholarDoiUrl('https://scholar.google.com', ' '), /without a DOI/)
  })
})

describe('resultLinksToDoi', () => {
  const hit = (href: string): string =>
    '<div class="gs_r gs_or gs_scl"><h3 class="gs_rt"><span>[BOOK]</span> ' +
    `<a id="x" href="${href}">Mathematik</a></h3></div>`

  it('reads the link of the first result', () => {
    assert.equal(extractResultLink(hit('https://a.example/x?y=1&amp;z=2')), 'https://a.example/x?y=1&z=2')
    assert.equal(extractResultLink('<h3 class="gs_rt"><span>[CITATION]</span> No link</h3>'), null)
  })

  it('accepts a publisher link that carries the DOI', () => {
    const html = hit('https://link.springer.com/book/10.1007/978-3-658-07790-7')
    assert.equal(resultLinksToDoi(html, '10.1007/978-3-658-07790-7'), true)
  })

  it('compares case-insensitively and percent-decoded', () => {
    const html = hit('https://iopscience.iop.org/article/10.1088%2F0967-3334%2F21%2F1%2F311/meta')
    assert.equal(resultLinksToDoi(html, '10.1088/0967-3334/21/1/311'), true)
    assert.equal(
      resultLinksToDoi(
        hit('https://x.example/10.1016/B978-0-12-823015-2.00005-4'),
        '10.1016/b978-0-12-823015-2.00005-4',
      ),
      true,
    )
  })

  it('does not hand a chapter hit to its book', () => {
    const html = hit('https://link.springer.com/chapter/10.1007/978-3-658-07790-7_3')
    assert.equal(resultLinksToDoi(html, '10.1007/978-3-658-07790-7'), false)
  })

  it('rejects a citing paper that links elsewhere', () => {
    assert.equal(resultLinksToDoi(hit('https://www.mdpi.com/1424-8220/20/1/1'), '10.1007/978-3-658-07790-7'), false)
  })
})

describe('splitScholarResults', () => {
  const block = (title: string, href: string, cited: number) =>
    `<div class="gs_r gs_or gs_scl" data-cid="x"><div class="gs_ri">` +
    `<h3 class="gs_rt"><span>[BOOK]</span> <a href="${href}">${title}</a></h3>` +
    `<div class="gs_fl gs_flb"><a href="/scholar?cites=1">Cited by ${cited}</a></div></div></div>`
  const page =
    `<div id="gs_res_ccl_mid">` +
    block(
      'Fields, networks, computational methods, and systems in <b>modern electrodynamics</b>: a tribute to Leopold B. Felsen',
      'https://books.google.com/books?id=1',
      3,
    ) +
    block('<b>Modern electrodynamics</b>', 'https://doi.org/10.1017/CBO9781139034777', 1343) +
    `</div><div id="gs_bdy_ft">Related searches</div>`

  it('reads each result on its own, in Scholar order', () => {
    const results = splitScholarResults(page)
    assert.equal(results.length, 2)
    assert.equal(parseScholarCount(results[0]), 3)
    assert.equal(extractResultTitle(results[1]), 'Modern electrodynamics')
    assert.equal(parseScholarCount(results[1]), 1343)
    assert.equal(resultLinksToDoi(results[0], '10.1017/CBO9781139034777'), false)
    assert.equal(resultLinksToDoi(results[1], '10.1017/CBO9781139034777'), true)
  })

  it('lets the title check skip a higher-ranked hit that only contains the title', () => {
    const scores = splitScholarResults(page).map((html) =>
      hitTitleSimilarity('Modern electrodynamics', extractResultTitle(html) ?? '', 'title'),
    )
    assert.ok(scores[0] < TITLE_MATCH_THRESHOLD)
    assert.equal(scores[1], 1)
  })

  it('returns a page without result blocks whole', () => {
    const bare = '<h3 class="gs_rt">Only</h3>'
    assert.deepEqual(splitScholarResults(bare), [bare])
  })
})

describe('hitTitleSimilarity', () => {
  const item = 'Electromagnetic induction tomography'
  const citing = 'Electromagnetic induction tomography for industrial process monitoring of molten metal'
  const book =
    'Mathematik für Ingenieure und Naturwissenschaftler Band 2: Ein Lehr- und Arbeitsbuch für das Grundstudium'
  const shortened = 'Mathematik für Ingenieure und Naturwissenschaftler'

  it('accepts a longer title from a title search, which is the work with its subtitle', () => {
    assert.equal(hitTitleSimilarity(item, citing, 'title'), 1)
  })

  it('rejects a longer title from a title search that only contains the item title', () => {
    // Scholar's top hit for the quoted "Modern electrodynamics" (Zangwill).
    const tribute =
      'Fields, networks, computational methods, and systems in modern electrodynamics: a tribute to Leopold B. Felsen'
    assert.ok(hitTitleSimilarity('Modern electrodynamics', tribute, 'title') < TITLE_MATCH_THRESHOLD)
    assert.equal(hitTitleSimilarity('Modern electrodynamics', 'Modern electrodynamics', 'title'), 1)
  })

  it('tolerates a leading article the item title lacks', () => {
    assert.equal(hitTitleSimilarity('Feynman lectures on physics', 'The Feynman lectures on physics', 'title'), 1)
  })

  it('rejects a shortened title from a title search', () => {
    assert.ok(hitTitleSimilarity(book, shortened, 'title') < TITLE_MATCH_THRESHOLD)
  })

  it('accepts a shortened title when the hit links to the DOI', () => {
    assert.equal(hitTitleSimilarity(book, shortened, 'doi-linked'), 1)
  })

  it('still rejects an unrelated title when the hit links to the DOI', () => {
    assert.ok(
      hitTitleSimilarity(book, 'Inverse acoustic and electromagnetic scattering theory', 'doi-linked') <
        TITLE_MATCH_THRESHOLD,
    )
  })

  it('rejects a longer title from an unlinked DOI hit, which may be a paper citing the DOI', () => {
    assert.ok(hitTitleSimilarity(item, citing, 'doi-unlinked') < TITLE_MATCH_THRESHOLD)
  })

  it('rejects a shortened title from an unlinked DOI hit', () => {
    assert.ok(hitTitleSimilarity(book, shortened, 'doi-unlinked') < TITLE_MATCH_THRESHOLD)
  })

  it('tolerates a word differing in an unlinked DOI hit', () => {
    const title = 'Hardware acceleration of electromagnetic tomography image reconstruction based on FPGA'
    const variant = 'Hardware acceleration of electromagnetic tomography image reconstruction using FPGA'
    assert.ok(hitTitleSimilarity(title, variant, 'doi-unlinked') >= TITLE_MATCH_THRESHOLD)
  })
})

describe('hasRecaptcha', () => {
  it('detects the injected challenge', () => {
    assert.equal(hasRecaptcha('<script src="//www.google.com/recaptcha/api.js?onload=cb"></script>'), true)
  })

  it('does not fire on a bare script include', () => {
    assert.equal(hasRecaptcha('<script src="//www.google.com/recaptcha/api.js"></script>'), false)
  })
})

describe('parseScholarCount', () => {
  it('reads the count out of the Cited by link', () => {
    assert.equal(parseScholarCount('<a href="/scholar?cites=123">Cited by 1981</a>'), 1981)
  })

  it('returns 0 for a result that is present but uncited', () => {
    assert.equal(parseScholarCount('<h3 class="gs_rt"><a>Some obscure paper</a></h3>'), 0)
  })

  it('returns null when nothing matched, rather than claiming zero citations', () => {
    // This is the distinction that makes a scraper trustworthy: "not found"
    // must not be recorded as "found, and uncited".
    assert.equal(parseScholarCount('<div id="gs_res_ccl_mid"></div>'), null)
  })

  it('returns null when the count is not a number', () => {
    assert.equal(parseScholarCount('<a>Cited by many</a>'), null)
  })

  it('honours a localised Cited by prefix', () => {
    assert.equal(parseScholarCount('<a>Zitiert durch: 42</a>', 'Zitiert durch:'), 42)
  })
})

describe('hasCitationResults', () => {
  it('recognises the result container', () => {
    assert.equal(hasCitationResults('<div class="gs_r gs_or gs_scl">'), true)
  })

  it('reports nothing for an empty page', () => {
    assert.equal(hasCitationResults('<html><body></body></html>'), false)
  })
})

describe('stripCitationLines', () => {
  it('removes a stamp whose source label is empty', () => {
    // Regression: a dispatch branch that failed to resolve its display name
    // wrote `Citations: 1 () [...]`. That matches no database title, so it
    // survived every later update.
    const lines = [
      'GSCC: 0000014 2026-08-21T19:29:39.972Z 0',
      'Citations: 1 () [2026-08-21]',
      'Citations: 1 (Crossref) [2026-08-21]',
    ]
    const { kept, removed } = stripCitationLines(lines, ['Crossref'])
    assert.ok(removed.includes('Citations: 1 () [2026-08-21]'))
    assert.ok(removed.includes('Citations: 1 (Crossref) [2026-08-21]'))
    // The GSCC line goes too, by the legacy pattern below.
    assert.deepEqual(kept, [])
  })

  it('leaves a stamp from a database that is not currently configured', () => {
    const lines = ['Citations: 7 (INSPIRE) [2026-08-21]']
    const { kept } = stripCitationLines(lines, ['Crossref'])
    assert.deepEqual(kept, lines)
  })
})

describe('legacy GSCC stamps', () => {
  it('removes the standalone plugin stamp this fork supersedes', () => {
    const lines = ['GSCC: 0000014 2026-08-21T19:29:39.972Z 0', 'Citations: 14 (Google Scholar) [2026-08-21]']
    const { kept } = stripCitationLines(lines, ['Google Scholar'])
    assert.deepEqual(kept, [])
  })

  it('leaves unrelated Extra content alone', () => {
    const lines = ['Citation Key: chenMITNetGANEnhanced2024', 'PMID: 12345678', 'GSCC is mentioned in prose here']
    const { kept } = stripCitationLines(lines, ['Google Scholar'])
    assert.deepEqual(kept, lines)
  })
})

describe('extractResultTitle', () => {
  it('reads the title out of the result heading', () => {
    const html = '<h3 class="gs_rt"><a href="/x">Attention is all you need</a></h3>'
    assert.equal(extractResultTitle(html), 'Attention is all you need')
  })

  it('drops the query-term highlighting Scholar injects', () => {
    const html = '<h3 class="gs_rt"><a><b>Magnetic</b> induction tomography</a></h3>'
    assert.equal(extractResultTitle(html), 'Magnetic induction tomography')
  })

  it('drops Scholar’s own [BOOK] and [PDF] annotations', () => {
    const html = '<h3 class="gs_rt"><span class="gs_ct1">[BOOK]</span><a>Mathematik für Ingenieure</a></h3>'
    assert.equal(extractResultTitle(html), 'Mathematik für Ingenieure')
  })

  it('decodes entities', () => {
    assert.equal(extractResultTitle('<h3 class="gs_rt"><a>Law &amp; Order</a></h3>'), 'Law & Order')
  })

  it('returns null when there is no result heading', () => {
    assert.equal(extractResultTitle('<div id="gs_res_ccl_mid"></div>'), null)
  })
})

describe('titleSimilarity', () => {
  it('scores an exact match as 1', () => {
    assert.equal(titleSimilarity('Attention is all you need', 'Attention is all you need'), 1)
  })

  it('ignores case, punctuation and diacritics', () => {
    assert.equal(titleSimilarity('Mathematik für Ingenieure!', 'MATHEMATIK FUR INGENIEURE'), 1)
  })

  it('does not penalise a result that adds a subtitle', () => {
    // Scholar routinely returns the fuller published title.
    assert.equal(titleSimilarity('MITNet', 'MITNet: GAN Enhanced Magnetic Induction Tomography'), 1)
  })

  it('scores a genuinely different work below the threshold', () => {
    const score = titleSimilarity(
      'Deep Learning for Image Reconstruction in Electrical Tomography',
      'Sparse regularisation methods for geophysical inversion',
    )
    assert.ok(score < TITLE_MATCH_THRESHOLD, `expected < ${TITLE_MATCH_THRESHOLD}, got ${score}`)
  })

  it('rejects a neighbouring volume of the same textbook', () => {
    // The case that motivated this: same series, different work.
    const score = titleSimilarity(
      'Mathematik für Ingenieure und Naturwissenschaftler Band 2 Differentialgleichungen',
      'Mathematik für Ingenieure und Naturwissenschaftler',
    )
    assert.ok(score < TITLE_MATCH_THRESHOLD, `expected < ${TITLE_MATCH_THRESHOLD}, got ${score}`)
  })

  it('scores an empty item title as 0 rather than dividing by zero', () => {
    assert.equal(titleSimilarity('', 'anything'), 0)
  })
})

describe('hitAuthorAgreement', () => {
  // A result block as Scholar marks it up; the byline is `gs_a`.
  const hit = (title: string, byline: string): string =>
    `<div class="gs_r gs_or gs_scl"><div class="gs_ri"><h3 class="gs_rt"><a href="#">${title}</a></h3>` +
    `<div class="gs_a">${byline}</div><div class="gs_fl gs_flb"><a href="#">Cited by 12</a></div></div></div>`

  it("rejects the Physics Today review titled like Zangwill's Modern Electrodynamics", () => {
    const review = hit('Modern Electrodynamics', 'JS Russ&nbsp;- 2015 - pubs.aip.org')
    assert.equal(hitAuthorAgreement(['Zangwill'], review), 'mismatch')
  })

  it('accepts the work when its author is in the byline, linked or not', () => {
    assert.equal(
      hitAuthorAgreement(['Zangwill'], hit('Modern electrodynamics', 'A Zangwill - 2013 - books.google.com')),
      'match',
    )
    const linked = hit('Modern electrodynamics', '<a href="/citations?user=x">A Zangwill</a> - 2013 - Cambridge')
    assert.equal(hitAuthorAgreement(['Zangwill'], linked), 'match')
  })

  it("takes any of the item's authors, not only the first", () => {
    const byline = 'P Russer, M Mongiardo - 2013 - books.google.com'
    assert.equal(hitAuthorAgreement(['Felsen', 'Mongiardo'], hit('Fields, networks', byline)), 'match')
  })

  it('matches whole surnames only: Russ is not Russer', () => {
    const byline = 'P Russer, M Mongiardo - 2013 - books.google.com'
    assert.equal(hitAuthorAgreement(['Russ'], hit('Fields, networks', byline)), 'mismatch')
  })

  it('treats umlauts spelled out or dropped as the same surname', () => {
    assert.equal(hitAuthorAgreement(['Bärwolff'], hit('Numerik', 'G Baerwolff - 2020 - Springer')), 'match')
    assert.equal(hitAuthorAgreement(['Bärwolff'], hit('Numerik', 'G Barwolff - 2020 - Springer')), 'match')
    assert.equal(hitAuthorAgreement(['Gräßler'], hit('Systems Engineering', 'I Grässler - 2022 - Springer')), 'match')
  })

  it('finds a multi-word surname by its last word', () => {
    assert.equal(hitAuthorAgreement(['Von Wahl'], hit('Numerische Mathematik', 'T Richter, H Wahl - 2024')), 'match')
  })

  it('does not reject when the byline is cut short, missing, or the item has no authors', () => {
    const cut = hit(
      'Attention is all you need',
      'A Vaswani, N Shazeer, N Parmar&hellip; - 2017 - proceedings.neurips.cc',
    )
    assert.equal(hitAuthorAgreement(['Kaiser'], cut), 'unknown')
    const bare = '<div class="gs_r gs_or gs_scl"><h3 class="gs_rt">Modern Electrodynamics</h3></div>'
    assert.equal(hitAuthorAgreement(['Zangwill'], bare), 'unknown')
    assert.equal(hitAuthorAgreement([], hit('Modern Electrodynamics', 'JS Russ - 2015 - pubs.aip.org')), 'unknown')
  })

  it('does not reject a byline that has no author part', () => {
    assert.equal(
      hitAuthorAgreement(['Zangwill'], hit('Modern electrodynamics', '2013 - Cambridge University Press')),
      'unknown',
    )
    assert.equal(
      hitAuthorAgreement(['Zangwill'], hit('Modern electrodynamics', 'Physics Today, 2015 - pubs.aip.org')),
      'unknown',
    )
  })

  it("rejects both reviews of Zangwill's book on the recorded results page", async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const html = readFileSync(
      join(import.meta.dirname, 'fixtures', 'scholar', 'results-modern-electrodynamics.html'),
      'utf8',
    )
    const titled = splitScholarResults(html).filter(
      (block) =>
        hitTitleSimilarity('Modern electrodynamics', extractResultTitle(block) ?? '', 'title') >= TITLE_MATCH_THRESHOLD,
    )
    // Russ's review and Peters's review both start with the book's title.
    assert.deepEqual(
      titled.map((block) => extractResultAuthors(block)?.authors),
      ['JS Russ', 'T Peters'],
    )
    for (const block of titled) assert.equal(hitAuthorAgreement(['Zangwill'], block), 'mismatch')
  })

  it("rejects the Stahlbau review of Papula's textbook in the recorded fixture", async () => {
    const { readFileSync } = await import('node:fs')
    const { join } = await import('node:path')
    const html = readFileSync(join(import.meta.dirname, 'fixtures', 'scholar', 'results-citation-only.html'), 'utf8')
    const [first] = splitScholarResults(html)
    assert.equal(extractResultAuthors(first)?.authors, 'KE Kurrer')
    assert.equal(hitAuthorAgreement(['Papula'], first), 'mismatch')
  })
})

describe('isCutOffTitle', () => {
  const item = 'Inverse Acoustic and Electromagnetic Scattering Theory'

  it("takes a title cut short, word for word, for the start of the item's", () => {
    assert.equal(isCutOffTitle(item, 'Inverse Acoustic and Electromagnetic'), true)
    assert.ok(hitTitleSimilarity(item, 'Inverse Acoustic and Electromagnetic', 'title') < TITLE_MATCH_THRESHOLD)
  })

  it('needs at least four words, in the same order, and fewer than the item has', () => {
    assert.equal(isCutOffTitle(item, 'Inverse Acoustic and'), false)
    assert.equal(isCutOffTitle(item, 'Acoustic and Electromagnetic Scattering'), false)
    assert.equal(isCutOffTitle(item, 'Inverse Electromagnetic and Acoustic'), false)
    assert.equal(isCutOffTitle(item, item), false)
  })

  const hit = (title: string, byline: string): string =>
    `<div class="gs_r gs_or gs_scl"><div class="gs_ri"><h3 class="gs_rt"><a href="#">${title}</a></h3>` +
    `<div class="gs_a">${byline}</div><div class="gs_fl gs_flb"><a href="#">Cited by 8848</a></div></div></div>`

  it("does not take Colton's 2003 survey for his book with Kress: the byline must name every author", () => {
    const survey = hit('Inverse Acoustic and Electromagnetic', 'D Colton - Inside out, 2003 - books.google.com')
    assert.equal(hitAuthorAgreement(['Colton', 'Kress'], survey), 'match')
    assert.equal(hitNamesAllAuthors(['Colton', 'Kress'], survey), false)
    const book = hit('Inverse Acoustic and Electromagnetic', 'D Colton, R Kress - 2019 - Springer')
    assert.equal(hitNamesAllAuthors(['Colton', 'Kress'], book), true)
    const cutShort = hit('Inverse Acoustic and Electromagnetic', 'D Colton, R Kress, … - 2019 - Springer')
    assert.equal(hitNamesAllAuthors(['Colton', 'Kress'], cutShort), false)
    assert.equal(hitNamesAllAuthors([], book), false)
  })

  it('leaves the review by Sleeman apart, which only the byline tells', () => {
    const review = hit(
      'Inverse acoustic and electromagnetic scattering theory (d. colton and r. kress)',
      'BD Sleeman - SIAM Review, 1994 - SIAM',
    )
    assert.equal(hitTitleSimilarity(item, extractResultTitle(review) ?? '', 'title'), 1)
    assert.equal(hitAuthorAgreement(['Colton', 'Kress'], review), 'mismatch')
  })
})
