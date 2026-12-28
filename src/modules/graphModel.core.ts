/**
 * The citation graph: model, scales and SVG.
 *
 * Free of Zotero and DOM dependencies so `node --test` can exercise the
 * arithmetic and the emitted markup.
 *
 * Form: a scatter, not a force-directed network. The question being asked is
 * "what came before this, what came after, and which of it mattered" -- that is
 * quantities per paper, and a spring layout would answer it by accident at
 * best.
 *
 * Which quantities is the reader's choice. Year against citations is the
 * default because time on the horizontal puts references on one side of the
 * seed and citing work on the other without drawing a single edge; but
 * citations against references asks a different and equally real question --
 * which of these works built on a wide literature and which got read -- and
 * that shape is one dropdown away rather than a different plot.
 */

import type { MatchConfidence } from './collectionTypes'

/**
 * Why a work is on the plot.
 *
 * `cocited` is neither cited by the seed nor citing it: it is cited together
 * with the seed by the same later works. Its line to the seed is dashed and
 * has no head, because there is no citation between the two to point along.
 */
export type GraphRole = 'seed' | 'reference' | 'citing' | 'cocited'

/**
 * What the plot is of.
 *
 * `star` is one paper and what surrounds it: every other work is drawn joined
 * to the seed, because that relation is what put it on the plot. `network` is a
 * collection: any number of seeds, and no work stands in a privileged relation
 * to any one of them, so the only lines are the citations actually passed in.
 */
export type GraphMode = 'star' | 'network'

export interface GraphNode {
  /** Stable within one graph; a DOI where there is one. */
  key: string
  title: string
  year: number | null
  citedByCount: number | null
  role: GraphRole
  doi: string | null
  /** First author's surname; the label reads "Soleimani 2019". */
  author: string | null
  /**
   * How many works it cites.
   *
   * The size channel. Citations already own the vertical axis, and sizing by
   * them too would spend two channels on one variable while breadth -- a
   * review with 200 references beside a letter with 8 -- went unsaid.
   */
  referenceCount: number | null
  /**
   * The library item this work already is, when its DOI matched one.
   *
   * An id rather than a flag: knowing a work is filed is worth something, and
   * being able to go to it is worth more.
   */
  itemID: number | null
  /**
   * Which community of the collection the work belongs to, when one was found.
   *
   * Indexes `GraphTheme.clusters`. Null is "clustered, but in none worth a
   * colour" and draws in the neutral; absent leaves the role's hue alone.
   */
  cluster?: number | null
  /**
   * How sure the library match behind `itemID` is.
   *
   * A refinement of `itemID`, not a replacement: the collar still appears only
   * when there is an item to go to, and `probable` -- a title match rather than
   * an identifier -- draws it dashed.
   */
  match?: MatchConfidence | null
  /**
   * A work the collection points at but does not hold: drawn as a ring rather
   * than a disc, so absence reads as a shape and survives greyscale.
   */
  hollow?: boolean
  /**
   * The gap's rank in the "cited by your items" list, 1-based. A hollow mark
   * with a rank is drawn by how high it stands, in its own hue throughout: the
   * first ten heavy, tinted and numbered as in the list, the next twenty a
   * little heavier than a plain ring, the rest faint -- so the works most
   * worth fetching stand out from the many that merely appear. Absent, a
   * hollow mark is drawn as before.
   */
  gapRank?: number | null
  /**
   * For a `cocited` work: how many of the citing works read cite both it and
   * the seed, and how many were read. The card says "cited together with this
   * work by 7 of 33", so the denominator is the sample, not every citation.
   */
  coCited?: { shared: number; sampled: number }
}

/** Gaps drawn heavy with their number, and gaps drawn heavier than the rest. */
export const GAP_TIERS = { numbered: 10, coloured: 30 } as const

export interface PlacedNode extends GraphNode {
  x: number
  y: number
  radius: number
  /** Null when the label would have collided with one already placed. */
  label: string | null
  labelX?: number
  labelY?: number
  labelAnchor?: 'start' | 'middle' | 'end'
}

export interface AxisTick {
  value: number
  position: number
  label: string
}

export interface GraphLayout {
  nodes: PlacedNode[]
  xTicks: AxisTick[]
  yTicks: AxisTick[]
  width: number
  height: number
  xMetric: AxisMetric
  yMetric: AxisMetric
  /** Only those whose endpoints both survived placement. */
  links: GraphLink[]
  /** Works missing a value on either axis, which cannot be placed at all. */
  dropped: number
  /**
   * Carried so the renderer knows whether to draw the star. Always set by
   * buildGraphLayout; absent reads as `star`.
   */
  mode?: GraphMode
  /**
   * The roles that were given labels, for the caller to pass back to
   * placeLabels on every zoom. Null or absent is every role.
   */
  labelRoles?: readonly GraphRole[] | null
  /**
   * How far a crowded network's marks were shrunk, 1 for not at all. Set only
   * in network mode; the renderer thins strokes and lets fills show through
   * by the same measure.
   */
  markScale?: number
}

export interface LayoutOptions {
  width: number
  height: number
  padding: { top: number; right: number; bottom: number; left: number }
  /** Defaults to logarithmic; see citationScale for why it is a choice. */
  scale?: ScaleKind
  /** Defaults to year across, citations up. */
  xMetric?: AxisMetric
  yMetric?: AxisMetric
  /** Citing/cited pairs among the surrounding works themselves. */
  links?: readonly GraphLink[]
  /** Defaults to `star`, the single-paper graph. */
  mode?: GraphMode
  /**
   * Which roles carry a name at rest. Defaults to all of them.
   *
   * At six hundred works most names cannot fit anyway, and the ones that do
   * should be the works the reader came for rather than whichever happened to
   * land in a clear spot. Marks of the other roles still keep labels clear of
   * themselves.
   */
  labelRoles?: readonly GraphRole[]
}

/** The optional half of placeLabels, kept apart so the common call stays four arguments. */
export interface LabelOptions {
  /** Null or absent: every role. The pointed-at mark is labelled whatever its role. */
  labelRoles?: readonly GraphRole[] | null
  /**
   * In `network` the seeds are many and none is the one the reader opened the
   * tab to find, so they take a nearby spot or none, like everything else.
   */
  mode?: GraphMode
}

/** One work in the graph citing another work in the same graph. */
export interface GraphLink {
  from: string
  to: string
}

/** The works and paths on the line of descent through one mark. */
export interface Chain {
  keys: Set<string>
  /** Indices into the link list that was passed in. */
  edges: Set<number>
}

