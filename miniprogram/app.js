var state = require('./utils/state');

App({
  globalData: {
    appName: '贪狼化忌',
    catalogSource: 'local-synthetic',
    storageError: null,
  },

  onLaunch: function () {
    var result;
    try {
      result = state.readJournal();
    } catch (error) {
      result = {
        error: {
          code: 'read-failed',
          message: error && error.message ? error.message : '本机记录读取失败，请重试。',
        },
      };
    }

    this.globalData.storageError = result && result.error ? result.error : null;
    if (this.globalData.storageError && typeof wx !== 'undefined' && wx && typeof wx.showToast === 'function') {
      wx.showToast({ title: this.globalData.storageError.message, icon: 'none', duration: 3000 });
    }
  },

  onShow: function () {
    // 后台停留期间 wx Storage 可能恢复，回前台时重新严格读取并刷新全局提示。
    var result = state.readJournal();
    this.globalData.storageError = result && result.error ? result.error : null;
  },
});
