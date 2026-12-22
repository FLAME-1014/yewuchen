import { ColorMetrics, FrameCallback, LengthMetrics } from '@kit.ArkUI';
import { accountRepository } from '../data/AccountService';
import { accountFieldError, accountFailure, accountSecurityFieldError, accountSecurityFailure,
  accountRecoveryFieldError, accountRecoveryFailure, accountDeletionFieldError, accountDeletionStep,
  accountDeletionFailure, formatRecoveryCode, AccountFailure } from '../data/AccountAuth';

interface AccountRoute { from?: string; }

class AccountFocusFrame extends FrameCallback {
  private action: () => void;
  constructor(action: () => void) { super(); this.action = action; }
  onFrame(frameTimeInNano: number): void { this.action(); }
}

@Extend(Button)
function accountControl() {
  .height('auto')
  .constraintSize({ minWidth: 44, minHeight: 44 })
  .padding({ left: 4, right: 4, top: 8, bottom: 8 })
  .borderRadius(6)
  .backgroundColor(Color.Transparent)
  .fontColor($r('app.color.v4_accent'))
  .fontSize(15)
  .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
}

@Entry
@Component
struct Account {
  @State register: boolean = false;
  @State forgotPassword: boolean = false;
  @State username: string = '';
  @State password: string = '';
  @State confirm: string = '';
  @State recoveryCode: string = '';
  @State currentPassword: string = '';
  @State newPassword: string = '';
  @State securityAction: string = '';
  @State securitySuccess: boolean = false;
  @State invite: string = '';
  @State showPassword: boolean = false;
  @State showConfirm: boolean = false;
  @State showCurrent: boolean = false;
  @State notice: string = '';
  @State expired: boolean = false;
  @State focusKey: string = '';
  @State invalidKey: string = '';
  @State invalidText: string = '';
  @State busy: boolean = false;
  @State signedName: string = '';
  @State signedExpiry: string = '';
  @State serviceStatus: string = '';
  @State recoveryCodes: string[] = [];
  @State deleteConfirmUsername: string = '';
  private returnSection: string = 'welcome';
  private readonly scroll: Scroller = new Scroller();
  private statusRevision: number = 0;
  private flowRevision: number = 0;

  aboutToAppear(): void {
    const route = this.getUIContext().getRouter().getParams() as AccountRoute;
    this.returnSection = !route?.from || route.from === 'welcome' ? 'welcome' :
      route.from === 'sync' ? 'sync' : route.from === 'settings' ? 'settings' : 'recipes';
  }

  onPageShow(): void {
    if (this.applySession() && !this.busy) { this.checkService(); }
  }

  onPageHide(): void {
    this.statusRevision++;
    this.flowRevision++;
    this.clearSecrets();
    this.securityAction = '';
    this.recoveryCodes = [];
  }

  onBackPress(): boolean {
    if (this.busy) { return true; }
    if (this.securityAction) { this.closeSecurity(); return true; }
    if (this.forgotPassword) { this.returnToLogin(); return true; }
    return false;
  }

  private applySession(clearFeedback: boolean = true): boolean {
    const state = accountRepository.sessionState();
    const expiry = state.expiresAt ?? '';
    const active = state.phase === 'signed-in' && Date.parse(expiry) > Date.now();
    this.signedName = active ? (state.user?.username ?? '') : '';
    this.signedExpiry = active ? this.formatDate(expiry) : '';
    if (active) {
      if (clearFeedback) { this.clearError(); }
    } else {
      this.recoveryCodes = [];
      if (this.securityAction) {
        this.clearSecrets();
        this.clearError();
        this.securityAction = '';
      }
      if (state.phase === 'signed-in' || state.message?.includes('已过期')) {
        this.register = false;
        this.expired = true;
        this.notice = '登录状态已过期，请重新登录。';
      }
    }
    return active;
  }

  private async checkService(): Promise<void> {
    const revision = ++this.statusRevision;
    this.serviceStatus = '检查中';
    try {
      await accountRepository.refreshIdentity();
      if (revision === this.statusRevision && this.applySession(false)) { this.serviceStatus = '已连接'; }
    } catch {
      if (revision === this.statusRevision && this.applySession(false)) { this.serviceStatus = '暂时无法连接'; }
    }
  }

