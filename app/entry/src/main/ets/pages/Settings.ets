import { common } from '@kit.AbilityKit';
import { image } from '@kit.ImageKit';
import { accountRepository } from '../data/AccountService';
import { PrivateRecipeShoppingSelection } from '../data/AccountRepository';
import { readAppPreferences, writeAppPreferences, AppPreferenceValues } from '../data/AppPreferences';
import { chooseJournal, exportJournal, loadJournal, saveJournal } from '../data/JournalFile';
import { bundledRecipes } from '../data/Catalog';
import { shareStructuredRecipe, shareRecipePhoto } from '../data/RecipeShare';
import { chooseRecipePhoto, RecipePhotoFile, removeRecipePhotoFile, savePrivatePhotoForSharing } from '../data/RecipePhoto';
import { CatalogRecipe, RecipeIngredient, RecipeSelection } from '../data/Recipes';
import { ImportedRecipeDraft, PrivateRecipeRecord, PrivateRecipeIngredient, PrivateRecipeStep,
  PrivateRecipePatch, RecipeImportEdits } from '../model/RecipeImportDraft';
import { Journal, MealPlan, backupSummary, localData, newJournal, dayKey } from '../model/Journal';

@Entry
@Component
struct Settings {
  @State journal: Journal = newJournal();
  @State activeSection: string = 'settings';
  @State serviceAddressText: string = 'http://127.0.0.1:3001';
  @State servicePanelOpen: boolean = false;
  @State signedIn: boolean = false;
  @State signedUser: string = '';
  @State waterGoal: number = 2000;
  @State sleepGoal: number = 480;
  @State workoutGoal: number = 30;
  @State noticeText: string = '';
  @State busy: boolean = false;
  @State pendingJournal: Journal | undefined = undefined;
  @State privateRecipes: PrivateRecipeRecord[] = [];
  @State draft: ImportedRecipeDraft | undefined = undefined;
  @State importUrl: string = '';
  @State editName: string = '';
  @State editCategory: string = '';
  @State editDifficulty: string = 'easy';
  @State editMealSlots: string = 'lunch,dinner';
  @State editServings: string = '1';
  @State editMinutes: string = '20';
  @State editIngredients: string = '';
  @State editSteps: string = '';
  @State editingId: string = '';
  @State selectedRecipe: PrivateRecipeRecord | undefined = undefined;
  @State selectedPhoto: image.PixelMap | undefined = undefined;
  @State shoppingSelections: RecipeSelection[] = [];
  @State shoppingPublicSelections: RecipeSelection[] = [];
  @State shoppingNotice: string = '';
  private folderPath: string = '';
  private appContext: common.UIAbilityContext | undefined = undefined;
  private photoFile: RecipePhotoFile | undefined = undefined;

  aboutToAppear(): void {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.appContext = context;
    this.folderPath = context.filesDir;
    this.reloadLocal();
    const prefs: AppPreferenceValues = readAppPreferences(this.folderPath);
    this.serviceAddressText = prefs.serviceUrl;
    try {
      accountRepository.configureServiceAddress(prefs.serviceUrl);
    } catch {
      this.noticeText = '保存的同步服务地址无效';
    }
    this.refreshAccount();
    if (AppStorage.get<boolean>('v3OpenPrivateRecipes') === true) {
      AppStorage.setOrCreate<boolean>('v3OpenPrivateRecipes', false);
      if (this.signedIn) {
        this.activeSection = 'recipes';
      } else {
        this.noticeText = '登录后可查看个人菜谱';
      }
    }
  }

  onPageShow(): void {
    this.reloadLocal();
    this.refreshAccount();
    if (this.activeSection === 'recipes' && this.signedIn) { this.loadPrivateRecipes(); }
  }

  aboutToDisappear(): void {
    const context = this.appContext;
    const photo = this.photoFile;
    if (context && photo) { removeRecipePhotoFile(context, photo); }
  }

  private reloadLocal(): void {
    try {
      this.journal = loadJournal(this.folderPath);
      this.waterGoal = localData(this.journal).waterGoalMl || 2000;
      this.sleepGoal = localData(this.journal).sleepGoalMinutes ?? 480;
      this.workoutGoal = localData(this.journal).workoutGoalMinutes ?? 30;
      localData(this.journal).waterGoalMl = this.waterGoal;
      localData(this.journal).sleepGoalMinutes = this.sleepGoal;
      localData(this.journal).workoutGoalMinutes = this.workoutGoal;
    } catch {
      this.noticeText = '本机资料读取失败，请从有效备份恢复';
    }
  }

  private refreshAccount(): void {
    const session = accountRepository.sessionState();
    this.signedIn = session.phase === 'signed-in' && !!session.expiresAt && Date.parse(session.expiresAt) > Date.now();
    this.signedUser = this.signedIn ? (session.user?.username ?? '') : '';
  }

  private async loadPrivateRecipes(duringMutation: boolean = false): Promise<void> {
    if (!this.signedIn || (this.busy && !duringMutation)) { return; }
    if (!duringMutation) { this.busy = true; }
    try {
      this.privateRecipes = await accountRepository.listMyRecipes();
      this.shoppingSelections = this.shoppingSelections.filter((selection: RecipeSelection): boolean =>
        this.privateRecipes.some((recipe: PrivateRecipeRecord): boolean => recipe.id === selection.recipeId && recipe.servings !== null));
      if (!duringMutation) { this.noticeText = ''; }
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '个人菜谱读取失败';
    } finally {
      if (!duringMutation) { this.busy = false; }
    }
  }

