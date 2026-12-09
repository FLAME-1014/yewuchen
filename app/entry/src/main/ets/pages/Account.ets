import { AccountSessionState } from '../model/AccountSession';
import { accountRepository } from '../data/AccountService';

@Entry
@Component
struct Account {
  @State accountMode: string = 'login';
  @State username: string = '';
  @State password: string = '';
  @State inviteCode: string = '';
  @State confirmPassword: string = '';
  @State notice: string = '';
  @State focusKey: string = '';
  @State invalidKey: string = '';
  @State submitBusy: boolean = false;
  @State signedIn: boolean = false;
  @State signedName: string = '';
  @State signedExpiry: string = '';
  @State signOutBusy: boolean = false;
  private returningAfterAuth: boolean = false;

  aboutToAppear(): void {
    this.applySession();
  }

  onPageShow(): void {
    this.applySession();
  }

  private applySession(): void {
    const state: AccountSessionState = accountRepository.sessionState();
    const expiry: string = state.expiresAt ?? '';
    const active: boolean = state.phase === 'signed-in' && expiry.length > 0 && Date.parse(expiry) > Date.now();
    this.signedIn = active;
    this.signedName = active ? (state.user?.username ?? '') : '';
    this.signedExpiry = active ? this.formatDate(expiry) : '';
    if (active) {
      this.notice = '';
      this.invalidKey = '';
      if (this.returningAfterAuth) {
        this.returningAfterAuth = false;
        this.getUIContext().getRouter().back();
      }
    } else if (state.phase === 'signed-in') {
      this.accountMode = 'login';
      this.setNotice('登录状态已过期，请重新登录', '');
    }
  }

  private formatDate(iso: string): string {
    const time: number = Date.parse(iso);
    if (!Number.isFinite(time)) { return ''; }
    const date: Date = new Date(time);
    const month: number = date.getMonth() + 1;
    const day: number = date.getDate();
    const monthText: string = month < 10 ? `0${month}` : `${month}`;
    const dayText: string = day < 10 ? `0${day}` : `${day}`;
    return `${date.getFullYear()}-${monthText}-${dayText}`;
  }

  private titleText(): string {
    if (this.signedIn) { return '已登录'; }
    return this.accountMode === 'register' ? '创建账号' : '登录';
  }

  private primaryLabel(): string {
    if (this.submitBusy) { return this.accountMode === 'register' ? '创建中' : '登录中'; }
    return this.accountMode === 'register' ? '创建账号' : '登录';
  }

  private setNotice(message: string, field: string): void {
    this.notice = message;
    this.invalidKey = field;
  }

  private clearNotice(): void {
    if (this.notice.length > 0) { this.notice = ''; }
    if (this.invalidKey.length > 0) { this.invalidKey = ''; }
  }

  private switchMode(): void {
    if (this.submitBusy) { return; }
    this.accountMode = this.accountMode === 'register' ? 'login' : 'register';
    this.inviteCode = '';
    this.password = '';
    this.confirmPassword = '';
    this.focusKey = '';
    this.clearNotice();
  }

  private validUsername(value: string): boolean {
    if (value.length < 3 || value.length > 32) { return false; }
    const allowed: string = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_.-';
    for (let index: number = 0; index < value.length; index += 1) {
      if (allowed.indexOf(value.charAt(index)) < 0) { return false; }
    }
    return true;
  }

  private validateForm(): boolean {
    const name: string = this.username.trim();
    if (!name) {
      this.setNotice('请输入用户名', 'username');
      return false;
    }
    if (this.accountMode === 'register' && !this.validUsername(name)) {
      this.setNotice('用户名需为 3–32 位字母、数字、_ . -', 'username');
      return false;
    }
    if (!this.password) {
      this.setNotice('请输入密码', 'password');
      return false;
    }
    if (this.accountMode === 'register' && (this.password.length < 8 || this.password.length > 128)) {
      this.setNotice('密码需为 8–128 位', 'password');
      return false;
    }
    if (this.accountMode === 'register' && this.confirmPassword !== this.password) {
      this.setNotice('两次输入的密码不一致', 'confirm');
      return false;
    }
    return true;
  }