  private formatDate(iso: string): string {
    const date = new Date(iso);
    const month = `${date.getMonth() + 1}`.padStart(2, '0');
    const day = `${date.getDate()}`.padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }

  private titleText(): string {
    if (this.signedName && this.securityAction) {
      if (this.securityAction === 'password') { return '修改密码'; }
      if (this.securityAction === 'sessions') { return '退出其他会话'; }
      if (this.securityAction === 'recovery') { return '生成恢复码'; }
      if (this.securityAction === 'recovery-codes') { return '保存恢复码'; }
      return '删除账号';
    }
    return this.signedName ? '账号' : this.forgotPassword ? '忘记密码' : this.register ? '创建账号' : '登录';
  }

  private primaryLabel(): string {
    if (this.busy) { return this.register ? '正在注册' : this.forgotPassword ? '正在重置' : '正在登录'; }
    return this.register ? '注册并登录' : this.forgotPassword ? '重置密码' : '登录';
  }

  private clearError(): void {
    this.expired = false;
    this.notice = '';
    this.invalidKey = '';
    this.invalidText = '';
    this.securitySuccess = false;
  }

  private clearSecrets(): void {
    this.password = '';
    this.confirm = '';
    this.currentPassword = '';
    this.newPassword = '';
    this.invite = '';
    this.recoveryCode = '';
    this.deleteConfirmUsername = '';
    this.showPassword = false;
    this.showConfirm = false;
    this.showCurrent = false;
  }

  private focusField(key: string): void {
    this.getUIContext().postFrameCallback(new AccountFocusFrame((): void => {
      try { this.getUIContext().getFocusController().requestFocus('auth-' + key); } catch {}
    }));
  }

  private switchMode(register: boolean): void {
    if (this.busy || this.register === register) { return; }
    this.flowRevision++;
    this.getUIContext().getFocusController().clearFocus();
    this.register = register;
    this.forgotPassword = false;
    this.clearSecrets();
    this.clearError();
    this.scroll.scrollEdge(Edge.Top);
  }

  private openSettings(section: string): void {
    if (this.busy) { return; }
    this.clearSecrets();
    this.clearError();
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Settings', params: { section: section } });
  }

  private returnToSource(): void {
    if (this.securityAction) { this.closeSecurity(); return; }
    if (this.forgotPassword) { this.returnToLogin(); return; }
    this.clearSecrets();
    this.getUIContext().getRouter().back();
  }

  private returnToLogin(): void {
    if (this.busy) { return; }
    this.flowRevision++;
    this.getUIContext().getFocusController().clearFocus();
    this.forgotPassword = false;
    this.register = false;
    this.clearSecrets();
    this.clearError();
    this.scroll.scrollEdge(Edge.Top);
  }

  private openForgotPassword(): void {
    if (this.busy || this.signedName) { return; }
    this.flowRevision++;
    this.getUIContext().getFocusController().clearFocus();
    this.forgotPassword = true;
    this.register = false;
    this.clearSecrets();
    this.clearError();
    this.scroll.scrollEdge(Edge.Top);
    this.focusField('username');
  }

  private fieldValue(key: string): string {
    if (key === 'username') { return this.username; }
    if (key === 'password') { return this.password; }
    if (key === 'currentPassword') { return this.currentPassword; }
    if (key === 'newPassword') { return this.newPassword; }
    if (key === 'recoveryCode') { return this.recoveryCode; }
    if (key === 'confirmUsername') { return this.deleteConfirmUsername; }
    return key === 'confirm' ? this.confirm : this.invite;
  }

  private edit(key: string, value: string): void {
    if (key === 'username') { this.username = value; }
    if (key === 'password') { this.password = value; }
    if (key === 'currentPassword') { this.currentPassword = value; }
    if (key === 'newPassword') { this.newPassword = value; }
    if (key === 'recoveryCode') { this.recoveryCode = value; }
    if (key === 'confirmUsername') { this.deleteConfirmUsername = value; }
    if (key === 'confirm') { this.confirm = value; }
    if (key === 'invite') { this.invite = value; }
    if (!this.expired && (!this.invalidKey || this.invalidKey === key ||
      (this.invalidKey === 'confirm' && (key === 'password' || key === 'newPassword')) ||
      (this.invalidKey === 'confirmUsername' && key === 'confirmUsername'))) { this.clearError(); }
  }

