# 合账 · Hezhang for iPhone

在 iPhone 上把微信、支付宝的消费合到一本账里。付款后在当前页面长按一次操作按钮，快捷指令把屏幕上的文字交给 Scriptable。也可以导入两边导出的对账文件。账本保存在本机。

<p>
  <img src="验收/新版首页.png" width="30%" alt="明细页，演示账本">
  <img src="验收/新版统计.png" width="30%" alt="统计页，演示账本">
  <img src="验收/待核对入口.png" width="30%" alt="待核对入口，虚构草稿">
</p>

## 安装和升级

1. 在 iPhone 打开 [Scriptable](https://apps.apple.com/cn/app/scriptable/id1405459188)。下载仓库中的 [合账识别版.scriptable](https://github.com/haunted-pickle-orbit/hezhang-ios/raw/refs/heads/main/合账识别版.scriptable) 原始文件，保存到「文件」并用 Scriptable 打开。
2. 运行脚本。已有草稿会先弹窗核对，选「先看账本」可以稍后再处理。旧脚本可以保留。已有快捷指令只需把「运行脚本」指向新导入的脚本，保留传入的文字。
3. 初次使用请看 [快捷指令设置及使用说明](使用说明.md)。默认每笔先核对，在「导入 → 操作按钮记账」中可以设置小额支出直接入账的上限。

合账无法自行读取微信或支付宝的内部消息。截图记账需要主动触发。无完整日期的支付卡片必须核实日期，疑似重复的记录需人工判断。请对照实际账单核实识别结果。

[电脑预览版](合账.html) 可下载后在浏览器中离线打开，预览版与手机分别存储数据。演示账本使用虚构数据。备份文件为明文，请妥善保管。

## 构建与测试

使用 Node.js 22 或更新版本。在仓库根目录打开终端。

```sh
cd 合账
node build.cjs
node --test test/*.test.cjs
```

仓库带有构建所需的 [JSZip](合账/vendor/JSZip-LICENSE.md) 和 [Lucide](合账/vendor/Lucide-LICENSE.txt) 文件。浏览器验收需要 Playwright 和 Chrome。Windows 传输工具用 Python 3.9 或更新版本，显示二维码需要 OpenCV 和 NumPy。

验收范围与限制见 [验证说明](验收/验证说明.md)。手机宿主测试使用模拟环境，尚未完成 iOS 真机验收。
