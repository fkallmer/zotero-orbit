/*! @license
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Derived from zotero-google-scholar-citation-count by Justin Ribeiro,
 * MPL-2.0: https://github.com/justinribeiro/zotero-google-scholar-citation-count
 *
 * Rewritten in TypeScript against a different plugin, but the substance is
 * that project's: which markers in Scholar's HTML identify a result and its
 * count (`gs_r gs_or gs_scl`, `gs_fl gs_flb`, `gs_rt`), the "Cited by" prefix,
 * the default endpoint, and -- the part that is genuinely hard-won -- the
 * distinction between a page with a result but no count, which means zero, and
 * a page with no result at all, which means unknown.
 *
 * MPL-2.0 is file-level: this file stays under it while the rest of Orbit is
 * AGPL-3.0, which section 3.3 of the MPL expressly allows.
 */

/**
 * Pure Google Scholar logic: URL construction and HTML parsing.
 *
 * Kept free of Zotero dependencies so `node --test` can exercise it against
 * recorded fixtures, mirroring `semanticScholarClient.core`.
 *
 * Scholar is the odd provider here. It has no API, so this scrapes the search
 * results page, and it identifies works by title and author rather than by DOI
 * or arXiv id. That is exactly why it earns a place next to the others: it is
 * the only source that reaches books, chapters, theses, reports and
 * non-English literature, none of which carry a DOI. The cost is that the
 * result is a best-effort string match, not an identifier lookup, and that
 * Scholar answers sustained traffic with a CAPTCHA.
 */

export const GOOGLE_SCHOLAR_DATABASE = 'googlescholar'

/** Scholar's own label in front of the number we are after. */
export const CITED_BY_PREFIX = 'Cited by'

export interface ScholarQuery {
  /** Base endpoint, e.g. `https://scholar.google.com`. */
  endpoint: string
  title: string
  /** Creator surnames, already ordered as Zotero returns them. */
  authors: readonly string[]
  /** Publication year, if the item has a usable one. */
  year?: number
  /** Add the first author's surname to the search terms. */
  matchAuthors?: boolean
  /** Restrict to year +/- 2, for titles that recur across the literature. */
  dateRange?: boolean
}

/**
 * How many results a search asks for. The top hit is not always the work: a
 * short title such as "Modern electrodynamics" also matches longer titles
 * that contain it, and Scholar may rank one of those first. A few more hits
 * let the matching pick the work further down. Still one request.
 */
export const SCHOLAR_RESULTS_PER_PAGE = 5

/** How far either side of the publication year `dateRange` reaches. */
const YEAR_RANGE_SLACK = 2

/**
 * Strip HTML from a title.
 *
 * Zotero stores markup in titles (`<i>`, `<sub>`, entities). Passing that to
 * Scholar breaks the phrase match outright, so it has to come out. Callers in
 * a DOM context can hand in a real parser; the regex fallback keeps this
 * module usable from plain Node.
 */