  private passwordVisible(key: string): boolean {
    if (key === 'currentPassword') { return this.showCurrent; }
    return key === 'confirm' ? this.showConfirm : this.showPassword;
  }

  private togglePassword(key: string): void {
    if (key === 'currentPassword') { this.showCurrent = !this.showCurrent; }
    else if (key === 'confirm') { this.showConfirm = !this.showConfirm; }
    else { this.showPassword = !this.showPassword; }
  }

  private openSecurity(action: string): void {
    if (this.busy || !this.applySession()) { return; }
    this.flowRevision++;
    this.clearSecrets();
    this.securityAction = action;
    this.scroll.scrollEdge(Edge.Top);
    this.focusField('currentPassword');
  }

  private openRecovery(): void {
    if (this.busy || !this.applySession()) { return; }
    this.openSecurity('recovery');
  }

  private closeSecurity(): void {
    if (this.busy) { return; }
    if (this.securityAction === 'recovery-codes' && this.recoveryCodes.length > 0) {
      this.getUIContext().showAlertDialog({ title: '已经保存恢复码？',
        message: '离开后无法再次查看这组恢复码。请先把它们保存在安全的地方。',
        primaryButton: { value: '继续保存', action: (): void => {} },
        secondaryButton: { value: '已保存，返回账号', action: (): void => { this.finishSecurity(); } } });
      return;
    }
    this.finishSecurity();
  }

  private finishSecurity(): void {
    this.flowRevision++;
    this.getUIContext().getFocusController().clearFocus();
    this.clearSecrets();
    this.clearError();
    this.securityAction = '';
    this.recoveryCodes = [];
    this.scroll.scrollEdge(Edge.Top);
  }

  private async submitSecurity(): Promise<void> {
    if (this.busy || !this.securityAction) { return; }
    this.clearError();
    if (!this.applySession(false)) {
      this.clearSecrets();
      this.securityAction = '';
      return;
    }
    const changePassword = this.securityAction === 'password';
    const recoveryCodesAction = this.securityAction === 'recovery';
    const deleteAction = this.securityAction === 'delete';
    const invalid = recoveryCodesAction ? accountSecurityFieldError(this.currentPassword, '', '', false) :
      deleteAction ? accountDeletionFieldError(this.currentPassword) :
      accountSecurityFieldError(this.currentPassword, this.newPassword, this.confirm, changePassword);
    if (invalid) {
      this.invalidKey = invalid.field;
      this.invalidText = invalid.message;
      this.focusField(invalid.field);
      return;
    }
    if (deleteAction) {
      const confirmation = accountDeletionStep(this.deleteConfirmUsername, this.signedName, false);
      if (confirmation === 'username') {
        this.invalidKey = 'confirmUsername';
        this.invalidText = '请输入与账号显示名完全一致的用户名';
        this.focusField('confirmUsername');
        return;
      }
      const revision = this.flowRevision;
      this.getUIContext().showAlertDialog({ title: '永久删除账号？',
        message: '在线账号资料会立即删除；运行方加密备份中的副本最长保留 30 天。本机生活记录仍保留。',
        primaryButton: { value: '取消', action: (): void => {} },
        secondaryButton: { value: '确认删除账号', fontColor: $r('app.color.v4_warning'),
          action: (): void => { if (revision === this.flowRevision) { this.performDeleteAccount(true); } } } });
      return;
    }
    this.getUIContext().getFocusController().clearFocus();
    this.busy = true;
    const revision = this.flowRevision;
    this.showCurrent = false;
    this.showPassword = false;
    this.showConfirm = false;
    try {
      if (changePassword) { await accountRepository.changePassword(this.currentPassword, this.newPassword); }
      else if (recoveryCodesAction) {
        const codes = await accountRepository.generateRecoveryCodes(this.currentPassword);
        if (revision !== this.flowRevision) { return; }
        this.recoveryCodes = codes;
      }
      else { await accountRepository.revokeOtherSessions(this.currentPassword); }
      if (revision !== this.flowRevision) { return; }
      this.clearSecrets();
      this.securityAction = recoveryCodesAction ? 'recovery-codes' : '';
      if (this.applySession()) {
        this.securitySuccess = true;
        this.notice = changePassword ? '密码已修改，其他端需要重新登录。本机保持登录。' :
          recoveryCodesAction ? '恢复码已生成，请立即保存；离开此页后将无法再次查看。' :
          '其他会话已退出，其他端需要重新登录。本机保持登录。';
      }
    } catch (error) {
      if (revision !== this.flowRevision) { return; }
      if (!this.applySession(false)) {
        this.clearSecrets();
        this.securityAction = '';
      } else {
        const failure = accountSecurityFailure(error instanceof Error ? error.message : '');
        this.invalidKey = failure.field;
        this.invalidText = failure.message;
        this.notice = failure.field ? '' : failure.message;
        if (failure.field === 'currentPassword') { this.currentPassword = ''; }
      }
    } finally {
      this.busy = false;
    }
    if (this.invalidKey) { this.focusField(this.invalidKey); }
    else { this.scroll.scrollEdge(Edge.Top); }
  }

