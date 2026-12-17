export interface AccountIdentity {
  id: string;
  username: string;
  createdAt: string;
}

export interface AccountSessionState {
  phase: string;
  user?: AccountIdentity;
  expiresAt?: string;
  message?: string;
}

export function signedOutState(message?: string): AccountSessionState {
  return { phase: 'signed-out', message: message };
}

export function signingInState(): AccountSessionState { return { phase: 'signing-in' }; }

export function signingOutState(state: AccountSessionState): AccountSessionState {
  return { phase: 'signing-out', user: state.user, expiresAt: state.expiresAt };
}

export function validExpiry(text: string): boolean {
  return typeof text === 'string' && Number.isFinite(Date.parse(text));
}

export function signedInState(user: AccountIdentity, expiresAt: string): AccountSessionState {
  if (!user || typeof user.id !== 'string' || !user.id || typeof user.username !== 'string' || !user.username ||
    typeof user.createdAt !== 'string' || !validExpiry(expiresAt) || Date.parse(expiresAt) <= Date.now()) {
    throw new Error('账号会话信息无效');
  }
  return { phase: 'signed-in', user: { id: user.id, username: user.username, createdAt: user.createdAt }, expiresAt: expiresAt };
}

// Account state is separate from the health Journal and never carries the Bearer token.
export class AccountSessionController {
  private state: AccountSessionState = signedOutState();

  private revision: number = 0;

  private serviceAddress: string = '';

  private serviceGeneration: number = 0;

  bindServiceAddress(address: string): number {
    if (this.serviceAddress !== address) {
      this.serviceAddress = address;
      this.serviceGeneration += 1;
      this.revision += 1;
      this.state = signedOutState();
    }
    return this.serviceGeneration;
  }

  isBoundTo(address: string, generation: number): boolean {
    return this.serviceAddress === address && this.serviceGeneration === generation;
  }

  revisionNumber(): number { return this.revision; }

  current(): AccountSessionState {
    return { phase: this.state.phase, user: this.state.user ? { id: this.state.user.id,
      username: this.state.user.username, createdAt: this.state.user.createdAt } : undefined,
      expiresAt: this.state.expiresAt, message: this.state.message };
  }

  beginSignIn(): AccountSessionState {
    this.revision += 1;
    this.state = signingInState();
    return this.current();
  }

  acceptSession(user: AccountIdentity, expiresAt: string): AccountSessionState {
    this.revision += 1;
    this.state = signedInState(user, expiresAt);
    return this.current();
  }

  updateIdentity(user: AccountIdentity): AccountSessionState {
    const expiresAt = this.state.expiresAt;
    if (this.state.phase !== 'signed-in' || !expiresAt || Date.parse(expiresAt) <= Date.now()) {
      this.finishSignOut('登录状态已过期，请重新登录');
      throw new Error('请先登录账号');
    }
    if (!user || !this.state.user || user.id !== this.state.user.id) {
      this.finishSignOut('账号身份与当前会话不一致，请重新登录');
      throw new Error('账号身份与当前会话不一致，请重新登录');
    }
    try { this.state = signedInState(user, expiresAt); }
    catch {
      this.finishSignOut('账号资料无效，请重新登录');
      throw new Error('账号资料无效，请重新登录');
    }
    // Profile refresh keeps pending requests in the same authenticated session.
    return this.current();
  }

  failSignIn(message: string): AccountSessionState {
    this.revision += 1;
    this.state = signedOutState(message);
    return this.current();
  }

  beginSignOut(): AccountSessionState {
    this.revision += 1;
    if (this.state.phase !== 'signed-in' || !this.state.expiresAt || Date.parse(this.state.expiresAt) <= Date.now()) {
      this.state = signedOutState();
    } else { this.state = signingOutState(this.state); }
    return this.current();
  }

  finishSignOut(message?: string): AccountSessionState {
    this.revision += 1;
    this.state = signedOutState(message);
    return this.current();
  }
}
