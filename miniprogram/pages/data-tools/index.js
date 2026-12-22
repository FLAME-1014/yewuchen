var transfer = require('../../utils/transfer');

var CATEGORY_LABELS = [
  { key: 'goals', label: '每日目标' },
  { key: 'health', label: '饮水、睡眠与运动' },
  { key: 'plans', label: '单次计划' },
  { key: 'series', label: '重复规则与发生记录' },
  { key: 'states', label: '心情、精力与短记' }
];

function toast(message) { wx.showToast({ title: message || '操作失败，请重试', icon: 'none', duration: 2600 }); }
function errorText(error) {
  if (!error) { return '本机数据工具操作失败，请重试'; }
  if (error.code === 'file-failed' || error.errMsg || error.errCode !== undefined) { return transfer.errorMessage(error); }
  return error.message || '本机数据工具操作失败，请重试';
}
function chooseJsonFile() {
  return new Promise(function (resolve, reject) {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json'],
      success: function (result) {
        var file = result && result.tempFiles && result.tempFiles[0];
        if (!file) { reject({ code: 'file-invalid', message: '没有选择文件' }); return; }
        resolve({ path: file.path, name: file.name, size: file.size });
      },
      fail: function (error) {
        var message = String(error && error.errMsg || '').toLowerCase();
        if (message.indexOf('cancel') >= 0) { reject({ code: 'cancelled', cancelled: true }); return; }
        reject(error);
      }
    });
  });
}

