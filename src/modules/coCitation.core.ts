/**
 * Co-citation: the works most often cited together with the seed.
 *
 * Two works are co-cited when a third cites both (Small 1973). Reading the
 * bibliographies of the works that cite the seed and counting what else they
 * cite gives what the later literature treats as belonging beside it. Unlike
 * OpenAlex's `related_works`, every one comes with a reason a reader can check:
 * "cited together by 7 of the 33 works citing this one".
 *
 * It also works where the reference list is missing. A paper whose publisher
 * never deposited references has nothing to couple on, but its citing works
 * have bibliographies of their own.
 *
 * Free of Zotero so `node --test` can check the counting.
 */

import { titleKey } from './libraryMatch.core.ts'

import type { WorkLinks } from './openAlexClient.core.ts'

/**
 * How many citing works are read, most-cited first.
 *
 * One page, because past page one a cursor needs a key. A list request costs
 * the same however many it returns, so the page is taken whole.
 */
export const COCITATION_SAMPLE = 200

/**
 * Shared citing works a candidate needs before it is drawn.
 *
 * Measured on a paper with 33 citing works: at two, 45 works qualify, most of
 * them a single pair of additive-manufacturing papers citing the same things;
 * at three, four remain, and all four are about the seed's subject.
 */
export const COCITATION_MIN_SHARED = 3

/** How many are drawn at most. More than this is a second cloud, not a hint. */
export const COCITATION_LIMIT = 10

/**
 * How many are resolved for drawing.
 *
 * More than the limit, because some turn out to be references the graph
 * already holds under a DOI that the OpenAlex ids did not reveal, and the
 * caller skips those rather than give up a slot.
 */
export const COCITATION_CANDIDATES = 30

export interface CoCitedCandidate {
  /** Bare OpenAlex id, `W…`. */
  openAlexId: string
  /** How many of the sampled citing works cite both it and the seed. */
  shared: number
}

/** Bare and upper-cased, so `https://openalex.org/w1` and `W1` agree. */
function bare(id: string): string {
  return id.replace(/^https?:\/\/openalex\.org\//i, '').toUpperCase()
}

/**
 * The works cited alongside the seed, most shared first.
 *
 * `exclude` is what the graph already shows for another reason -- the seed's
 * own references, the citing works themselves -- since a mark has one role and
 * those already have theirs. Each citing work counts once per candidate, even
 * if its list names the candidate twice. Ties go to the lower id, so the same
 * data always gives the same graph.
 */
export function rankCoCited(
  seedId: string,
  citing: readonly Pick<WorkLinks, 'openAlexId' | 'referencedWorks'>[],
  exclude: Iterable<string> = [],
  options: { minShared?: number; limit?: number } = {},
): CoCitedCandidate[] {
  const minShared = options.minShared ?? COCITATION_MIN_SHARED
  const limit = options.limit ?? COCITATION_CANDIDATES
  const skip = new Set<string>([bare(seedId)])
  for (const id of exclude) skip.add(bare(id))
  for (const work of citing) skip.add(bare(work.openAlexId))

  const counts = new Map<string, number>()
  for (const work of citing) {
    for (const id of new Set(work.referencedWorks.map(bare))) {
      if (skip.has(id)) continue
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
  }

  return [...counts]
    .filter(([, shared]) => shared >= minShared)
    .sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0))
    .slice(0, limit)
    .map(([openAlexId, shared]) => ({ openAlexId, shared }))
}

/**
 * The resolved works, back in rank order, each with its count.
 *
 * A lookup by id answers in whatever order OpenAlex likes, and a candidate it
 * no longer knows is simply absent from the answer: dropped here, not drawn
 * as an empty mark.
 */
export function joinRanked<T extends { openAlexId?: string | null }>(
  ranked: readonly CoCitedCandidate[],
  works: readonly T[],
): (T & { shared: number })[] {
  const byId = new Map(works.map((work) => [bare(work.openAlexId ?? ''), work]))
  return ranked.flatMap((candidate) => {
    const work = byId.get(bare(candidate.openAlexId))
    return work ? [{ ...work, shared: candidate.shared }] : []
  })
}

/**
 * Which co-cited works to draw, in order, at most `limit`.
 *
 * Skips a work already on the plot, by the graph's own key (DOI, else title)
 * and by title: OpenAlex holds some papers twice, under two ids, and the
 * second record of a reference would otherwise be drawn as "cited alongside"
 * although the seed cites it. Twins among the candidates go the same way, so
 * one paper cannot take two of the slots. Titles too short to identify a work
 * ("Introduction") are compared by key only.
 */
export function pickCoCited<T extends { doi: string | null; title: string | null }>(
  works: readonly T[],
  onPlot: readonly { key: string; title: string | null }[],
  limit: number = COCITATION_LIMIT,
): T[] {
  const keys = new Set(onPlot.map((node) => node.key))
  const titles = new Set(onPlot.map((node) => titleKey(node.title)).filter((key) => key !== null))
  const picked: T[] = []
  for (const work of works) {
    if (picked.length >= limit) break
    const key = (work.doi ?? work.title ?? '').toLowerCase()
    const title = titleKey(work.title)
    if (key === '' || keys.has(key) || (title !== null && titles.has(title))) continue
    keys.add(key)
    if (title !== null) titles.add(title)
    picked.push(work)
  }
  return picked
}