  private setGoal(kind: string, delta: number): void {
    const local = localData(this.journal);
    if (kind === 'water') {
      local.waterGoalMl = Math.max(500, Math.min(5000, (local.waterGoalMl || 2000) + delta));
      this.waterGoal = local.waterGoalMl;
    } else if (kind === 'sleep') {
      local.sleepGoalMinutes = Math.max(240, Math.min(720, (local.sleepGoalMinutes ?? 480) + delta));
      this.sleepGoal = local.sleepGoalMinutes;
    } else {
      local.workoutGoalMinutes = Math.max(10, Math.min(120, (local.workoutGoalMinutes ?? 30) + delta));
      this.workoutGoal = local.workoutGoalMinutes;
    }
    try {
      saveJournal(this.folderPath, this.journal);
      this.journal = loadJournal(this.folderPath);
      this.waterGoal = localData(this.journal).waterGoalMl || 2000;
      this.sleepGoal = localData(this.journal).sleepGoalMinutes ?? 480;
      this.workoutGoal = localData(this.journal).workoutGoalMinutes ?? 30;
      this.noticeText = '每日目标已保存';
    } catch {
      this.noticeText = '目标保存失败';
    }
  }

  private resetGoals(): void {
    localData(this.journal).waterGoalMl = 2000;
    localData(this.journal).sleepGoalMinutes = 480;
    localData(this.journal).workoutGoalMinutes = 30;
    this.waterGoal = 2000;
    this.sleepGoal = 480;
    this.workoutGoal = 30;
    try {
      saveJournal(this.folderPath, this.journal);
      this.journal = loadJournal(this.folderPath);
      this.waterGoal = localData(this.journal).waterGoalMl || 2000;
      this.sleepGoal = localData(this.journal).sleepGoalMinutes ?? 480;
      this.workoutGoal = localData(this.journal).workoutGoalMinutes ?? 30;
      this.noticeText = '已恢复默认目标';
    } catch {
      this.noticeText = '目标保存失败';
    }
  }

  private saveServiceAddress(): void {
    try {
      accountRepository.configureServiceAddress(this.serviceAddressText);
      const normalized = accountRepository.serviceAddress();
      const prefs: AppPreferenceValues = readAppPreferences(this.folderPath);
      writeAppPreferences(this.folderPath, { serviceUrl: normalized, onboardingComplete: prefs.onboardingComplete });
      this.serviceAddressText = normalized;
      this.refreshAccount();
      this.noticeText = '同步服务地址已保存';
      this.servicePanelOpen = false;
    } catch (error) {
      this.noticeText = error instanceof Error ? error.message : '服务地址无效';
    }
  }

  private async exportBackup(): Promise<void> {
    if (!this.appContext) { return; }
    try {
      const saved = await exportJournal(this.appContext, this.journal, '贪狼化忌备份.json');
      this.noticeText = saved ? '已导出备份' : '已取消导出';
    } catch {
      this.noticeText = '未能导出备份';
    }
  }

  private async selectBackup(): Promise<void> {
    if (!this.appContext) { return; }
    this.pendingJournal = undefined;
    try {
      this.pendingJournal = await chooseJournal(this.appContext);
      this.noticeText = this.pendingJournal ? '已读取备份，请核对摘要后确认恢复' : '';
    } catch {
      this.noticeText = '无法读取备份，原数据已保留';
    }
  }

  private confirmRestore(): void {
    if (!this.pendingJournal) { return; }
    try {
      saveJournal(this.folderPath, this.pendingJournal);
      this.journal = loadJournal(this.folderPath);
      localData(this.journal).waterGoalMl = localData(this.journal).waterGoalMl || 2000;
      this.waterGoal = localData(this.journal).waterGoalMl;
      this.sleepGoal = localData(this.journal).sleepGoalMinutes ?? 480;
      this.workoutGoal = localData(this.journal).workoutGoalMinutes ?? 30;
      this.pendingJournal = undefined;
      this.noticeText = '已恢复备份';
    } catch {
      this.noticeText = '恢复失败，原数据已保留';
    }
  }

  private async signOut(): Promise<void> {
    if (this.busy) { return; }
    this.busy = true;
    try {
      await accountRepository.logout();
      this.refreshAccount();
      this.privateRecipes = [];
      this.activeSection = 'settings';
      this.noticeText = '已退出登录，本机记录仍保留';
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '退出登录失败';
    } finally {
      this.busy = false;
    }
  }

  private openAuth(): void {
    this.getUIContext().getRouter().pushUrl({ url: 'pages/Account' });
  }

  private beginImport(): void {
    if (!this.signedIn) { this.noticeText = '请先登录再导入菜谱'; return; }
    this.activeSection = 'import';
    this.draft = undefined;
    this.importUrl = '';
    this.noticeText = '';
  }

  private async requestImport(): Promise<void> {
    if (this.busy) { return; }
    this.busy = true;
    try {
      this.draft = await accountRepository.importRecipe(this.importUrl);
      this.editName = this.draft.name;
      this.editCategory = this.draft.category ?? '';
      this.editDifficulty = this.draft.difficulty ?? 'easy';
      this.editMealSlots = this.draft.mealSlots.join(',');
      this.editServings = this.draft.servings === null ? '' : String(this.draft.servings);
      this.editMinutes = this.draft.timeMinutes === null ? '' : String(this.draft.timeMinutes);
      this.editIngredients = JSON.stringify(this.draft.ingredients, null, 2);
      this.editSteps = this.draft.steps.map((step: PrivateRecipeStep): string => step.text).join('\n');
      this.noticeText = '核对并编辑后，确认才会保存到账号';
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '菜谱导入失败';
    } finally {
      this.busy = false;
    }
  }