Page({
  data: {
    lifeExportOptions: CATEGORY_LABELS.map(function (item) { return { key: item.key, label: item.label, checked: true }; }),
    lifeImportOptions: [],
    fileBusy: false,
    exportName: '',
    previewKind: '',
    previewTitle: '',
    previewSummary: '',
    previewRows: [],
    previewDetails: [],
    previewCounts: '',
    previewWarning: '',
    previewCanApply: false,
    confirmChecked: false,
    previewHasGoals: false,
    recoveryWarning: ''
  },

  onLoad: function () {
    this._pendingLifeDocument = null;
    this._pendingLifeBase = null;
    this._lifeSelection = null;
    this._pendingBackup = null;
    this._pendingLifePersonalSnapshot = null;
    var recovery = transfer.recoverPendingTransaction();
    this.setData({ recoveryWarning: recovery.ok ? '' : (recovery.error && recovery.error.message || '本机资料正在等待恢复，请勿继续导入') });
  },

  toggleExportCategory: function (event) {
    var key = event.currentTarget.dataset.key;
    var next = this.data.lifeExportOptions.map(function (item) {
      return item.key === key ? Object.assign({}, item, { checked: !item.checked }) : item;
    });
    this.setData({ lifeExportOptions: next, exportName: '' });
  },

  exportBackup: function () {
    var page = this;
    if (this.data.fileBusy) { return; }
    var snapshot;
    var document;
    try {
      snapshot = transfer.captureLocalSnapshot();
      document = transfer.makeBackupDocument(snapshot.journal, snapshot.personal);
    } catch (error) { toast(errorText(error)); return; }
    this.setData({ fileBusy: true, exportName: '' });
    transfer.writeExportToSandbox('backup', document).then(function (path) {
      var name = path.split('/').pop();
      page.setData({ exportName: name });
      wx.showToast({ title: '完整备份已保存到小程序沙盒', icon: 'success', duration: 2400 });
    }).catch(function (error) { toast(errorText(error)); }).then(function () { page.setData({ fileBusy: false }); });
  },

  exportLife: function () {
    var page = this;
    if (this.data.fileBusy) { return; }
    var selected = {};
    this.data.lifeExportOptions.forEach(function (item) { selected[item.key] = item.checked; });
    var snapshot;
    try { snapshot = transfer.captureLocalSnapshot(); }
    catch (error) { toast(errorText(error)); return; }
    var document;
    try { document = transfer.makeLifeTransfer(snapshot.journal, selected); }
    catch (error) { toast(errorText(error)); return; }
    this.setData({ fileBusy: true, exportName: '' });
    transfer.writeExportToSandbox('life', document).then(function (path) {
      page.setData({ exportName: path.split('/').pop() });
      wx.showToast({ title: 'life-v1 已保存到小程序沙盒', icon: 'success', duration: 2400 });
    }).catch(function (error) { toast(errorText(error)); }).then(function () { page.setData({ fileBusy: false }); });
  },

  importBackup: function () {
    var page = this;
    if (this.data.fileBusy) { return; }
    this.setData({ fileBusy: true });
    chooseJsonFile().then(function (file) {
      page.setData({ previewWarning: '' });
      return transfer.readJsonFile(file).then(function (content) {
        var backup = transfer.validateBackup(content);
        var current = transfer.captureLocalSnapshot();
        page._pendingBackup = transfer.previewBackupRestore(current.journal, backup, current);
        page._pendingLifeDocument = null;
        page._pendingLifeBase = null;
        page._lifeSelection = null;
        page.renderBackupPreview();
      });
    }).catch(function (error) {
      if (!error || !error.cancelled) { toast(errorText(error)); }
    }).then(function () { page.setData({ fileBusy: false }); });
  },

  importLife: function () {
    var page = this;
    if (this.data.fileBusy) { return; }
    this.setData({ fileBusy: true });
    chooseJsonFile().then(function (file) {
      page.setData({ previewWarning: '' });
      return transfer.readJsonFile(file).then(function (content) {
        var document = transfer.validateLifeTransfer(content, { allowConflictingSources: true });
        var current = transfer.captureLocalSnapshot();
        var selected = {};
        CATEGORY_LABELS.forEach(function (item) { selected[item.key] = Object.prototype.hasOwnProperty.call(document.data, item.key); });
        page._pendingBackup = null;
        page._pendingLifeDocument = document;
        page._pendingLifeBase = current.journal;
        page._pendingLifePersonalSnapshot = current.personalSnapshot;
        page._lifeSelection = selected;
        page.renderLifePreview();
      });
    }).catch(function (error) {
      if (!error || !error.cancelled) { toast(errorText(error)); }
    }).then(function () { page.setData({ fileBusy: false }); });
  },

  renderBackupPreview: function () {
    var preview = this._pendingBackup;
    if (!preview) { return; }
    this.setData({ previewKind: 'backup', previewTitle: '完整备份覆盖预览', previewSummary: preview.summary,
      previewRows: preview.rows, previewDetails: [], previewCounts: '备份版本 v' + preview.sourceVersion,
      previewWarning: '', previewCanApply: true, confirmChecked: false, previewHasGoals: false });
  },

  renderLifePreview: function () {
    if (!this._pendingLifeDocument || !this._pendingLifeBase) { return; }
    var selectedCount = CATEGORY_LABELS.filter(function (item) {
      return this._lifeSelection[item.key] && Object.prototype.hasOwnProperty.call(this._pendingLifeDocument.data, item.key);
    }, this).length;
    if (!selectedCount) {
      this._pendingLifePreview = null;
      this.setData({ previewKind: 'life', previewTitle: 'life-v1 合并预览',
        previewSummary: '请至少选择一类文件中提供的资料。', previewCounts: '', previewRows: [], previewDetails: [],
        previewWarning: '', previewCanApply: false, confirmChecked: false, previewHasGoals: false });
      return;
    }
    var preview;
    try { preview = transfer.previewLifeTransfer(this._pendingLifeBase, this._pendingLifeDocument, this._lifeSelection, this._pendingLifePersonalSnapshot); }
    catch (error) { toast(errorText(error)); return; }
    var options = CATEGORY_LABELS.map(function (item) {
      return { key: item.key, label: item.label, available: Object.prototype.hasOwnProperty.call(this._pendingLifeDocument.data, item.key),
        checked: !!this._lifeSelection[item.key] };
    }, this);
    this._pendingLifePreview = preview;
    this.setData({ previewKind: 'life', previewTitle: 'life-v1 合并预览',
      previewSummary: '合并后新增 ' + preview.added + ' 项；相同内容跳过 ' + preview.duplicates + ' 项；冲突保留本机 ' + preview.conflicts + ' 项。',
      previewCounts: preview.conflictDays.length ? '涉及日期：' + preview.conflictDays.join('、') : '本次不会删除本机记录。',
      previewRows: [], previewDetails: preview.details, lifeImportOptions: options,
      previewWarning: '', previewCanApply: true, confirmChecked: false,
      previewHasGoals: !!this._lifeSelection.goals && Object.prototype.hasOwnProperty.call(this._pendingLifeDocument.data, 'goals') });
  },

  renderLifeImportPreview: function () { this.renderLifePreview(); },

  toggleImportCategory: function (event) {
    var key = event.currentTarget.dataset.key;
    var option = this.data.lifeImportOptions.filter(function (item) { return item.key === key; })[0];
    if (!option || !option.available) { return; }
    this._lifeSelection[key] = !this._lifeSelection[key];
    this.renderLifePreview();
  },

  toggleConfirm: function () { this.setData({ confirmChecked: !this.data.confirmChecked, previewWarning: '' }); },

  confirmImport: function () {
    var page = this;
    if (!this.data.previewKind || !this.data.confirmChecked || !this.data.previewCanApply || this.data.fileBusy) {
      if (!this.data.confirmChecked) { toast('请先勾选确认项并核对预览'); }
      else if (!this.data.previewCanApply) { toast('请至少选择一类可导入资料'); }
      return;
    }
    var kind = this.data.previewKind;
    var warning = kind === 'backup' ? '将用所选完整备份替换上方列出的本机资料。菜谱照片图片不在备份中，恢复后对应菜谱和草稿不含原照片文件。操作前会先备份当前 Journal。' :
      (this._lifeSelection && this._lifeSelection.goals ? '将合并所选生活资料；同标识冲突保留本机。若选择每日目标，还需再完成一次单独确认。' :
        '将合并所选生活资料；相同内容会跳过、冲突保留本机。操作前会先备份当前 Journal。');
    this.setData({ fileBusy: true });
    wx.showModal({ title: kind === 'backup' ? '确认覆盖并恢复？' : '确认导入所选资料？', content: warning,
      confirmText: kind === 'backup' ? '覆盖并恢复' : '确认导入', confirmColor: kind === 'backup' ? '#9c3d2b' : '#24567e',
      success: function (modal) {
        if (!modal.confirm) {
          page.setData({ fileBusy: false, confirmChecked: false, previewWarning: '已取消，本机资料未更改' });
          return;
        }
        if (kind === 'life' && page._lifeSelection && page._lifeSelection.goals) {
          page.confirmGoalsImport();
          return;
        }
        page.applyConfirmedImport(kind);
      },
      fail: function (error) { page.setData({ fileBusy: false, confirmChecked: false, previewWarning: errorText(error) }); }
    });
  },

  confirmGoalsImport: function () {
    var page = this;
    wx.showModal({ title: '单独确认替换每日目标',
      content: '本次 life-v1 文件包含饮水、睡眠和运动目标。确认后将单独替换本机三项目标；取消则本机 Journal、菜谱和草稿均不写入。',
      confirmText: '替换本机目标', cancelText: '取消', confirmColor: '#9c3d2b',
      success: function (modal) {
        if (!modal.confirm) {
          page.setData({ fileBusy: false, confirmChecked: false, previewWarning: '目标替换已取消，本机资料未更改' });
          return;
        }
        page.applyConfirmedImport('life');
      },
      fail: function (error) { page.setData({ fileBusy: false, confirmChecked: false, previewWarning: errorText(error) }); }
    });
  },

  applyConfirmedImport: function (kind) {
    var result = kind === 'backup' ? transfer.applyBackupPreview(this._pendingBackup) : transfer.applyLifePreview(this._pendingLifePreview);
    this.setData({ fileBusy: false });
    if (!result || !result.ok) {
      this.setData({ confirmChecked: false, previewWarning: result && result.error ? result.error.message : '导入失败，本机资料保持不变，请重新预览' });
      return;
    }
    this.clearPreview();
    if (result.error) { this.setData({ recoveryWarning: result.error.message }); }
    wx.showToast({ title: kind === 'backup' ? '本机资料已恢复' : '生活资料已合并', icon: 'success' });
  },

  clearPreview: function () {
    this._pendingBackup = null;
    this._pendingLifeDocument = null;
    this._pendingLifeBase = null;
    this._pendingLifePersonalSnapshot = null;
    this._pendingLifePreview = null;
    this._lifeSelection = null;
    this.setData({ previewKind: '', previewTitle: '', previewSummary: '', previewRows: [], previewDetails: [],
      previewCounts: '', previewWarning: '', previewCanApply: false, confirmChecked: false, previewHasGoals: false, lifeImportOptions: [] });
  },

  cancelPreview: function () { this.clearPreview(); }
});
