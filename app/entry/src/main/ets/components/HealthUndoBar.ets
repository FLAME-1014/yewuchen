import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';
import { healthUndoState, undoHealthRecord, watchHealthUndo } from '../data/HealthRecordUndo';

@Component
export struct HealthUndoBar {
  folder: string = '';
  onChanged: () => void = (): void => {};
  @State visible: boolean = false;
  @State text: string = '';
  @State error: string = '';
  private stop: () => void = (): void => {};
  private until: number = 0;
  aboutToAppear(): void {
    this.sync();
    this.stop = watchHealthUndo((): void => { this.sync(); });
  }
  aboutToDisappear(): void { this.stop(); }
  private sync(): void {
    const state = healthUndoState(this.folder);
    if (state.until !== this.until) { this.error = ''; this.until = state.until; }
    this.visible = state.visible; this.text = state.text;
    if (!state.visible) { this.error = ''; }
  }
  private undo(): void {
    try { undoHealthRecord(this.folder); this.error = ''; this.onChanged(); }
    catch (error) { this.error = error instanceof Error ? error.message : '撤销失败，可在期限内重试'; }
  }
  build() {
    Column() {
      if (this.visible) {
        Column({ space: 4 }) {
          Row({ space: 8 }) {
            Text(`${this.text} · 最近一次操作`).fontSize(14).fontColor($r('app.color.v4_ink')).layoutWeight(1)
            Button('撤销', { type: ButtonType.Normal }).height('auto').constraintSize({ minHeight: 44, minWidth: 44 })
              .padding({ left: 8, right: 8 }).fontSize(14).fontColor($r('app.color.v4_accent')).backgroundColor(Color.Transparent)
              .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
              .onClick((): void => { this.undo(); })
          }.width('100%')
          if (this.error) { Text(this.error).fontSize(13).fontColor($r('app.color.v4_seal')).width('100%') }
        }.width('100%').padding({ left: 12, right: 6, top: 2, bottom: 2 }).borderRadius(10)
          .backgroundColor($r('app.color.v4_tint')).margin({ top: 4, bottom: 8 })
      }
    }.width('100%')
  }
}