  private readEditedIngredients(): PrivateRecipeIngredient[] {
    const rows = JSON.parse(this.editIngredients) as ImportedRecipeDraft['ingredients'];
    return rows.map((row: ImportedRecipeDraft['ingredients'][number]): PrivateRecipeIngredient => ({ name: row.name, quantity: row.quantity, unit: row.unit,
      pending: row.pending, raw: row.raw, reason: row.reason }));
  }

  private readEditedSteps(): PrivateRecipeStep[] {
    return this.editSteps.split('\n').map((text: string): PrivateRecipeStep => ({ text: text.trim(), section: null }))
      .filter((step: PrivateRecipeStep): boolean => step.text.length > 0);
  }

  private applyDraftEdits(): ImportedRecipeDraft | undefined {
    if (!this.draft) { return undefined; }
    try {
      const slots = this.editMealSlots.split(',').map((slot: string): string => slot.trim()).filter((slot: string): boolean => slot.length > 0);
      const servings = this.editServings.trim() ? Number(this.editServings) : null;
      const minutes = this.editMinutes.trim() ? Number(this.editMinutes) : null;
      const ingredients = this.readEditedIngredients().map((row: PrivateRecipeIngredient): ImportedRecipeDraft['ingredients'][number] => ({ name: row.name,
        quantity: row.quantity, unit: row.unit, pending: row.pending, raw: row.raw, reason: row.reason }));
      const steps = this.readEditedSteps();
      const edits: RecipeImportEdits = { name: this.editName.trim(), category: this.editCategory.trim() || null,
        difficulty: this.editDifficulty, mealSlots: slots, servings: servings, timeMinutes: minutes,
        ingredients: ingredients, steps: steps };
      return accountRepository.editImportDraft(this.draft, edits);
    } catch (error) {
      this.noticeText = error instanceof Error ? error.message : '请核对菜谱字段';
      return undefined;
    }
  }

  private async confirmSaveDraft(): Promise<void> {
    const edited = this.applyDraftEdits();
    if (!edited || this.busy) { return; }
    this.busy = true;
    try {
      await accountRepository.saveConfirmedRecipe(edited);
      this.draft = undefined;
      this.activeSection = 'recipes';
      this.noticeText = '个人菜谱已保存';
      await this.loadPrivateRecipes(true);
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '个人菜谱保存失败';
    } finally {
      this.busy = false;
    }
  }

  private openRecipe(recipe: PrivateRecipeRecord): void {
    this.selectedRecipe = recipe;
    this.editingId = recipe.id;
    this.editName = recipe.name;
    this.editCategory = recipe.category ?? '';
    this.editDifficulty = recipe.difficulty ?? 'easy';
    this.editMealSlots = recipe.mealSlots.join(',');
    this.editServings = recipe.servings === null ? '' : String(recipe.servings);
    this.editMinutes = recipe.timeMinutes === null ? '' : String(recipe.timeMinutes);
    this.editIngredients = JSON.stringify(recipe.ingredients, null, 2);
    this.editSteps = recipe.steps.map((step: PrivateRecipeStep): string => step.text).join('\n');
    this.activeSection = 'recipe-detail';
    this.selectedPhoto = undefined;
    this.loadPhotoPreview(recipe);
  }

  private async loadPhotoPreview(recipe: PrivateRecipeRecord): Promise<void> {
    if (!recipe.photo || !this.signedIn) { this.selectedPhoto = undefined; return; }
    try {
      const downloaded = await accountRepository.downloadPhoto(recipe.id);
      const source = image.createImageSource(downloaded.data);
      this.selectedPhoto = await source.createPixelMap({ editable: false });
      await source.release();
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '菜谱照片读取失败';
    }
  }

  private async saveRecipeChanges(): Promise<void> {
    const recipe = this.selectedRecipe;
    if (!recipe || this.busy) { return; }
    this.busy = true;
    try {
      const ingredients = this.readEditedIngredients();
      const steps = this.readEditedSteps();
      const slots = this.editMealSlots.split(',').map((slot: string): string => slot.trim()).filter((slot: string): boolean => slot.length > 0);
      const parsedServings = this.editServings.trim() ? Number(this.editServings) : null;
      const parsedMinutes = this.editMinutes.trim() ? Number(this.editMinutes) : null;
      const patch: PrivateRecipePatch = { name: this.editName.trim(), category: this.editCategory.trim() || null,
        difficulty: this.editDifficulty, mealSlots: slots, servings: parsedServings, timeMinutes: parsedMinutes,
        ingredients: ingredients, steps: steps };
      this.validateEditor(patch);
      this.selectedRecipe = await accountRepository.updateMyRecipe(recipe.id, patch);
      this.noticeText = '菜谱已更新';
      await this.loadPrivateRecipes(true);
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '菜谱更新失败';
    } finally {
      this.busy = false;
    }
  }

  private deleteRecipe(): void {
    const recipe = this.selectedRecipe;
    if (!recipe) { return; }
    this.getUIContext().showAlertDialog({ title: '删除个人菜谱', message: `确定删除「${recipe.name}」吗？`,
      primaryButton: { value: '取消', action: (): void => {} },
      secondaryButton: { value: '删除', action: (): void => { this.performDeleteRecipe(recipe.id); } } });
  }