/**
 * What one work is linked to, out to a given number of hops.
 *
 * Directed, and that is the first decision. Taking the links as undirected
 * gives the connected component instead, and on a real graph -- 24 paths over
 * 17 of 23 works -- every single node returns the same component of 17, which
 * lights almost the whole plot whatever you point at. Walking the arrows in
 * both directions gives what a work cites and what cites it, which is the
 * question being asked of a mark.
 *
 * Bounded, and that is the second. One hop is what "connected to this" means
 * to a reader; further out is a different question, and one they should have
 * to ask for. Unbounded, a single hover on a well-connected work reaches
 * fourteen of the twenty-three and stops discriminating.
 *
 * Cycles are ordinary here -- two works can cite each other's preprints -- so
 * a work already reached at an equal or shorter distance is not walked again.
 */
/**
 * Which way to follow the paths out of a mark.
 *
 * A link runs from the citing work to the cited one, so from a given mark
 * `references` is what it cites and `citations` is what cites it -- the same
 * two words the legend uses, about this mark instead of about the seed.
 */
export type LinkDirection = 'both' | 'references' | 'citations'

export const LINK_DIRECTIONS: readonly LinkDirection[] = ['both', 'references', 'citations']

export function chainFrom(
  links: readonly GraphLink[],
  start: string,
  maxHops: number,
  direction: LinkDirection = 'both',
): Chain {
  const keys = new Set<string>([start])
  const edges = new Set<number>()
  if (maxHops < 1) return { keys, edges }

  const walk = (forwards: boolean): void => {
    let frontier = [start]
    const reached = new Set<string>([start])
    for (let hop = 0; hop < maxHops && frontier.length > 0; hop++) {
      const next: string[] = []
      for (const at of frontier) {
        links.forEach((link, index) => {
          const near = forwards ? link.from : link.to
          const far = forwards ? link.to : link.from
          if (near !== at) return
          edges.add(index)
          keys.add(far)
          if (reached.has(far)) return
          reached.add(far)
          next.push(far)
        })
      }
      frontier = next
    }
  }

  if (direction !== 'citations') walk(true)
  if (direction !== 'references') walk(false)
  return { keys, edges }
}

export type ScaleKind = 'log' | 'linear'

/** What an axis measures. Both axes take the same menu. */
export type AxisMetric = 'year' | 'citations' | 'references'

export const AXIS_METRICS: readonly AxisMetric[] = ['year', 'citations', 'references']

function metricValue(node: GraphNode, metric: AxisMetric): number | null {
  switch (metric) {
    case 'year':
      return node.year
    case 'citations':
      return node.citedByCount
    case 'references':
      return node.referenceCount
  }
}

/**
 * Position a citation count on the vertical axis.
 *
 * Logarithmic by default, because counts routinely span orders of magnitude --
 * a seed with 6 beside a reference with 84,000 -- and a linear axis would press
 * everything below the maximum onto the baseline. But log distorts the opposite
 * case: twenty works between 40 and 90 citations are genuinely comparable, and
 * log flattens the differences that matter there. Neither is right for both, so
 * it is a setting rather than a decision.
 *
 * log1p rather than log: uncited work is real and belongs at zero rather than
 * at minus infinity.
 */
export function citationScale(count: number, kind: ScaleKind = 'log'): number {
  const safe = Math.max(0, count)
  return kind === 'linear' ? safe : Math.log1p(safe)
}

/**
 * Radius by how many works a paper cites, area-proportional.
 *
 * sqrt keeps area rather than diameter proportional, which is how the eye
 * reads a disc. A work with no known bibliography still gets the base size
 * rather than vanishing -- absent data is not the same as a bibliography of
 * nothing.
 *
 * The seed gets a floor: it is the mark the reader is looking for, and a short
 * paper among its own influences would otherwise be the smallest dot on a plot
 * that is about it.
 */
/**
 * A mark's size in a network, on a logarithmic scale.
 *
 * Size says how many works a mark cites. On the single-paper graph's square
 * root, a review with four thousand references was a disc 126 px across and
 * hid a cluster; a hard ceiling fixed that but made every article past 135
 * references the same size, and most articles are past it. A logarithm keeps
 * the steps between 10, 50 and 100 references visible and lets the rare
 * review grow only slowly: 15, 21, 24 px at those counts, 34 at a thousand,
 * 40 at four thousand. The single-paper graph keeps its sizes: it has few
 * marks, and its frozen snapshot says it must not change.
 */
export function networkRadius(referenceCount: number | null): number {
  return 5 + 4.2 * Math.log1p(Math.max(0, referenceCount ?? 0))
}

function radiusFor(referenceCount: number | null, role: GraphRole, mode: GraphMode): number {
  const radius = 6 + Math.sqrt(referenceCount ?? 0) * 1.9
  // In a network the seeds are the collection, hundreds of them, and a floor
  // meant to make one mark findable would only make the field a carpet.
  if (mode === 'network') return networkRadius(referenceCount)
  return role === 'seed' ? Math.max(radius, 16) : radius
}

/**
 * How much of the plot a network's marks may cover before they shrink.
 *
 * The sum of their areas over the plot's, overlaps counted twice, a ring at
 * {@link HOLLOW_WEIGHT} of its disc. A twenty-paper collection with its
 * hundred-odd gaps sits near a tenth on a full-width tab and keeps its sizes
 * until the plot is less than half that; three hundred papers cover it nearly
 * once over, and that is the solid blob in the middle.
 */
export const NETWORK_COVERAGE = 0.25

/**
 * How much of its disc a gap's ring counts for: an outline hides little of
 * what lies under it, so a hundred of them should not shrink the collection
 * the way a hundred discs would.
 */
export const HOLLOW_WEIGHT = 0.25

/** The least a crowded network's marks shrink to, as a share of their size. */
export const NETWORK_MIN_SCALE = 0.5

/**
 * The factor a network's radii are multiplied by so its marks cover no more
 * than {@link NETWORK_COVERAGE} of the plot.
 *
 * Proportional, not a ceiling: every mark shrinks by the same share, so a
 * review still stands out from a letter by as much as it did -- a hard cap
 * made every mark the same size, which is what the logarithm replaced. The
 * square root because area goes with the square of the radius. Clamped at
 * {@link NETWORK_MIN_SCALE} so a huge collection does not collapse to dots;
 * zooming in is how one reads a field that dense.
 */
export function networkMarkScale(marks: readonly { radius: number; hollow?: boolean }[], plotArea: number): number {
  if (!(plotArea > 0)) return 1
  const area = (mark: { radius: number; hollow?: boolean }): number =>
    Math.PI * mark.radius * mark.radius * (mark.hollow ? HOLLOW_WEIGHT : 1)
  const covered = marks.reduce((sum, mark) => sum + area(mark), 0) / plotArea
  if (covered <= NETWORK_COVERAGE) return 1
  return Math.max(NETWORK_MIN_SCALE, Math.sqrt(NETWORK_COVERAGE / covered))
}

