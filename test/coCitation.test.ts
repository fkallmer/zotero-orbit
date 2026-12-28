import assert from 'node:assert/strict'
import { test } from 'node:test'

import { COCITATION_MIN_SHARED, joinRanked, pickCoCited, rankCoCited } from '../src/modules/coCitation.core.ts'
import { buildCitingBibliographiesUrl } from '../src/modules/openAlexClient.core.ts'

const citer = (openAlexId: string, ...referencedWorks: string[]) => ({ openAlexId, referencedWorks })

test('counts how many citing works cite each other work, most shared first', () => {
  const ranked = rankCoCited(
    'W1',
    [citer('C1', 'W1', 'A', 'B'), citer('C2', 'W1', 'A', 'B'), citer('C3', 'W1', 'A')],
    [],
    { minShared: 2 },
  )
  assert.deepEqual(ranked, [
    { openAlexId: 'A', shared: 3 },
    { openAlexId: 'B', shared: 2 },
  ])
})

test('drops what is shared too rarely to mean anything', () => {
  // Measured: at two, a single pair of off-topic citing papers fills the list.
  assert.equal(COCITATION_MIN_SHARED, 3)
  const ranked = rankCoCited('W1', [citer('C1', 'A', 'B'), citer('C2', 'A', 'B'), citer('C3', 'A')])
  assert.deepEqual(ranked, [{ openAlexId: 'A', shared: 3 }])
})

test('leaves out the seed, its own references and the citing works themselves', () => {
  const ranked = rankCoCited(
    'https://openalex.org/W1',
    [citer('C1', 'W1', 'R', 'C2', 'X'), citer('C2', 'W1', 'R', 'X'), citer('C3', 'W1', 'R', 'C2', 'X')],
    ['https://openalex.org/R'],
    { minShared: 2 },
  )
  assert.deepEqual(ranked, [{ openAlexId: 'X', shared: 3 }])
})

test('counts a citing work once, even when its list names a work twice', () => {
  const ranked = rankCoCited('W1', [citer('C1', 'A', 'A', 'a'), citer('C2', 'B')], [], { minShared: 1 })
  assert.deepEqual(ranked, [
    { openAlexId: 'A', shared: 1 },
    { openAlexId: 'B', shared: 1 },
  ])
})

test('breaks ties the same way every time and stops at the limit', () => {
  const citing = [citer('C1', 'Z', 'M', 'A'), citer('C2', 'Z', 'M', 'A')]
  assert.deepEqual(
    rankCoCited('W1', citing, [], { minShared: 2, limit: 2 }).map((c) => c.openAlexId),
    ['A', 'M'],
  )
  assert.deepEqual(rankCoCited('W1', [...citing].reverse(), [], { minShared: 2, limit: 2 }), [
    { openAlexId: 'A', shared: 2 },
    { openAlexId: 'M', shared: 2 },
  ])
})

test('finds nothing when no work cites the seed', () => {
  assert.deepEqual(rankCoCited('W1', []), [])
})

test('asks for the bibliographies of the most-cited citing works, ids only', () => {
  const url = new URL(buildCitingBibliographiesUrl('https://openalex.org/W1979816828', 200))
  assert.equal(url.searchParams.get('filter'), 'cites:W1979816828')
  assert.equal(url.searchParams.get('select'), 'id,referenced_works')
  assert.equal(url.searchParams.get('per-page'), '200')
  assert.equal(url.searchParams.get('sort'), 'cited_by_count:desc')
})

test('puts the resolved works back in rank order and drops what OpenAlex no longer knows', () => {
  const joined = joinRanked(
    [
      { openAlexId: 'W2', shared: 9 },
      { openAlexId: 'W1', shared: 5 },
      { openAlexId: 'W3', shared: 4 },
    ],
    [
      { openAlexId: 'W1', title: 'one' },
      { openAlexId: 'https://openalex.org/w2', title: 'two' },
    ],
  )
  assert.deepEqual(
    joined.map((work) => [work.title, work.shared]),
    [
      ['two', 9],
      ['one', 5],
    ],
  )
})

const work = (title: string, doi: string | null = null) => ({ title, doi })

test('draws no second record of a work already on the plot, nor two records of one candidate', () => {
  // OpenAlex holds some papers twice: AlexNet appeared three times among the
  // candidates for ResNet, once under the id the seed's reference list uses.
  const onPlot = [{ key: '10.1/alexnet', title: 'ImageNet classification with deep convolutional neural networks' }]
  const picked = pickCoCited(
    [
      work('ImageNet Classification with Deep Convolutional Neural Networks', '10.1/other-alexnet'),
      work('Adam: A Method for Stochastic Optimization', '10.1/adam'),
      work('Adam: a method for stochastic optimization.', '10.1/adam-preprint'),
      // The plot's own key is the DOI, in any case.
      work('Some other title for the same DOI entirely', '10.1/ALEXNET'),
    ],
    onPlot,
  )
  assert.deepEqual(
    picked.map((w) => w.doi),
    ['10.1/adam'],
  )
})

test('stops at the limit, counting only what it draws', () => {
  const works = ['first', 'second', 'third', 'fourth'].map((n) => work(`A paper called the ${n} one`, `10.1/${n}`))
  const picked = pickCoCited(works, [{ key: '10.1/first', title: null }], 2)
  assert.deepEqual(
    picked.map((w) => w.doi),
    ['10.1/second', '10.1/third'],
  )
})

test('compares short generic titles by key only', () => {
  const picked = pickCoCited([work('Introduction', '10.1/b')], [{ key: '10.1/a', title: 'Introduction' }])
  assert.equal(picked.length, 1)
})