  private readableError(raw: string): string {
    const text: string = raw.trim();
    if (!text) { return '操作失败，请稍后重试'; }
    if (text.indexOf('用户名已被占用') >= 0 || text.indexOf('HTTP 409') >= 0) { return '用户名已被占用'; }
    if (text.indexOf('用户名或密码不正确') >= 0 || text.indexOf('HTTP 401') >= 0) { return '用户名或密码不正确'; }
    if (text.indexOf('HTTP 500') >= 0 || text.indexOf('HTTP 502') >= 0 || text.indexOf('HTTP 503') >= 0) {
      return '同步服务暂时不可用，请稍后重试';
    }
    const lower: string = text.toLowerCase();
    if (lower.indexOf('timeout') >= 0 || lower.indexOf('connect') >= 0 || text.indexOf('网络') >= 0 ||
      text.indexOf('连接') >= 0 || lower.indexOf('2300006') >= 0 || lower.indexOf('2300007') >= 0 ||
      lower.indexOf('2300028') >= 0) {
      return '无法连接同步服务，请检查网络；本机记录不受影响';
    }
    return text;
  }

  private submit(): void {
    if (this.submitBusy) { return; }
    if (!this.validateForm()) { return; }
    this.submitBusy = true;
    this.notice = '';
    this.invalidKey = '';
    this.performAuth();
  }

  private async performAuth(): Promise<void> {
    const name: string = this.username.trim();
    try {
      if (this.accountMode === 'register') {
        await accountRepository.register(name, this.password, this.inviteCode);
      } else {
        await accountRepository.login(name, this.password);
      }
      this.username = '';
      this.inviteCode = '';
      this.password = '';
      this.confirmPassword = '';
      this.focusKey = '';
      this.returningAfterAuth = true;
      this.applySession();
      if (!this.signedIn) { this.returningAfterAuth = false; this.setNotice('登录状态无效，请重试', ''); }
    } catch (error) {
      const raw: string = error instanceof Error ? error.message : '操作失败，请稍后重试';
      const message: string = this.readableError(raw);
      let field: string = '';
      if (message === '用户名已被占用') { field = 'username'; }
      if (message.includes('邀请码')) { field = 'invite'; }
      if (message === '用户名或密码不正确') {
        field = 'password';
        this.password = '';
      }
      this.setNotice(message, field);
    } finally {
      this.submitBusy = false;
    }
  }

  private signOut(): void {
    if (this.signOutBusy) { return; }
    this.signOutBusy = true;
    this.performSignOut();
  }

  private async performSignOut(): Promise<void> {
    let failure: string = '';
    try {
      await accountRepository.logout();
    } catch {
      failure = '退出登录未能同步到服务器';
    }
    this.applySession();
    if (!this.signedIn) {
      this.accountMode = 'login';
      this.username = '';
      this.password = '';
      this.confirmPassword = '';
      this.focusKey = '';
      this.clearNotice();
    } else if (failure.length > 0) {
      this.setNotice(failure, '');
    }
    this.signOutBusy = false;
    if (!this.signedIn) {
      this.returningAfterAuth = true;
      this.getUIContext().getRouter().back();
    }
  }

  private fieldBorderColor(field: string): Resource {
    if (this.invalidKey === field) { return $r('app.color.v3_danger'); }
    if (this.focusKey === field) { return $r('app.color.v3_focus'); }
    return $r('app.color.v3_divider');
  }

  private fieldBorderWidth(field: string): number {
    return this.invalidKey === field || this.focusKey === field ? 2 : 1;
  }