  private async performDeleteAccount(secondConfirmed: boolean): Promise<void> {
    if (this.busy || this.securityAction !== 'delete' || accountDeletionFieldError(this.currentPassword) ||
      accountDeletionStep(this.deleteConfirmUsername, this.signedName, secondConfirmed) !== 'ready') { return; }
    this.getUIContext().getFocusController().clearFocus();
    this.busy = true;
    const revision = this.flowRevision;
    try {
      await accountRepository.deleteAccount(this.currentPassword, this.deleteConfirmUsername);
      if (revision !== this.flowRevision) { return; }
      this.recoveryCodes = [];
      this.applySession(false);
      this.clearSecrets();
      this.securityAction = '';
      this.securitySuccess = true;
      this.notice = '账号已删除。生活记录仍保留在本机。';
      this.scroll.scrollEdge(Edge.Top);
    } catch (error) {
      if (revision !== this.flowRevision) { return; }
      if (!this.applySession(false)) {
        this.clearSecrets();
        this.securityAction = '';
      } else {
        const failure = accountDeletionFailure(error instanceof Error ? error.message : '');
        this.invalidKey = failure.field;
        this.invalidText = failure.message;
        this.notice = failure.field ? '' : failure.message;
        if (failure.field === 'currentPassword') { this.currentPassword = ''; }
      }
    } finally { this.busy = false; }
    if (this.invalidKey) { this.focusField(this.invalidKey); }
  }

  private async submit(): Promise<void> {
    if (this.busy) { return; }
    this.clearError();
    const name = this.username.trim();
    const revision = this.flowRevision;
    const invalid = this.forgotPassword ? accountRecoveryFieldError(name, this.recoveryCode, this.newPassword, this.confirm) :
      accountFieldError(name, this.password, this.confirm, this.register);
    if (invalid) {
      this.invalidKey = invalid.field;
      this.invalidText = invalid.message;
      this.focusField(invalid.field);
      return;
    }
    this.getUIContext().getFocusController().clearFocus();
    this.busy = true;
    this.showPassword = false;
    this.showConfirm = false;
    try {
      if (this.forgotPassword) {
        await accountRepository.recoverPassword(name, this.recoveryCode, this.newPassword);
        if (revision !== this.flowRevision) { return; }
        this.clearSecrets();
        this.forgotPassword = false;
        this.register = false;
        this.securitySuccess = true;
        this.notice = '密码已重置，请使用新密码登录。';
        this.scroll.scrollEdge(Edge.Top);
      } else if (this.register) {
        await accountRepository.register(name, this.password, this.invite);
        if (this.applySession()) {
          this.clearSecrets();
          this.getUIContext().getRouter().back();
        }
      } else {
        await accountRepository.login(name, this.password);
        this.clearSecrets();
        if (this.applySession()) { this.getUIContext().getRouter().back(); }
      }
    } catch (error) {
      if (revision !== this.flowRevision) { return; }
      const failure: AccountFailure = this.forgotPassword ? accountRecoveryFailure(error instanceof Error ? error.message : '') :
        accountFailure(error instanceof Error ? error.message : '');
      if (failure.field) {
        this.invalidKey = failure.field;
        this.invalidText = failure.message;
        if (failure.field === 'password') { this.password = ''; }
        if (failure.field === 'recoveryCode') { this.recoveryCode = ''; }
      } else {
        this.notice = failure.message;
        this.scroll.scrollEdge(Edge.Top);
      }
    } finally {
      this.busy = false;
    }
    if (this.invalidKey) { this.focusField(this.invalidKey); }
  }

