# 合账识别版 0.6.1

把微信和支付宝的消费记在同一本本地账本里。打开 **导入 → 相册截图**，可一次选多张付款详情、微信支付消息、支付宝付款成功通知或账单列表。也可以在 iPhone 付款页长按操作按钮记账。

**切换月份**　明细与统计页顶部可点左右箭头，也可以在大金额上左右滑动。点年月展开全年账单笔数，选择年份和月份，空月份也能看。[查看选月界面](验收/月份选择.png)

**智能入账默认开启。** 对于日期、时间、平台、商户和实付金额都明确的普通支出，合账会自动记入新账、跳过重复项，只请你核对疑点。相册截图里若写着「今天」「昨天」或只显示时分，需要先确认一次截图日期。

<p>
  <img src="验收/新版首页.png" width="30%" alt="合账首页">
  <img src="验收/新版统计.png" width="30%" alt="收支统计点阵">
  <img src="验收/相册导入.png" width="30%" alt="批量导入相册截图">
</p>

## 开始使用

| 设备 | 打开合账 | 首次识别截图 |
| --- | --- | --- |
| iPhone | 安装 [Scriptable](https://apps.apple.com/cn/app/scriptable/id1405459188)，用它打开并运行[合账识别版.scriptable](https://github.com/haunted-pickle-orbit/hezhang-ios/raw/refs/heads/main/合账识别版.scriptable) | 在「相册截图」手动点下载，或从「文件」选择已有的离线识别包 |
| 电脑 | 下载并用浏览器打开[合账.html](https://github.com/haunted-pickle-orbit/hezhang-ios/raw/refs/heads/main/合账.html) | 在「相册截图」选择一次本机的离线识别包 |

[下载离线识别包 hezhang-ocr-v1.zip](https://github.com/haunted-pickle-orbit/hezhang-ios/raw/refs/heads/main/ocr/hezhang-ocr-v1.zip)（约 17.3 MB）。保留 ZIP 原文件。只导入微信 XLSX 或支付宝 CSV，或只用 iPhone 操作按钮记账，都无需安装识别包。

可在「设置」关闭智能入账。操作按钮会遵守已设置的单笔上限。没有交易时间的单笔付款页，只有开启「小额支出直接入账」、金额在限额内且付款信息明确时才直接保存。

合账只处理你主动提供的内容，无法在后台读取微信、支付宝消息或监控相册。0.6.1 尚未在真实 iPhone 上验证。

手机与电脑各自保存账本。升级前请导出并妥善保管明文备份，升级后把已有快捷指令指向新脚本。详见[使用说明](使用说明.md)。

## 构建与测试

使用 Node.js 22 或更新版本，在仓库根目录运行以下命令。

```sh
cd 合账
node build.cjs
node --test test/*.test.cjs
```

依赖许可见 [vendor](合账/vendor)。浏览器验收使用 Playwright 和 Chrome。Windows 扫码传输需要 Python 3.9 或更新版本，生成二维码还需要 OpenCV 和 NumPy。测试范围见[验证说明](验收/验证说明.md)。
