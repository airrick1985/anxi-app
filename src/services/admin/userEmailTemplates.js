// 人員通知信範本（人員管理與 AI 分身共用）
export const emailTemplates = {
  activation: {
    name: '帳號開通通知',
    subject: '【ANIX建案管理系統】帳號開通通知 - {NAME} 先生/小姐',
    content: `
      <p>{NAME} 您好：</p>
      <p>歡迎加入 ANIX建案管理系統。</p>
      <p>您的系統登入帳號已正式開通，請使用以下資訊進行登入並確認權限：</p>
      <p><strong>登入網址：</strong> <a href="https://anxismart.com/#/login">https://anxismart.com/#/login</a><br>
      <strong>登入帳號：</strong> {phone}<br>
      <strong>初始密碼：</strong> {password}</p>
      <p style="color: #d32f2f;"><strong>【安全提醒】</strong> 為了保障您的帳號安全，建議您在首次登入後，盡快前往「個人資料」頁面修改您的密碼。</p>
      <p>如果您在登入過程中遇到任何問題，或發現權限設定有誤，請隨時聯繫系統管理員。</p>
      <p>祝 工作順利！</p>
      <p>ANIX建案管理系統團隊<br>發信日期：${new Date().toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' })}</p>
    `
  },
  general: {
    name: '一般通知',
    subject: '【ANIX建案管理系統】系統通知',
    content: '<p>{NAME} 您好：</p><p>請在此輸入郵件內容...</p>'
  }
};

/** 把 {NAME}、{phone}、{password} 換成實際值 */
export const fillEmailTemplate = (text, { name = '', phone = '', password = '' }) =>
  text.replace(/{NAME}/g, name).replace(/{phone}/g, phone).replace(/{password}/g, password);
