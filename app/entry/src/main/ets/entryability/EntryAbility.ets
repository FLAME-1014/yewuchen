import { AbilityConstant, ConfigurationConstant, UIAbility, Want } from '@kit.AbilityKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { window } from '@kit.ArkUI';
import { readAppPreferences } from '../data/AppPreferences';
import { refreshCatalog } from '../data/CatalogSync';

const DOMAIN = 0x0000;

export default class EntryAbility extends UIAbility {
  private stage: window.WindowStage | undefined = undefined;
  private pendingKind: string = '';

  private noticeKind(want: Want): string {
    const kind = want.parameters?.['lifeKind'];
    return kind === 'water' || kind === 'activity' || kind === 'sleep' ? String(kind) : '';
  }

  private openReminder(): void {
    if (!this.stage || !this.pendingKind) { return; }
    const kind = this.pendingKind; this.pendingKind = '';
    this.stage.getMainWindowSync().getUIContext().getRouter().pushUrl({ url: 'pages/Today', params: { reminderKind: kind } });
  }

  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    this.pendingKind = this.noticeKind(want); this.openReminder();
  }

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    this.pendingKind = this.noticeKind(want);
    // Cold-start options for the local debug HAP, never an external server address.
    let port = 0;
    if (this.context.applicationInfo.debug && want.parameters?.['mealOffline'] !== 1) {
      const requested = want.parameters?.['mealPort'];
      port = typeof requested === 'number' && Number.isInteger(requested) && requested >= 1 && requested <= 65535 ? requested : 0;
    }
    AppStorage.setOrCreate<number>('mealServicePort', port);
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onCreate');
  }

  onDestroy(): void {
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onDestroy');
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    // Main window is created, set main page for this ability
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageCreate');

    windowStage.loadContent('pages/Main', (err) => {
      if (err.code) {
        hilog.error(DOMAIN, 'testTag', 'Failed to load the content. Cause: %{public}s', JSON.stringify(err));
        return;
      }
      hilog.info(DOMAIN, 'testTag', 'Succeeded in loading the content.');
      this.stage = windowStage; this.openReminder();
    });

    try {
      this.context.getApplicationContext().setColorMode(ConfigurationConstant.ColorMode.COLOR_MODE_NOT_SET);
    } catch (err) {
      hilog.error(DOMAIN, 'testTag', 'Failed to set colorMode. Cause: %{public}s', JSON.stringify(err));
    }
  }

  onWindowStageDestroy(): void {
    this.stage = undefined;
    // Main window is destroyed, release UI related resources
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onWindowStageDestroy');
  }

  onForeground(): void {
    // Ability has brought to foreground
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onForeground');
    const endpoint = readAppPreferences(this.context.filesDir).serviceUrl;
    refreshCatalog(this.context, endpoint).catch((): void => { /* Sync status remains visible in Settings and recipes. */ });
  }

  onBackground(): void {
    // Ability has back to background
    hilog.info(DOMAIN, 'testTag', '%{public}s', 'Ability onBackground');
  }
}
