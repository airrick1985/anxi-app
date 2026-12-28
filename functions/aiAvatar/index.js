// AI 助理：Cloud Functions 匯出
const { onCall } = require('../utils/accountGuard');

const options = { region: 'asia-east1', memory: '1GiB', timeoutSeconds: 300, secrets: ['SALES_BOT_GEMINI_KEY', 'DRIVE_CLIENT_ID', 'DRIVE_CLIENT_SECRET', 'DRIVE_REFRESH_TOKEN'] };

const aiAvatarAgent = onCall(options, (request, response) => require('./agent').handleAgent(request, response));
const aiAvatarAdmin = onCall(options, request => require('./admin').handleAdmin(request));

module.exports = { aiAvatarAgent, aiAvatarAdmin };