/**
 * One mark's radius once its network has been shrunk by `scale`.
 *
 * A floor for the ten numbered gaps, so their digit still fits inside the
 * ring, and a smaller one for the rest so nothing becomes a speck. Neither
 * floor lifts a mark above its unshrunk size.
 */
function scaledRadius(radius: number, scale: number, node: GraphNode): number {
  if (scale >= 1) return radius
  const floor = gapTier(node) === 'numbered' ? 8 : 3
  return Math.max(radius * scale, Math.min(radius, floor))
}

/**
 * The order a network's marks are painted in: plain gaps at the bottom, the
 * collection over them, the ranked gaps on top; within each, larger first.
 *
 * Larger first so a small mark is never buried under a big neighbour -- the
 * big one still shows round it. The ranked gaps last because they are what
 * the reader is asked to look at, and as rings they hide little of what lies
 * beneath.
 */
function networkPaintRank(node: PlacedNode): number {
  const tier = gapTier(node)
  if (tier === 'numbered') return 3
  if (tier === 'coloured') return 2
  return node.hollow ? 0 : 1
}

/**
 * "Soleimani 2019" at rest, the title added on top when the work is the one
 * being pointed at.
 *
 * Author and year is what identifies a paper to someone who knows the field,
 * and it is four times narrower than a truncated title -- so far more marks
 * carry a name at all, which is what the label is for. The title is the answer
 * to a question about one particular mark, and it arrives when that question
 * is asked.
 */
function labelFor(node: GraphNode, withTitle: boolean): string {
  const head = [node.author, node.year === null ? null : String(node.year)].filter(Boolean).join(' ')
  if (!withTitle) return head || truncate(node.title, LABEL_CHARS)
  const title = truncate(node.title, TITLE_CHARS)
  return head ? `${head} · ${title}` : title
}

function truncate(text: string, maxChars: number): string {
  return text.length > maxChars ? `${text.slice(0, maxChars - 1).trimEnd()}…` : text
}

function niceYearTicks(min: number, max: number): number[] {
  const span = Math.max(1, max - min)
  const step = span <= 8 ? 1 : span <= 20 ? 5 : span <= 50 ? 10 : 20
  const first = Math.ceil(min / step) * step
  const ticks: number[] = []
  for (let year = first; year <= max; year += step) ticks.push(year)
  // A span narrower than one step would otherwise produce no ticks at all.
  if (ticks.length === 0) ticks.push(min, max)
  return ticks
}

/** Powers of ten on a log axis; evenly spaced round numbers on a linear one. */
function citationTickValues(maxCount: number, kind: ScaleKind): number[] {
  if (kind === 'log') {
    const ticks = [0]
    for (let power = 1; power <= maxCount; power *= 10) ticks.push(power)
    return ticks
  }
  // A round step near a fifth of the range, so the axis reads 0/50/100/...
  const rough = maxCount / 5
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, rough)))
  const step = [1, 2, 5, 10].map((m) => m * magnitude).find((candidate) => candidate >= rough) ?? magnitude * 10
  const ticks: number[] = []
  for (let value = 0; value <= maxCount + step / 2; value += step) ticks.push(value)
  return ticks
}

/**
 * The strips along the left and bottom edges that belong to the axis alone.
 *
 * The marks are clipped out of them, which is what lets the tick numbers stay
 * put while the plot moves underneath: without the clip, a work panned into
 * the corner would be painted straight over the scale that explains it.
 */
export const AXIS_GUTTER = { left: 26, bottom: 16 }

/** A fallback width, for the rare work with neither author nor year. */
const LABEL_CHARS = 24
/** The title, once a mark is pointed at and has the field to itself. */
const TITLE_CHARS = 46
/** Rough width of a character at the label's font size. */
const CHAR_WIDTH = 5.4
const LABEL_HEIGHT = 12
/** Baseline-to-baseline for a wrapped label. Matches LABEL_HEIGHT by design. */
export const LINE_HEIGHT = LABEL_HEIGHT

/**
 * Give every mark a label that does not sit on another one.
 *
 * Fifty labels on one plot cannot all be shown, and picking arbitrarily would
 * hide the interesting ones. So they are placed in order of consequence -- the
 * seed, then the most-cited -- and a label is dropped when its box overlaps one
 * already placed. What survives is the part of the field worth reading, and
 * everything keeps its tooltip regardless.
 */
interface Box {
  x1: number
  y1: number
  x2: number
  y2: number
}

interface LabelSpot {
  x: number
  y: number
  anchor: 'start' | 'middle' | 'end'
  box: Box
}

function overlaps(a: Box, b: Box): boolean {
  return a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1
}

/** Side of a bucket in the occupancy grid, in screen pixels. About one short label. */
const CELL = 48

/**
 * Everything already on the plot, bucketed by where it sits.
 *
 * Checking each candidate spot against every box placed so far is quadratic,
 * and at six hundred marks with up to thirty-two spots each that adds up on
 * every zoom step. A box is filed under every cell it touches, so a candidate
 * need only be tested against the boxes in its own cells -- the same exact
 * test as before, on fewer boxes, and therefore the same answer.
 *
 * Only the view is gridded. A candidate has already been held inside it, so a
 * box wholly outside cannot touch one, and the part of a box that reaches in
 * is all that needs a cell.
 */
class Occupancy {
  private readonly cells = new Map<number, Box[]>()
  private readonly columns: number
  private readonly rows: number
  private readonly width: number
  private readonly height: number

  constructor(width: number, height: number) {
    this.width = width
    this.height = height
    this.columns = Math.max(1, Math.ceil(width / CELL))
    this.rows = Math.max(1, Math.ceil(height / CELL))
  }

  private span(box: Box): [number, number, number, number] | null {
    if (box.x2 < 0 || box.y2 < 0 || box.x1 > this.width || box.y1 > this.height) return null
    const clamp = (value: number, last: number): number => Math.min(last, Math.max(0, Math.floor(value / CELL)))
    return [
      clamp(box.x1, this.columns - 1),
      clamp(box.y1, this.rows - 1),
      clamp(box.x2, this.columns - 1),
      clamp(box.y2, this.rows - 1),
    ]
  }

  add(box: Box): void {
    const span = this.span(box)
    if (!span) return
    const [c1, r1, c2, r2] = span
    for (let column = c1; column <= c2; column++) {
      for (let row = r1; row <= r2; row++) {
        const key = row * this.columns + column
        const bucket = this.cells.get(key)
        if (bucket) bucket.push(box)
        else this.cells.set(key, [box])
      }
    }
  }

