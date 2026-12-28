/** 驗屋報告模板（projects/{id}.inspectionPdfTemplate）：預設值與舊資料補齊 */
export const DEFAULT_TEMPLATE_CONFIG = {
    cover: {
        title: '{建案名稱} 驗屋報告',
        showProjectInfo: true,
        infoFields: [
            { label: '戶別', variable: '{戶別}', enabled: true },
            { label: '產權人', variable: '{產權人姓名}', enabled: true },
            { label: '電話', variable: '{產權人電話}', enabled: true },
            { label: 'Email', variable: '{產權人EMAIL}', enabled: true },
            { label: '驗屋日期', variable: '{驗屋日期}', enabled: true }
        ],
        showDisclaimer: true,
        disclaimer: '☑️ 本人確認已詳閱本次驗屋紀錄，並同意於後續檢驗時，以本報告作為判斷依據。',
        signatureLabel: '產權人簽名：',
        showSignature: true,
        showDate: true,
        dateLabel: '報告產製日期：'
    },
    detail: {
        headerNote: '',
        footerNote: '',
        showInspectorName: true,
        showPhotos: true,
        maxPhotosPerRecord: 4
    },
    email: {
        subject: '【{建案名稱}】您的驗屋報告已產製完成 ({戶別})',
        bodyHtml: '<p>親愛的 {產權人姓名} 您好：</p><p>關於「{建案名稱}」建案 {戶別} 戶別，驗屋報告已產製完成。</p>',
        showDriveButton: true,
        buttonText: '查看驗屋報告',
        footerText: '此為系統自動發送的郵件，請勿直接回覆。'
    },
    emailAttachments: {
        enabled: false,
        files: []
    }
};

export function mergeReportTemplate(saved) {
  const base = JSON.parse(JSON.stringify(DEFAULT_TEMPLATE_CONFIG));
  if (!saved) return base;
  const savedCover = saved.cover || {};
  const merged = {
    cover: {
      ...base.cover,
      ...savedCover,
      // 向下相容：如果資料庫中沒有 showDisclaimer 屬性，預設開啟
      showDisclaimer: savedCover.showDisclaimer !== undefined ? savedCover.showDisclaimer : true,
    },
    detail: { ...base.detail, ...saved.detail },
    email: { ...base.email, ...saved.email },
    emailAttachments: { ...base.emailAttachments, ...(saved.emailAttachments || {}) },
  };
  if (savedCover.infoFields) merged.cover.infoFields = savedCover.infoFields;
  return merged;
}
