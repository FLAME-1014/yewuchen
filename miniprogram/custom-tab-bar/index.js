var storage = require('../utils/storage');

Component({
  data: {
    visible: false,
    selected: 0,
    tabs: [
      { path: '/pages/today/index', label: '今日', icon: 'today' },
      { path: '/pages/recipes/index', label: '食谱', icon: 'recipes' },
      { path: '/pages/shopping/index', label: '采购', icon: 'shopping' },
      { path: '/pages/stats/index', label: '统计', icon: 'stats' }
    ]
  },
  lifetimes: {
    attached: function () { this.syncWelcomeVisibility(); }
  },
  pageLifetimes: {
    show: function () { this.syncWelcomeVisibility(); }
  },
  methods: {
    syncWelcomeVisibility: function () {
      var visible = false;
      try { visible = storage.readStrict('onboarding-complete', null) === true; } catch (error) {}
      this.setData({ visible: visible });
    },
    switchTab: function (event) {
      if (!this.data.visible) { return; }
      var index = Number(event.currentTarget.dataset.index);
      var tab = this.data.tabs[index];
      if (!tab || index === this.data.selected) { return; }
      wx.switchTab({
        url: tab.path,
        fail: function () {
          wx.showToast({ title: '暂时无法打开页面，请重试', icon: 'none' });
        }
      });
    }
  }
});