  private async signOut(): Promise<void> {
    if (this.busy) { return; }
    this.statusRevision++;
    this.busy = true;
    try {
      await accountRepository.logout();
      this.getUIContext().getRouter().back();
    } catch {
      this.notice = this.applySession() ? '退出登录失败，请重试。' : '已在本机退出，未能通知服务器。';
      this.scroll.scrollEdge(Edge.Top);
    } finally {
      this.busy = false;
    }
  }

  private nextField(key: string): string {
    if (this.securityAction) {
      if (key === 'currentPassword' && this.securityAction === 'password') { return 'newPassword'; }
      if (key === 'currentPassword' && this.securityAction === 'delete') { return 'confirmUsername'; }
      return key === 'newPassword' ? 'confirm' : '';
    }
    if (this.forgotPassword) {
      if (key === 'username') { return 'recoveryCode'; }
      if (key === 'recoveryCode') { return 'newPassword'; }
      return key === 'newPassword' ? 'confirm' : '';
    }
    if (key === 'username') { return 'password'; }
    if (this.register && key === 'password') { return 'confirm'; }
    if (this.register && key === 'confirm') { return 'invite'; }
    return '';
  }

  @Builder
  field(key: string, label: string, placeholder: string, help: string, password: boolean = false) {
    Column({ space: 6 }) {
      Text(label).fontSize(15).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).padding({ left: 2 })
      Row() {
        TextInput({ text: this.fieldValue(key), placeholder: placeholder })
          .id('auth-' + key)
          .type(password ? InputType.Password : InputType.Normal)
          .showPassword(password && this.passwordVisible(key))
          .showPasswordIcon(false)
          .enableAutoFill(key !== 'invite' && !this.securityAction && !this.forgotPassword)
          .accessibilityText(this.invalidKey === key ? `${label}，${this.invalidText}` : label)
          .maxLength(key === 'username' || key === 'confirmUsername' ? 32 : key === 'recoveryCode' || key === 'invite' ? 80 : 128)
          .height(50).layoutWeight(1).fontSize(16).fontColor($r('app.color.v4_ink'))
          .placeholderColor($r('app.color.v4_muted')).caretColor($r('app.color.v4_accent'))
          .backgroundColor(Color.Transparent).padding({ left: 12, right: 8 })
          .enterKeyType(this.nextField(key) ? EnterKeyType.Next : EnterKeyType.Done)
          .onSubmit((): void => {
            const next = this.nextField(key);
            if (next) { this.focusField(next); }
            else if (this.securityAction) { this.submitSecurity(); }
            else { this.submit(); }
          })
          .onChange((value: string): void => { this.edit(key, value); })
          .onFocus((): void => { this.focusKey = key; })
          .onBlur((): void => { if (this.focusKey === key) { this.focusKey = ''; } })
        if (password) {
          Button(this.passwordVisible(key) ? '隐藏' : '显示', { type: ButtonType.Normal })
            .accountControl().fontSize(13).padding({ left: 8, right: 8 })
            .accessibilityText(this.passwordVisible(key) ? `隐藏${label}` : `显示${label}`)
            .onClick((): void => { this.togglePassword(key); })
        }
      }
      .width('100%').constraintSize({ minHeight: 52 }).borderRadius(10).enabled(!this.busy)
      .backgroundColor($r('app.color.v4_surface'))
      .border({ width: this.invalidKey === key || this.focusKey === key ? 2 : 1,
        color: this.invalidKey === key ? $r('app.color.v4_seal') : this.focusKey === key ? $r('app.color.v4_focus') : $r('app.color.v4_outline') })
      Text(this.invalidKey === key ? this.invalidText : help)
        .fontSize(13).lineHeight(18)
        .fontColor(this.invalidKey === key ? $r('app.color.v4_seal') : $r('app.color.v4_muted'))
        .width('100%').padding({ left: 2 })
    }
    .width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  banner() {
    if (this.notice.length > 0) {
      Text(this.notice).fontSize(14).lineHeight(21)
        .fontColor(this.securitySuccess ? $r('app.color.v4_accent') : this.expired ? $r('app.color.v4_ink') : $r('app.color.v4_warning'))
        .width('100%').padding(12).borderRadius(10)
        .backgroundColor(this.expired || this.securitySuccess ? $r('app.color.v4_tint') : $r('app.color.v4_warm'))
    }
  }

