@Component
export struct PageBack {
  @Prop tint: Resource = $r('app.color.v3_ink');
  onTap: () => void = (): void => {};

  build() {
    Row() {
      Image($r('app.media.chevron_left'))
        .width(44)
        .height(44)
        .margin({ left: -17 })
        .fillColor(this.tint)
    }
    .width(44)
    .height(44)
    .clip(false)
    .accessibilityText('返回')
    .onClick((): void => { this.onTap(); })
  }
}
