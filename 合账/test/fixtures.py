"""为导入测试生成两份纯虚构个人对账明细。输入不依赖任何用户文件。"""
import csv
from datetime import datetime
from pathlib import Path

import xlsxwriter


OUT = Path(__file__).resolve().parents[2] / '验收' / '样例'
PERIOD = '起始时间：[2026-12-01 00:00:00] 终止时间：[2026-12-31 23:59:59]'
COFFEE_NO = '900000000000000000000000000000000000001'
MEAL_NO = '900000000000000000000000000000000000002'


def create_wechat():
    description = [
        '微信支付账单明细', '微信昵称：[合账虚构样例]', PERIOD, '交易类型：[全部]',
        '导出时间：[2027-01-01 08:00:00]', '', '共5笔记录',
        '收入：2笔 93.80元', '支出：2笔 53.50元', '中性交易：1笔 38.40元',
        '', '本文件全部为虚构数据，仅用于本地测试。',
        '----------------------微信支付账单明细列表--------------------',
    ]
    header = ['交易时间', '交易类型', '交易对方', '商品', '收/支', '金额(元)', '支付方式', '当前状态', '交易单号', '商户单号', '备注']
    rows = [
        ['2026-12-25 09:12:03', '商户消费', '云杉咖啡', '热拿铁 <img src=x onerror=alert(1)>', '支出', 13.50, '零钱', '支付成功', COFFEE_NO, 'TEST01', '虚构样例'],
        ['2026-12-24 13:12:05', '商户消费-退款', '南区食堂', '午餐套餐', '收入', 5, '零钱', '已退款', MEAL_NO, 'TEST02', '多扣餐费退回'],
        ['2026-12-24 12:20:05', '商户消费', '南区食堂', '午餐套餐', '支出', 40, '零钱', '已退款(￥5.00)', MEAL_NO, 'TEST02', '/'],
        ['2026-12-20 16:42:20', '转账', '示例同学', '转账', '收入', 88.80, '/', '已收钱', 'WXTEST003', '/', '分摊费'],
        ['2026-12-15 08:23:07', '零钱提现', '示例银行', '转入本人银行卡', '/', 38.40, '零钱', '提现成功', 'WXTEST004', '/', '/'],
    ]
    with xlsxwriter.Workbook(OUT / '微信示例.xlsx') as book:
        sheet = book.add_worksheet('微信支付账单明细')
        date = book.add_format({'num_format': 'yyyy-mm-dd hh:mm:ss'})
        money = book.add_format({'num_format': '"￥"0.00'})
        heading = book.add_format({'bold': True, 'font_color': '#FFFFFF', 'bg_color': '#166B54'})
        sheet.set_column(0, 10, 18)
        sheet.set_column(0, 0, 25)
        sheet.set_column(3, 3, 42)
        sheet.set_column(8, 8, 45)
        for i, line in enumerate(description):
            sheet.write_string(i, 0, line)
        sheet.write_row(len(description), 0, header, heading)
        for i, row in enumerate(rows, len(description) + 1):
            sheet.write_datetime(i, 0, datetime.fromisoformat(row[0]), date)
            sheet.write_row(i, 1, row[1:5])
            sheet.write_number(i, 5, row[5], money)
            sheet.write_row(i, 6, row[6:])


def create_alipay():
    description = [
        '支付宝交易记录明细查询', '姓名：合账虚构样例', '支付宝账户：demo@example.invalid', PERIOD,
        '交易范围：[全部]', '交易类型：[全部]', '导出时间：[2027-01-01 08:00:00]',
        '本文件全部为虚构数据，仅用于本地测试。', '', '---------------------------------支付宝交易记录明细列表---------------------------------',
    ]
    header = ['交易时间', '交易分类', '交易对方', '对方账号', '商品说明', '收/支', '金额', '收/付款方式', '交易状态', '交易订单号', '商家订单号', '备注', '']
    rows = [
        ['2026-12-26 18:09:12', '交通出行', '模拟地铁', '*', '地铁乘车', '支出', '2.00', '余额', '交易成功', COFFEE_NO + '\t', 'ALI01', '', ''],
        ['2026-12-23 17:05:00', '退款', '桥边超市', '*', '退款-日用品', '不计收支', '2.30', '花呗', '退款成功', 'REFUND02\t', 'ALI02', '', ''],
        ['2026-12-23 15:05:42', '日用百货', '桥边超市', '*', '纸巾,湿巾\n两件套', '支出', '17.65', '花呗', '交易成功', 'ALITEST02\t', 'ALI02', '日用"小件"', ''],
        ['2026-12-22 08:02:01', '其他', '模拟商家', '*', '小数找零', '收入', '0.01', '余额', '交易成功', 'ALITEST03\t', 'ALI03', '', ''],
        ['2026-12-11 11:00:06', '转账', '余额宝', '*', '本人账户转账', '不计收支', '100.00', '余额', '交易成功', 'ALITEST04\t', 'ALI04', '', ''],
        ['2026-12-10 11:00:06', '购物', '示例商城', '*', '取消的订单', '支出', '999.99', '', '交易关闭', 'ALITEST05\t', 'ALI05', '', ''],
    ]
    with (OUT / '支付宝示例.csv').open('w', encoding='gb18030', newline='') as output:
        writer = csv.writer(output)
        writer.writerows([[line] for line in description])
        writer.writerow(header)
        writer.writerows(rows)


if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    create_wechat()
    create_alipay()
    print(OUT)