  @Builder
  authForm() {
    Column({ space: 16 }) {
      if (!this.forgotPassword) {
        Row() {
            Button('登录', { type: ButtonType.Normal }).accountControl().layoutWeight(1)
              .constraintSize({ minHeight: 48 }).borderRadius(0).fontSize(16)
              .fontColor(this.register ? $r('app.color.v4_muted') : $r('app.color.v4_accent'))
              .border({ width: { bottom: this.register ? 0 : 2 }, color: $r('app.color.v4_accent') })
              .accessibilityText(this.register ? '登录' : '登录，已选中').onClick((): void => { this.switchMode(false); })
            Button('注册', { type: ButtonType.Normal }).accountControl().layoutWeight(1)
              .constraintSize({ minHeight: 48 }).borderRadius(0).fontSize(16)
              .fontColor(this.register ? $r('app.color.v4_accent') : $r('app.color.v4_muted'))
              .border({ width: { bottom: this.register ? 2 : 0 }, color: $r('app.color.v4_accent') })
              .accessibilityText(this.register ? '注册，已选中' : '注册').onClick((): void => { this.switchMode(true); })
        }.width('100%').enabled(!this.busy).border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
      }
      Text(this.titleText()).fontSize(30).lineHeight(38).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink'))
      Text(this.forgotPassword ? '使用事先保存的恢复码重置密码。成功后全部会话会退出，请使用新密码重新登录。' :
        this.register ? '登录后只保存个人菜谱与照片。生活和健康记录仍留在本机。' : '登录用于个人菜谱与照片；不登录也能记录日常。')
        .fontSize(15).lineHeight(24).fontColor($r('app.color.v4_muted')).width('100%')
      this.banner()
      this.field('username', '用户名', '例如 yewuchen', '3–32 位字母、数字、下划线、点或短横线，不区分大小写', false)
      if (this.forgotPassword) {
        this.field('recoveryCode', '恢复码', 'A1B2-C3D4-E5F6-7890-ABCD-EF01-2345-6789',
          '输入 32 位十六进制恢复码，可包含空格或短横线', false)
        this.field('newPassword', '新密码', '8–128 位', '8–128 位，区分大小写', true)
        this.field('confirm', '确认新密码', '再次输入新密码', '需与上面的新密码一致', true)
      } else {
        this.field('password', '密码', '8–128 位', '8–128 位，区分大小写', true)
      }
      if (this.register && !this.forgotPassword) {
        this.field('confirm', '确认密码', '再次输入密码', '需与上面的密码一致', true)
        this.field('invite', '邀请码（如需要）', '内测邀请码', '服务启用邀请码时必填；未启用时留空', false)
      }
      Button({ type: ButtonType.Normal }) {
        Row({ space: 9 }) {
          if (this.busy) { LoadingProgress().width(18).height(18).color($r('app.color.v4_on_primary')) }
          Text(this.primaryLabel()).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_on_primary'))
        }.width('100%').height('100%').justifyContent(FlexAlign.Center)
      }
      .accountControl().width('100%').constraintSize({ minHeight: 50 }).borderRadius(12)
      .backgroundColor(this.securityAction === 'delete' ? $r('app.color.v4_seal') : $r('app.color.v4_primary'))
      .enabled(!this.busy).opacity(this.busy ? 0.78 : 1).accessibilityText(this.primaryLabel())
      .onClick((): void => { this.submit(); })
      if (this.forgotPassword) {
        Button('返回登录', { type: ButtonType.Normal }).accountControl().width('100%')
          .fontColor($r('app.color.v4_muted')).enabled(!this.busy)
          .onClick((): void => { this.returnToLogin(); })
      } else {
        Button('忘记密码', { type: ButtonType.Normal }).accountControl().width('100%')
          .fontColor($r('app.color.v4_accent')).enabled(!this.busy)
          .onClick((): void => { this.openForgotPassword(); })
      }
      if (!this.forgotPassword) {
        if (this.returnSection !== 'welcome') {
          Button('返回上一级', { type: ButtonType.Normal }).accountControl().width('100%')
            .fontColor($r('app.color.v4_muted')).enabled(!this.busy)
            .onClick((): void => { this.returnToSource(); })
        } else {
          Button('先不登录，返回欢迎页', { type: ButtonType.Normal }).accountControl().width('100%')
            .fontColor($r('app.color.v4_accent')).enabled(!this.busy)
            .onClick((): void => { this.returnToSource(); })
        }
      }
      Button('同步服务地址', { type: ButtonType.Normal }).accountControl().width('100%')
        .fontColor($r('app.color.v4_accent')).enabled(!this.busy)
        .onClick((): void => { this.openSettings('sync'); })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  securityForm() {
    Column({ space: 16 }) {
      Text(this.securityAction === 'password' ? '修改后，其他端需要使用新密码重新登录。本机保持登录。' :
        this.securityAction === 'recovery' ? '恢复码只显示这一次，请立即保存。重新生成会替换整组恢复码，并使旧码全部失效。' :
        this.securityAction === 'delete' ? '在线账号资料会立即删除；运行方加密备份中的副本最长保留 30 天。本机生活记录仍保留。' :
        '确认后，其他端需要重新登录。本机保持登录。')
        .fontSize(15).lineHeight(24).fontColor($r('app.color.v4_ink')).width('100%')
      this.banner()
      this.field('currentPassword', '当前密码', '输入当前密码', '为保护账号，需要再次验证当前密码', true)
      if (this.securityAction === 'password') {
        this.field('newPassword', '新密码', '8–128 位', '8–128 位，区分大小写', true)
        this.field('confirm', '确认新密码', '再次输入新密码', '需与上面的新密码一致', true)
      }
      if (this.securityAction === 'delete') {
        this.field('confirmUsername', '确认用户名', this.signedName, '逐字符输入账号显示名，区分大小写', false)
      }
      Button({ type: ButtonType.Normal }) {
        Row({ space: 9 }) {
          if (this.busy) { LoadingProgress().width(18).height(18).color($r('app.color.v4_on_primary')) }
          Text(this.busy ? '正在处理…' : this.securityAction === 'password' ? '确认修改密码' :
            this.securityAction === 'recovery' ? '生成恢复码' : this.securityAction === 'delete' ? '继续删除账号' : '确认退出其他会话')
            .fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_on_primary'))
        }.width('100%').justifyContent(FlexAlign.Center)
      }
      .accountControl().width('100%').constraintSize({ minHeight: 50 }).borderRadius(12)
      .backgroundColor(this.securityAction === 'delete' ? $r('app.color.v4_seal') : $r('app.color.v4_primary'))
      .enabled(!this.busy).opacity(this.busy ? 0.78 : 1)
      .onClick((): void => { this.submitSecurity(); })
      Button('取消，返回账号', { type: ButtonType.Normal }).accountControl().width('100%')
        .fontColor($r('app.color.v4_muted')).enabled(!this.busy)
        .onClick((): void => { this.closeSecurity(); })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  accountRow(title: string, detail: string, value: string, section: string) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        Column({ space: 4 }) {
          Text(title).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
          Text(detail).fontSize(13).lineHeight(19).fontColor($r('app.color.v4_muted'))
        }.layoutWeight(1).alignItems(HorizontalAlign.Start)
        Text(value).fontSize(14).fontColor(section === 'delete' ? $r('app.color.v4_warning') : $r('app.color.v4_accent')).constraintSize({ maxWidth: '40%' })
        Image($r('app.media.v4_right')).width(16).height(16).accessibilityLevel('no')
      }.width('100%').padding({ top: 11, bottom: 11 })
    }
    .accountControl().width('100%').padding({ left: 0, right: 0 }).borderRadius(0)
    .border({ width: { bottom: 1 }, color: $r('app.color.v4_rule') })
    .enabled(!this.busy)
    .onClick((): void => {
      if (section === 'password' || section === 'sessions' || section === 'delete') { this.openSecurity(section); }
      else if (section === 'recovery') { this.openRecovery(); }
      else { this.openSettings(section); }
    })
  }

  @Builder
  signedPanel() {
    Column({ space: 0 }) {
      Text('已登录账号').fontSize(13).fontColor($r('app.color.v4_muted')).width('100%')
      Text(this.signedName).fontSize(24).lineHeight(32).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.v4_ink')).width('100%').margin({ top: 5 })
      Text(`会话有效至 ${this.signedExpiry} · 服务${this.serviceStatus}`)
        .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 5 })
      Row() { Text('账号能力').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')) }
        .width('100%').constraintSize({ minHeight: 56 }).margin({ top: 16 })
      this.accountRow('我的菜谱', '管理个人菜谱与照片', '进入', 'recipes')
      this.accountRow('服务状态', '查看同步服务地址', this.serviceStatus, 'sync')
      Row() { Text('账号安全').fontSize(18).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')) }
        .width('100%').constraintSize({ minHeight: 56 }).margin({ top: 16 })
      Text('修改密码或退出其他会话后，其他端需要重新登录，本机保持登录。')
        .fontSize(14).lineHeight(23).fontColor($r('app.color.v4_muted')).width('100%')
      this.accountRow('修改密码', '验证当前密码，并退出其他会话', '修改', 'password')
      this.accountRow('退出其他会话', '验证当前密码，保留本机会话', '继续', 'sessions')
      this.accountRow('恢复码', '生成新的一组登录恢复码', '生成', 'recovery')
      this.accountRow('删除账号', '永久删除账号及其个人菜谱和照片', '删除', 'delete')
      this.banner()
      Text('饮水、睡眠、运动、计划、短记及提醒仍保存在本机，不随账号同步。')
        .fontSize(14).lineHeight(23).fontColor($r('app.color.v4_muted')).width('100%').margin({ top: 18 })
      Button(this.busy ? '正在退出…' : '退出登录', { type: ButtonType.Normal }).accountControl()
        .width('100%').fontColor($r('app.color.v4_seal')).enabled(!this.busy).margin({ top: 16 })
        .onClick((): void => { this.signOut(); })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  recoveryCodesPanel() {
    Column({ space: 16 }) {
      Text('请立即保存恢复码').fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink')).width('100%')
      Text('恢复码为 32 位十六进制字符，只在这次生成后显示。离开此页后无法再次查看；重新生成将立即使整组旧恢复码失效。每个恢复码只能使用一次。')
        .fontSize(14).lineHeight(22).fontColor($r('app.color.v4_warning')).width('100%')
      Column({ space: 7 }) {
        ForEach(this.recoveryCodes, (code: string): void => {
          Text(formatRecoveryCode(code)).fontSize(17).fontWeight(FontWeight.Medium).fontColor($r('app.color.v4_ink'))
            .fontFamily('monospace').copyOption(CopyOptions.LocalDevice).width('100%').padding({ left: 12, right: 12, top: 8, bottom: 8 })
            .backgroundColor($r('app.color.v4_surface')).borderRadius(8)
        }, (code: string): string => code)
      }.width('100%')
      Text('可长按恢复码复制，保存在密码管理器或抄写在纸上。任何人拿到恢复码都可以重置密码。')
        .fontSize(13).lineHeight(20).fontColor($r('app.color.v4_muted')).width('100%')
      Button('我已保存，返回账号', { type: ButtonType.Normal }).accountControl().width('100%')
        .constraintSize({ minHeight: 50 }).borderRadius(12).backgroundColor($r('app.color.v4_primary'))
        .fontColor($r('app.color.v4_on_primary')).onClick((): void => { this.finishSecurity(); })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      Row({ space: 10 }) {
        Button({ type: ButtonType.Normal }) {
          Image($r('app.media.v4_back')).width(20).height(20).accessibilityLevel('no')
        }
        .accountControl().width(44).padding(0).enabled(!this.busy).accessibilityText(this.returnSection === 'welcome' ? '返回欢迎页' : '返回上一级')
        .onClick((): void => { if (!this.busy) { this.returnToSource(); } })
        Text(this.titleText()).fontSize(26).fontWeight(FontWeight.Bold).fontColor($r('app.color.v4_ink')).layoutWeight(1)
      }.width('100%').constraintSize({ minHeight: 56, maxWidth: 480 }).padding({ left: 10, right: 20 })
      Scroll(this.scroll) {
        Column() {
          if (this.signedName && this.securityAction === 'recovery-codes') { this.recoveryCodesPanel() }
          else if (this.signedName && this.securityAction) { this.securityForm() }
          else if (this.signedName) { this.signedPanel() }
          else { this.authForm() }
        }.width('100%').constraintSize({ maxWidth: 480 }).padding({ left: 20, right: 20, top: 8, bottom: 28 })
      }
      .width('100%').layoutWeight(1).align(Alignment.Top).scrollBar(BarState.Off)
      .edgeEffect(EdgeEffect.None)
    }
    .width('100%').height('100%').backgroundColor($r('app.color.v4_bg'))
  }
}
