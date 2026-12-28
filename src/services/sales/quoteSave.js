// 訂閱／專案服務報價單的儲存規則：訂閱管理抽屜與 AI 分身共用
import { allocateQuoteSeq, reserveQuoteSeq } from '@/api.js';
import {
  quoteTotals, buildInstallments, hasInstallmentProgress, taiwanToday, quoteNoMonth, formatQuoteNo, parseQuoteNo,
} from '@/utils/subscriptionPipeline';
import { quoteTitle } from '@/components/subscription/quoteDefaults';

export function applyQuote(c, quote) {
  const finalAmount = quoteTotals(quote).finalAmount;
  const signature = JSON.stringify({ plan: quote.plan, finalAmount });
  c.quote = quote;
  // 款項尚無進度時，付款條件或金額變動 → 重新拆期
  if (!hasInstallmentProgress(c) && (c.planSignature !== signature || c.installments.length === 0)) {
    c.installments = buildInstallments(quote.plan, finalAmount);
    c.planSignature = signature;
  }
  return c;
}

// 編號留空時自動取號（Q-年月-流水號，年月取報價日期）；可手動改成任意文字，改版不換號
export async function assignQuoteNo(quote, takenNos) {
  const no = (quote.no || '').trim();
  if (no) {
    if (takenNos.includes(no)) throw new Error(`編號 ${no} 已被其他報價單使用`);
    // 手動編號符合流水號格式時，把該月流水號往前推，之後自動取號才不會撞號
    const parsed = parseQuoteNo(no);
    if (parsed) await reserveQuoteSeq(parsed.month, parsed.seq);
    return { ...quote, no };
  }
  const month = quoteNoMonth(quote.date) || quoteNoMonth(taiwanToday());
  let auto;
  do {
    auto = formatQuoteNo(month, await allocateQuoteSeq(month));
  } while (takenNos.includes(auto));
  return { ...quote, no: auto };
}

/** 跟進紀錄的系統訊息；沒有版次或編號變動時回空字串 */
export function quoteLogText(before, quote, money) {
  if (!before || before.version !== quote.version) return `${quoteTitle(quote)} ${quote.no} v${quote.version}（${money(quoteTotals(quote).finalAmount)}）`;
  return before.no && before.no !== quote.no ? `${quoteTitle(quote)}編號 ${before.no} 改為 ${quote.no}` : '';
}
