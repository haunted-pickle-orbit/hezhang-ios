const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const url = pathToFileURL(path.resolve(__dirname, '..', '合账.html')).href

// 每个浏览器上下文只在内存中加载同一份虚构账本，不读取或恢复用户数据。
const rows = [
  ['2023-12-31', '微信', '星海面馆', 1709],
  ['2024-01-02', '微信', '云间食堂', 1263],
  ['2024-01-16', '支付宝', '松林咖啡', 1854],
  ['2024-02-01', '微信', '朝阳便利店', 850],
  ['2024-02-18', '支付宝', '蓝湾书店', 2784],
  ['2024-02-29', '微信', '春雨咖啡', 1157],
  ['2024-03-08', '支付宝', '晨光早餐', 629],
  ['2024-06-12', '微信', '晴空书店', 4278],
  ['2024-09-09', '支付宝', '清风茶室', 2055],
  ['2024-12-31', '微信', '松涛餐厅', 3930],
  ['2025-02-28', '支付宝', '北岛书屋', 1601],
  ['2026-12-12', '微信', '新月超市', 2319]
].map(([date, source, merchant, cents], i) => ({
  id: 'month-' + i, date: date + ' 11:30:00', source, merchant, cents,
  kind: 'expense', category: '其他', note: '虚构交易', funding: source === '微信' ? '零钱' : '余额'
}))