export function stripTitleMarkup(title: string, parse?: (html: string) => string): string {
  const text = parse ? parse(title) : title.replace(/<[^>]*>/g, '')
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Build the Scholar search URL.
 *
 * The title goes in unquoted, followed by the first author's surname, the way
 * a person would type it ("modern electrodynamics zangwill"). A quoted phrase
 * restricted to titles (`as_occt=title`) with `as_sauthors` missed works that
 * Scholar holds under a slightly different title, and ranked longer titles
 * containing the phrase first. The loose search is safe because the hit still
 * has to start with the item's title (see `hitTitleSimilarity`), and `num`
 * asks for a few results (see `SCHOLAR_RESULTS_PER_PAGE`) to pick from.
 * One surname only: Scholar requires every term, and a co-author spelled or
 * transliterated differently would lose the work.
 */
export function buildScholarUrl(query: ScholarQuery): string {
  const title = stripTitleMarkup(query.title)
  if (!title) throw new Error('Cannot search Google Scholar without a title')

  const surname = query.matchAuthors ? query.authors.find((name) => name.trim())?.trim() : undefined
  const params = new URLSearchParams({
    hl: 'en',
    q: surname ? `${title} ${surname}` : title,
    num: String(SCHOLAR_RESULTS_PER_PAGE),
  })

  if (query.dateRange && Number.isInteger(query.year)) {
    const year = query.year as number
    params.set('as_ylo', String(year - YEAR_RANGE_SLACK))
    params.set('as_yhi', String(year + YEAR_RANGE_SLACK))
  }

  const base = query.endpoint.endsWith('/') ? query.endpoint : `${query.endpoint}/`
  return `${base}scholar?${params.toString()}`
}

/**
 * Build a Scholar search for a DOI.
 *
 * Scholar has no DOI field, so this is a full-text search for the quoted DOI.
 * It finds works whose title Scholar holds in a form the title search misses,
 * typically a book whose subtitle or volume label Scholar dropped. Because it
 * is full text, it can also hit a paper that merely cites the DOI, so the
 * caller still has to check the hit (see `resultLinksToDoi`). No `as_occt`
 * (a DOI is never in a title) and no authors (they only cost recall here).
 */
export function buildScholarDoiUrl(endpoint: string, doi: string): string {
  const term = doi.trim()
  if (!term) throw new Error('Cannot search Google Scholar without a DOI')
  const params = new URLSearchParams({ hl: 'en', q: `"${term}"`, num: String(SCHOLAR_RESULTS_PER_PAGE) })
  const base = endpoint.endsWith('/') ? endpoint : `${endpoint}/`
  return `${base}scholar?${params.toString()}`
}

/**
 * Did Scholar answer with a CAPTCHA rather than results?
 *
 * The bare script include appears on ordinary pages too; only the `onload`
 * form actually injects the challenge iframe.
 */
export function hasRecaptcha(html: string): boolean {
  return html.includes('google.com/recaptcha/api.js?onload')
}

/**
 * Did Google put a check between us and the results?
 *
 * Three forms are known. The classic reCAPTCHA page (often sent as HTTP 429
 * with "unusual traffic"), the same challenge on `/sorry/`, and since November
 * 2026 a JavaScript interstitial on `google.com/sgsync` titled "Verifying...".
 * None of them says anything about the item, so none may be read as "no
 * result". The detection follows the fix proposed for
 * zotero-google-scholar-citation-count (justinribeiro#73, MPL-2.0).
 *
 * @param responseURL The URL the response finally came from, after redirects.
 */
export function isScholarChallenge(html: string, responseURL = ''): boolean {
  if (hasRecaptcha(html)) return true
  try {
    const url = new URL(responseURL)
    const host = url.hostname.toLowerCase()
    if ((host === 'google.com' || host.endsWith('.google.com')) && /^\/(sgsync|sorry)(\/|$)/.test(url.pathname)) {
      return true
    }
  } catch {
    // Not a URL; fall through to the page itself.
  }
  return /<title[^>]*>\s*Verifying(?:\.{3}|\u2026)?\s*<\/title>/i.test(html) || /id=["']captcha-form["']/i.test(html)
}

/**
 * Does the challenge need a person, rather than only a browser that runs
 * JavaScript? A script include alone is not a request for input.
 */
export function challengeNeedsPerson(html: string): boolean {
  return (
    /id=["']captcha-form["']/i.test(html) ||
    /<form[^>]+action=["'][^"']*\/sorry\//i.test(html) ||
    /class=["'][^"']*\bg-recaptcha\b/i.test(html)
  )
}

/**
 * Is this Scholar's own answer that the search matched nothing?
 *
 * Only that answer may be stored as "not found". Before, any page without a
 * result block counted, so the sgsync interstitial wrote "not found" for every
 * item it met. Both a results container and the notice are required: if
 * Scholar changes either, the page reads as unknown, which costs a retry
 * rather than a wrong verdict.
 */
export function isScholarNoResultsPage(html: string): boolean {
  const isResultsPage = /id=["']gs_res_ccl(?:_mid)?["']/.test(html) || /id=["']gs_ab_md["']/.test(html)
  return isResultsPage && /did not match any articles/i.test(html)
}

/** What kind of page Scholar answered with. */
export type ScholarPageKind = 'challenge' | 'results' | 'no_results' | 'unknown'

export function classifyScholarPage(html: string, responseURL = ''): ScholarPageKind {
  if (isScholarChallenge(html, responseURL)) return 'challenge'
  if (hasCitationResults(html) || html.includes('class="gs_rt"')) return 'results'
  if (isScholarNoResultsPage(html)) return 'no_results'
  return 'unknown'
}

/**
 * Is `pageURL` the results page for the search `requestedURL` asked for?
 * Scholar adds parameters on the way back (`ntpr=`), so only the origin, the
 * path and the query term are compared.
 */
export function isSameScholarSearch(pageURL: string, requestedURL: string): boolean {
  try {
    const page = new URL(pageURL)
    const requested = new URL(requestedURL)
    return (
      page.origin === requested.origin &&
      page.pathname === '/scholar' &&
      page.searchParams.get('q') === requested.searchParams.get('q')
    )
  } catch {
    return false
  }
}

/** Does the page carry a result block at all? */
export function hasCitationResults(html: string): boolean {
  return (
    html.includes('class="gs_r gs_or gs_scl"') ||
    html.includes('class="gs_fl gs_flb gs_invis"') ||
    html.includes('class="gs_fl gs_flb"')
  )
}

/** Opens each result block on a Scholar results page. */
const RESULT_BLOCK_START = /<div\b[^>]*class="gs_r gs_or gs_scl"/g

/**
 * Split a results page into one chunk of HTML per result, in Scholar's order.
 *
 * Each chunk runs from its result's opening tag to the next one's (the last
 * to the end of the page), so the per-result readers below, which look for
 * the first title, link or "Cited by", read that result and no other. A page
 * without the block markup comes back whole, as a single result.
 */
export function splitScholarResults(html: string): string[] {
  const starts = [...html.matchAll(RESULT_BLOCK_START)].map((match) => match.index ?? 0)
  if (starts.length === 0) return [html]
  return starts.map((start, i) => html.slice(start, starts[i + 1] ?? html.length))
}

/**
 * Pull the title of the first result out of a Scholar page.
 *
 * Scholar wraps it in `<h3 class="gs_rt">`, usually around an `<a>`, and marks
 * up query terms with `<b>`. Prefixes like `[BOOK]`, `[PDF]` or `[CITATION]`
 * are Scholar's own annotations, not part of the title.
 */
export function extractResultTitle(html: string): string | null {
  const match = /<h3[^>]*class="[^"]*\bgs_rt\b[^"]*"[^>]*>([\s\S]*?)<\/h3>/i.exec(html)
  if (!match) return null
  const text = match[1]
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    // Scholar can stack several markers, as in `[CITATION][C]`.
    .replace(/^\s*(?:\[[A-Z]+\]\s*)+/, '')
  const cleaned = text.replace(/\s+/g, ' ').trim()
  return cleaned || null
}

/** The link of the first result's title, if it has one (`[CITATION]` hits do not). */
export function extractResultLink(html: string): string | null {
  const match = /<h3[^>]*class="[^"]*\bgs_rt\b[^"]*"[^>]*>([\s\S]*?)<\/h3>/i.exec(html)
  if (!match) return null
  const href = /<a\b[^>]*\bhref="([^"]+)"/i.exec(match[1])
  return href ? href[1].replace(/&amp;/g, '&') : null
}

/**
 * Does the first result link to the publisher's page for this DOI?
 *
 * Publisher URLs often carry the DOI (`link.springer.com/book/10.1007/…`,
 * `iopscience.iop.org/article/10.1088/…`). A paper that only cites the DOI
 * links to its own page, so this tells the work apart from its citers where
 * the titles cannot. Compared case-insensitively and percent-decoded, since
 * DOIs are case-insensitive and URLs often encode the `/`.
 *
 * The DOI has to end where the link's path segment ends. A chapter's DOI
 * extends its book's (`10.1007/978-3-658-07790-7_3`), and a chapter hit must
 * not hand its count to the book.
 */
export function resultLinksToDoi(html: string, doi: string): boolean {
  const link = extractResultLink(html)
  const wanted = doi.trim().toLowerCase()
  if (!link || !wanted) return false
  let decoded = link
  try {
    decoded = decodeURIComponent(link)
  } catch {
    // A stray `%` in the URL; compare it as it stands.
  }
  decoded = decoded.toLowerCase()
  for (let at = decoded.indexOf(wanted); at !== -1; at = decoded.indexOf(wanted, at + 1)) {
    const rest = decoded.slice(at + wanted.length)
    if (rest === '' || /^(?:[/?#&]|\.pdf\b)/.test(rest)) return true
  }
  return false
}

/** Lowercase, strip punctuation and diacritics, collapse spaces. */
function normalizeForCompare(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * How well two titles agree, as the share of the item's words the result
 * covers (0 to 1).
 *
 * Deliberately asymmetric. Scholar routinely returns a longer title than the
 * one Zotero holds -- subtitles, series names, edition markers -- and that
 * should not be penalised. The reverse, a result missing words the item has,
 * is what signals a different work.
 */
export function titleSimilarity(itemTitle: string, resultTitle: string): number {
  const itemWords = normalizeForCompare(itemTitle).split(' ').filter(Boolean)
  const resultWords = new Set(normalizeForCompare(resultTitle).split(' ').filter(Boolean))
  if (itemWords.length === 0) return 0
  const covered = itemWords.filter((word) => resultWords.has(word)).length
  return covered / itemWords.length
}

/**
 * The opening words of a result title, as many as the item title has plus a
 * little slack (a leading article, a stray word).
 *
 * A longer result is the work with its subtitle only when it starts with the
 * item's title. A short title such as "Modern electrodynamics" otherwise
 * matches any work that merely contains it: "Fields, networks, computational
 * methods, and systems in modern electrodynamics: a tribute to Leopold B.
 * Felsen" covers both words, yet is a different book.
 */
function leadingWords(resultTitle: string, itemTitle: string): string {
  const itemCount = normalizeForCompare(itemTitle).split(' ').filter(Boolean).length
  const window = itemCount + Math.floor(itemCount / 4) + 1
  return normalizeForCompare(resultTitle).split(' ').filter(Boolean).slice(0, window).join(' ')
}

/**
 * Which search found a hit, and what else vouches for it.
 *
 * - `title`: the title search, by the title and the first author's surname.
 * - `doi-linked`: the DOI search, and the hit links to that DOI.
 * - `doi-unlinked`: the DOI search, and nothing but the title vouches for it.
 */
export type ScholarHitKind = 'title' | 'doi-linked' | 'doi-unlinked'

/**
 * How well a hit's title agrees with the item's (0 to 1), compared against
 * `TITLE_MATCH_THRESHOLD`, which already tolerates a fifth of the words
 * differing.
 *
 * - `title`: the result's opening words must cover the item's words; a longer
 *   result title is the work with its subtitle, but only if it starts with
 *   the item's title (see `leadingWords`).
 * - `doi-linked`: either title may hold the other. The link already names the
 *   work, so the title only has to be plausible, and Scholar often drops a
 *   book's subtitle or volume label ("Mathematik für Ingenieure und
 *   Naturwissenschaftler" for "… Band 2: Ein Lehr- und Arbeitsbuch …").
 * - `doi-unlinked`: both ways. The full-text DOI search also finds papers
 *   citing the DOI under a longer title ("… for industrial process
 *   tomography"), which a one-way check would pass.
 */
export function hitTitleSimilarity(itemTitle: string, resultTitle: string, kind: ScholarHitKind): number {
  if (kind === 'title') return titleSimilarity(itemTitle, leadingWords(resultTitle, itemTitle))
  const covered = titleSimilarity(itemTitle, resultTitle)
  const contained = titleSimilarity(resultTitle, itemTitle)
  return kind === 'doi-linked' ? Math.max(covered, contained) : Math.min(covered, contained)
}

/**
 * The authors part of a result's byline (`<div class="gs_a">`), the text
 * before the first " - " that leads on to year and venue, and whether Scholar
 * cut the list short with "…". `null` when the result has no byline.
 *
 * Some bylines have no author part and open with the venue or year
 * ("2013 - Cambridge University Press", "Nature, 2010 - nature.com"); a first
 * part holding a year is no author list, and comes back empty.
 */
export function extractResultAuthors(html: string): { authors: string; truncated: boolean } | null {
  const match = /<div[^>]*class="[^"]*\bgs_a\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i.exec(html)
  if (!match) return null
  const text = match[1]
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;|\u00a0/g, ' ')
    .replace(/&hellip;|&#8230;/g, '…')
    .replace(/&#8206;|‎/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;/g, "'")
  const first = text.split(/\s[-–]\s/)[0].trim()
  const authors = /\b(?:1[5-9]|20)\d\d\b/.test(first) ? '' : first
  return { authors, truncated: authors.endsWith('…') }
}

/** Ways a surname may be spelled in Scholar's byline: diacritics dropped, or German umlauts spelled out. */
function surnameVariants(surname: string): string[] {
  const spelledOut = surname
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
  return [...new Set([surname, spelledOut].map((name) => normalizeForCompare(name.replace(/ß/g, 'ss'))))].filter(
    Boolean,
  )
}

/**
 * Does a hit's byline name one of the item's authors?
 *
 * The title alone cannot tell a work from a review of it: Physics Today's
 * review of Zangwill's "Modern Electrodynamics" is titled "Modern
 * Electrodynamics" too, by JS Russ, and is uncited, so it stored 0 for the
 * book. Scholar shows initials and surnames ("JS Russ", "P Russer, M
 * Mongiardo"), so a surname is looked for as whole words: "Russ" is not
 * "Russer". A multi-word surname ("Von Wahl") also counts by its last word.
 *
 * - `match`: a surname appears.
 * - `mismatch`: the byline lists authors in full and none is the item's.
 * - `unknown`: no byline, no surnames to check, or a list cut short with "…"
 *   that may hide the author. Not grounds to reject.
 */
export function hitAuthorAgreement(itemSurnames: readonly string[], html: string): 'match' | 'mismatch' | 'unknown' {
  const byline = extractResultAuthors(html)
  const surnames = itemSurnames.map((name) => name.trim()).filter(Boolean)
  if (!byline || !byline.authors || surnames.length === 0) return 'unknown'
  const line = bylineForCompare(byline.authors)
  if (surnames.some((surname) => bylineNames(line, surname))) return 'match'
  return byline.truncated ? 'unknown' : 'mismatch'
}

function bylineForCompare(authors: string): string {
  return ` ${normalizeForCompare(authors.replace(/ß/g, 'ss'))} `
}

function bylineNames(line: string, surname: string): boolean {
  return surnameVariants(surname).some((variant) => {
    const words = variant.split(' ')
    const last = words[words.length - 1]
    return line.includes(` ${variant} `) || (last.length > 1 && line.includes(` ${last} `))
  })
}

/**
 * Does a hit's byline, given in full, name every one of the item's authors?
 *
 * The stricter test for a cut-off title (see `isCutOffTitle`), where one
 * author in common is not enough: Colton alone wrote a 2003 survey also
 * titled "Inverse Acoustic and Electromagnetic …", cited 8848 times, which
 * is not his and Kress's book. A byline cut short with "…" cannot show every
 * author, so it does not pass.
 */
export function hitNamesAllAuthors(itemSurnames: readonly string[], html: string): boolean {
  const byline = extractResultAuthors(html)
  const surnames = itemSurnames.map((name) => name.trim()).filter(Boolean)
  if (!byline || !byline.authors || byline.truncated || surnames.length === 0) return false
  const line = bylineForCompare(byline.authors)
  return surnames.every((surname) => bylineNames(line, surname))
}

/** The fewest words a cut-off title must keep to stand for the work (see `isCutOffTitle`). */
export const MIN_CUT_OFF_TITLE_WORDS = 4

/**
 * Is the result's title the item's title cut short, word for word?
 *
 * Scholar sometimes shortens a long title, which then falls below
 * `TITLE_MATCH_THRESHOLD`. A shortened title says little on its own: the
 * start of a book's title is often the title of an earlier paper by one of
 * its authors. So at least `MIN_CUT_OFF_TITLE_WORDS` words must remain, and
 * the caller also requires the byline to name every author of the item
 * (`hitNamesAllAuthors`).
 */
export function isCutOffTitle(itemTitle: string, resultTitle: string): boolean {
  const itemWords = normalizeForCompare(itemTitle).split(' ').filter(Boolean)
  const resultWords = normalizeForCompare(resultTitle).split(' ').filter(Boolean)
  if (resultWords.length < MIN_CUT_OFF_TITLE_WORDS || resultWords.length >= itemWords.length) return false
  return resultWords.every((word, i) => word === itemWords[i])
}

/**
 * Minimum agreement before a Scholar hit is accepted as the same work.
 *
 * Scholar answers a loose search with whatever ranks highest, and a wrong hit
 * silently hands its count to the item. 0.8 tolerates a missing subtitle word
 * or a stray edition marker while rejecting a merely related work.
 */
export const TITLE_MATCH_THRESHOLD = 0.8

/**
 * Read the citation count out of a Scholar results page.
 *
 * Three outcomes, and the distinction matters to the caller:
 *   - a number: the work was found and Scholar reports that many citations
 *   - `0`: the work was found but carries no "Cited by" link, i.e. uncited
 *   - `null`: no result block at all, so the search matched nothing
 *
 * Conflating the last two is what makes a scraper report "0 citations" for
 * every item it simply failed to find.
 */
export function parseScholarCount(html: string, citedByPrefix: string = CITED_BY_PREFIX): number | null {
  const prefix = `>${citedByPrefix}`
  const start = html.indexOf(prefix)

  if (start === -1) {
    // `gs_rt` marks a result title. Present but no "Cited by" means the work is
    // in Scholar and genuinely uncited.
    return html.includes('class="gs_rt"') ? 0 : null
  }

  const end = html.indexOf('<', start)
  if (end === -1) return null

  const count = Number.parseInt(html.slice(start + prefix.length, end).trim(), 10)
  return Number.isNaN(count) ? null : count
}
