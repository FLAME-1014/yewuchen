var state = require('../../utils/state');
var journalApi = require('../../utils/journal');
var trendsApi = require('../../utils/trends');

var METRICS = {
  meals: { label: '自炊', unit: '餐', overviewUnit: '餐' },
  water: { label: '饮水', unit: 'mL', overviewUnit: 'L / 有记录日均' },
  sleep: { label: '睡眠', unit: '小时', overviewUnit: '有记录日均' },
  sport: { label: '运动', unit: '分钟', overviewUnit: '分钟累计' }
};

function toast(message) { wx.showToast({ title: message || '统计读取失败', icon: 'none' }); }

function numberValue(value) {
  var number = Number(value);
  return isFinite(number) && number >= 0 ? number : 0;
}

function dateText(date) {
  var month = String(date.getMonth() + 1);
  var day = String(date.getDate());
  if (month.length < 2) { month = '0' + month; }
  if (day.length < 2) { day = '0' + day; }
  return date.getFullYear() + '-' + month + '-' + day;
}

function startOfWeek(day) {
  var date = new Date(day + 'T12:00:00');
  var offset = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - offset);
  return dateText(date);
}

function periodDates(anchor, period) {
  var result = [];
  var date;
  var count;
  var i;
  if (period === 'week') {
    date = new Date(startOfWeek(anchor) + 'T12:00:00');
    count = 7;
  } else {
    date = new Date(anchor.slice(0, 7) + '-01T12:00:00');
    count = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  }
  for (i = 0; i < count; i += 1) {
    var rowDate = new Date(date.getTime());
    rowDate.setDate(rowDate.getDate() + i);
    result.push(dateText(rowDate));
  }
  return result;
}

function valueFromTrend(row, metric) {
  var values = row && row.values ? row.values : row || {};
  if (metric === 'meals') { return numberValue(values.mealsCooked !== undefined ? values.mealsCooked : values.meals); }
  if (metric === 'water') { return numberValue(values.waterMl !== undefined ? values.waterMl : values.water); }
  if (metric === 'sleep') { return numberValue(values.sleepMinutes !== undefined ? values.sleepMinutes : values.sleep); }
  return numberValue(values.sportMinutes !== undefined ? values.sportMinutes : values.sport !== undefined ? values.sport : values.exercise);
}

function valueFromJournal(journal, day, metric) {
  var total = 0;
  var i;
  if (metric === 'meals') {
    var logs = journal.local && Array.isArray(journal.local.cooking) ? journal.local.cooking : [];
    for (i = 0; i < logs.length; i += 1) { if (logs[i].day === day) { total += 1; } }
    return total;
  }
  var entries = Array.isArray(journal.entries) ? journal.entries : [];
  var kind = metric === 'water' ? 'water' : metric === 'sleep' ? 'sleep' : 'sport';
  for (i = 0; i < entries.length; i += 1) {
    if (entries[i].day === day && entries[i].kind === kind) { total += numberValue(entries[i].amount); }
  }
  return total;
}

function formatAmount(metric, amount) {
  if (metric === 'sleep') { return (amount / 60).toFixed(1); }
  return String(Math.round(amount * 100) / 100);
}

function formatDailyAmount(metric, amount) {
  if (amount <= 0) { return '—'; }
  if (metric === 'water') { return (amount / 1000).toFixed(2).replace(/0$/, '').replace(/\.0$/, ''); }
  if (metric === 'sleep') { return (amount / 60).toFixed(1); }
  return String(Math.round(amount));
}

function formatSleepAverage(totalMinutes, days) {
  var average = Math.round(totalMinutes / days);
  var hours = Math.floor(average / 60);
  var minutes = average % 60;
  return minutes ? hours + ' 小时 ' + minutes + ' 分' : hours + ' 小时';
}

