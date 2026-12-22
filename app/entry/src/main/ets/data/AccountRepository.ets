import { http } from '@kit.NetworkKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { url, util } from '@kit.ArkTS';
import { AccountIdentity, AccountSessionController, AccountSessionState, validExpiry } from '../model/AccountSession';
import { ImportedRecipeDraft, PrivateRecipeInput, PrivateRecipePatch, PrivateRecipeRecord, RecipeImportEdits,
  confirmedPrivateRecipeInput, editImportedDraft, readImportedDraft } from '../model/RecipeImportDraft';
import { MAX_SELECTION_SERVINGS, RecipeIngredient, RecipeSelection, positiveInteger, validIngredient } from './Recipes';
import { MAX_RECIPE_PHOTO_BYTES, RecipePhotoFile, cleanRecipePhotoBytes, detectRecipePhotoMime } from './RecipePhoto';

export interface PrivateRecipeShoppingSelection { recipe: PrivateRecipeRecord; servings: number; }

interface AuthResponse { user: AccountIdentity; token: string; expiresAt: string; }
interface AccountAuthRequestBody { username: string; password: string; inviteCode?: string; }
interface AccountPasswordChangeRequestBody { currentPassword: string; newPassword: string; }
interface AccountRevokeSessionsRequestBody { currentPassword: string; }
interface AccountRecoveryCodesRequestBody { currentPassword: string; }
interface AccountPasswordRecoverRequestBody { username: string; recoveryCode: string; newPassword: string; }
interface AccountDeleteRequestBody { currentPassword: string; confirmUsername: string; }
interface AccountSecurityResponse { ok: boolean; revokedSessions: number; }
interface AccountRecoveryCodesResponse { ok: boolean; codes: string[]; }
interface AccountOkResponse { ok: boolean; }
interface AccountRecipeImportRequestBody { url: string; }
interface AccountPrivateShoppingSelectionBody { recipeId: string; servings: number; }
interface AccountPublicShoppingListRequestBody { selections: RecipeSelection[]; }
interface AccountShoppingListRequestBody {
  selections: RecipeSelection[];
  privateSelections: AccountPrivateShoppingSelectionBody[];
}
interface AccountShoppingListResponse { items: RecipeIngredient[]; }
interface UserResponse { user: AccountIdentity; }
interface RecipeListResponse { recipes: PrivateRecipeRecord[]; }
interface RecipeResponse { recipe: PrivateRecipeRecord; }
interface ErrorResponse { error?: string; }

export interface PrivateRecipePhotoDownload { data: ArrayBuffer; mime: string; }

interface AuthSessionTicket {
  token: string;
  repositoryRevision: number;
  controllerRevision: number;
  serviceGeneration: number;
}

function apiError(status: number, body: string): Error {
  try {
    const response = JSON.parse(body) as ErrorResponse;
    if (response && typeof response.error === 'string' && response.error) { return new Error(response.error); }
  } catch {}
  return new Error(`请求失败（HTTP ${status}）`);
}

function validShoppingSelections(selections: RecipeSelection[]): boolean {
  return Array.isArray(selections) && selections.every((selection: RecipeSelection): boolean =>
    !!selection && typeof selection.recipeId === 'string' && selection.recipeId.length > 0 &&
    positiveInteger(selection.servings) && selection.servings <= MAX_SELECTION_SERVINGS);
}

function validPrivateShoppingSelections(selections: PrivateRecipeShoppingSelection[]): boolean {
  return Array.isArray(selections) && selections.length <= 100 && selections.every((selection: PrivateRecipeShoppingSelection): boolean =>
    !!selection && !!selection.recipe && typeof selection.recipe.id === 'string' && selection.recipe.id.length > 0 &&
    positiveInteger(selection.servings) && selection.servings <= MAX_SELECTION_SERVINGS);
}

