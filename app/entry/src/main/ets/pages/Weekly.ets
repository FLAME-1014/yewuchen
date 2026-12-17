import { LifePageController, LifeRoute, LifeWorkspace } from '../components/LifeWorkspace';

// Existing Weekly links remain valid; recap/review routes expose real meal and health data too.
@Entry
@Component
struct Weekly {
  @State route: LifeRoute = {};
  private controller: LifePageController = new LifePageController();
  aboutToAppear(): void { this.route = (this.getUIContext().getRouter().getParams() as LifeRoute) ?? {}; }
  onPageShow(): void { this.controller.refresh(); }
  onPageHide(): void { this.controller.hide(); }
  onBackPress(): boolean { return this.controller.back(); }
  build() {
    Column() {
      LifeWorkspace({ home: 'plans', route: this.route, controller: this.controller })
    }
    .width('100%')
    .height('100%')
  }
}
