# 合账识别版 0.5.0

把微信和支付宝的消费放在一本本地账本里。打开 **导入 → 相册截图**，一次选多张付款详情、微信支付消息卡片或账单列表截图，在本机识别，核对后入账。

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

「统计」用点阵显示每日支出，可以左右滑动查看每天的金额。付款方式中能识别农业银行、工商银行等扣款行和卡种。旧版用户请先导出备份，升级后把已有快捷指令指向新脚本。详见[使用说明](使用说明.md)。

**无法全自动记账。** 合账无法在后台读取微信或支付宝的内部消息。平时可以在付款页长按一次操作按钮，漏记时再选截图或导入对账表。0.5.0 尚未在真实 iPhone 上验证。

手机与电脑各自保存账本。导出的备份是明文文件，请妥善保管。

## 构建与测试

使用 Node.js 22 或更新版本，在仓库根目录运行以下命令。

```sh
cd 合账
node build.cjs
node --test test/*.test.cjs
```

依赖许可见 [vendor](合账/vendor)。浏览器验收使用 Playwright 和 Chrome。Windows 扫码传输需要 Python 3.9 或更新版本，生成二维码还需要 OpenCV 和 NumPy。测试范围见[验证说明](验收/验证说明.md)。