  private validateEditor(patch: PrivateRecipePatch): void {
    if (!patch.name || patch.name.length > 120 || (patch.category?.length ?? 0) > 60) { throw new Error('菜名必填且不超过 120 字，分类不超过 60 字'); }
    if (patch.difficulty !== null && patch.difficulty !== 'easy' && patch.difficulty !== 'medium' && patch.difficulty !== 'hard') {
      throw new Error('难度只能填写 easy、medium 或 hard');
    }
    if (patch.servings !== null && (!Number.isInteger(patch.servings) || patch.servings < 1 || patch.servings > 12)) {
      throw new Error('基准份数须为 1–12 的整数或留空待确认');
    }
    if (patch.timeMinutes !== null && (!Number.isInteger(patch.timeMinutes) || patch.timeMinutes < 1 || patch.timeMinutes > 600)) {
      throw new Error('用时须为 1–600 分钟的整数或留空待确认');
    }
    if (!patch.ingredients?.length || patch.ingredients.length > 60 || patch.ingredients.some((part: PrivateRecipeIngredient): boolean =>
      !part.name.trim() || part.name.length > 120 || (part.quantity !== null && (!Number.isFinite(part.quantity) || part.quantity <= 0)) ||
      (part.pending && part.quantity !== null) || (part.unit?.length ?? 0) > 32)) { throw new Error('请核对 1–60 项配料及待确认用量'); }
    if ((patch.steps?.length ?? 0) > 60 || patch.steps?.some((step: PrivateRecipeStep): boolean =>
      !step.text.trim() || step.text.length > 400)) { throw new Error('步骤须为 1–60 项，每步不超过 400 字'); }
  }

  private async performDeleteRecipe(id: string): Promise<void> {
    this.busy = true;
    try {
      await accountRepository.deleteMyRecipe(id);
      this.selectedRecipe = undefined;
      this.activeSection = 'recipes';
      this.noticeText = '个人菜谱已删除';
      await this.loadPrivateRecipes(true);
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '删除菜谱失败';
    } finally {
      this.busy = false;
    }
  }

  private async chooseAndUploadPhoto(): Promise<void> {
    const recipe = this.selectedRecipe;
    const context = this.appContext;
    if (!recipe || !context || this.busy) { return; }
    this.busy = true;
    try {
      const photo = await chooseRecipePhoto(context);
      if (!photo) { return; }
      this.photoFile = photo;
      this.selectedRecipe = await accountRepository.uploadPhoto(recipe.id, photo);
      const source = image.createImageSource(photo.data);
      this.selectedPhoto = await source.createPixelMap({ editable: false });
      await source.release();
      this.noticeText = '照片已上传';
      await this.loadPrivateRecipes(true);
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '照片上传失败';
    } finally {
      this.busy = false;
    }
  }

  private async deleteRecipePhoto(): Promise<void> {
    const recipe = this.selectedRecipe;
    if (!recipe || this.busy) { return; }
    this.busy = true;
    try {
      this.selectedRecipe = await accountRepository.deletePhoto(recipe.id);
      this.selectedPhoto = undefined;
      this.noticeText = '照片已删除';
      await this.loadPrivateRecipes(true);
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '照片删除失败';
    } finally {
      this.busy = false;
    }
  }

  private async shareRecipe(): Promise<void> {
    const recipe = this.selectedRecipe;
    const context = this.appContext;
    if (!recipe || !context) { return; }
    try {
      if (recipe.photo) {
        const downloaded = await accountRepository.downloadPhoto(recipe.id);
        const photo = await savePrivatePhotoForSharing(context, downloaded.data, downloaded.mime);
        await shareStructuredRecipe(context, recipe, photo);
      } else {
        await shareStructuredRecipe(context, recipe);
      }
      this.noticeText = '已打开系统分享面板';
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '菜谱分享失败';
    }
  }

  private async sharePhoto(): Promise<void> {
    const recipe = this.selectedRecipe;
    const context = this.appContext;
    if (!recipe || !context || !recipe.photo) { return; }
    try {
      const downloaded = await accountRepository.downloadPhoto(recipe.id);
      const photo = await savePrivatePhotoForSharing(context, downloaded.data, downloaded.mime);
      await shareRecipePhoto(context, photo, recipe.name, '来自一人食菜谱');
      this.noticeText = '已打开系统分享面板';
    } catch (error) {
      this.refreshAccount();
      this.noticeText = error instanceof Error ? error.message : '照片分享失败';
    }
  }