  collides(box: Box): boolean {
    const span = this.span(box)
    if (!span) return false
    const [c1, r1, c2, r2] = span
    for (let column = c1; column <= c2; column++) {
      for (let row = r1; row <= r2; row++) {
        const bucket = this.cells.get(row * this.columns + column)
        if (bucket?.some((other) => overlaps(box, other))) return true
      }
    }
    return false
  }
}

/**
 * Where the plot sits inside the frame. Identity is the fitted view.
 *
 * One factor per axis, not one for both. Marks keep their size whatever the
 * zoom, so stretching only the horizontal distorts nothing -- it pulls apart a
 * run of works published in the same few years while leaving the citation
 * spread alone, which is exactly the crowding a single factor cannot address.
 */
export interface Viewport {
  kx: number
  ky: number
  tx: number
  ty: number
  width: number
  height: number
}

export const FITTED = (width: number, height: number): Viewport => ({
  kx: 1,
  ky: 1,
  tx: 0,
  ty: 0,
  width,
  height,
})

export interface LabelPlacement {
  key: string
  /** One entry per rendered line. At rest always exactly one. */
  lines: string[]
  x: number
  /** Baseline of the first line; each further line sits LINE_HEIGHT below. */
  y: number
  anchor: 'start' | 'middle' | 'end'
}

/**
 * The extra lines the pointed-at mark carries, supplied by the caller.
 *
 * This module knows nothing of Fluent, and the detail line is the one part of
 * a label that has to be translated.
 */
export type Describe = (node: GraphNode) => string[]

/** Where a long title breaks. Wide enough to read, narrow enough to place. */
const WRAP_CHARS = 44

/** Break on spaces, never mid-word, and never drop anything. */
export function wrapTitle(title: string, maxChars = WRAP_CHARS): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of title.split(/\s+/).filter(Boolean)) {
    if (line === '') line = word
    else if (line.length + 1 + word.length <= maxChars) line += ` ${word}`
    else {
      lines.push(line)
      line = word
    }
  }
  if (line !== '') lines.push(line)
  return lines.length > 0 ? lines : ['']
}

/**
 * Lay the labels out for one view of the plot.
 *
 * Fifty labels cannot all be shown at once, and picking arbitrarily would hide
 * the interesting ones. So they go down in order of consequence -- the seed,
 * then the most-cited -- and one is dropped when its box overlaps a mark or a
 * label already placed. What survives is the part of the field worth reading,
 * and everything keeps its tooltip regardless.
 *
 * It takes a viewport rather than assuming the fitted one because marks keep
 * their size while zooming spreads them apart. Which labels fit is therefore a
 * property of the current zoom, not of the data -- and re-running this on every
 * transform is what makes zooming reveal names instead of magnifying them.
 */
export function placeLabels(
  nodes: readonly PlacedNode[],
  view: Viewport,
  emphasis: string | null = null,
  describe?: Describe,
  options: LabelOptions = {},
): LabelPlacement[] {
  const labelRoles = options.labelRoles ?? null
  const mode = options.mode ?? 'star'
  const at = (node: PlacedNode): { x: number; y: number } => ({
    x: node.x * view.kx + view.tx,
    y: node.y * view.ky + view.ty,
  })

  // Roles without names are left out of the queue, not out of the obstacles.
  const named = labelRoles ? nodes.filter((node) => node.key === emphasis || labelRoles.includes(node.role)) : nodes
  const byImportance = [...named].sort((a, b) => {
    // The mark being pointed at goes down first: its label is the longest and
    // the one certainly wanted, so it must not lose a spot to a neighbour.
    if ((a.key === emphasis) !== (b.key === emphasis)) return a.key === emphasis ? -1 : 1
    if (a.role !== b.role) return a.role === 'seed' ? -1 : b.role === 'seed' ? 1 : 0
    return (b.citedByCount ?? 0) - (a.citedByCount ?? 0)
  })

  // The marks are obstacles too, not just the labels. Checking only label
  // against label is what let a title be painted straight across the seed.
  const taken = new Occupancy(view.width, view.height)
  for (const node of nodes) {
    const point = at(node)
    taken.add({
      x1: point.x - node.radius - 2,
      y1: point.y - node.radius - 2,
      x2: point.x + node.radius + 2,
      y2: point.y + node.radius + 2,
    })
  }

  const placed: LabelPlacement[] = []
  for (const node of byImportance) {
    const pointed = node.key === emphasis
    /**
     * What to try, in order.
     *
     * The pointed-at mark gets three goes: its title in a clear spot, its
     * title over its neighbours, then its plain name. Letting it cover them is
     * deliberate -- they are dimmed while the pointer is there, the state
     * lasts as long as the pointer does, and a title that never appears
     * because the field is crowded answers the question nobody could ask
     * another way. Every other mark takes a clear spot or goes without.
     */
    // The title in full, wrapped rather than cut, with everything else on a
    // line beneath it. A truncated title answers half the question, and the
    // question is only ever asked about one mark at a time.
    const full = pointed ? [...wrapTitle(node.title), ...(describe?.(node) ?? [labelFor(node, false)])] : []
    const brief = [labelFor(node, false)]

    const attempts: { lines: string[]; overNeighbours: boolean }[] = pointed
      ? [
          { lines: full, overNeighbours: false },
          { lines: full, overNeighbours: true },
          { lines: brief, overNeighbours: true },
        ]
      : [{ lines: brief, overNeighbours: false }]

    for (const { lines, overNeighbours } of attempts) {
      if (lines.join('').trim() === '') continue
      const point = at(node)
      // A mark off-screen needs no name, and testing it would waste the spot.
      if (point.x < -node.radius || point.x > view.width + node.radius) continue
      if (point.y < -node.radius || point.y > view.height + node.radius) continue

      const textWidth = Math.max(...lines.map((line) => line.length)) * CHAR_WIDTH
      const blockHeight = lines.length * LABEL_HEIGHT

      /**
       * Below, above, right, left -- in that order.
       *
       * Below reads best because the label hangs off the mark the way a caption
       * does, but in a crowded field insisting on it is what drops two thirds of
       * the labels. Trying the other three sides first costs nothing and keeps
       * names on marks that would otherwise be anonymous.
       */
      const place = (x: number, y: number, anchor: 'start' | 'middle' | 'end', top: number): LabelSpot => {
        const left = anchor === 'start' ? x : anchor === 'end' ? x - textWidth : x - textWidth / 2
        return { x, y, anchor, box: { x1: left, y1: top, x2: left + textWidth, y2: top + blockHeight } }
      }
      const spotsAt = (gap: number): LabelSpot[] => {
        const diagonal = gap * 0.75
        return [
          place(point.x, point.y + gap + LABEL_HEIGHT - 3, 'middle', point.y + gap),
          place(point.x, point.y - gap - 3 - (blockHeight - LABEL_HEIGHT), 'middle', point.y - gap - blockHeight),
          place(point.x + gap, point.y + 3.5 - (blockHeight - LABEL_HEIGHT) / 2, 'start', point.y - blockHeight / 2),
          place(point.x - gap, point.y + 3.5 - (blockHeight - LABEL_HEIGHT) / 2, 'end', point.y - blockHeight / 2),
          // The diagonals are what keep a mark in a dense cluster from going
          // nameless when all four sides happen to be occupied.
          place(point.x + diagonal, point.y + diagonal + LABEL_HEIGHT, 'start', point.y + diagonal),
          place(point.x - diagonal, point.y + diagonal + LABEL_HEIGHT, 'end', point.y + diagonal),
          place(
            point.x + diagonal,
            point.y - diagonal - 3 - (blockHeight - LABEL_HEIGHT),
            'start',
            point.y - diagonal - blockHeight,
          ),
          place(
            point.x - diagonal,
            point.y - diagonal - 3 - (blockHeight - LABEL_HEIGHT),
            'end',
            point.y - diagonal - blockHeight,
          ),
        ]
      }

      /**
       * The seed and the pointed-at mark keep searching outward; everything
       * else takes a nearby spot or none.
       *
       * A crowded seed is the normal case -- its own citing works pile up
       * beside it -- and dropping its label is the one failure the plot cannot
       * absorb, because that mark is what the reader opened the tab to find.
       * The same goes for whatever the pointer is on.
       */
      const radii = (node.role === 'seed' && mode === 'star') || pointed ? [1, 1.8, 2.8, 4.2] : [1]
      const fits = radii
        .flatMap((factor) => spotsAt((node.radius + 4) * factor))
        .find(
          (candidate) =>
            // Inside the plot, not the gutters: a label there would be clipped
            // in half the moment anything moved.
            candidate.box.x1 >= AXIS_GUTTER.left + 2 &&
            candidate.box.x2 <= view.width - 2 &&
            candidate.box.y1 >= 0 &&
            candidate.box.y2 <= view.height - AXIS_GUTTER.bottom - 2 &&
            (overNeighbours || !taken.collides(candidate.box)),
        )
      if (!fits) continue

      taken.add(fits.box)
      placed.push({ key: node.key, lines, x: fits.x, y: fits.y, anchor: fits.anchor })
      break
    }
  }
  return placed
}

