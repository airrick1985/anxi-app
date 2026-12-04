// 批次手動開放／截止（bookingBatches.openOverride）。
// 'open'：不看預約開放區間，一律開放；'closed'：一律截止；其他值（未設定）依預約開放區間時間。
function getBatchOpenOverride(batch) {
  const value = batch?.openOverride;
  return value === 'open' || value === 'closed' ? value : null;
}

const BATCH_MANUALLY_CLOSED_MESSAGE = '此預約已截止。';

module.exports = { getBatchOpenOverride, BATCH_MANUALLY_CLOSED_MESSAGE };
