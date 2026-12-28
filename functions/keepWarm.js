/**
 * 常用函式暖機
 *
 * 每 5 分鐘對登入、銷控、車位圖、驗屋預約會等待的函式送一次 CORS 檢查請求（OPTIONS），讓執行個體不被回收，
 * 使用者就不必等冷啟動。onCall 收到 OPTIONS 只回 204，不會執行函式內容、不讀寫資料。
 * 停用方式：在 Cloud Scheduler 暫停 firebase-schedule-keepWarm-asia-east1，不影響任何功能。
 */
const { onSchedule } = require('firebase-functions/v2/scheduler');

const REGION = 'asia-east1';
// 只能放 onCall；onRequest 的函式收到 OPTIONS 可能會執行內容
const TARGETS = ['handleLogin', 'checkInToSystem', 'getFloorPlans', 'getSpotLayouts', 'bookingApi', 'inspectionCalendarApi'];
const TIMEOUT_MS = 30 * 1000; // 遇到冷啟動要等它啟動完成

async function warmUp({ projectId, fetchImpl = fetch, targets = TARGETS }) {
  const results = await Promise.all(targets.map(async (name) => {
    const startedAt = Date.now();
    try {
      const res = await fetchImpl(`https://${REGION}-${projectId}.cloudfunctions.net/${name}`, {
        method: 'OPTIONS',
        headers: { Origin: `https://${projectId}.web.app`, 'Access-Control-Request-Method': 'POST' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      return { name, ok: res.status === 204, status: res.status, ms: Date.now() - startedAt };
    } catch (error) {
      return { name, ok: false, status: error.name, ms: Date.now() - startedAt };
    }
  }));
  const failed = results.filter(item => !item.ok);
  if (failed.length) console.warn('[keepWarm] 未正常回應：', JSON.stringify(failed));
  const cold = results.filter(item => item.ok && item.ms > 2000);
  if (cold.length) console.log('[keepWarm] 遇到冷啟動：', JSON.stringify(cold));
  return results;
}

exports.keepWarm = onSchedule({
  schedule: 'every 5 minutes',
  timeZone: 'Asia/Taipei',
  region: REGION,
  memory: '256MiB',
  timeoutSeconds: 60,
  maxInstances: 1,
}, async () => {
  await warmUp({ projectId: process.env.GCLOUD_PROJECT });
});

exports.warmUp = warmUp;
exports.TARGETS = TARGETS;