/** The fitted-view placement, written back onto the nodes for the first paint. */
function assignLabels(nodes: PlacedNode[], width: number, height: number, options: LabelOptions): void {
  const byKey = new Map(nodes.map((node) => [node.key, node]))
  for (const placement of placeLabels(nodes, FITTED(width, height), null, undefined, options)) {
    const node = byKey.get(placement.key)
    if (!node) continue
    node.label = placement.lines.join(' ')
    node.labelX = placement.x
    node.labelY = placement.y
    node.labelAnchor = placement.anchor
  }
}

/**
 * One axis: where a value sits along it, and what to mark on it.
 *
 * Year and the two counts behave differently and the difference matters.
 * A year axis spans the years present -- starting it at zero would push every
 * paper into the right-hand pixel. A count axis starts at zero, because zero
 * citations is a real and meaningful place to be, and it honours the log/linear
 * choice, which a year axis cannot: the logarithm of 2019 is not a date.
 */
interface Axis {
  fraction: (value: number) => number
  ticks: { value: number; fraction: number; label: string }[]
}

function compact(value: number): string {
  return value >= 1000 ? `${Math.round(value / 1000)}k` : String(value)
}

function buildAxis(metric: AxisMetric, values: number[], scale: ScaleKind): Axis {
  if (metric === 'year') {
    const min = Math.min(...values)
    const max = Math.max(...values)
    const span = Math.max(1, max - min)
    const fraction = (value: number): number => (value - min) / span
    return {
      fraction,
      ticks: niceYearTicks(min, max).map((year) => ({ value: year, fraction: fraction(year), label: String(year) })),
    }
  }

  const max = Math.max(1, ...values)
  const top = citationScale(max, scale)
  const fraction = (value: number): number => citationScale(value, scale) / top
  return {
    fraction,
    ticks: citationTickValues(max, scale).map((count) => ({
      value: count,
      fraction: fraction(count),
      label: compact(count),
    })),
  }
}

export function buildGraphLayout(nodes: readonly GraphNode[], options: LayoutOptions): GraphLayout | null {
  const xMetric = options.xMetric ?? 'year'
  const yMetric = options.yMetric ?? 'citations'

  // A work missing either coordinate cannot be placed. Which works those are
  // changes with the axes: swap the vertical to references and every paper
  // Semantic Scholar knows nothing about the bibliography of drops out.
  const placeable = nodes.filter((node) => metricValue(node, xMetric) !== null && metricValue(node, yMetric) !== null)
  const dropped = nodes.length - placeable.length
  if (placeable.length === 0) return null

  const { width, height, padding } = options
  const scale: ScaleKind = options.scale ?? 'log'
  const mode: GraphMode = options.mode ?? 'star'
  const labelRoles = options.labelRoles ?? null
  const plotWidth = width - padding.left - padding.right
  const plotHeight = height - padding.top - padding.bottom

  const xAxis = buildAxis(
    xMetric,
    placeable.map((node) => metricValue(node, xMetric) as number),
    scale,
  )
  const yAxis = buildAxis(
    yMetric,
    placeable.map((node) => metricValue(node, yMetric) as number),
    scale,
  )

  const placed: PlacedNode[] = placeable.map((node) => ({
    ...node,
    x: padding.left + xAxis.fraction(metricValue(node, xMetric) as number) * plotWidth,
    y: padding.top + plotHeight - yAxis.fraction(metricValue(node, yMetric) as number) * plotHeight,
    radius: radiusFor(node.referenceCount, node.role, mode),
    label: null,
  }))

  // A crowded network shrinks before anything is placed round its marks, so
  // the labels and the arrow gaps are measured against the size drawn.
  const markScale = mode === 'network' ? networkMarkScale(placed, plotWidth * plotHeight) : 1
  if (markScale < 1) for (const node of placed) node.radius = scaledRadius(node.radius, markScale, node)

  assignLabels(placed, width, height, { labelRoles, mode })

  if (mode === 'network') placed.sort((a, b) => networkPaintRank(a) - networkPaintRank(b) || b.radius - a.radius)
  // The seed last so it paints over its neighbours rather than under them.
  else placed.sort((a, b) => Number(a.role === 'seed') - Number(b.role === 'seed'))

  const xTicks: AxisTick[] = xAxis.ticks.map((tick) => ({
    value: tick.value,
    position: padding.left + tick.fraction * plotWidth,
    label: tick.label,
  }))

  const yTicks: AxisTick[] = yAxis.ticks.map((tick) => ({
    value: tick.value,
    position: padding.top + plotHeight - tick.fraction * plotHeight,
    label: tick.label,
  }))

  // A path to a work that could not be placed is a line to nowhere.
  const present = new Set(placed.map((node) => node.key))
  const links = (options.links ?? []).filter((link) => present.has(link.from) && present.has(link.to))

  return {
    nodes: placed,
    xTicks,
    yTicks,
    width,
    height,
    xMetric,
    yMetric,
    dropped,
    links,
    mode,
    labelRoles,
    ...(mode === 'network' ? { markScale } : {}),
  }
}

