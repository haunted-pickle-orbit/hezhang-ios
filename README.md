# 合账识别版 1.0.0

在 iPhone 或电脑上合并微信、支付宝和银行流水。可批量导入截图、读取对账表，也能在付款或余额页长按 iPhone 操作按钮。账本保存在本机，无需登录。

[安装与升级](使用说明.md#安装和升级) · [设置操作按钮](使用说明.md#设置操作按钮) · [查看空账本](验收/新版空账本.png) · [查看月份选择](验收/月份选择.png)

<p>
  <img src="验收/新版首页.png" width="30%" alt="总资产、月度收支和各账户余额">
  <img src="验收/新版统计.png" width="30%" alt="每日支出与收支统计">
  <img src="验收/账户.png" width="30%" alt="账户管理与余额识别">
</p>

## 开始使用

升级前先在旧版导出 JSON 备份。新版沿用本机账本，已有快捷指令请改选新导入的脚本。

| 设备 | 安装 |
| --- | --- |
| iPhone | 安装 [Scriptable](https://apps.apple.com/cn/app/scriptable/id1405459188)，用 Safari 下载[合账识别版.scriptable](https://github.com/haunted-pickle-orbit/hezhang-ios/raw/refs/heads/main/合账识别版.scriptable)，在「文件」中用 Scriptable 导入并运行。 |
| Windows 传到 iPhone | 电脑连 iPhone 热点，或两台设备接入同一可信 Wi-Fi。双击「传到手机.cmd」，保持窗口开启，用 iPhone 相机扫码。链接 15 分钟内有效。 |
| 电脑 | 下载[合账.html](https://github.com/haunted-pickle-orbit/hezhang-ios/raw/refs/heads/main/合账.html)，用浏览器普通窗口打开。 |

**仅相册识别需要[中文识别包 hezhang-ocr-v1.zip](https://github.com/haunted-pickle-orbit/hezhang-ios/raw/refs/heads/main/ocr/hezhang-ocr-v1.zip)**，约 17.3 MB。首次选图后选择这个 ZIP，**无需解压**。iPhone 也可在合账内从 GitHub 下载。识别包无法缓存时，手机可使用校验通过的包完成本次识别。

## 如何记账

- **更新余额**　在「账户 → 从相册更新余额」多选账户首页。支持微信服务页、支付宝余额页、农行借记卡和工行余额查询等。余额单独保存，零元有效，不新增收支。
- **导入流水**　在「导入 → 相册截图」混选单笔详情、多笔列表、支付通知和余额页，或在「账单文件」选择微信 XLSX、支付宝 CSV。相册在本机运行 PP-OCRv4，操作按钮使用 iPhone 提取的文本。
- **处理不确定项**　智能入账默认开启。证据充分的新交易直接入账，确切重复的记录跳过。资料缺失、识别不清或疑似重复的记录可在「待核对」处理，支持多选和批量指定账户。可在「设置」关闭自动入账。

## 总资产和月度收支

首页「总资产」合计有余额快照的账户。微信或支付宝用农行卡付款，只扣农行账户。本人账户间的转账、充值和提现只移动资金，手续费单列支出，退款抵减净支出。

切到历史月份后，首页显示截至月末的估算余额和当月收支。缺少可信快照的账户显示「—」，不以当前余额倒推。点「账户」可查看当前余额、历史快照和差额原因。[了解余额估算与查重规则](使用说明.md#查看余额和月份)

合账只处理主动提供的资料，不监控相册或消息，不连接银行查询余额。手机和电脑各自保存账本。账本与导出的备份均为明文，请妥善保管。1.0.0 尚未在真实 iPhone 上完成验证。

## 构建与测试

在仓库根目录使用 Node.js 22 或更新版本运行以下命令。

```sh
cd 合账
node build.cjs
node --test test/*.test.cjs
```

依赖许可见 [vendor](合账/vendor)。浏览器验收使用 Playwright 和 Chrome。Windows 扫码传输使用 Python 3.9 或更新版本，生成二维码还需 OpenCV 和 NumPy。测试范围见[验证说明](验收/验证说明.md)。