async function run(browser, width, colorScheme) {
  const p = await browser.newPage({
    viewport: { width, height: width === 320 ? 660 : 854 }, isMobile: true, hasTouch: true,
    deviceScaleFactor: 1, colorScheme, reducedMotion: 'reduce', timezoneId: 'Asia/Shanghai'
  })
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  p.setDefaultTimeout(5000)
  const main = p.locator('#page'), sheet = p.locator('#sheet')
  const header = main.locator('header'), year = sheet.locator('select#monthYear')
  const action = (root, key) => root.locator('[data-act="' + key + '"]')
  const turn = key => action(header, key).tap()
  const tab = key => action(p.locator('#nav'), key).tap()
  const monthButton = value => sheet.locator('[data-act="usemonth"][data-val="' + value + '"]')
  const filter = source => main.locator('[data-act="src"][data-val="' + source + '"]').tap()
  async function noOverflow() {
    const out = await p.evaluate(() => {
      const elements = [document.documentElement, document.body, document.querySelector('header'),
        document.querySelector('#sheet[open]')].filter(Boolean)
      return elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.id || el.tagName)
    })
    assert.deepEqual(out, [], width + 'px 页面或月份面板横向溢出')
  }
  async function noMoney(root) {
    const exposed = await root.evaluate(el => [el.innerText, ...Array.from(
      el.querySelectorAll('[aria-label],[title],[alt]'),
      n => [n.getAttribute('aria-label'), n.title, n.getAttribute('alt')].join(' ')
    )].join('\n'))
    assert.doesNotMatch(exposed, /[¥￥]|\b\d+\.\d{2}\b/, '可见文本或辅助功能标签泄漏了金额')
  }
  async function checkMonth(value, days, total, count, assets = '—') {
    const [y, m] = value.split('-')
    assert.equal((await header.locator('.period').innerText()).replace(/\s/g, ''), y + '年' + Number(m) + '月')
    const stats = (await main.getAttribute('data-view')) === 'stats'
    assert.equal(await main.locator('.pulse button').count(), stats ? days : 0)
    if (total === null) await noMoney(main)
    else if (!stats && await main.locator('.filters .chip.on').getAttribute('data-val') === '') {
      // 总资产取决于快照和后续交易。期间支出单独显示，空月份保留零值。
      assert.equal(await main.locator('.total').innerText(), assets)
      assert.equal(await main.locator('.periods > div').filter({hasText:'支出'}).locator('b').innerText(), '¥' + total)
    } else assert.equal(await main.locator('.total').innerText(), '¥' + total)
    if (count !== undefined) assert.equal(await main.locator('.entry').count(), count)
    for (const key of ['prevmonth', 'month', 'nextmonth']) {
      const box = await action(header, key).boundingBox()
      assert.ok(box && box.width > 0 && box.height > 0 && box.x >= -1 && box.x + box.width <= width + 1, key)
    }
    await noOverflow()
  }
  async function checkPanel(y) {
    await sheet.waitFor({ state: 'visible' })
    assert.equal(await year.inputValue(), String(y))
    const values = await action(sheet, 'usemonth').evaluateAll(nodes => nodes.map(n => n.dataset.val))
    assert.deepEqual(values.sort(), Array.from({ length: 12 }, (_, i) => y + '-' + String(i + 1).padStart(2, '0')))
    await noMoney(sheet)
    await noOverflow()
  }
  async function choose(value) {
    await monthButton(value).tap()
    await sheet.waitFor({ state: 'hidden' })
  }
  try {
    await p.clock.setFixedTime(new Date('2026-12-27T12:00:00Z'))
    await p.goto(url)
    await p.getByText('导入第一份账单').first().waitFor()
    assert.equal(await p.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches), colorScheme === 'dark')
    assert.ok(await p.evaluate(rows => window.startBook({ v: 1, rows, history: [] }), rows))
    await checkMonth('2026-12', 31, '23.19', 1)

    // 年份可前后翻页或直接选取。面板始终展示全年，空月份同样可以打开。
    await turn('month')
    await checkPanel(2026)
    await action(sheet, 'prevyear').tap()
    await checkPanel(2025)
    await action(sheet, 'nextyear').tap()
    await checkPanel(2026)
    await year.selectOption('2024')
    await checkPanel(2024)
    assert.match(await monthButton('2024-02').innerText(), /3\s*笔/)
    await choose('2024-02')
    await checkMonth('2024-02', 29, '47.91', 3)
    assert.match(await main.locator('.days').innerText(), /2月29日/)
    await turn('month')
    await checkPanel(2024)
    assert.equal(await monthButton('2024-02').getAttribute('aria-pressed'), 'true')
    assert.match(await monthButton('2024-04').getAttribute('aria-label'), /0\s*笔/)
    if (width === 430 && colorScheme === 'light' && !process.env.HEZHANG_NO_CAPTURE)
      await p.screenshot({ animations: 'disabled', path: path.join(__dirname, '月份选择.png') })
    await choose('2024-04')
    await checkMonth('2024-04', 30, '0.00', 0)
    await turn('prevmonth')
    await checkMonth('2024-03', 31, '6.29', 1)
    await turn('prevmonth')
    await filter('微信')
    await checkMonth('2024-02', 29, '20.07', 2)

    // 微信筛选在跨年、明细与统计切换和面板选月后都应保留。
    await turn('prevmonth')
    await checkMonth('2024-01', 31, '12.63', 1)
    await turn('prevmonth')
    await checkMonth('2023-12', 31, '17.09', 1)
    await tab('stats')
    await main.getByText('收支汇总', { exact: true }).waitFor()
    await turn('nextmonth')
    await checkMonth('2024-01', 31, '12.63')
    await turn('month')
    assert.match(await monthButton('2024-02').innerText(), /2\s*笔/)
    await choose('2024-02')
    await checkMonth('2024-02', 29, '20.07')
    await filter('支付宝')
    await checkMonth('2024-02', 29, '27.84')
    await turn('month')
    await year.selectOption('2025')
    await choose('2025-02')
    await checkMonth('2025-02', 28, '16.01')

    // 隐藏金额后翻月和切换视图，连同日柱的辅助功能标签一起检查。
    await action(main, 'mask').tap()
    await checkMonth('2025-02', 28, null)
    await turn('month')
    await action(sheet, 'prevyear').tap()
    await checkPanel(2024)
    await choose('2024-02')
    await checkMonth('2024-02', 29, null)
    await main.locator('.pulse button').nth(7).tap()
    await noMoney(main)
    await tab('list')
    await checkMonth('2024-02', 29, null, 1)
    assert.match(await main.locator('.entry').innerText(), /蓝湾书店/)
    await turn('nextmonth')
    await checkMonth('2024-03', 31, null, 1)
    await action(main, 'mask').tap()
    await checkMonth('2024-03', 31, '6.29', 1)
    await filter('')
    // 320px 下汇总区的快捷入口收起，月份面板仍可直接回到本月。
    if (width === 320) {
      await turn('month')
      await action(sheet, 'thismonth').tap()
      await sheet.waitFor({ state: 'hidden' })
    } else await action(main, 'thismonth').tap()
    await checkMonth('2026-12', 31, '23.19', 1)
    // 真实触屏事件验证金额区可换月，日支出图滑动只查看单日数据。
    const touch=await p.context().newCDPSession(p)
    async function slide(selector,dir){
      const box=await main.locator(selector).boundingBox()
      for(let i=0;i<=6;i++){
        const x=box.x+box.width*(.5+dir*(i-3)/10)
        await touch.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x,y:box.y+box.height/2}]})
      }
      await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
    }
    await slide('.total',1)
    await checkMonth('2026-11',30,'0.00',0)
    await slide('.twocol',-1)
    await checkMonth('2026-12',31,'23.19',1)
    await tab('stats')
    await checkMonth('2026-12',31,'23.19')
    await slide('.pulse',1)
    await checkMonth('2026-12',31,'23.19')
    assert.match(await main.locator('#dayValue').innerText(), /日支出/)
    await tab('list')
    await checkMonth('2026-12',31,'23.19',1)
    await turn('nextmonth')
    await checkMonth('2027-01',31,'0.00',0)
    await turn('prevmonth')
    await checkMonth('2026-12',31,'23.19',1)
    await touch.detach()
    // 2 月中旬已有两笔快照，月末只扣之后的流水。1 日的支出仍计入全月支出。
    const balances = ['零钱', '余额'].map((funding, i) => ({
      funding, cents: [40000, 30000][i], date: '2024-02-15 10:00:00', timePrecision: 'second'
    }))
    assert.ok(await p.evaluate(book => window.startBook(book), { v:1, rows, history:[], balances }))
    await checkMonth('2026-12',31,'23.19',1,'¥512.47')
    await turn('month')
    await year.selectOption('2024')
    await choose('2024-02')
    await checkMonth('2024-02',29,'47.91',3,'¥660.59')
    await turn('prevmonth')
    await checkMonth('2024-01',31,'31.17',2)
    await turn('nextmonth')
    await turn('nextmonth')
    await checkMonth('2024-03',31,'6.29',1,'¥654.30')
    await turn('nextmonth')
    await checkMonth('2024-04',30,'0.00',0,'¥654.30')
    await action(main, 'mask').tap()
    await noMoney(main)
    assert.deepEqual(errors, [])
    console.log(width + 'px ' + colorScheme + ' 月份选择、跨年、闰年二月、平台筛选、隐私遮罩和回到本月通过')
  } finally {
    await p.close()
  }
}

;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const width of [320, 430])
      for (const scheme of ['light', 'dark']) await run(browser, width, scheme)
  } finally { await browser.close() }
})().catch(err => { console.error(err); process.exitCode = 1 })
