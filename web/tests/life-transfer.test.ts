import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import { defaultLocalData } from '../src/local-data.ts'
import { createTransfer, mergeTransfer, parseHealthSource, parseTransfer, selectTransferCategories } from '../src/life-transfer.ts'

test('merges the frozen cross-client sample and makes a second import idempotent', async () => {
  const sample = parseTransfer(await readFile(new URL('../../shared/transfer/life-v1.example.json', import.meta.url), 'utf8'))
  const first = mergeTransfer(defaultLocalData(), sample)
  const second = mergeTransfer(first.candidate, sample)
  assert.equal(first.candidate.entries.length, 3)
  assert.equal(first.candidate.entries.find((entry) => entry.kind === 'sleep')?.amount, 480)
  assert.equal(first.candidate.life.plans.length, 1)
  assert.equal(first.candidate.life.occurrences[0].day, '2026-12-08')
  assert.equal(second.added, 0)
  assert.deepEqual(second.candidate, first.candidate)
})

test('preserves local conflicts and absent categories and requires explicit goal overwrite', () => {
  const local = defaultLocalData()
  local.life.plans.push({ id: 'same', day: '2026-12-09', title: '本机计划', done: false })
  const file = parseTransfer(JSON.stringify({ kind: 'yewuchen-life-transfer', version: 1, data: {
    plans: [{ id: 'same', day: '2026-12-09', title: '远端计划', done: true }],
    goals: { waterMl: 2500, sleepMinutes: 480, workoutMinutes: 30 },
  } }))
  const merged = mergeTransfer(local, file)
  assert.equal(merged.candidate.life.plans[0].title, '本机计划')
  assert.equal(merged.candidate.goals.waterMl, 2000)
  assert.equal(mergeTransfer(local, file, true).candidate.goals.waterMl, 2500)
  assert.equal(merged.conflicts.length, 2)
})

test('validates calendar dates and paired series categories before producing a candidate', () => {
  assert.throws(() => parseTransfer(JSON.stringify({ kind: 'yewuchen-life-transfer', version: 1, data: { series: [] } })), /一并迁移/)
  assert.throws(() => parseTransfer(JSON.stringify({ kind: 'yewuchen-life-transfer', version: 1, data: {
    plans: [{ id: 'bad', day: '2026-02-30', title: '错误日期', done: false }],
  } })), /无效/)
})

test('filters received categories and keeps paired occurrence data with its series', () => {
  const file = parseTransfer(JSON.stringify({ kind: 'yewuchen-life-transfer', version: 1, data: {
    goals: { waterMl: 2500, sleepMinutes: 480, workoutMinutes: 30 },
    series: [{ id: 'habit', title: '散步', kind: 'habit', startDay: '2026-12-01', endDay: '', weekdays: [1, 2, 3, 4, 5, 6, 7] }],
    occurrences: [],
    states: [],
  } }))
  const selected = selectTransferCategories(file, ['series'])
  assert.deepEqual(Object.keys(selected.data), ['series', 'occurrences'])
  assert.throws(() => selectTransferCategories(file, []), /至少选择一个接收类别/)
})

test('deduplicates health imports by stable source and keeps unresolved same-day sleep unchanged', () => {
  const source = parseHealthSource(JSON.stringify({ kind: 'yewuchen-health-source', version: 1, source: 'watch', records: [
    { sourceId: 'sleep-1', kind: 'sleep', day: '2026-12-09', amount: 480, start: '23:00', end: '07:00', label: '', zoneId: 'Asia/Shanghai' },
  ] }), 'watch-export')
  const file = { kind: 'yewuchen-life-transfer' as const, version: 1 as const, data: { health: source.entries } }
  const local = defaultLocalData()
  local.entries.push({ id: 'manual', kind: 'sleep', day: '2026-12-09', amount: 450, start: '23:30', end: '07:00', label: '' })
  assert.equal(mergeTransfer(local, file).added, 0)
  const chosen = mergeTransfer(local, file, false, { [source.entries[0].id]: 'manual' })
  assert.equal(chosen.candidate.entries[0].sourceId, 'sleep-1')
  assert.equal(mergeTransfer(chosen.candidate, file).added, 0)
  const exported = createTransfer(chosen.candidate, ['health'])
  assert.deepEqual(Object.keys(exported.data), ['health'])
  assert.equal(JSON.stringify(exported).includes('reminders'), false)
})

test('keeps same-day hand-entered workouts and can replace only the selected record', () => {
  const source = parseHealthSource(JSON.stringify({ kind: 'yewuchen-health-source', version: 1, source: 'watch', records: [
    { sourceId: 'walk-1', kind: 'workout', day: '2026-12-09', amount: 35, start: '', end: '', label: '户外步行' },
  ] }), 'watch-export')
  const file = { kind: 'yewuchen-life-transfer' as const, version: 1 as const, data: { health: source.entries } }
  const local = defaultLocalData()
  local.entries.push(
    { id: 'manual-a', kind: 'workout', day: '2026-12-09', amount: 20, start: '', end: '', label: '散步' },
    { id: 'manual-b', kind: 'workout', day: '2026-12-09', amount: 15, start: '', end: '', label: '拉伸' },
  )

  const kept = mergeTransfer(local, file)
  assert.equal(kept.candidate.entries.length, 3)
  assert.equal(kept.warnings.length, 1)
  assert.ok(kept.candidate.entries.some((entry) => entry.id === 'manual-a'))
  assert.ok(kept.candidate.entries.some((entry) => entry.id === 'manual-b'))

  const replaced = mergeTransfer(local, file, false, { [source.entries[0].id]: 'manual-b' })
  assert.equal(replaced.candidate.entries.length, 2)
  assert.ok(replaced.candidate.entries.some((entry) => entry.id === 'manual-a'))
  assert.ok(!replaced.candidate.entries.some((entry) => entry.id === 'manual-b'))
})