/**
 * What to call the axes in the text alternative.
 *
 * Passed in rather than looked up: this module knows nothing of Fluent, and a
 * screen reader being told "citations against year" is worth more than the
 * metric keys it would otherwise fall back to.
 */
/** What to call the axes in the text alternative. */
export interface GraphText {
  x: string
  y: string
}

export interface GraphTheme {
  seed: string
  reference: string
  citing: string
  cocited: string
  muted: string
  /** The tab background, for the ring that separates overlapping marks. */
  surface: string
  /**
   * One hue per cluster, indexed by `GraphNode.cluster`.
   *
   * Absent, clusters are not shown and every mark keeps its role's hue. A
   * work in no cluster, or in one past the end of the palette, takes `muted`:
   * a community too small to name should not borrow the colour of one that is.
   */
  clusters?: readonly string[]
}

/**
 * Tableau 10, without its grey.
 *
 * A categorical set built for telling marks apart at a glance, mid lightness
 * throughout, so no hue disappears into either a white tab or a dark one --
 * Okabe-Ito would have been the stricter colour-blind choice, but its black
 * vanishes in dark mode and leaves six usable hues. The grey is dropped
 * because grey is what "no cluster" looks like.
 *
 * Caveats, measured against the tab's surfaces: on white the yellow (1.6:1),
 * the pink (2.0:1), the teal (2.3:1) and the orange (2.4:1) fall under the 3:1
 * asked of graphics, while on the dark surface all nine clear it. Red against
 * green and orange against pink may also merge for deuteranopes (not
 * simulated). Both are reasons the legend names every cluster rather than
 * leaving the hue to carry it alone.
 */
export const CLUSTER_PALETTE: readonly string[] = [
  // As in d3-scale-chromatic's schemeTableau10.
  '#4e79a7',
  '#f28e2c',
  '#e15759',
  '#76b7b2',
  '#59a14f',
  '#edc949',
  '#af7aa1',
  '#ff9da7',
  '#9c755f',
]

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Where an edge starts and stops, for one view.
 *
 * Shared with the tab, which recomputes it on every transform. The gaps are
 * screen distances rather than data ones: the marks no longer scale, so the
 * arrowhead must sit the same few pixels off its target at any zoom, and an
 * edge whose ends have come closer together than the two gaps is not drawn --
 * a head pointing backwards through its own mark says the opposite of the
 * truth.
 */
export function edgeEnds(
  from: { x: number; y: number; radius: number },
  to: { x: number; y: number; radius: number },
  view: Viewport,
): { x1: number; y1: number; x2: number; y2: number; hidden: boolean } {
  const fx = from.x * view.kx + view.tx
  const fy = from.y * view.ky + view.ty
  const tox = to.x * view.kx + view.tx
  const toy = to.y * view.ky + view.ty
  const dx = tox - fx
  const dy = toy - fy
  const length = Math.hypot(dx, dy) || 1
  const startGap = from.radius + 2
  const endGap = to.radius + 7
  if (length <= startGap + endGap) return { x1: fx, y1: fy, x2: fx, y2: fy, hidden: true }
  return {
    x1: fx + (dx / length) * startGap,
    y1: fy + (dy / length) * startGap,
    x2: fx + (dx / length) * (length - endGap),
    y2: fy + (dy / length) * (length - endGap),
    hidden: false,
  }
}

function colorFor(role: GraphRole, theme: GraphTheme): string {
  switch (role) {
    case 'seed':
      return theme.seed
    case 'reference':
      return theme.reference
    case 'citing':
      return theme.citing
    case 'cocited':
      return theme.cocited
  }
}

/**
 * The hue of one mark: its cluster's when the theme has a palette and the
 * work has a say in it, its role's otherwise.
 */
export function hueFor(node: GraphNode, theme: GraphTheme): string {
  if (!theme.clusters || node.cluster === undefined) return colorFor(node.role, theme)
  if (node.cluster === null) return theme.muted
  return theme.clusters[node.cluster] ?? theme.muted
}

/**
 * Render the layout as SVG.
 *
 * Marks carry a 2px ring in the surface colour so overlapping dots stay
 * countable, and the seed a wider halo -- shape rather than hue, so the focal
 * point survives greyscale and colour blindness.
 */
/** Which of the three gap tiers a ranked hollow mark falls in, or null. */
function gapTier(node: GraphNode): 'numbered' | 'coloured' | 'faint' | null {
  if (!node.hollow || node.gapRank === undefined || node.gapRank === null) return null
  if (node.gapRank <= GAP_TIERS.numbered) return 'numbered'
  if (node.gapRank <= GAP_TIERS.coloured) return 'coloured'
  return 'faint'
}

/** The whole disc answers the pointer, not just the ring. */
const HIT = 'pointer-events="all"'

/** The open part of a hollow mark's circle, its attributes up to `data-key`. */
function hollowCircle(node: PlacedNode, fill: string): string {
  const r = node.radius.toFixed(1)
  // The interior still answers the pointer, or a ring would be clickable only
  // along its edge.
  switch (gapTier(node)) {
    case 'numbered':
      return `<circle r="${r}" fill="${fill}" fill-opacity="0.14" stroke="${fill}" stroke-width="3.2" ${HIT} `
    case 'coloured':
      return `<circle r="${r}" fill="none" stroke="${fill}" stroke-width="2.4" ${HIT} `
    case 'faint':
      return `<circle r="${r}" fill="none" stroke="${fill}" stroke-width="1.4" stroke-opacity="0.45" ${HIT} `
    default:
      return `<circle r="${r}" fill="none" stroke="${fill}" stroke-width="2" ${HIT} `
  }
}

/** The rank inside one of the top gaps, matching its row in the gaps list. */
function gapNumber(node: PlacedNode, fill: string): string {
  if (gapTier(node) !== 'numbered') return ''
  // Small marks get small digits; never larger than the ring can hold.
  const size = Math.max(9, Math.min(13, node.radius * 0.95)).toFixed(1)
  return (
    `<text text-anchor="middle" dominant-baseline="central" font-size="${size}" font-weight="700" ` +
    `fill="${fill}" pointer-events="none">${node.gapRank}</text>`
  )
}

