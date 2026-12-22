var assert = require('assert');
var journal = require('../utils/journal');
module.exports = [
  {
    name: '日期格式、闰日和跨夜睡眠',
    run: function () {
      assert.strictEqual(journal.dayKey(new Date(2024, 1, 29, 12)), '2024-02-29');
      assert.strictEqual(journal.validDay('2024-02-29'), true);
      assert.strictEqual(journal.validDay('2025-02-29'), false);
      assert.strictEqual(journal.shiftDay('2024-02-28', 1), '2024-02-29');
      assert.strictEqual(journal.sleepMinutes('2026-12-20', '23:00', '07:00'), 480);
    }
  },
  {
    name: '损坏数据 normalize 丢弃坏记录并钳制份数及阶段',
    run: function () {
      var raw = journal.newJournal();
      raw.entries = [
        { id: 'ok', day: '2026-12-20', kind: 'water', amount: 250, label: '', start: '', end: '' },
        { id: 'bad', day: '2026-02-30', kind: 'water', amount: 250, label: '', start: '', end: '' }
      ];
      raw.meals = [{ id: 'm1', day: '2026-12-20', selected: ['one'],
        selections: [{ recipeId: 'one', servings: 13 }], items: [], bought: [], cards: [], step: -1, phase: 'broken' },
      { id: 'm2', day: 'not-a-day', selected: [], items: [], bought: [], cards: [], step: 0, phase: 'pick' }];
      var result = journal.normalize(raw);
      assert.strictEqual(journal.validate(result), true);
      assert.strictEqual(result.entries.length, 1);
      assert.strictEqual(result.meals.length, 1);
      assert.strictEqual(result.meals[0].selections[0].servings, 12);
      assert.strictEqual(result.meals[0].phase, 'pick');
      assert.strictEqual(result.meals[0].step, 0);
      assert.strictEqual(journal.normalize('{bad json').version, 3);
    }
  }
];
