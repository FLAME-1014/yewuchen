export interface AccountFailure {
  field: string;
  message: string;
}

export function privateRecipeReturnAfterAuth(previousOwner: string, currentOwner: string, target: string): string {
  const recipeTarget = target === 'recipes' || target === 'photo-preview' || target.startsWith('recipe-');
  if (recipeTarget && previousOwner && currentOwner && previousOwner !== currentOwner) { return 'recipes'; }
  return target;
}

export function accountFieldError(name: string, password: string, confirm: string, register: boolean): AccountFailure | undefined {
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(name)) {
    return { field: 'username', message: '用户名需为 3–32 位字母、数字、下划线、点或短横线' };
  }
  if (password.length < 8 || password.length > 128) {
    return { field: 'password', message: '密码需为 8–128 位' };
  }
  if (register && confirm !== password) {
    return { field: 'confirm', message: '两次输入的密码不一致' };
  }
  return undefined;
}

export function accountSecurityFieldError(currentPassword: string, newPassword: string, confirm: string,
  changePassword: boolean): AccountFailure | undefined {
  if (currentPassword.length < 8 || currentPassword.length > 128) {
    return { field: 'currentPassword', message: '当前密码需为 8–128 位' };
  }
  if (changePassword && (newPassword.length < 8 || newPassword.length > 128)) {
    return { field: 'newPassword', message: '新密码需为 8–128 位' };
  }
  if (changePassword && confirm !== newPassword) {
    return { field: 'confirm', message: '两次输入的新密码不一致' };
  }
  return undefined;
}

export function accountSecurityFailure(raw: string): AccountFailure {
  if (raw.includes('HTTP 403') || raw.includes('当前密码不正确')) {
    return { field: 'currentPassword', message: '当前密码不正确，请重新输入。' };
  }
  if (raw.includes('新密码') || raw.includes('新口令')) {
    return { field: 'newPassword', message: '新密码需为 8–128 位。' };
  }
  if (/timeout|timed out|connect|resolve|network|23000|网络|连接/i.test(raw)) {
    return { field: '', message: '连不上服务，请检查网络后重试。' };
  }
  return accountFailure(raw);
}

function normalizedRecoveryCode(value: string): string { return value.replace(/[\s-]/g, '').toUpperCase(); }

export function formatRecoveryCode(value: string): string {
  const normalized = normalizedRecoveryCode(value);
  return normalized.replace(/(.{4})(?=.)/g, '$1-');
}

export function accountRecoveryFieldError(name: string, recoveryCode: string, newPassword: string,
  confirm: string): AccountFailure | undefined {
  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(name.trim())) {
    return { field: 'username', message: '用户名需为 3–32 位字母、数字、下划线、点或短横线' };
  }
  if (!/^[A-F0-9]{32}$/.test(normalizedRecoveryCode(recoveryCode))) {
    return { field: 'recoveryCode', message: '请输入 32 位十六进制恢复码，可包含空格或短横线' };
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return { field: 'newPassword', message: '新密码需为 8–128 位' };
  }
  if (confirm !== newPassword) { return { field: 'confirm', message: '两次输入的新密码不一致' }; }
  return undefined;
}

export function accountRecoveryFailure(raw: string): AccountFailure {
  if (raw.includes('HTTP 401')) {
    return { field: 'recoveryCode', message: '用户名、恢复码或密码不正确，请检查后重试。' };
  }
  if (raw.includes('HTTP 429') || raw.includes('尝试过于频繁')) {
    return { field: '', message: '尝试过于频繁，请稍后再试。' };
  }
  if (raw.includes('新密码') || raw.includes('新口令')) {
    return { field: 'newPassword', message: '新密码需为 8–128 位。' };
  }
  if (raw.includes('恢复码')) {
    return { field: 'recoveryCode', message: '恢复码格式不正确，请重新输入。' };
  }
  if (/timeout|timed out|connect|resolve|network|23000|网络|连接/i.test(raw)) {
    return { field: '', message: '连不上服务，请检查网络后重试。' };
  }
  return { field: '', message: '密码恢复暂时不可用，请稍后重试。' };
}

export function accountDeletionFieldError(currentPassword: string): AccountFailure | undefined {
  if (currentPassword.length < 8 || currentPassword.length > 128) {
    return { field: 'currentPassword', message: '当前密码需为 8–128 位' };
  }
  return undefined;
}

export function accountDeletionStep(confirmUsername: string, expectedUsername: string, secondConfirmed: boolean): string {
  if (confirmUsername !== expectedUsername) { return 'username'; }
  return secondConfirmed ? 'ready' : 'second-confirmation';
}

export function accountDeletionFailure(raw: string): AccountFailure {
  if (raw.includes('HTTP 403') || raw.includes('当前密码不正确')) {
    return { field: 'currentPassword', message: '当前密码不正确，请重新输入。' };
  }
  if (raw.includes('HTTP 400') || raw.includes('用户名确认不匹配') || (raw.includes('用户名') && raw.includes('确认'))) {
    return { field: 'confirmUsername', message: '用户名需与账号显示名完全一致。' };
  }
  if (/timeout|timed out|connect|resolve|network|23000|网络|连接/i.test(raw)) {
    return { field: '', message: '连不上服务，请检查网络后重试。' };
  }
  return accountFailure(raw);
}

// Keep arbitrary HTTP bodies and network diagnostics out of the form.
export function accountFailure(raw: string): AccountFailure {
  if (raw.includes('HTTP 429') || raw.includes('尝试过于频繁')) {
    return { field: '', message: '尝试过于频繁，请稍后再试。' };
  }
  if (raw.includes('HTTP 409') || raw.includes('用户名已被占用')) {
    return { field: 'username', message: '用户名已被占用，请换一个用户名。' };
  }
  if (raw.includes('HTTP 401') || raw.includes('用户名或密码不正确')) {
    return { field: 'password', message: '用户名或密码不正确。' };
  }
  if (raw.includes('邀请码')) { return { field: 'invite', message: '邀请码无效或已使用。' }; }
  if (raw.includes('HTTP 404') || raw.includes('服务地址')) {
    return { field: '', message: '请检查同步服务地址。' };
  }
  if (/timeout|timed out|connect|resolve|network|23000|网络|连接/i.test(raw)) {
    return { field: '', message: '连不上服务。本机记录照常可用，登录或注册需要网络。' };
  }
  return { field: '', message: '同步服务暂时不可用，请稍后重试。本机记录不受影响。' };
}
