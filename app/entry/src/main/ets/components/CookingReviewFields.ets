import { common } from '@kit.AbilityKit';
import { ColorMetrics, LengthMetrics } from '@kit.ArkUI';

@Component
export struct CookingReviewFields {
  @Prop minutesText: string = '';
  @Prop rating: number = 0;
  @Prop editingEnabled: boolean = true;
  onMinutesChange: (value: string) => void = (): void => {};
  onRatingChange: (value: number) => void = (): void => {};

  private fieldHeight(): number {
    const context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    return Math.max(52, Math.ceil(28 * (context.config.fontSizeScale ?? 1) + 24));
  }

  build() {
    Column({ space: 0 }) {
      Text('实际用时（可选）').fontSize(16).fontColor($r('app.color.v4_ink')).margin({ bottom: 10 })
      Row({ space: 8 }) {
        TextInput({ text: this.minutesText, placeholder: '留空不记录' }).type(InputType.Number).height(this.fieldHeight())
          .fontSize(20).fontColor($r('app.color.v4_ink')).placeholderColor($r('app.color.v4_muted'))
          .backgroundColor(Color.Transparent).layoutWeight(1).enabled(this.editingEnabled).accessibilityText('实际用时，正整数分钟，可留空')
          .onChange((value: string): void => { this.onMinutesChange(value); })
        Text('分钟').fontSize(14).fontColor($r('app.color.v4_muted'))
      }.width('100%').padding({ right: 12 }).border({ width: 1, color: $r('app.color.v4_outline') }).borderRadius(10)
      Text('口味评分（可选）').fontSize(16).fontColor($r('app.color.v4_ink')).margin({ top: 24, bottom: 6 })
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach([1, 2, 3, 4, 5, 0], (value: number) => {
          Button(value ? `${value} 分` : '不评分', { type: ButtonType.Normal }).height('auto')
            .constraintSize({ minHeight: 48, minWidth: 48 }).padding({ left: 12, right: 12, top: 10, bottom: 10 })
            .margin({ right: 8, top: 8 }).borderRadius(10).fontSize(15).enabled(this.editingEnabled)
            .backgroundColor(this.rating === value ? $r('app.color.v4_check') : $r('app.color.v4_warm'))
            .fontColor(this.rating === value ? $r('app.color.v4_on_primary') : $r('app.color.v4_ink'))
            .focusBox({ strokeColor: ColorMetrics.resourceColor($r('app.color.v4_focus')), strokeWidth: LengthMetrics.vp(2) })
            .accessibilityText(`${value ? `${value} 分` : '不评分'}${this.rating === value ? '，已选' : ''}`)
            .onClick((): void => { this.onRatingChange(value); })
        }, (value: number): string => `${value}`)
      }.width('100%')
      Text('两项都可跳过，之后可从本餐记录补录或修改。').fontSize(13).fontColor($r('app.color.v4_muted'))
        .width('100%').margin({ top: 16 })
    }.width('100%').alignItems(HorizontalAlign.Start)
  }
}
