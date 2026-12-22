var account = require('../../utils/account');
var repository = account.repository;

Page({
  data: { register: false, username: '', secret: '', confirm: '', invite: '', currentPassword: '', newPassword: '',
    securityAction: '', busy: false, error: '', fieldError: '', session: null, service: null },

  onShow: function () {
    this.operationVersion = (this.operationVersion || 0) + 1;
    var status = repository.serviceStatus();
    var session = repository.sessionState();
    this.setData({ service: status, session: session, error: session.message || '', fieldError: '', secret: '', confirm: '',
      invite: '', currentPassword: '', newPassword: '', securityAction: '', busy: false, confirmingDelete: false });
  },

  onHide: function () {
    this.operationVersion = (this.operationVersion || 0) + 1;
    if (typeof repository.cancelPendingAuth === 'function') { repository.cancelPendingAuth(); }
    this.setData({ secret: '', confirm: '', invite: '', currentPassword: '', newPassword: '', busy: false, confirmingDelete: false });
  },

  onUnload: function () {
    this.operationVersion = (this.operationVersion || 0) + 1;
    if (typeof repository.cancelPendingAuth === 'function') { repository.cancelPendingAuth(); }
  },

  inputField: function (event) {
    var field = event.currentTarget.dataset.field;
    var patch = {}; patch[field] = event.detail.value;
    patch.error = ''; patch.fieldError = '';
    this.setData(patch);
  },

  selectMode: function (event) {
    if (this.data.busy) { return; }
    this.setData({ register: event.currentTarget.dataset.mode === 'register', error: '', fieldError: '', secret: '', confirm: '', invite: '' });
  },

  openSecurity: function (event) {
    if (this.data.busy) { return; }
    var action = event.currentTarget.dataset.action;
    this.operationVersion = (this.operationVersion || 0) + 1;
    this.setData({ securityAction: action, currentPassword: '', newPassword: '', confirm: '', error: '', fieldError: '' });
  },

  closeSecurity: function () {
    if (this.data.busy) { return; }
    this.operationVersion = (this.operationVersion || 0) + 1;
    this.setData({ securityAction: '', currentPassword: '', newPassword: '', confirm: '', error: '', fieldError: '' });
  },

  unavailableAction: function (event) {
    if (this.data.busy) { return; }
    var action = event.currentTarget.dataset.action;
    this.operationVersion = (this.operationVersion || 0) + 1;
    var version = this.operationVersion;
    var request = action === 'recovery' ? repository.recoverAccount() : repository.listSessions();
    var page = this;
    Promise.resolve(request).catch(function (error) {
      if (page.operationVersion !== version) { return; }
      page.setData({ securityAction: action, error: error.message || '此能力尚未接入服务端', fieldError: '' });
    });
  },

  submitSecurity: function () {
    var page = this;
    if (this.data.busy) { return; }
    var action = this.data.securityAction;
    if (action !== 'change-password' && action !== 'revoke-others') { return; }
    if (this.data.currentPassword.length < 8 || this.data.currentPassword.length > 128) {
      this.setData({ fieldError: 'currentPassword', error: '当前密码需为 8–128 位' }); return;
    }
    if (action === 'change-password') {
      if (this.data.newPassword.length < 8 || this.data.newPassword.length > 128) {
        this.setData({ fieldError: 'newPassword', error: '新密码需为 8–128 位' }); return;
      }
      if (this.data.confirm !== this.data.newPassword) {
        this.setData({ fieldError: 'confirm', error: '两次输入的新密码不一致' }); return;
      }
    }
    this.operationVersion = (this.operationVersion || 0) + 1;
    var version = this.operationVersion;
    this.setData({ busy: true, error: '', fieldError: '' });
    var operation = action === 'change-password' ? repository.changePassword(this.data.currentPassword, this.data.newPassword) :
      repository.revokeOtherSessions(this.data.currentPassword);
    Promise.resolve(operation).then(function (result) {
      if (page.operationVersion !== version) { return; }
      var message = action === 'change-password' ? '密码已修改，其他会话已撤销。本机会话保持登录。' :
        '其他会话已撤销（' + result.revokedSessions + ' 个），本机会话保持登录。';
      page.setData({ session: repository.sessionState(), securityAction: '', currentPassword: '', newPassword: '',
        confirm: '', busy: false, error: message, fieldError: '' });
    }).catch(function (error) {
      if (page.operationVersion !== version) { return; }
      var failure = account.accountSecurityFailure(error);
      var currentSession = repository.sessionState();
      var identityChanged = currentSession.phase !== 'signed-in' || !currentSession.user ||
        !page.data.session || !page.data.session.user || currentSession.user.id !== page.data.session.user.id;
      page.setData({ session: currentSession, busy: false, error: failure.message, fieldError: failure.field,
        securityAction: identityChanged ? '' : page.data.securityAction,
        currentPassword: identityChanged || failure.field === 'currentPassword' ? '' : page.data.currentPassword,
        newPassword: identityChanged ? '' : page.data.newPassword, confirm: identityChanged ? '' : page.data.confirm });
    });
  },

  deleteAccount: function () {
    if (this.data.busy || this.data.confirmingDelete) { return; }
    var page = this;
    this.operationVersion = (this.operationVersion || 0) + 1;
    var version = this.operationVersion;
    this.setData({ busy: true, confirmingDelete: true, error: '', fieldError: '' });
    wx.showModal({
      title: '删除账号',
      content: '账号删除目前尚未接入服务。继续后还会出现独立的第二次确认；不会删除或上传本机生活记录、个人菜谱、草稿或照片。',
      confirmText: '继续确认', cancelText: '取消',
      success: function (first) {
        if (page.operationVersion !== version) { return; }
        if (!first.confirm) { page.setData({ busy: false, confirmingDelete: false }); return; }
        wx.showModal({
          title: '再次确认删除账号',
          content: '确认后只允许服务端清理账号和会话状态。本机 Journal、个人菜谱、草稿及照片必须保留。当前服务没有删除接口，确认后会明确显示未接入状态。',
          confirmText: '确认继续', cancelText: '取消',
          success: function (second) {
            if (page.operationVersion !== version) { return; }
            if (!second.confirm) { page.setData({ busy: false, confirmingDelete: false }); return; }
            Promise.resolve().then(function () { return repository.deleteAccount(); }).then(function () {
              if (page.operationVersion !== version) { return; }
              page.setData({ session: repository.sessionState(), busy: false, confirmingDelete: false, securityAction: '',
                error: '账号删除已由服务确认。所有本机资料仍保留。' });
            }).catch(function (error) {
              if (page.operationVersion !== version) { return; }
              page.setData({ session: repository.sessionState(), busy: false, confirmingDelete: false, securityAction: 'delete-account',
                error: error.message || '账号删除尚未完成，可重试；本机资料未更改。' });
            });
          },
          fail: function () {
            if (page.operationVersion === version) { page.setData({ busy: false, confirmingDelete: false, error: '第二次确认未完成，可重新开始。' }); }
          },
        });
      },
      fail: function () {
        if (page.operationVersion === version) { page.setData({ busy: false, confirmingDelete: false, error: '账号删除确认未完成，可重新开始。' }); }
      },
    });
  },

  submit: function () {
    var page = this;
    if (this.data.busy) { return; }
    var status = repository.serviceStatus();
    if (!status.ready) { this.setData({ service: status, error: status.message, fieldError: '' }); return; }
    this.operationVersion = (this.operationVersion || 0) + 1;
    var operationVersion = this.operationVersion;
    this.setData({ busy: true, error: '', fieldError: '' });
    var action = this.data.register ? repository.register(this.data.username, this.data.secret, this.data.confirm, this.data.invite) :
      repository.login(this.data.username, this.data.secret);
    Promise.resolve(action).then(function () {
      if (page.operationVersion !== operationVersion) { return; }
      page.setData({ session: repository.sessionState(), busy: false, secret: '', confirm: '', invite: '', error: '' });
      wx.showToast({ title: page.data.register ? '注册并登录成功' : '登录成功', icon: 'success' });
      if (getCurrentPages().length > 1) { wx.navigateBack(); }
    }).catch(function (error) {
      if (page.operationVersion !== operationVersion) { return; }
      var result = account.accountFailure(error);
      page.setData({ busy: false, error: result.message, fieldError: result.field });
    });
  },

  openRecipes: function () { wx.navigateTo({ url: '/pages/personal-recipes/index' }); },

  signOut: function () {
    if (this.data.busy) { return; }
    var page = this;
    this.operationVersion = (this.operationVersion || 0) + 1;
    var operationVersion = this.operationVersion;
    var logout = repository.logout();
    page.setData({ session: repository.sessionState(), busy: true, securityAction: '', currentPassword: '', newPassword: '',
      secret: '', confirm: '', invite: '', error: '账号已在本机退出；本机资料仍保留。' });
    logout.then(function () {
      if (page.operationVersion !== operationVersion) { return; }
      page.setData({ session: repository.sessionState(), busy: false, error: '账号已在本机退出；个人菜谱、草稿和照片仍保留在本机。' });
    }).catch(function (error) {
      if (page.operationVersion !== operationVersion) { return; }
      page.setData({ session: repository.sessionState(), busy: false, secret: '', confirm: '', invite: '',
        error: error.message || '本机已退出，服务端会话撤销尚未确认；本机资料仍保留。' });
    });
  },

  back: function () {
    if (this.data.busy) { return; }
    if (getCurrentPages().length > 1) { wx.navigateBack(); } else { wx.switchTab({ url: '/pages/today/index' }); }
  }
});
