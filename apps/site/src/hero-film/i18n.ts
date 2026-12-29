export type HeroLang = 'zh' | 'en';

const EN_PAIRS: [string, string][] = [
  ['等待你处理', 'Needs you'],
  ['等你处理', 'Waiting'],
  ['已完成', 'Done'],
  ['工作中', 'Working'],
  ['空闲', 'Idle'],
  ['读取中…', 'Reading…'],
  ['当前', 'Current'],
  ['输入要落下的文字…', 'Type something to drop…'],
  ['历史消息', 'History'],
  ['控制', 'Control'],
  ['窗口', 'Windows'],
  ['统计', 'Stats'],
  ['无', 'None'],
  ['统计范围', 'Range'],
  ['3 个月', '3 months'],
  ['6 个月', '6 months'],
  ['1 年', '1 year'],
  ['落字节奏', 'Writing rhythm'],
  ['过去 3 个月', 'Last 3 months'],
  ['10 月', 'Oct'],
  ['11 月', 'Nov'],
  ['12 月', 'Dec'],
  ['最长连续 29 天 · 当前连续 24 天', 'Longest streak 29 days · Current 24 days'],
  ['少', 'Less'],
  ['多', 'More'],
  ['条落字', 'drops'],
  ['字落下', 'chars'],
  ['个活跃日', 'active days'],
  ['累计 19,788 条 · 3,071,379 字 · 约等于 1 部《追忆似水年华》', '19,788 drops · 3,071,379 chars · about one In Search of Lost Time'],
  ['你常在几点找它', 'When do you use it'],
  ['24 小时', '24 hours'],
  ['0 点', '0h'],
  ['23 点', '23h'],
  ['23 点是你最常找它的时间，共 1417 条 · 夜猫子', '23:00 is your peak — 1,417 drops · Night owl'],
  ['一些小习惯', 'Small habits'],
  ['最忙的一天', 'Busiest day'],
  ['12 月 17 日 · 286 条', 'Dec 17 · 286 drops'],
  ['最长的一条', 'Longest drop'],
  ['3,860 字', '3,860 chars'],
  ['平均每条', 'Average'],
  ['156 字', '156 chars'],
  ['窗口 14', 'Windows 14'],
  ['已固定 2', 'Pinned 2'],
  ['终端', 'Terminal'],
  ['编辑器', 'Editor'],
  ['浏览器', 'Browser'],
  ['文档', 'Document'],
  ['预览', 'Preview'],
  ['备忘录', 'Notes'],
  ['微信', 'WeChat'],
  ['日历', 'Calendar'],
  ['活动监视器', 'Activity Monitor'],
  ['元宝', 'Yuanbao'],
  ['patchwork — 编辑器', 'patchwork — Editor'],
  ['kvforge · 推理基准', 'kvforge · Benchmark'],
  ['mintrail · 合约清单', 'mintrail · Contracts'],
  ['会议纪要 · 周五', 'Meeting notes · Fri'],
  ['运行测试', 'Run tests'],
  ['访达', 'Finder'],
  ['文件', 'File'],
  ['编辑', 'Edit'],
  ['显示', 'View'],
  ['前往', 'Go'],
  ['帮助', 'Help'],
  ['渲染测试', 'Rendering tests'],
];

const PAIRS_LONGEST_FIRST = [...EN_PAIRS].sort((a, b) => b[0].length - a[0].length);

function applyToTextNode(node: Text, lang: HeroLang) {
  if (lang !== 'en') return;
  let value = node.nodeValue ?? '';
  for (const [zh, en] of PAIRS_LONGEST_FIRST) {
    if (value.includes(zh)) value = value.split(zh).join(en);
  }
  if (value !== node.nodeValue) node.nodeValue = value;
}

export function localizeElement(root: HTMLElement, lang: HeroLang) {
  if (lang !== 'en') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  let n: Node | null = walker.nextNode();
  while (n) {
    if (n.nodeType === Node.TEXT_NODE) nodes.push(n as Text);
    n = walker.nextNode();
  }
  for (const node of nodes) applyToTextNode(node, lang);
}