/**
 * @param uid Namespaces the ids in `defs`. Two graphs in one document -- two
 *   open tabs -- otherwise both define `plot-area`, and `url(#plot-area)`
 *   resolves to whichever came first. The second plot is then clipped by the
 *   first one's rectangle, which sits in a hidden tab and has collapsed to
 *   nothing, so the second tab draws an empty box until the first is closed.
 */
export function renderGraphSvg(layout: GraphLayout, theme: GraphTheme, text?: GraphText, uid = 'orbit-graph'): string {
  /**
   * Each tick is its own group, tagged with where it started.
   *
   * Zoom moves the plot, not the frame around it: the numbers keep their size
   * and their place along the edge, and only slide along their own axis to stay
   * on the value they name. Reading that off `data-pos` is what lets one
   * attribute write per tick do it, rather than re-rendering the axis.
   */
  const yTickGroups = layout.yTicks
    .map(
      (tick) =>
        `<g data-axis="y" data-pos="${tick.position.toFixed(1)}">` +
        `<line x1="${AXIS_GUTTER.left}" y1="${tick.position.toFixed(1)}" x2="${layout.width}" ` +
        `y2="${tick.position.toFixed(1)}" stroke="${theme.muted}" stroke-width="1" opacity="0.15"/>` +
        `<text x="4" y="${(tick.position - 3).toFixed(1)}" font-size="10" fill="${theme.muted}" ` +
        `opacity="0.75">${tick.label}</text></g>`,
    )
    .join('')

  const xTickGroups = layout.xTicks
    .map(
      (tick) =>
        `<g data-axis="x" data-pos="${tick.position.toFixed(1)}">` +
        `<text x="${tick.position.toFixed(1)}" y="${layout.height - 4}" font-size="10" fill="${theme.muted}" ` +
        `text-anchor="middle" opacity="0.75">${tick.label}</text></g>`,
    )
    .join('')

  // A network has no one seed to draw the star round; its lines are the links.
  const seed = layout.mode === 'network' ? undefined : layout.nodes.find((node) => node.role === 'seed')

  /**
   * Edges, drawn from citer to cited so the arrowhead states the direction.
   *
   * The seed cites its references, so those run seed -> reference; the citing
   * works cite the seed, so those run the other way. Without the heads the
   * plot shows two clusters and leaves the reader to infer which way influence
   * flowed, which is the one thing the graph is for.
   *
   * They stop short of the target so the head sits beside the mark rather than
   * under it, and they are faint: at fifty edges the marks must stay legible.
   */
  const edges = seed
    ? layout.nodes
        .filter((node) => node.role !== 'seed')
        .map((node) => {
          const from = node.role === 'reference' ? seed : node
          const to = node.role === 'reference' ? node : seed
          const ends = edgeEnds(from, to, FITTED(layout.width, layout.height))
          // Co-cited: joined, but neither cites the other, so no head and a
          // dash that reads as "related" rather than "cites". The tab swaps
          // heads only where an edge names one.
          if (node.role === 'cocited') {
            return (
              `<line data-edge="1" data-key="${escapeXml(node.key)}" data-cocited="1" x1="${ends.x1.toFixed(1)}" ` +
              `y1="${ends.y1.toFixed(1)}" ` +
              `x2="${ends.x2.toFixed(1)}" y2="${ends.y2.toFixed(1)}" ` +
              `data-from="${from.x.toFixed(1)},${from.y.toFixed(1)}" data-to="${to.x.toFixed(1)},${to.y.toFixed(1)}" ` +
              `data-gaps="${(from.radius + 2).toFixed(1)},${(to.radius + 7).toFixed(1)}" ` +
              `stroke="${theme.cocited}" stroke-width="1.2" stroke-dasharray="4 3" ` +
              `opacity="${ends.hidden ? 0 : 0.4}"/>`
            )
          }
          // The centres and the two gaps travel with the line, because zoom
          // moves the ends without changing how far the head sits off a mark:
          // the marks keep their size, so the gaps are screen distances now.
          return (
            `<line data-edge="1" data-key="${escapeXml(node.key)}" x1="${ends.x1.toFixed(1)}" ` +
            `y1="${ends.y1.toFixed(1)}" ` +
            `x2="${ends.x2.toFixed(1)}" y2="${ends.y2.toFixed(1)}" ` +
            `data-from="${from.x.toFixed(1)},${from.y.toFixed(1)}" data-to="${to.x.toFixed(1)},${to.y.toFixed(1)}" ` +
            `data-gaps="${(from.radius + 2).toFixed(1)},${(to.radius + 7).toFixed(1)}" ` +
            `data-arrow="url(#${uid}-arrow-${node.role === 'reference' ? 'ref' : 'cite'})" ` +
            `data-arrow-lit="url(#${uid}-arrow-${node.role === 'reference' ? 'ref' : 'cite'}-lit)" ` +
            `stroke="${colorFor(node.role, theme)}" stroke-width="1.2" opacity="${ends.hidden ? 0 : 0.4}" ` +
            `marker-end="url(#${uid}-arrow-${node.role === 'reference' ? 'ref' : 'cite'})"/>`
          )
        })
        .join('')
    : ''

  /**
   * The paths among the surrounding works, drawn but not shown.
   *
   * At fifty works these cross the plot in every direction, and all of them at
   * once is a thicket rather than a finding. They are painted at zero and lit
   * when one of their two ends is the mark being pointed at -- which is when
   * the question "what did this one build on, here" is actually being asked.
   */
  const byKey = new Map(layout.nodes.map((node) => [node.key, node]))
  const linkLines = layout.links
    .map((link, index) => {
      const from = byKey.get(link.from)
      const to = byKey.get(link.to)
      if (!from || !to) return ''
      const ends = edgeEnds(from, to, FITTED(layout.width, layout.height))
      return (
        `<line data-edge="1" data-link="${index}" data-key="${escapeXml(link.from)}" ` +
        `data-key2="${escapeXml(link.to)}" x1="${ends.x1.toFixed(1)}" y1="${ends.y1.toFixed(1)}" ` +
        `x2="${ends.x2.toFixed(1)}" y2="${ends.y2.toFixed(1)}" ` +
        `data-from="${from.x.toFixed(1)},${from.y.toFixed(1)}" data-to="${to.x.toFixed(1)},${to.y.toFixed(1)}" ` +
        `data-gaps="${(from.radius + 2).toFixed(1)},${(to.radius + 7).toFixed(1)}" ` +
        `data-arrow="url(#${uid}-arrow-link)" data-arrow-lit="url(#${uid}-arrow-link-lit)" ` +
        `stroke="${theme.muted}" stroke-width="1" opacity="0" ` +
        `marker-end="url(#${uid}-arrow-link)"/>`
      )
    })
    .join('')

  /**
   * Two sizes of every head: at rest, and while its edge is lit.
   *
   * markerUnits is userSpaceOnUse, so a head does not follow its line's
   * stroke-width -- which is what keeps it from ballooning under zoom, and
   * also what would leave a thickened line ending in the same small point.
   * Two markers and a swap costs less than giving that up.
   */
  const arrow = (name: string, fill: string, size: number): string =>
    `<marker id="${uid}-arrow-${name}" viewBox="0 0 8 8" refX="7" refY="4" ` +
    `markerWidth="${size}" markerHeight="${size}" markerUnits="userSpaceOnUse" orient="auto">` +
    `<path d="M0,0.5 L7.5,4 L0,7.5 z" fill="${fill}" opacity="0.85"/></marker>`

  const arrowDefs =
    `<defs>` +
    `<clipPath id="${uid}-plot-area"><rect x="${AXIS_GUTTER.left}" y="0" ` +
    `width="${layout.width - AXIS_GUTTER.left}" height="${layout.height - AXIS_GUTTER.bottom}"/></clipPath>` +
    arrow('ref', theme.reference, 7) +
    arrow('ref-lit', theme.reference, 11) +
    arrow('cite', theme.citing, 7) +
    arrow('cite-lit', theme.citing, 11) +
    // Plain ink for the paths between the surrounding works: the three hues
    // mean a work's relation to the seed, and these lines are about neither.
    arrow('link', theme.muted, 6) +
    arrow('link-lit', theme.muted, 10) +
    `</defs>`

  /**
   * One text element per mark, whether or not it is showing.
   *
   * A fixed pool rather than markup rebuilt on every wheel event: which labels
   * fit changes with the zoom, and swapping attributes on elements that already
   * exist is both faster and free of the flicker that tearing down a group and
   * building it again produces.
   */
  const shown = layout.nodes.filter((node) => node.label !== null)
  const labels = layout.nodes
    .map((_, slot) => {
      const node = shown[slot]
      return (
        `<text data-label="${slot}" x="${(node?.labelX ?? 0).toFixed(1)}" y="${(node?.labelY ?? 0).toFixed(1)}" ` +
        `font-size="10" fill="${theme.muted}" text-anchor="${node?.labelAnchor ?? 'middle'}" ` +
        `opacity="${node ? 0.9 : 0}" ` +
        `paint-order="stroke" stroke="${theme.surface}" stroke-width="3" stroke-linejoin="round">` +
        `${escapeXml(node?.label ?? '')}</text>`
      )
    })
    .join('')

  /**
   * How crowded the network is, 0 for not at all and 1 at the most its marks
   * shrink. A crowded field's discs let their neighbours show through and
   * wear thinner rings, so an overlap reads as two marks rather than one
   * shape; an uncrowded one is drawn exactly as before.
   */
  const crowding = Math.min(1, Math.max(0, (1 - (layout.markScale ?? 1)) / (1 - NETWORK_MIN_SCALE)))
  const discOpacity = crowding > 0 ? ` fill-opacity="${(1 - 0.3 * crowding).toFixed(2)}"` : ''
  // Number(toFixed) so an uncrowded plot writes "2" and "1.6", as it always has.
  const ringWidth = String(Number((2 - 0.8 * crowding).toFixed(2)))
  const collarGap = 2.6 - crowding
  const collarWidth = String(Number((1.6 - 0.6 * crowding).toFixed(2)))

  const marks = layout.nodes
    .map((node) => {
      const fill = hueFor(node, theme)
      const halo =
        node.role === 'seed' && layout.mode !== 'network'
          ? `<circle r="${(node.radius + 7).toFixed(1)}" fill="none" stroke="${fill}" ` +
            `stroke-width="1" opacity="0.35" pointer-events="none"/>`
          : ''

      /**
       * A collar in plain ink around work that is already filed.
       *
       * Outside the surface ring rather than instead of it: that ring is what
       * keeps overlapping marks countable, and spending it here would trade one
       * piece of information for another. Ink rather than a fourth hue, because
       * the three hues already mean role, and because "I have this" is a fact
       * about the reader rather than about the citation -- it should read in
       * greyscale, and it does.
       */
      const collar =
        node.itemID === null
          ? ''
          : `<circle r="${(node.radius + collarGap).toFixed(1)}" fill="none" stroke="${theme.muted}" ` +
            // Dashed when the match rests on a title rather than an id: filed,
            // probably, and worth checking before trusting.
            `stroke-width="${collarWidth}" ${node.match === 'probable' ? 'stroke-dasharray="2 2" ' : ''}` +
            `opacity="0.85" pointer-events="none"/>`

      // The geometry sits at the origin and the group carries the position, so
      // zoom moves the mark without resizing it. Litmaps' behaviour, and the
      // right one: a crowded middle needs the marks pulled apart, not enlarged.
      return (
        `<g data-mark="1" data-key="${escapeXml(node.key)}" data-at="${node.x.toFixed(1)},${node.y.toFixed(1)}" ` +
        `transform="translate(${node.x.toFixed(1)},${node.y.toFixed(1)})">` +
        halo +
        collar +
        // A hollow mark is its own hue in outline. The interior still answers
        // the pointer, or a ring would be clickable only along its edge.
        (node.hollow
          ? hollowCircle(node, fill)
          : `<circle r="${node.radius.toFixed(1)}" fill="${fill}"${discOpacity} stroke="${theme.surface}" ` +
            `stroke-width="${ringWidth}" `) +
        `data-key="${escapeXml(node.key)}" data-doi="${escapeXml(node.doi ?? '')}" ` +
        `data-item="${node.itemID ?? ''}" ` +
        // No <title>: the native tooltip would put the same title in a box at
        // the pointer while the label already carries it at the mark, and two
        // answers to one question is one too many.
        `style="cursor:pointer"/>` +
        gapNumber(node, fill) +
        `</g>`
      )
    })
    .join('')

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" ` +
    `width="100%" height="100%" role="img" ` +
    `aria-label="${escapeXml(text?.y ?? layout.yMetric)} against ` +
    `${escapeXml(text?.x ?? layout.xMetric)} for ${layout.nodes.length} works">` +
    arrowDefs +
    // The frame first, the plot over it. The numbers survive that order only
    // because the clip keeps the marks out of the gutters they live in -- which
    // is the whole reason the gutters are reserved.
    `<g data-role="axis">${yTickGroups}${xTickGroups}</g>` +
    `<g data-role="content" clip-path="url(#${uid}-plot-area)">` +
    `<g data-role="edges">${edges}${linkLines}</g><g data-role="marks">${marks}</g>` +
    `<g data-role="labels">${labels}</g></g></svg>`
  )
}