  private toggleShoppingRecipe(recipe: PrivateRecipeRecord): void {
    if (recipe.servings === null) {
      this.shoppingNotice = '缺少基准份数，暂不可采购';
      return;
    }
    const selected = this.shoppingSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id);
    if (selected) {
      this.shoppingSelections = this.shoppingSelections.filter((selection: RecipeSelection): boolean => selection.recipeId !== recipe.id);
    } else {
      this.shoppingSelections = this.shoppingSelections.concat({ recipeId: recipe.id, servings: recipe.servings });
    }
    this.shoppingNotice = '';
  }

  private togglePublicRecipe(recipe: CatalogRecipe): void {
    const selected = this.shoppingPublicSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id);
    if (selected) {
      this.shoppingPublicSelections = this.shoppingPublicSelections.filter((selection: RecipeSelection): boolean => selection.recipeId !== recipe.id);
    } else {
      this.shoppingPublicSelections = this.shoppingPublicSelections.concat({ recipeId: recipe.id, servings: recipe.servings });
    }
    this.shoppingNotice = '';
  }

  private setShoppingServings(isPrivate: boolean, id: string, delta: number): void {
    const source: RecipeSelection[] = isPrivate ? this.shoppingSelections : this.shoppingPublicSelections;
    const next = source.map((selection: RecipeSelection): RecipeSelection => selection.recipeId === id ?
      { recipeId: selection.recipeId, servings: Math.max(1, Math.min(12, selection.servings + delta)) } : selection);
    if (isPrivate) { this.shoppingSelections = next; } else { this.shoppingPublicSelections = next; }
    this.shoppingNotice = '';
  }

  private async generatePrivateShopping(): Promise<void> {
    if (this.busy) { return; }
    this.shoppingSelections = this.shoppingSelections.filter((selection: RecipeSelection): boolean =>
      this.privateRecipes.some((recipe: PrivateRecipeRecord): boolean => recipe.id === selection.recipeId && recipe.servings !== null));
    const privateSelections: PrivateRecipeShoppingSelection[] = this.privateRecipes
      .filter((recipe: PrivateRecipeRecord): boolean => recipe.servings !== null)
      .filter((recipe: PrivateRecipeRecord): boolean => this.shoppingSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id))
      .map((recipe: PrivateRecipeRecord): PrivateRecipeShoppingSelection => {
        const selection = this.shoppingSelections.find((item: RecipeSelection): boolean => item.recipeId === recipe.id);
        return { recipe: recipe, servings: selection?.servings ?? recipe.servings ?? 1 };
      });
    const publicSelections = this.shoppingPublicSelections;
    if (!privateSelections.length && !publicSelections.length) {
      this.shoppingNotice = '请至少选择一道公共或个人菜谱';
      return;
    }
    if (privateSelections.length > 0 && !this.signedIn) {
      this.shoppingNotice = '选择个人菜谱需要登录账号';
      return;
    }
    this.busy = true;
    try {
      const context = this.appContext;
      if (!context) { throw new Error('应用上下文不可用'); }
      let result: RecipeIngredient[] = [];
      if (privateSelections.length > 0) {
        result = await accountRepository.calculateShoppingList(publicSelections, privateSelections);
      } else {
        result = await accountRepository.calculatePublicShoppingList(publicSelections);
      }
      const items = result.map((part: RecipeIngredient) => ({ name: part.name, quantity: part.quantity, unit: part.unit,
        key: JSON.stringify([part.name, part.unit]), sources: ['公共与个人菜谱'] }));
      const meal: MealPlan = { id: `mixed-shopping-${Date.now()}`, day: dayKey(new Date()),
        selected: publicSelections.map((selection: RecipeSelection): string => selection.recipeId),
        selections: publicSelections, items: items, bought: [], cards: [], step: 0, phase: 'list' };
      this.journal.meals = this.journal.meals.concat(meal);
      saveJournal(this.folderPath, this.journal);
      this.journal = loadJournal(this.folderPath);
      this.shoppingNotice = `${result.length} 项食材已生成采购清单`;
      this.noticeText = `已将 ${publicSelections.length} 道公共菜谱与 ${privateSelections.length} 道个人菜谱合并到同一采购清单`;
      AppStorage.setOrCreate<string>('v3CurrentShoppingMealId', meal.id);
      AppStorage.setOrCreate<boolean>('v3OpenShopping', true);
      this.getUIContext().getRouter().back();
    } catch (error) {
      this.refreshAccount();
      this.shoppingNotice = error instanceof Error ? error.message : '采购清单生成失败';
    } finally {
      this.busy = false;
    }
  }

  @Builder
  sectionHeading(title: string, detail: string) {
    Column({ space: 4 }) {
      Text(title).fontSize(30).lineHeight(38).fontWeight(FontWeight.Bold).fontColor($r('app.color.v3_ink'))
      Text(detail).fontSize(14).lineHeight(22).fontColor($r('app.color.v3_muted'))
    }.width('100%').alignItems(HorizontalAlign.Start)
  }

  @Builder
  cardRow(title: string, detail: string, action: () => void) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 12 }) {
        Column({ space: 5 }) {
          Text(title).fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
          Text(detail).fontSize(12).lineHeight(18).fontColor($r('app.color.v3_muted')).maxLines(2)
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        Text('›').fontSize(22).fontColor($r('app.color.v3_muted'))
      }.width('100%').padding(14)
    }.width('100%').height('auto').borderRadius(14).backgroundColor($r('app.color.v3_surface'))
      .onClick(action)
  }

  @Builder
  stepperRow(title: string, value: string, goalKind: string, delta: number, unit: string) {
    Row({ space: 10 }) {
      Column({ space: 3 }) {
        Text(title).fontSize(14).fontColor($r('app.color.v3_ink'))
        Text(unit).fontSize(11).fontColor($r('app.color.v3_muted'))
      }.layoutWeight(1).alignItems(HorizontalAlign.Start)
      Button('−', { type: ButtonType.Normal }).width(38).height(38).borderRadius(19)
        .backgroundColor($r('app.color.v3_tint')).fontSize(19).onClick((): void => { this.setGoal(goalKind, -delta); })
      Text(value).width(62).textAlign(TextAlign.Center).fontSize(15).fontWeight(FontWeight.Medium)
        .fontColor($r('app.color.v3_ink'))
      Button('＋', { type: ButtonType.Normal }).width(38).height(38).borderRadius(19)
        .backgroundColor($r('app.color.v3_tint')).fontSize(17).onClick((): void => { this.setGoal(goalKind, delta); })
    }.width('100%').padding(10).backgroundColor($r('app.color.v3_surface')).borderRadius(14)
  }

  @Builder
  mainSettings() {
    this.sectionHeading('设置', '目标、账号与备份')
    Text('账号').fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_muted')).width('100%')
    if (this.signedIn) {
      this.cardRow('账号与登录', `${this.signedUser} · 登录后可以保存自己的菜谱`, (): void => { this.openAuth(); })
      this.cardRow('我的菜谱', `${this.privateRecipes.length} 道 · 编辑、照片与分享`, (): void => {
        this.activeSection = 'recipes'; this.loadPrivateRecipes();
      })
      Button(this.busy ? '退出中…' : '退出登录', { type: ButtonType.Normal }).width('100%').height(44)
        .backgroundColor(Color.Transparent).fontColor($r('app.color.v3_danger')).onClick((): void => { this.signOut(); })
    } else {
      this.cardRow('账号与登录', '未登录 · 登录后可以保存自己的菜谱', (): void => { this.openAuth(); })
      this.cardRow('我的菜谱', '登录后查看、导入与管理账号菜谱', (): void => { this.openAuth(); })
    }
    this.cardRow('购物清单', '选择公共或个人菜谱，按份数生成清单', (): void => {
      this.activeSection = 'shopping';
      if (this.signedIn) { this.loadPrivateRecipes(); }
    })
    this.cardRow('同步服务地址', this.serviceAddressText, (): void => { this.servicePanelOpen = !this.servicePanelOpen; })
    if (this.servicePanelOpen) {
      TextInput({ text: $$this.serviceAddressText, placeholder: 'http://192.168.1.10:3001' })
        .height(46).width('100%').fontSize(14).fontColor($r('app.color.v3_ink'))
        .backgroundColor($r('app.color.v3_surface')).borderRadius(10).padding({ left: 12, right: 12 })
        .onChange((value: string): void => { this.serviceAddressText = value; })
      Text('仅同步自建菜谱与照片；饮水、睡眠、运动记录不离开本机。修改地址会清除当前登录状态。')
        .fontSize(12).lineHeight(18).fontColor($r('app.color.v3_muted'))
      Button('保存地址', { type: ButtonType.Normal }).width('100%').height(42)
        .borderRadius(21).backgroundColor($r('app.color.v3_brand')).fontColor($r('app.color.v3_on_brand'))
        .onClick((): void => { this.saveServiceAddress(); })
    }
    Text('每日目标').fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_muted')).width('100%')
    this.stepperRow('饮水目标', `${this.waterGoal / 1000} L`, 'water', 250, '0.5–5 L · 每步 250 mL')
    this.stepperRow('睡眠目标', `${this.sleepGoal / 60} 小时`, 'sleep', 30, '4–12 小时 · 每步 30 分钟')
    this.stepperRow('运动目标', `${this.workoutGoal} 分钟`, 'workout', 5, '10–120 分钟 · 每步 5 分钟')
    Button('恢复默认目标', { type: ButtonType.Normal }).height(40).backgroundColor(Color.Transparent)
      .fontColor($r('app.color.v3_brand')).onClick((): void => { this.resetGoals(); })
    Text('备份与恢复').fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_muted')).width('100%')
    this.cardRow('导出备份文件', '贪狼化忌备份.json · 包含本机记录、菜谱和目标', (): void => { this.exportBackup(); })
    this.cardRow('从备份恢复', '选择 JSON 文件，核对摘要并确认整体替换', (): void => { this.selectBackup(); })
    if (this.pendingJournal) {
      Text('将整体替换本机资料').fontSize(16).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_danger'))
      Text(`${backupSummary(this.pendingJournal)}\n饮水 ${this.pendingJournal.local?.waterGoalMl || 2000} mL · 睡眠 ${(this.pendingJournal.local?.sleepGoalMinutes ?? 480) / 60} 小时 · 运动 ${this.pendingJournal.local?.workoutGoalMinutes ?? 30} 分钟`)
        .fontSize(13).lineHeight(20).fontColor($r('app.color.v3_muted'))
      Button('确认整体恢复', { type: ButtonType.Normal }).width('100%').height(44).borderRadius(22)
        .backgroundColor($r('app.color.v3_danger')).fontColor(Color.White).onClick((): void => { this.confirmRestore(); })
      Button('取消恢复', { type: ButtonType.Normal }).width('100%').height(40)
        .backgroundColor(Color.Transparent).fontColor($r('app.color.v3_muted'))
        .onClick((): void => { this.pendingJournal = undefined; })
    }
    Text('规则').fontSize(13).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_muted')).width('100%')
    Text('自炊按早/午/晚去重，一天最多三格。\n连续天数按当天至少一餐自炊累计。\n睡眠保存会覆盖昨晚记录，差异超过 30 分钟需二次确认。')
      .padding(14).width('100%').fontSize(13).lineHeight(22).fontColor($r('app.color.v3_ink'))
      .backgroundColor($r('app.color.v3_surface')).borderRadius(14)
    Text('记录只存本机；登录只同步自建菜谱与照片，退出不影响本机数据。')
      .width('100%').textAlign(TextAlign.Center).fontSize(12).lineHeight(18).fontColor($r('app.color.v3_muted'))
  }

  @Builder
  recipeEditor(isDraft: boolean) {
    Text('菜名').fontSize(12).fontColor($r('app.color.v3_muted'))
    TextInput({ text: $$this.editName, placeholder: '菜名' }).width('100%').height(44)
      .backgroundColor($r('app.color.v3_surface')).borderRadius(10).padding({ left: 12, right: 12 })
      .onChange((value: string): void => { this.editName = value; })
    Text('分类').fontSize(12).fontColor($r('app.color.v3_muted'))
    TextInput({ text: $$this.editCategory, placeholder: '家常菜' }).width('100%').height(44)
      .backgroundColor($r('app.color.v3_surface')).borderRadius(10).padding({ left: 12, right: 12 })
      .onChange((value: string): void => { this.editCategory = value; })
    Text('难度（easy / medium / hard）').fontSize(12).fontColor($r('app.color.v3_muted'))
    TextInput({ text: $$this.editDifficulty }).width('100%').height(44)
      .backgroundColor($r('app.color.v3_surface')).borderRadius(10).padding({ left: 12, right: 12 })
      .onChange((value: string): void => { this.editDifficulty = value; })
    Text('餐次（breakfast, lunch, dinner）').fontSize(12).fontColor($r('app.color.v3_muted'))
    TextInput({ text: $$this.editMealSlots }).width('100%').height(44)
      .backgroundColor($r('app.color.v3_surface')).borderRadius(10).padding({ left: 12, right: 12 })
      .onChange((value: string): void => { this.editMealSlots = value; })
    Row({ space: 10 }) {
      TextInput({ text: $$this.editServings, placeholder: '份数' }).layoutWeight(1).height(44)
        .type(InputType.Number).backgroundColor($r('app.color.v3_surface')).borderRadius(10)
        .onChange((value: string): void => { this.editServings = value; })
      TextInput({ text: $$this.editMinutes, placeholder: '分钟' }).layoutWeight(1).height(44)
        .type(InputType.Number).backgroundColor($r('app.color.v3_surface')).borderRadius(10)
        .onChange((value: string): void => { this.editMinutes = value; })
    }.width('100%')
    Text('配料 JSON（name、quantity、unit、pending）').fontSize(12).fontColor($r('app.color.v3_muted'))
    TextArea({ text: $$this.editIngredients, placeholder: '编辑配料 JSON' }).width('100%').height(220)
      .fontSize(12).fontColor($r('app.color.v3_ink')).backgroundColor($r('app.color.v3_surface'))
      .borderRadius(10).padding(10).onChange((value: string): void => { this.editIngredients = value; })
    Text('步骤（每行一步）').fontSize(12).fontColor($r('app.color.v3_muted'))
    TextArea({ text: $$this.editSteps, placeholder: '每行输入一步' }).width('100%').height(160)
      .fontSize(14).fontColor($r('app.color.v3_ink')).backgroundColor($r('app.color.v3_surface'))
      .borderRadius(10).padding(10).onChange((value: string): void => { this.editSteps = value; })
    if (isDraft) {
      Text('用量待确认字段会保留，并在保存前再次校验。').fontSize(12).fontColor($r('app.color.v3_muted'))
      Button(this.busy ? '保存中…' : '确认并保存菜谱', { type: ButtonType.Normal }).width('100%').height(46)
        .borderRadius(23).backgroundColor($r('app.color.v3_brand')).fontColor($r('app.color.v3_on_brand'))
        .enabled(!this.busy).onClick((): void => { this.confirmSaveDraft(); })
    } else {
      Button(this.busy ? '保存中…' : '保存修改', { type: ButtonType.Normal }).width('100%').height(46)
        .borderRadius(23).backgroundColor($r('app.color.v3_brand')).fontColor($r('app.color.v3_on_brand'))
        .enabled(!this.busy).onClick((): void => { this.saveRecipeChanges(); })
    }
  }

  @Builder
  privateRecipeList() {
    this.sectionHeading('我的菜谱', '菜谱和照片保存在账号服务')
    this.cardRow('从链接导入菜谱', '导入为可编辑草稿，确认后才会保存', (): void => { this.beginImport(); })
    if (!this.privateRecipes.length) {
      Text(this.busy ? '正在读取…' : '还没有个人菜谱').fontSize(14).fontColor($r('app.color.v3_muted'))
    }
    ForEach(this.privateRecipes, (recipe: PrivateRecipeRecord) => {
      this.cardRow(recipe.name, `${recipe.ingredients.length} 项食材 · ${recipe.steps.length} 步${recipe.photo ? ' · 已有照片' : ''}`,
        (): void => { this.openRecipe(recipe); })
    }, (recipe: PrivateRecipeRecord): string => recipe.id)
    Button('刷新菜谱', { type: ButtonType.Normal }).height(40).backgroundColor(Color.Transparent)
      .fontColor($r('app.color.v3_brand')).onClick((): void => { this.loadPrivateRecipes(); })
  }

  @Builder
  recipeDetailPage() {
    if (this.selectedPhoto) {
      Image(this.selectedPhoto).width('100%').height(220).borderRadius(16).objectFit(ImageFit.Cover)
    } else {
      Text(this.selectedRecipe?.photo ? '正在读取照片…' : '还没有成品照片')
        .width('100%').height(120).textAlign(TextAlign.Center).fontColor($r('app.color.v3_muted'))
        .backgroundColor($r('app.color.v3_surface')).borderRadius(16)
    }
    Button('选择并上传照片', { type: ButtonType.Normal }).width('100%').height(42)
      .backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_ink'))
      .onClick((): void => { this.chooseAndUploadPhoto(); })
    if (this.selectedRecipe?.photo) {
      Button('分享照片', { type: ButtonType.Normal }).width('100%').height(42)
        .backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_ink'))
        .onClick((): void => { this.sharePhoto(); })
      Button('删除照片', { type: ButtonType.Normal }).width('100%').height(42)
        .backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_danger'))
        .onClick((): void => { this.deleteRecipePhoto(); })
    }
    Button('分享菜谱', { type: ButtonType.Normal }).width('100%').height(42)
      .backgroundColor($r('app.color.v3_surface')).fontColor($r('app.color.v3_brand'))
      .onClick((): void => { this.shareRecipe(); })
    this.recipeEditor(false)
    Button('删除个人菜谱', { type: ButtonType.Normal }).width('100%').height(42)
      .backgroundColor(Color.Transparent).fontColor($r('app.color.v3_danger'))
      .onClick((): void => { this.deleteRecipe(); })
  }

  @Builder
  shoppingPage() {
    this.sectionHeading('采购', '选择公共或个人菜谱，按目标份数合并食材')
    if (this.appContext) {
      Text('公共菜谱').fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
      ForEach(this.publicRecipes(), (recipe: CatalogRecipe) => {
        Row({ space: 10 }) {
          Checkbox().select(this.shoppingPublicSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id))
            .onChange((): void => { this.togglePublicRecipe(recipe); })
          Column({ space: 4 }) {
            Text(recipe.name).fontSize(15).fontColor($r('app.color.v3_ink'))
            Text(`${recipe.servings} 人份 · ${recipe.ingredients.length} 项食材`).fontSize(12).fontColor($r('app.color.v3_muted'))
          }.alignItems(HorizontalAlign.Start).layoutWeight(1)
          if (this.shoppingPublicSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)) {
            Button('−', { type: ButtonType.Normal }).width(34).height(34)
              .onClick((): void => { this.setShoppingServings(false, recipe.id, -1); })
            Text(`${this.shoppingPublicSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)?.servings ?? recipe.servings} 份`)
              .fontSize(12).fontColor($r('app.color.v3_ink'))
            Button('＋', { type: ButtonType.Normal }).width(34).height(34)
              .onClick((): void => { this.setShoppingServings(false, recipe.id, 1); })
          }
        }.width('100%').padding(12).backgroundColor($r('app.color.v3_surface')).borderRadius(14)
      }, (recipe: CatalogRecipe): string => recipe.id)
    }
    Text('个人菜谱').fontSize(14).fontWeight(FontWeight.Medium).fontColor($r('app.color.v3_ink'))
    if (!this.privateRecipes.length) { Text('尚无个人菜谱').fontSize(14).fontColor($r('app.color.v3_muted')) }
    ForEach(this.privateRecipes, (recipe: PrivateRecipeRecord) => {
      Row({ space: 10 }) {
        Checkbox().select(this.shoppingSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id))
          .enabled(recipe.servings !== null)
          .onChange((): void => { this.toggleShoppingRecipe(recipe); })
        Column({ space: 4 }) {
          Text(recipe.name).fontSize(15).fontColor($r('app.color.v3_ink'))
          Text(recipe.servings === null ? '缺少基准份数，暂不可采购' : `${recipe.servings} 人份 · ${recipe.ingredients.length} 项食材`)
            .fontSize(12).fontColor($r('app.color.v3_muted'))
        }.alignItems(HorizontalAlign.Start).layoutWeight(1)
        if (recipe.servings !== null && this.shoppingSelections.some((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)) {
          Button('−', { type: ButtonType.Normal }).width(34).height(34)
            .onClick((): void => { this.setShoppingServings(true, recipe.id, -1); })
          Text(`${this.shoppingSelections.find((selection: RecipeSelection): boolean => selection.recipeId === recipe.id)?.servings ?? recipe.servings ?? 1} 份`)
            .fontSize(12).fontColor($r('app.color.v3_ink'))
          Button('＋', { type: ButtonType.Normal }).width(34).height(34)
            .onClick((): void => { this.setShoppingServings(true, recipe.id, 1); })
        }
      }.width('100%').padding(12).backgroundColor($r('app.color.v3_surface')).borderRadius(14)
    }, (recipe: PrivateRecipeRecord): string => recipe.id)
    Button(this.busy ? '生成中…' : '合并生成采购清单', { type: ButtonType.Normal }).width('100%').height(46)
      .borderRadius(23).backgroundColor($r('app.color.v3_brand')).fontColor($r('app.color.v3_on_brand'))
      .enabled(!this.busy).onClick((): void => { this.generatePrivateShopping(); })
    Text(this.shoppingNotice).fontSize(13).fontColor($r('app.color.v3_muted'))
  }

  private publicRecipes(): CatalogRecipe[] {
    const context = this.appContext;
    return context ? bundledRecipes(context.resourceManager) : [];
  }

  build() {
    Column({ space: 12 }) {
      if (this.activeSection !== 'settings') {
        Button('‹　返回设置', { type: ButtonType.Normal }).height(40).backgroundColor(Color.Transparent)
          .fontColor($r('app.color.v3_brand')).onClick((): void => {
            this.activeSection = this.activeSection === 'recipe-detail' ? 'recipes' : 'settings';
            this.noticeText = '';
          })
      }
      Scroll() {
        Column({ space: 12 }) {
          if (this.activeSection === 'settings') {
            this.mainSettings()
          } else if (this.activeSection === 'recipes') {
            this.privateRecipeList()
          } else if (this.activeSection === 'import') {
            this.sectionHeading('导入菜谱', '确认前只保存为可编辑草稿')
            TextInput({ text: $$this.importUrl, placeholder: '粘贴菜谱链接' }).width('100%').height(46)
              .backgroundColor($r('app.color.v3_surface')).borderRadius(10).padding({ left: 12, right: 12 })
              .onChange((value: string): void => { this.importUrl = value; })
            Button(this.busy ? '正在读取…' : '读取菜谱草稿', { type: ButtonType.Normal }).width('100%').height(44)
              .backgroundColor($r('app.color.v3_brand')).fontColor($r('app.color.v3_on_brand'))
              .enabled(!this.busy).onClick((): void => { this.requestImport(); })
            if (this.draft) { this.recipeEditor(true) }
          } else if (this.activeSection === 'recipe-detail') {
            this.sectionHeading(this.selectedRecipe?.name ?? '菜谱详情', '编辑菜谱、管理照片或分享')
            this.recipeDetailPage()
          } else if (this.activeSection === 'shopping') {
            this.shoppingPage()
          }
          if (this.noticeText.length > 0) {
            Text(this.noticeText).width('100%').fontSize(13).lineHeight(20).fontColor($r('app.color.v3_muted'))
          }
        }.width('100%').padding({ left: 16, right: 16, top: 8, bottom: 24 }).alignItems(HorizontalAlign.Start)
      }.layoutWeight(1).scrollBar(BarState.Off)
    }.width('100%').height('100%').backgroundColor($r('app.color.v3_bg'))
  }
}