Page({
  data: {
    period: 'week', anchor: '', today: '', metric: 'meals', rangeLabel: '', canPrevious: false, canNext: false,
    metricLabel: '自炊', metricUnit: '餐', overviewValue: '0', overviewUnit: '餐', overviewDetail: '', summaryThrough: '',
    emptyText: '', totalValue: '0', activeDays: 0, days: [], monthCells: [], dailyRows: [], monthMode: false
  },

  onLoad: function () {
    var today = journalApi.dayKey(new Date());
    this.setData({ today: today, anchor: today });
  },

  onShow: function () {
    var tab = this.getTabBar && this.getTabBar();
    if (tab && tab.setData) { tab.setData({ selected: 3 }); }
    this.refresh();
  },

  refresh: function () {
    var result = state.readJournal();
    var journal;
    var trend;
    var dates;
    var rows = [];
    var chartRows = [];
    var cells = [];
    var rawDays = [];
    var max = 0;
    var total = 0;
    var active = 0;
    var day;
    var raw;
    var value;
    var i;
    var date;
    var dow;
    var start;
    var rangeLabel;
    var summaryThrough;
    var meta;
    var overviewValue;
    var overviewUnit;
    var overviewDetail;
    var emptyText;
    var today;
    if (!result || result.error || !result.journal) { toast(result && result.error ? result.error.message : '本机记录读取失败'); return; }
    journal = result.journal;
    today = journalApi.dayKey(new Date());
    day = this.data.anchor || today;
    if (day > today) { day = today; }
    try { trend = trendsApi.periodTrend(journal, day, this.data.period); }
    catch (error) { toast(error && error.message ? error.message : '统计汇总失败'); return; }
    rawDays = trend && Array.isArray(trend.days) ? trend.days : [];
    dates = periodDates(day, this.data.period);
    for (i = 0; i < dates.length; i += 1) {
      date = dates[i];
      raw = null;
      rawDays.some(function (item) { if (item && item.day === date) { raw = item; return true; } return false; });
      value = date > today ? 0 : raw ? valueFromTrend(raw, this.data.metric) : valueFromJournal(journal, date, this.data.metric);
      if (date <= today && raw && value === 0) { value = valueFromJournal(journal, date, this.data.metric); }
      if (value > max) { max = value; }
      total += value;
      if (value > 0) { active += 1; }
      rows.push({ day: date, value: value, displayValue: date > today ? '未到' : formatDailyAmount(this.data.metric, value), dayText: date.slice(5).replace('-', '.'),
        label: date === today ? '今天' : '周' + ['一', '二', '三', '四', '五', '六', '日'][(new Date(date + 'T12:00:00').getDay() + 6) % 7],
        disabled: date > today, listText: date > today ? '尚未到' : this.dailySummary(journal, date) });
    }
    for (i = 0; i < rows.length; i += 1) {
      value = rows[i].value;
      rows[i].height = max > 0 ? Math.max(6, Math.round(value * 112 / max)) : 6;
      rows[i].heatClass = value <= 0 ? 'heat-none' : value >= max * 0.6 ? 'heat-high' : 'heat-low';
      chartRows.push(rows[i]);
    }
    if (this.data.period === 'month') {
      start = new Date(day.slice(0, 7) + '-01T12:00:00');
      dow = (start.getDay() + 6) % 7;
      for (i = 0; i < dow; i += 1) { cells.push({ key: 'blank-' + i, day: '', value: 0 }); }
      for (i = 0; i < rows.length; i += 1) {
        cells.push({ key: rows[i].day, day: rows[i].day, value: rows[i].value, heatClass: rows[i].heatClass,
          disabled: rows[i].disabled, dayNumber: String(Number(rows[i].day.slice(8))) });
      }
    }
    meta = METRICS[this.data.metric] || METRICS.meals;
    if (this.data.period === 'week') {
      var rangeEnd = rows[rows.length - 1].day > today ? today : rows[rows.length - 1].day;
      rangeLabel = rows[0].day.slice(5).replace('-', '.') + ' — ' + rangeEnd.slice(5).replace('-', '.');
    }
    else { rangeLabel = day.slice(0, 4) + ' 年 ' + day.slice(5, 7) + ' 月'; }
    summaryThrough = rows.length && rows[rows.length - 1].day > today ? today : rows[rows.length - 1].day;
    overviewValue = formatAmount(this.data.metric, total);
    overviewUnit = meta.overviewUnit;
    if (this.data.metric === 'water') {
      overviewValue = active ? (total / active / 1000).toFixed(2).replace(/0$/, '').replace(/\.0$/, '') : '—';
      overviewDetail = '记录 ' + active + ' 天 · 累计 ' + Math.round(total) + ' mL';
    } else if (this.data.metric === 'sleep') {
      overviewValue = active ? formatSleepAverage(total, active) : '—';
      overviewDetail = '记录 ' + active + ' 天';
    } else if (this.data.metric === 'sport') {
      overviewValue = active ? String(Math.round(total)) : '—';
      overviewDetail = active ? '记录 ' + active + ' 天 · 按实际分钟合计' : '暂无运动记录';
    } else {
      overviewValue = String(Math.round(total));
      overviewDetail = '完成 ' + active + ' 天 · 多菜一餐只计一次';
    }
    overviewDetail += ' · 截至 ' + summaryThrough;
    emptyText = active ? '' : '本期间暂无' + meta.label + '记录。已到日期可点开查看或录入。';
    this.setData({
      anchor: day, today: today, metricLabel: meta.label, metricUnit: meta.unit, overviewUnit: overviewUnit, rangeLabel: rangeLabel,
      summaryThrough: summaryThrough,
      canPrevious: this.canMove(-1), canNext: this.canMove(1),
      overviewValue: overviewValue, overviewDetail: overviewDetail, emptyText: emptyText,
      totalValue: formatAmount(this.data.metric, total), activeDays: active,
      days: this.data.period === 'week' ? chartRows : [], monthCells: cells, dailyRows: chartRows, monthMode: this.data.period === 'month'
    });
  },

  dailySummary: function (journal, day) {
    var entries = Array.isArray(journal.entries) ? journal.entries : [];
    var count = entries.filter(function (entry) { return entry.day === day; }).length;
    var logs = journal.local && Array.isArray(journal.local.cooking) ? journal.local.cooking : [];
    var meals = logs.filter(function (entry) { return entry.day === day; }).length;
    return count || meals ? count + ' 条 · 自炊 ' + meals + ' 餐' : '未记录';
  },

  choosePeriod: function (event) {
    var period = event.currentTarget.dataset.period;
    if (period === this.data.period) { return; }
    this.setData({ period: period });
    this.refresh();
  },

  chooseMetric: function (event) {
    this.setData({ metric: event.currentTarget.dataset.metric });
    this.refresh();
  },

  canMove: function (delta) {
    var anchor = this.data.anchor;
    var today = journalApi.dayKey(new Date());
    var next;
    var date;
    if (this.data.period === 'week') {
      next = journalApi.shiftDay(anchor, delta * 7);
      return next >= '1900-01-01' && next <= today;
    }
    date = new Date(anchor.slice(0, 7) + '-01T12:00:00');
    date.setMonth(date.getMonth() + delta);
    next = dateText(date);
    return next.slice(0, 7) >= '1900-01' && next.slice(0, 7) <= today.slice(0, 7);
  },

  movePeriod: function (event) {
    var delta = Number(event.currentTarget.dataset.delta);
    var date;
    var next;
    if (!this.canMove(delta)) { return; }
    if (this.data.period === 'week') { next = journalApi.shiftDay(this.data.anchor, delta * 7); }
    else {
      date = new Date(this.data.anchor.slice(0, 7) + '-01T12:00:00');
      date.setMonth(date.getMonth() + delta);
      next = dateText(date);
    }
    this.setData({ anchor: next });
    this.refresh();
  },

  openHistory: function (event) {
    var day = event.currentTarget.dataset.day;
    if (!day || day > this.data.today) { return; }
    wx.navigateTo({ url: '/pages/history/index?day=' + encodeURIComponent(day) });
  }
});
