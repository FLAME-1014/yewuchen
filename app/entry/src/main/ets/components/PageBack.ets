@Component
export struct PageBack {
  @Prop tint: Resource = $r('app.color.v3_ink');
  @Prop fill: Resource = $r('app.color.v3_surface');
  onTap: () => void = (): void => {};

  build() {
    Button({ type: ButtonType.Normal }) {
      Image($r('app.media.chevron_left'))
        .width(20)
        .height(20)
        .fillColor(this.tint)
    }
    .width(44)
    .height(44)
    .padding(0)
    .borderRadius(22)
    .backgroundColor(this.fill)
    .accessibilityText('返回')
    .onClick((): void => { this.onTap(); })
  }
}