  @Builder
  usernameField() {
    Column({ space: 6 }) {
      Text('用户名')
        .fontSize(12)
        .lineHeight(16)
        .fontColor($r('app.color.v3_muted'))
        .padding({ left: 2 })
      TextInput({ text: $$this.username })
        .type(InputType.Normal)
        .maxLength(32)
        .height(46)
        .width('100%')
        .fontSize(15)
        .fontColor($r('app.color.v3_ink'))
        .placeholderColor($r('app.color.v3_muted'))
        .caretColor($r('app.color.v3_focus'))
        .backgroundColor($r('app.color.v3_surface'))
        .borderRadius(10)
        .border({ width: this.fieldBorderWidth('username'), color: this.fieldBorderColor('username') })
        .padding({ left: 12, right: 12 })
        .accessibilityText('用户名')
        .onChange((value: string): void => {
          this.username = value;
          this.clearNotice();
        })
        .onFocus((): void => { this.focusKey = 'username'; })
        .onBlur((): void => { this.focusKey = ''; })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  @Builder
  passwordField() {
    Column({ space: 6 }) {
      Text('密码')
        .fontSize(12)
        .lineHeight(16)
        .fontColor($r('app.color.v3_muted'))
        .padding({ left: 2 })
      TextInput({ text: $$this.password })
        .type(InputType.Password)
        .showPasswordIcon(false)
        .maxLength(128)
        .height(46)
        .width('100%')
        .fontSize(15)
        .fontColor($r('app.color.v3_ink'))
        .placeholderColor($r('app.color.v3_muted'))
        .caretColor($r('app.color.v3_focus'))
        .backgroundColor($r('app.color.v3_surface'))
        .borderRadius(10)
        .border({ width: this.fieldBorderWidth('password'), color: this.fieldBorderColor('password') })
        .padding({ left: 12, right: 12 })
        .accessibilityText('密码')
        .onChange((value: string): void => {
          this.password = value;
          this.clearNotice();
        })
        .onFocus((): void => { this.focusKey = 'password'; })
        .onBlur((): void => { this.focusKey = ''; })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .margin({ top: 14 })
  }

  @Builder
  confirmField() {
    Column({ space: 6 }) {
      Text('确认密码')
        .fontSize(12)
        .lineHeight(16)
        .fontColor($r('app.color.v3_muted'))
        .padding({ left: 2 })
      TextInput({ text: $$this.confirmPassword })
        .type(InputType.Password)
        .showPasswordIcon(false)
        .maxLength(128)
        .height(46)
        .width('100%')
        .fontSize(15)
        .fontColor($r('app.color.v3_ink'))
        .placeholderColor($r('app.color.v3_muted'))
        .caretColor($r('app.color.v3_focus'))
        .backgroundColor($r('app.color.v3_surface'))
        .borderRadius(10)
        .border({ width: this.fieldBorderWidth('confirm'), color: this.fieldBorderColor('confirm') })
        .padding({ left: 12, right: 12 })
        .accessibilityText('确认密码')
        .onChange((value: string): void => {
          this.confirmPassword = value;
          this.clearNotice();
        })
        .onFocus((): void => { this.focusKey = 'confirm'; })
        .onBlur((): void => { this.focusKey = ''; })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .margin({ top: 14 })
  }

  @Builder
  noticeSlot() {
    Row() {
      Text(this.notice)
        .fontSize(12)
        .lineHeight(16)
        .fontColor($r('app.color.v3_danger'))
        .maxLines(2)
        .width('100%')
    }
    .width('100%')
    .height(40)
    .alignItems(VerticalAlign.Top)
    .padding({ top: 7, left: 2, right: 2 })
    .visibility(this.notice.length > 0 ? Visibility.Visible : Visibility.Hidden)
  }

  @Builder
  primaryButton() {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 8 }) {
        if (this.submitBusy) {
          LoadingProgress()
            .width(16)
            .height(16)
            .color($r('app.color.v3_on_ink'))
        }
        Text(this.primaryLabel())
          .fontSize(15)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.v3_on_ink'))
      }
      .width('100%')
      .height('100%')
      .justifyContent(FlexAlign.Center)
    }
    .width('100%')
    .height(46)
    .borderRadius(10)
    .backgroundColor($r('app.color.v3_ink'))
    .enabled(!this.submitBusy)
    .opacity(this.submitBusy ? 0.8 : 1)
    .onClick((): void => { this.submit(); })
  }

  @Builder
  authForm() {
    Column() {
      this.usernameField()
      this.passwordField()
      if (this.accountMode === 'register') {
        this.confirmField()
        Text('邀请码（如需）').width('100%').fontSize(14).fontColor($r('app.color.v3_ink'))
        TextInput({ text: this.inviteCode, placeholder: '邀请制服务请填写邀请码' }).height(46).width('100%')
          .backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_ink'))
          .border({ width: this.fieldBorderWidth('invite'), color: this.fieldBorderColor('invite') })
          .onChange((value: string): void => { this.inviteCode = value; this.clearNotice(); })
      }
      this.noticeSlot()
      this.primaryButton()
      Button(this.accountMode === 'register' ? '已有账号，登录' : '创建账号', { type: ButtonType.Normal })
        .width('100%')
        .height(46)
        .borderRadius(10)
        .backgroundColor(Color.Transparent)
        .border({ width: 1, color: $r('app.color.v3_outline') })
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.v3_ink'))
        .margin({ top: 10 })
        .enabled(!this.submitBusy)
        .onClick((): void => { this.switchMode(); })
      Button('稍后再说', { type: ButtonType.Normal })
        .width('100%')
        .height(44)
        .backgroundColor(Color.Transparent)
        .fontSize(13)
        .fontColor($r('app.color.v3_muted'))
        .margin({ top: 2 })
        .enabled(!this.submitBusy)
        .onClick((): void => { this.getUIContext().getRouter().back(); })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
    .margin({ top: 30 })
  }

  @Builder
  signedPanel() {
    Column() {
      Column({ space: 6 }) {
        Text('账号')
          .fontSize(12)
          .lineHeight(16)
          .fontColor($r('app.color.v3_muted'))
        Text(this.signedName)
          .fontSize(20)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.v3_ink'))
        Text(this.signedExpiry.length > 0 ? `会话有效至 ${this.signedExpiry}` : '本机保持登录')
          .fontSize(12)
          .lineHeight(16)
          .fontColor($r('app.color.v3_muted'))
      }
      .width('100%')
      .alignItems(HorizontalAlign.Start)
      .margin({ top: 26 })

      Button('返回今日', { type: ButtonType.Normal })
        .width('100%')
        .height(46)
        .borderRadius(10)
        .backgroundColor($r('app.color.v3_ink'))
        .fontSize(15)
        .fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.v3_on_ink'))
        .margin({ top: 28 })
        .onClick((): void => { this.getUIContext().getRouter().back(); })

      Button(this.signOutBusy ? '退出中…' : '退出登录', { type: ButtonType.Normal })
        .width('100%')
        .height(44)
        .backgroundColor(Color.Transparent)
        .fontSize(13)
        .fontColor($r('app.color.v3_danger'))
        .margin({ top: 6 })
        .enabled(!this.signOutBusy)
        .onClick((): void => { this.signOut(); })
    }
    .width('100%')
    .alignItems(HorizontalAlign.Start)
  }

  build() {
    Column() {
      Column({ space: 12 }) {
        Image($r('app.media.startIcon'))
          .width(40)
          .height(40)
          .borderRadius(9)
          .objectFit(ImageFit.Contain)
          .border({ width: 1, color: $r('app.color.v3_divider') })
        Text(this.titleText())
          .fontSize(18)
          .lineHeight(24)
          .fontWeight(FontWeight.Medium)
          .fontColor($r('app.color.v3_ink'))
          .margin({ top: 14 })
        if (!this.signedIn) {
          Row({ space: 8 }) {
            Button('登录', { type: ButtonType.Normal }).layoutWeight(1).height(40)
              .borderRadius(20).backgroundColor(this.accountMode === 'login' ? $r('app.color.v3_info_bg') : Color.Transparent)
              .fontColor(this.accountMode === 'login' ? $r('app.color.v3_brand') : $r('app.color.v3_muted'))
              .onClick((): void => { if (this.accountMode !== 'login') { this.switchMode(); } })
            Button('注册', { type: ButtonType.Normal }).layoutWeight(1).height(40)
              .borderRadius(20).backgroundColor(this.accountMode === 'register' ? $r('app.color.v3_info_bg') : Color.Transparent)
              .fontColor(this.accountMode === 'register' ? $r('app.color.v3_brand') : $r('app.color.v3_muted'))
              .onClick((): void => { if (this.accountMode !== 'register') { this.switchMode(); } })
          }
          .width('100%').margin({ top: 18 })
          Text(this.accountMode === 'register' ? '创建账号后会自动登录；记录仍只存本机。' : '登录后可以保存自己的菜谱和照片；记录仍只存本机。')
            .fontSize(14).lineHeight(22).fontColor($r('app.color.v3_muted')).width('100%')
          Button('同步服务地址', { type: ButtonType.Normal })
            .height(40).backgroundColor(Color.Transparent).fontSize(13).fontColor($r('app.color.v3_brand'))
            .onClick((): void => { this.getUIContext().getRouter().pushUrl({ url: 'pages/Settings' }); })
        }
        if (this.signedIn) {
          this.signedPanel()
        } else {
          this.authForm()
          Text('先不登录，直接使用')
            .width('100%').height(44).textAlign(TextAlign.Center).fontSize(14)
            .fontColor($r('app.color.v3_brand')).margin({ top: 8 })
            .onClick((): void => { this.getUIContext().getRouter().back(); })
          Text('同步服务地址可在设置中修改。饮水、睡眠、运动记录始终只存本机。')
            .width('100%').fontSize(12).lineHeight(18).textAlign(TextAlign.Center)
            .fontColor($r('app.color.v3_muted')).margin({ top: 18 })
        }
      }
      .width('100%')
      .layoutWeight(1)
      .justifyContent(FlexAlign.Center)
      .alignItems(HorizontalAlign.Start)
      .padding({ left: 28, right: 28 })

      Text('记录保存在本机 · 登录只同步菜谱与照片')
        .width('100%')
        .textAlign(TextAlign.Center)
        .fontSize(11)
        .lineHeight(16)
        .fontColor($r('app.color.v3_muted'))
        .padding({ bottom: 18 })
    }
    .width('100%')
    .height('100%')
    .backgroundColor($r('app.color.v3_bg'))
  }
}
