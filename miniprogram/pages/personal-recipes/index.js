var recipes = require('../../utils/personal-recipes');

Page({
  data: { items: [], selected: null, error: '', readError: false, photoErrors: {}, mode: 'list', busy: false },

  onLoad: function (options) { this.recipeId = options && options.id ? options.id : ''; },
  onShow: function () { this.refresh(); },

  refresh: function () {
    this.setData({ selected: null, mode: 'list', error: '', readError: false, photoErrors: {} });
    var result = recipes.listRecipes();
    if (result.error) { this.setData({ error: result.error, readError: true, items: [] }); return; }
    var selected = null;
    if (this.recipeId) {
      var found = recipes.getRecipe(this.recipeId);
      if (found.error) { this.setData({ error: found.error, readError: true, items: result.recipes, selected: null, mode: 'list' }); return; }
      selected = found.recipe;
      if (!selected) { this.recipeId = ''; wx.showToast({ title: '菜谱已删除或不存在', icon: 'none' }); }
    }
    this.setData({ items: result.recipes, selected: selected, mode: selected ? 'detail' : 'list', error: '' });
  },

  openRecipe: function (event) {
    var item = this.data.items[event.currentTarget.dataset.index];
    if (item) { wx.navigateTo({ url: '/pages/personal-recipes/index?id=' + encodeURIComponent(item.id) }); }
  },

  newRecipe: function () { if (!this.data.readError) { wx.navigateTo({ url: '/pages/recipe-edit/index' }); } },
  editRecipe: function () { if (this.data.selected) { wx.navigateTo({ url: '/pages/recipe-edit/index?id=' + encodeURIComponent(this.data.selected.id) }); } },

  removeRecipe: function () {
    var page = this;
    if (!this.data.selected || this.data.busy) { return; }
    this.setData({ busy: true });
    wx.showModal({ title: '删除本机菜谱', content: '此菜谱和本机照片会从本设备移除。此操作无法撤销。', confirmText: '删除菜谱', confirmColor: '#a04029',
      success: function (modal) {
        page.setData({ busy: false });
        if (!modal.confirm) { return; }
        var result = recipes.deleteRecipe(page.data.selected.id);
        if (!result.ok) { page.setData({ error: result.error }); return; }
        var removedDraft = recipes.removeDraft(page.data.selected.id);
        if (result.recipe.photoPath && typeof wx.getFileSystemManager === 'function') {
          try {
            wx.getFileSystemManager().removeSavedFile({ filePath: result.recipe.photoPath,
              fail: function () { wx.showToast({ title: '菜谱已删，照片文件未能移除', icon: 'none' }); } });
          } catch (error) { wx.showToast({ title: '菜谱已删，照片文件未能移除', icon: 'none' }); }
        }
        page.recipeId = '';
        page.refresh();
        wx.showToast({ title: removedDraft.ok ? '本机菜谱已删除' : '菜谱已删除，草稿清理失败', icon: removedDraft.ok ? 'success' : 'none' });
      },
      fail: function () { page.setData({ busy: false, error: '删除确认未能打开，菜谱与照片均未更改，请重试。' }); }
    });
  },

  photoFailed: function (event) {
    var errors = Object.assign({}, this.data.photoErrors);
    errors[event.currentTarget.dataset.id] = true;
    this.setData({ photoErrors: errors });
  },

  goAccount: function () { wx.navigateTo({ url: '/pages/account/index' }); },
  back: function () { if (getCurrentPages().length > 1) { wx.navigateBack(); } else { wx.switchTab({ url: '/pages/recipes/index' }); } },
  openMainRecipes: function () { wx.switchTab({ url: '/pages/recipes/index' }); }
});
