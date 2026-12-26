// 簽約客戶管理：每分鐘執行一次（預約發送、繳款提醒、合併後的來訊通知、待辦提醒）
const { getDb, PROJECTS } = require('./db');
const { channelOfProject } = require('../customerLine/channels');
const notices = require('./notices');
const threads = require('./threads');
const tasks = require('./tasks');

async function runProject(db, projectId) {
  const jobs = [['待辦提醒', () => tasks.runTodoReminders(db, projectId)]];
  if (await channelOfProject(projectId)) {
    jobs.push(['來訊通知', () => threads.runDueNotifications(db, projectId)], ['預約發送', () => notices.runDue(db, projectId)], ['繳款提醒', () => notices.runAutoReminder(db, projectId)]);
  }
  // 一項失敗不影響其他項目
  await Promise.all(jobs.map(([name, job]) => job().catch(e => console.error(`[customerCareSchedule] ${projectId} ${name}失敗: ${e.message}`))));
}

async function runSchedule() {
  const db = getDb();
  const { docs } = await db.collection(PROJECTS).get();
  await Promise.all(docs.filter(d => d.data().initializedAt).map(d => runProject(db, d.id)));
}

module.exports = { runSchedule };
