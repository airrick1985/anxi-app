// 繳款修改紀錄的動作名稱（functions/payments/store.js）：修改紀錄視窗與客服「紀錄」共用
export const PAYMENT_LOG_LABEL = {
  'payment-add': '新增繳款', 'payment-edit': '修改繳款', 'payment-remove': '刪除繳款', paid: '標記已繳', 'payment-undo': '復原繳款修改', 'payment-import': 'Excel 上傳繳款',
  'payment-loan': '公司借貸展開分期', 'payment-payoff': '公司借貸提前還清',
};
export const DUE_TAG = { overdue: 'mac-tag--red', bank: '', today: 'mac-tag--orange-fill', soon: 'mac-tag--orange', paid: 'mac-tag--green' };
