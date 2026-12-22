# 小程序账号边界复查

复查基于首轮实际源码，范围限定为账号、个人菜谱、菜谱编辑页面及 account-hardening.test.js。当前小程序的默认账号仓库没有 serviceUrl、传输函数或平台配置，个人菜谱页面仍是本机菜谱页面；因此本轮没有向真实服务、微信账号或开发者工具发起请求。

## 发现与修复

- 账号服务未配置或未同时满足 domainApproved 与 reviewApproved 时，登录、注册、导入和私有菜谱请求在调用传输函数前失败，测试确认传输函数调用次数为零。
- 退出先清空本机会话和 Bearer，再处理服务端撤销；退出后立即重新登录时，旧退出请求被抑制，退出后尚未排队的私有请求也不会发送。私有请求响应为 401 时会清除仍属于当前会话的登录态。
- 账号页面点击退出后立即清空展示状态；迟到的登录或退出回调不能重新写回旧页面状态。个人菜谱页面在读取失败时清空旧详情，避免错误状态下继续显示上一道菜。
- 新建菜谱草稿统一存放在 new 槽位并允许恢复；步骤文本绑定到页面实际的 stepsText 数据。照片选择增加重复选择、离页、保存失败、读取失败、无效路径和回退保护，保留原照片与草稿；本地用户文件同时兼容微信开发者工具的 http 协议及移动端的 wxfile 协议。
- 账号请求的允许字段仍只有认证字段和私有菜谱字段。测试对实际请求体扫描，饮水、睡眠、运动、健康、生活、提醒和餐食记录均未进入请求。

## 官方文档依据

- [小程序网络](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/network.html)：通信域名需要预先配置，只支持已配置的 HTTPS 域名；不能使用 localhost 或 IP；证书和 TLS 也需要通过校验。
- [wx.request](https://developers.weixin.qq.com/miniprogram/dev/api/network/request/wx.request)：请求成功回调仍需检查 HTTP statusCode，网络失败走 fail 回调。
- [文件系统](https://developers.weixin.qq.com/miniprogram/dev/framework/ability/file-system.html)：本地用户文件使用 wx.env.USER_DATA_PATH；开发者工具和 iOS/Android 的本地文件协议可能不同。
- [wx.chooseMedia](https://developers.weixin.qq.com/miniprogram/dev/api/media/video/wx.chooseMedia)：选择结果使用 tempFiles[].tempFilePath 和 size。
- [wx.onNeedPrivacyAuthorization](https://developers.weixin.qq.com/miniprogram/dev/api/open-api/privacy/wx.onNeedPrivacyAuthorization)：待处理的隐私接口必须调用 resolve；编辑页离开时会拒绝仍待处理的授权回调。

## 实际核验输出

- node miniprogram/tests/account-hardening.test.js：通过，覆盖账号请求边界、会话失效/退出竞态、本机草稿恢复、跨平台照片路径、照片失败回退和退出后页面隐藏。
- node --check：utils/account.js、utils/personal-recipes.js、pages/account/index.js、pages/personal-recipes/index.js、pages/recipe-edit/index.js、tests/account-hardening.test.js 全部通过。
- node miniprogram/tests/run.js：22 项既有逻辑测试通过。
- node miniprogram/scripts/check.js：页面资源、50 个 JavaScript 文件、网络 API 静态扫描和 WXML 绑定检查全部通过；未发现 wx.request、wx.uploadFile 或 wx.downloadFile。

## 平台阻塞

仓库仍没有可用于小程序的正式 serviceUrl、已核准的通信域名白名单和真实 AppID；project.config.json 中的 AppID 仍是开发占位符。因而本轮只能完成源码、mock transport 和静态检查，不能把真实登录、真实私有菜谱读写、照片相册权限、HTTPS 证书、域名白名单或真机展示当作已验收结果。补齐服务地址、白名单和测试账号后，应在微信开发者工具及真机分别复测登录失效、退出、私有资料隔离、照片取消/失败/重选和开发者工具/移动端文件路径。
