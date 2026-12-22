var state = require('../../utils/state');
var storageApi = require('../../utils/storage');
var journalApi = require('../../utils/journal');
var account = require('../../utils/account');

function toast(message) { wx.showToast({ title: message || '设置保存失败', icon: 'none' }); }

Page({
  data: { waterGoalMl: '2000', sleepGoalMinutes: '480', workoutGoalMinutes: '30', clearStep: 0, clearText: '',
    accountSummary: '登录与注册暂未开放', goalsReady: false, error: '' },

  onShow: function () {
    var session = account.repository.sessionState();
    var service = account.repository.serviceStatus();
    this.setData({ accountSummary: session.phase === 'signed-in' ? session.user.username : service.ready ? '未登录' : '登录与注册暂未开放' });
    this.refresh();
  },

  refresh: function () {
    var result = state.readJournal();
    var local;
    if (!result || result.error || !result.journal) {
      this.setData({ goalsReady: false, error: result && result.error ? result.error.message : '本机记录读取失败，请重试' }); return;
    }
    local = result.journal.local || {};
    this.setData({ waterGoalMl: String(local.waterGoalMl || 2000), sleepGoalMinutes: String(local.sleepGoalMinutes || 480),
      workoutGoalMinutes: String(local.workoutGoalMinutes || 30), goalsReady: true, error: '' });
  },

  inputGoal: function (event) { var field = event.currentTarget.dataset.field; var data = {}; data[field] = event.detail.value; this.setData(data); },

  saveGoals: function () {
    if (!this.data.goalsReady) { return; }
    var water = Number(this.data.waterGoalMl);
    var sleep = Number(this.data.sleepGoalMinutes);
    var sport = Number(this.data.workoutGoalMinutes);
    var result;
    if (!isFinite(water) || water < 100 || water > 10000 || Math.floor(water) !== water ||
      !isFinite(sleep) || sleep < 240 || sleep > 720 || Math.floor(sleep) !== sleep || sleep % 30 !== 0 ||
      !isFinite(sport) || sport < 10 || sport > 120 || Math.floor(sport) !== sport || sport % 5 !== 0) {
      toast('请填写有效的目标数值'); return;
    }
    result = state.updateJournal(function (journal) {
      if (!journal.local) { journal.local = journalApi.newJournal().local; }
      journal.local.waterGoalMl = water;
      journal.local.sleepGoalMinutes = sleep;
      journal.local.workoutGoalMinutes = sport;
      return journal;
    });
    if (!result || !result.ok) { toast(result && result.error ? result.error.message : '保存失败，可重试'); return; }
    wx.showToast({ title: '目标已保存', icon: 'success' });
  },

  goAccount: function () { wx.navigateTo({ url: '/pages/account/index' }); },
  goRecipes: function () { wx.navigateTo({ url: '/pages/personal-recipes/index' }); },
  goLife: function () { wx.navigateTo({ url: '/pages/life/index' }); },
  goReminders: function () { wx.navigateTo({ url: '/pages/reminders/index' }); },
  goDataTools: function () { wx.navigateTo({ url: '/pages/data-tools/index' }); },
  back: function () { if (getCurrentPages().length > 1) { wx.navigateBack(); } else { wx.switchTab({ url: '/pages/today/index' }); } },

  beginClear: function () {
    var page = this;
    wx.showModal({ title: '清空生活与餐食记录', content: '删除本机健康、生活、计划、提醒、收藏及餐食采购记录，目标恢复默认。个人菜谱、草稿、照片和账号保留。删除后无法恢复。',
      confirmText: '继续', confirmColor: '#9c3d2b', success: function (result) {
        if (result.confirm) { page.setData({ clearStep: 1, clearText: '' }); }
      }
    });
  },

  inputClearText: function (event) { this.setData({ clearText: event.detail.value }); },

  confirmClear: function () {
    var page = this;
    if (String(this.data.clearText || '').trim() !== '清空') { toast('请输入“清空”以继续'); return; }
    wx.showModal({ title: '最后确认', content: '确认永久清空本机生活与餐食记录并恢复默认目标？个人菜谱、草稿、照片和账号保留。', confirmText: '清空记录', confirmColor: '#9c3d2b',
      success: function (modal) {
        var primary;
        var backup;
        var result;
        if (!modal.confirm) { page.setData({ clearStep: 0, clearText: '' }); return; }
        try {
          storageApi.remove('journal.v3.backup');
          storageApi.remove('journal.v3');
          primary = storageApi.read('journal.v3', null);
          backup = storageApi.read('journal.v3.backup', null);
          if (primary !== null || backup !== null) { throw new Error('本机资料清理失败'); }
          result = state.readJournal();
          if (!result || result.error || !result.journal) { throw new Error(result && result.error ? result.error.message : '本机资料已清理，但新记录库未能初始化'); }
          page.setData({ clearStep: 0, clearText: '', waterGoalMl: String(result.journal.local.waterGoalMl),
            sleepGoalMinutes: String(result.journal.local.sleepGoalMinutes), workoutGoalMinutes: String(result.journal.local.workoutGoalMinutes) });
          wx.showToast({ title: '本机资料已清空', icon: 'success' });
        } catch (error) { toast(error && error.message ? error.message : '本机资料清理失败'); }
      },
      fail: function () {
        page.setData({ clearStep: 0, clearText: '' });
        toast('清理确认未完成，本机资料未更改');
      }
    });
  },

  cancelClear: function () { this.setData({ clearStep: 0, clearText: '' }); }
});