function checkBaseUrl(baseUrl: string): string {
  const value = baseUrl.trim();
  try {
    if (!value || value.includes('?') || value.includes('#')) { throw new Error('invalid'); }
    const parsed = url.URL.parseURL(value);
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || !parsed.hostname ||
      parsed.username || parsed.password || parsed.search || parsed.hash) { throw new Error('invalid'); }
    const authorityStart = value.indexOf('://') + 3;
    const authorityEndOffset = value.slice(authorityStart).search(/[/?#]/);
    const authority = authorityEndOffset < 0 ? value.slice(authorityStart) :
      value.slice(authorityStart, authorityStart + authorityEndOffset);
    if (authority.includes('@')) { throw new Error('invalid'); }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    throw new Error('服务地址必须是无凭据、无查询和片段的完整 HTTP(S) 地址');
  }
}

export function normalizeServiceAddress(address: string): string { return checkBaseUrl(address); }

export class AccountRepository {
  private baseUrl: string;
  private readonly sessions: AccountSessionController;
  private token: string = '';
  private tokenServiceAddress: string = '';
  private expiresAt: string = '';
  private repositoryRevision: number = 0;
  private controllerRevision: number = 0;
  private serviceGeneration: number = 0;
  private pendingAuthRevision: number = -1;
  private pendingAuthControllerRevision: number = -1;

  constructor(baseUrl: string = 'http://127.0.0.1:3001', sessions: AccountSessionController = new AccountSessionController()) {
    this.baseUrl = checkBaseUrl(baseUrl);
    this.sessions = sessions;
    this.serviceGeneration = this.sessions.bindServiceAddress(this.baseUrl);
    this.controllerRevision = this.sessions.revisionNumber();
  }

  sessionState(): AccountSessionState { return this.sessions.current(); }

  serviceAddress(): string { return this.baseUrl; }

  configureServiceAddress(address: string): void {
    const nextAddress = checkBaseUrl(address);
    if (nextAddress === this.baseUrl) { return; }
    this.baseUrl = nextAddress;
    this.serviceGeneration = this.sessions.bindServiceAddress(nextAddress);
    this.controllerRevision = this.sessions.revisionNumber();
    this.repositoryRevision += 1;
    this.token = '';
    this.tokenServiceAddress = '';
    this.expiresAt = '';
    this.pendingAuthRevision = -1;
    this.pendingAuthControllerRevision = -1;
  }

  private async request(path: string, method: http.RequestMethod, body?: Object, token?: string,
    rawBody?: ArrayBuffer, contentType: string = 'application/json', responseType: http.HttpDataType = http.HttpDataType.STRING): Promise<http.HttpResponse> {
    const client = http.createHttp();
    try {
      const options: http.HttpRequestOptions = { method: method, expectDataType: responseType, usingCache: false,
        usingProxy: false, connectTimeout: 5000, readTimeout: 10000 };
      const header: Record<string, string> = {};
      if (body !== undefined || rawBody !== undefined) {
        header['Content-Type'] = contentType;
        options.extraData = rawBody ?? JSON.stringify(body);
      }
      if (token) { header.Authorization = 'Bearer ' + token; }
      if (Object.keys(header).length) { options.header = header; }
      return await client.request(this.baseUrl + path, options);
    } finally { client.destroy(); }
  }

  private ticketIsCurrent(ticket: AuthSessionTicket, allowSigningOut: boolean = false): boolean {
    const state = this.sessions.current();
    const phaseIsCurrent = state.phase === 'signed-in' || (allowSigningOut && state.phase === 'signing-out');
    return this.token === ticket.token && this.tokenServiceAddress === this.baseUrl &&
      this.repositoryRevision === ticket.repositoryRevision && this.controllerRevision === ticket.controllerRevision &&
      this.sessions.revisionNumber() === ticket.controllerRevision &&
      this.sessions.isBoundTo(this.baseUrl, ticket.serviceGeneration) && ticket.serviceGeneration === this.serviceGeneration &&
      phaseIsCurrent && state.expiresAt === this.expiresAt;
  }

  private clearLocalSession(message?: string, ticket?: AuthSessionTicket): void {
    if (ticket && !this.ticketIsCurrent(ticket, true)) { return; }
    this.token = '';
    this.tokenServiceAddress = '';
    this.expiresAt = '';
    this.repositoryRevision += 1;
    this.sessions.finishSignOut(message);
    this.controllerRevision = this.sessions.revisionNumber();
  }

  private requireSession(): AuthSessionTicket {
    const state = this.sessions.current();
    const ticket: AuthSessionTicket = { token: this.token, repositoryRevision: this.repositoryRevision,
      controllerRevision: this.controllerRevision, serviceGeneration: this.serviceGeneration };
    const addressMatches = this.sessions.isBoundTo(this.baseUrl, this.serviceGeneration) &&
      this.tokenServiceAddress === this.baseUrl;
    const controllerMatches = this.sessions.revisionNumber() === this.controllerRevision;
    if (!this.token || !addressMatches || !controllerMatches || state.phase !== 'signed-in' ||
      state.expiresAt !== this.expiresAt || !validExpiry(this.expiresAt) || Date.parse(this.expiresAt) <= Date.now()) {
      if (this.token && addressMatches && controllerMatches && state.phase === 'signed-in' && state.expiresAt === this.expiresAt) {
        this.clearLocalSession('登录状态已过期，请重新登录', ticket);
      } else {
        this.token = '';
        this.tokenServiceAddress = '';
        this.expiresAt = '';
      }
      throw new Error('请先登录账号');
    }
    return ticket;
  }

  private async responseText(path: string, method: http.RequestMethod, body?: Object, token?: string,
    rawBody?: ArrayBuffer, contentType: string = 'application/json', expected?: number,
    ticket?: AuthSessionTicket): Promise<string> {
    const response = await this.request(path, method, body, token, rawBody, contentType);
    const text = response.result;
    if (typeof text !== 'string') { throw new Error('服务返回的数据格式无效'); }
    if (expected !== undefined && response.responseCode !== expected) {
      if (response.responseCode === 401 && ticket) { this.clearLocalSession('登录状态已过期，请重新登录', ticket); }
      throw apiError(response.responseCode, text);
    }
    if (expected === undefined && (response.responseCode < 200 || response.responseCode >= 300)) {
      if (response.responseCode === 401 && ticket) { this.clearLocalSession('登录状态已过期，请重新登录', ticket); }
      throw apiError(response.responseCode, text);
    }
    return text;
  }

  private async privateText(path: string, method: http.RequestMethod, body?: Object, expected?: number,
    rawBody?: ArrayBuffer, contentType: string = 'application/json'): Promise<string> {
    const ticket = this.requireSession();
    const raw = await this.responseText(path, method, body, ticket.token, rawBody, contentType, expected, ticket);
    if (!this.ticketIsCurrent(ticket)) { throw new Error('账号会话已切换，请重试'); }
    return raw;
  }

  private async authRequest(path: string, username: string, password: string, expectedStatus: number, inviteCode: string = ''): Promise<AccountIdentity> {
    this.serviceGeneration = this.sessions.bindServiceAddress(this.baseUrl);
    this.controllerRevision = this.sessions.revisionNumber();
    this.repositoryRevision += 1;
    const requestRevision = this.repositoryRevision;
    this.token = '';
    this.tokenServiceAddress = '';
    this.expiresAt = '';
    this.sessions.beginSignIn();
    this.controllerRevision = this.sessions.revisionNumber();
    this.pendingAuthRevision = requestRevision;
    this.pendingAuthControllerRevision = this.controllerRevision;
    try {
      const body: AccountAuthRequestBody = { username: username, password: password };
      if (path === '/auth/register' && inviteCode.trim()) { body.inviteCode = inviteCode.trim(); }
      const result = await this.request(path, http.RequestMethod.POST, body);
      if (result.responseCode !== expectedStatus) {
        if (result.responseCode === 400 && typeof result.result === 'string') {
          throw apiError(result.responseCode, result.result);
        }
        throw new Error(`请求失败（HTTP ${result.responseCode}）`);
      }
      const raw = result.result;
      if (typeof raw !== 'string') { throw new Error('账号登录响应格式无效'); }
      if (this.repositoryRevision !== requestRevision || this.sessions.revisionNumber() !== this.controllerRevision ||
        !this.sessions.isBoundTo(this.baseUrl, this.serviceGeneration)) { throw new Error('登录请求已被后续会话操作取代'); }
      const response = JSON.parse(raw) as AuthResponse;
      if (!response || !response.user || typeof response.token !== 'string' || !response.token ||
        !validExpiry(response.expiresAt) || !response.user.id || !response.user.username) {
        throw new Error('账号登录响应格式无效');
      }
      this.sessions.acceptSession(response.user, response.expiresAt);
      this.controllerRevision = this.sessions.revisionNumber();
      this.token = response.token;
      this.tokenServiceAddress = this.baseUrl;
      this.expiresAt = response.expiresAt;
      if (this.pendingAuthRevision === requestRevision) {
        this.pendingAuthRevision = -1;
        this.pendingAuthControllerRevision = -1;
      }
      return { id: response.user.id, username: response.user.username, createdAt: response.user.createdAt };
    } catch (error) {
      if (this.repositoryRevision === requestRevision && this.sessions.revisionNumber() === this.controllerRevision &&
        this.sessions.isBoundTo(this.baseUrl, this.serviceGeneration)) {
        this.token = '';
        this.tokenServiceAddress = '';
        this.expiresAt = '';
        this.sessions.failSignIn(error instanceof Error ? error.message : '登录失败');
        this.controllerRevision = this.sessions.revisionNumber();
      }
      if (this.pendingAuthRevision === requestRevision) {
        this.pendingAuthRevision = -1;
        this.pendingAuthControllerRevision = -1;
      }
      throw new Error(error instanceof Error ? error.message : '登录失败');
    }
  }

  register(username: string, password: string, inviteCode: string = ''): Promise<AccountIdentity> {
    return this.authRequest('/auth/register', username, password, 201, inviteCode);
  }

  login(username: string, password: string): Promise<AccountIdentity> {
    return this.authRequest('/auth/login', username, password, 200);
  }

  private async securityRequest(path: string, body: Object): Promise<void> {
    const raw = await this.privateText(path, http.RequestMethod.POST, body, 200);
    let response: AccountSecurityResponse;
    try { response = JSON.parse(raw) as AccountSecurityResponse; }
    catch { throw new Error('账号安全操作响应格式无效'); }
    if (!response || response.ok !== true || !Number.isSafeInteger(response.revokedSessions) || response.revokedSessions < 0) {
      throw new Error('账号安全操作响应格式无效');
    }
    // The server preserves this Bearer and its expiry; keep local session and draft ownership unchanged.
  }

  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const body: AccountPasswordChangeRequestBody = { currentPassword: currentPassword, newPassword: newPassword };
    return this.securityRequest('/auth/password/change', body);
  }

  revokeOtherSessions(currentPassword: string): Promise<void> {
    const body: AccountRevokeSessionsRequestBody = { currentPassword: currentPassword };
    return this.securityRequest('/auth/sessions/revoke-others', body);
  }

  async generateRecoveryCodes(currentPassword: string): Promise<string[]> {
    const body: AccountRecoveryCodesRequestBody = { currentPassword: currentPassword };
    const raw = await this.privateText('/auth/recovery-codes', http.RequestMethod.POST, body, 200);
    let response: AccountRecoveryCodesResponse;
    try { response = JSON.parse(raw) as AccountRecoveryCodesResponse; }
    catch { throw new Error('恢复码响应格式无效'); }
    const codePattern = /^[A-F0-9]{32}$/;
    if (!response || response.ok !== true || !Array.isArray(response.codes) || response.codes.length !== 8 ||
      !response.codes.every((code: string): boolean => typeof code === 'string' && codePattern.test(code)) ||
      new Set(response.codes).size !== 8) { throw new Error('恢复码响应格式无效'); }
    return response.codes.slice();
  }

  async recoverPassword(username: string, recoveryCode: string, newPassword: string): Promise<void> {
    const requestRevision = this.repositoryRevision;
    const controllerRevision = this.sessions.revisionNumber();
    const serviceGeneration = this.serviceGeneration;
    const body: AccountPasswordRecoverRequestBody = { username: username.trim(),
      recoveryCode: recoveryCode.replace(/[\s-]/g, '').toUpperCase(),
      newPassword: newPassword };
    const result = await this.request('/auth/password/recover', http.RequestMethod.POST, body);
    if (this.repositoryRevision !== requestRevision || this.sessions.revisionNumber() !== controllerRevision ||
      !this.sessions.isBoundTo(this.baseUrl, serviceGeneration)) { throw new Error('密码恢复请求已被后续账号操作取代，请重试'); }
    if (result.responseCode === 401) { throw new Error('HTTP 401'); }
    if (result.responseCode !== 200) { throw apiError(result.responseCode, typeof result.result === 'string' ? result.result : ''); }
    const raw = result.result;
    if (typeof raw !== 'string') { throw new Error('密码恢复响应格式无效'); }
    let response: AccountOkResponse;
    try { response = JSON.parse(raw) as AccountOkResponse; }
    catch { throw new Error('密码恢复响应格式无效'); }
    if (!response || response.ok !== true) { throw new Error('密码恢复响应格式无效'); }
  }

  async deleteAccount(currentPassword: string, confirmUsername: string): Promise<void> {
    const ticket = this.requireSession();
    const body: AccountDeleteRequestBody = { currentPassword: currentPassword, confirmUsername: confirmUsername };
    const response = await this.request('/auth/account', http.RequestMethod.DELETE, body, ticket.token);
    if (response.responseCode !== 204) {
      if (response.responseCode === 401) { this.clearLocalSession('登录状态已过期，请重新登录', ticket); }
      throw apiError(response.responseCode, typeof response.result === 'string' ? response.result : '');
    }
    if (!this.ticketIsCurrent(ticket)) { throw new Error('账号会话已切换，请重试'); }
    this.clearLocalSession('账号已删除', ticket);
  }

  async logout(): Promise<void> {
    let currentTicket: AuthSessionTicket;
    try { currentTicket = this.requireSession(); } catch {
      const state = this.sessions.current();
      const canCancelPendingLogin = this.pendingAuthRevision === this.repositoryRevision &&
        this.pendingAuthControllerRevision === this.controllerRevision && state.phase === 'signing-in' &&
        this.sessions.isBoundTo(this.baseUrl, this.serviceGeneration) &&
        this.sessions.revisionNumber() === this.controllerRevision;
      if (canCancelPendingLogin) {
        this.repositoryRevision += 1;
        this.pendingAuthRevision = -1;
        this.pendingAuthControllerRevision = -1;
        this.token = '';
        this.tokenServiceAddress = '';
        this.expiresAt = '';
        this.sessions.finishSignOut();
        this.controllerRevision = this.sessions.revisionNumber();
      }
      return;
    }
    this.repositoryRevision += 1;
    this.sessions.beginSignOut();
    this.controllerRevision = this.sessions.revisionNumber();
    const logoutTicket: AuthSessionTicket = { token: currentTicket.token, repositoryRevision: this.repositoryRevision,
      controllerRevision: this.controllerRevision, serviceGeneration: currentTicket.serviceGeneration };
    try {
      await this.responseText('/auth/logout', http.RequestMethod.POST, undefined, logoutTicket.token, undefined,
        'application/json', 200, logoutTicket);
    } finally {
      if (this.ticketIsCurrent(logoutTicket, true)) { this.clearLocalSession(undefined, logoutTicket); }
    }
  }

  async refreshIdentity(): Promise<AccountIdentity> {
    const ticket = this.requireSession();
    const raw = await this.responseText('/auth/me', http.RequestMethod.GET, undefined, ticket.token, undefined,
      'application/json', 200, ticket);
    if (!this.ticketIsCurrent(ticket)) { throw new Error('账号会话已切换，请重试'); }
    try {
      const response = JSON.parse(raw) as UserResponse;
      const current = this.sessions.current();
      if (!response || !response.user || typeof response.user.id !== 'string' || !response.user.id ||
        response.user.id !== current.user?.id || typeof response.user.username !== 'string' || !response.user.username ||
        typeof response.user.createdAt !== 'string') { throw new Error('账号资料格式无效'); }
      this.sessions.updateIdentity(response.user);
      return response.user;
    } catch {
      // No await follows the ticket check; also clear a controller rejected during validation.
      this.clearLocalSession('账号资料无效，请重新登录');
      throw new Error('账号资料格式无效');
    }
  }

  async importRecipe(url: string): Promise<ImportedRecipeDraft> {
    if (!url.trim()) { throw new Error('请输入菜谱链接'); }
    const body: AccountRecipeImportRequestBody = { url: url.trim() };
    const raw = await this.responseText('/recipes/import', http.RequestMethod.POST, body,
      undefined, undefined, 'application/json', 200);
    return readImportedDraft(raw);
  }

  async calculateShoppingList(selections: RecipeSelection[] = [],
    privateSelections: PrivateRecipeShoppingSelection[] = []): Promise<RecipeIngredient[]> {
    if (!validShoppingSelections(selections) || !validPrivateShoppingSelections(privateSelections)) {
      throw new Error('采购菜谱份数须为 1 到 12 的整数，个人菜谱最多 100 项');
    }
    const privateRequestSelections: AccountPrivateShoppingSelectionBody[] = privateSelections.map(
      (selection: PrivateRecipeShoppingSelection): AccountPrivateShoppingSelectionBody => {
        return { recipeId: selection.recipe.id, servings: selection.servings };
      });
    const body: AccountShoppingListRequestBody = { selections: selections, privateSelections: privateRequestSelections };
    const raw = await this.privateText('/shopping-list', http.RequestMethod.POST, body, 200);
    const response = JSON.parse(raw) as AccountShoppingListResponse;
    if (!response || !Array.isArray(response.items) || !response.items.every(validIngredient)) {
      throw new Error('采购清单响应格式无效');
    }
    return response.items;
  }

  async calculatePublicShoppingList(selections: RecipeSelection[]): Promise<RecipeIngredient[]> {
    if (!validShoppingSelections(selections)) { throw new Error('采购菜谱份数须为 1 到 12 的整数'); }
    const body: AccountPublicShoppingListRequestBody = { selections: selections };
    const raw = await this.responseText('/shopping-list', http.RequestMethod.POST, body, undefined, undefined,
      'application/json', 200);
    const response = JSON.parse(raw) as AccountShoppingListResponse;
    if (!response || !Array.isArray(response.items) || !response.items.every(validIngredient)) {
      throw new Error('采购清单响应格式无效');
    }
    return response.items;
  }

  editImportDraft(draft: ImportedRecipeDraft, edits: RecipeImportEdits): ImportedRecipeDraft {
    return editImportedDraft(draft, edits);
  }

  async listMyRecipes(): Promise<PrivateRecipeRecord[]> {
    const raw = await this.privateText('/my/recipes', http.RequestMethod.GET, undefined, 200);
    const response = JSON.parse(raw) as RecipeListResponse;
    if (!response || !Array.isArray(response.recipes) || !response.recipes.every((recipe: PrivateRecipeRecord): boolean =>
      !!recipe && typeof recipe.id === 'string' && recipe.id.length > 0 && typeof recipe.name === 'string' &&
      Array.isArray(recipe.ingredients) && Array.isArray(recipe.steps))) { throw new Error('个人菜谱列表格式无效'); }
    return response.recipes;
  }

  async saveConfirmedRecipe(draft: ImportedRecipeDraft): Promise<PrivateRecipeRecord> {
    const input: PrivateRecipeInput = confirmedPrivateRecipeInput(draft);
    return this.createMyRecipe(input);
  }

  async createMyRecipe(input: PrivateRecipeInput): Promise<PrivateRecipeRecord> {
    const raw = await this.privateText('/my/recipes', http.RequestMethod.POST, input, 201);
    const response = JSON.parse(raw) as RecipeResponse;
    if (!response || !response.recipe || typeof response.recipe.id !== 'string' || !response.recipe.id) {
      throw new Error('个人菜谱保存响应无效');
    }
    return response.recipe;
  }

  async getMyRecipe(id: string): Promise<PrivateRecipeRecord> {
    const raw = await this.privateText('/my/recipes/' + encodeURIComponent(id), http.RequestMethod.GET, undefined, 200);
    const response = JSON.parse(raw) as RecipeResponse;
    if (!response || !response.recipe || typeof response.recipe.id !== 'string' || response.recipe.id !== id) {
      throw new Error('个人菜谱详情响应无效');
    }
    return response.recipe;
  }

  async updateMyRecipe(id: string, patch: PrivateRecipePatch): Promise<PrivateRecipeRecord> {
    if (deviceInfo.sdkApiVersion < 26) { throw new Error('当前系统暂不支持在线编辑个人菜谱，需要 API 26 或更高版本'); }
    const raw = await this.privateText('/my/recipes/' + encodeURIComponent(id), http.RequestMethod.PATCH, patch, 200);
    const response = JSON.parse(raw) as RecipeResponse;
    if (!response || !response.recipe || typeof response.recipe.id !== 'string' || response.recipe.id !== id) {
      throw new Error('个人菜谱更新响应无效');
    }
    return response.recipe;
  }

  async deleteMyRecipe(id: string): Promise<void> {
    await this.privateText('/my/recipes/' + encodeURIComponent(id), http.RequestMethod.DELETE, undefined, 204);
  }

  async uploadPhoto(id: string, photo: RecipePhotoFile): Promise<PrivateRecipeRecord> {
    if (!photo.metadataCleaned || photo.size <= 0 || photo.size > MAX_RECIPE_PHOTO_BYTES || photo.data.byteLength !== photo.size ||
      detectRecipePhotoMime(photo.data) !== photo.mime) { throw new Error('照片格式或大小无效'); }
    const cleanData = await cleanRecipePhotoBytes(photo.data, photo.mime);
    const raw = await this.privateText('/my/recipes/' + encodeURIComponent(id) + '/photo', http.RequestMethod.POST,
      undefined, 201, cleanData, photo.mime);
    const response = JSON.parse(raw) as RecipeResponse;
    if (!response || !response.recipe || typeof response.recipe.id !== 'string' || response.recipe.id !== id) {
      throw new Error('照片上传响应无效');
    }
    return response.recipe;
  }

  async downloadPhoto(id: string): Promise<PrivateRecipePhotoDownload> {
    const ticket = this.requireSession();
    const response = await this.request('/my/recipes/' + encodeURIComponent(id) + '/photo', http.RequestMethod.GET,
      undefined, ticket.token, undefined, 'application/json', http.HttpDataType.ARRAY_BUFFER);
    if (response.responseCode < 200 || response.responseCode >= 300) {
      const body = typeof response.result === 'string' ? response.result :
        response.result instanceof ArrayBuffer ? util.TextDecoder.create('utf-8').decodeToString(new Uint8Array(response.result)) : '';
      if (response.responseCode === 401) { this.clearLocalSession('登录状态已过期，请重新登录', ticket); }
      throw apiError(response.responseCode, body);
    }
    if (!this.ticketIsCurrent(ticket)) { throw new Error('账号会话已切换，请重试'); }
    if (!(response.result instanceof ArrayBuffer) || response.result.byteLength > MAX_RECIPE_PHOTO_BYTES) {
      throw new Error('照片下载响应无效');
    }
    const mime = detectRecipePhotoMime(response.result);
    if (!mime) { throw new Error('服务器返回了不支持的照片格式'); }
    return { data: response.result, mime: mime };
  }

  async deletePhoto(id: string): Promise<PrivateRecipeRecord> {
    const raw = await this.privateText('/my/recipes/' + encodeURIComponent(id) + '/photo', http.RequestMethod.DELETE, undefined, 200);
    const response = JSON.parse(raw) as RecipeResponse;
    if (!response || !response.recipe || typeof response.recipe.id !== 'string' || response.recipe.id !== id) {
      throw new Error('照片删除响应无效');
    }
    return response.recipe;
  }
}
