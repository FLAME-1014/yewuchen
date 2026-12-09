import assert from 'node:assert/strict'
import test from 'node:test'
import { agendaFor, cookingStepAt, cookingStepCount, emptyLifeData, monthDays, setOccurrence, weekDays } from '../src/life-data.ts'

test('uses Monday through Sunday across year boundaries and all days of a leap month', () => {
  assert.deepEqual(weekDays('2027-01-01'), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'])
  assert.equal(monthDays('2028-02-11').length, 29)
})

test('completing Tuesday does not complete Thursday and single-day skips can be undone', () => {
  const life = emptyLifeData()
  life.series.push({ id: 'stretch', title: '拉伸', kind: 'habit', startDay: '2026-12-01', endDay: '2026-12-31', weekdays: [2, 4] })
  const completed = setOccurrence(life, 'stretch', '2026-12-08', 'done')
  assert.equal(agendaFor(completed, '2026-12-08')[0].status, 'done')
  assert.equal(agendaFor(completed, '2026-12-10')[0].status, 'pending')
  assert.deepEqual(agendaFor(completed, '2027-01-05'), [])
  const skipped = setOccurrence(completed, 'stretch', '2026-12-10', 'skipped')
  assert.equal(agendaFor(setOccurrence(skipped, 'stretch', '2026-12-10', 'pending'), '2026-12-10')[0].status, 'pending')
})

test('locates a persisted whole-meal step across ordered dishes', () => {
  const life = emptyLifeData()
  life.cooking = { id: 'meal-1', day: '2026-12-09', recipeIds: ['first', 'second'], step: 2, phase: 'cooking', mealSlot: '' }
  const recipes = [{ id: 'first', name: '第一道', steps: ['备料', '翻炒'] }, { id: 'second', name: '第二道', steps: ['煮汤'] }]
  assert.equal(cookingStepCount(life, recipes), 3)
  assert.equal(cookingStepAt(life, recipes, life.cooking.step)?.recipe.id, 'second')
  assert.equal(cookingStepAt(life, recipes, life.cooking.step)?.localStep, 0)
})
