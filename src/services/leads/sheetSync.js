// 客資 Google Sheet 同步綁定（GoogleSheetSyncCard 與 AI 分身共用）；存在 projects/{projectId}
import { db } from '@/firebase';
import { doc, updateDoc } from 'firebase/firestore';

export const SHEET_FIELDS = {
  customers: {
    id: 'customerSheetId', tab: 'customerSheetTabName', title: 'customerSheetTitle', auto: 'customerSheetAutoSync',
    last: 'customerSheetLastSyncAt', error: 'customerSheetLastError', legacyUrl: 'customerExportSheetUrl',
    legacyId: 'customerExportSheetId', legacyTab: 'customerExportSheetTabName',
  },
  leads: {
    id: 'leadsSheetId', tab: 'leadsSheetTabName', title: 'leadsSheetTitle', auto: 'leadsSheetAutoSync',
    last: 'leadsSheetLastSyncAt', error: 'leadsSheetLastError', legacyUrl: 'googleSheetUrl',
    legacyId: 'leadsExportSheetId', legacyTab: 'leadsExportSheetTabName',
  },
};

export const saveSheetBinding = (projectId, target, { spreadsheetId, tab, title = '', auto, url }) => {
  const k = SHEET_FIELDS[target];
  return updateDoc(doc(db, 'projects', projectId), {
    [k.id]: spreadsheetId,
    [k.tab]: tab,
    [k.title]: title || '',
    [k.auto]: !!auto,
    // 舊版「記住網址／上次同步的工作表」一併更新，與綁定保持一致
    [k.legacyUrl]: url,
    [k.legacyId]: spreadsheetId,
    [k.legacyTab]: tab,
  });
};

export const setSheetAutoSync = (projectId, target, auto) =>
  updateDoc(doc(db, 'projects', projectId), { [SHEET_FIELDS[target].auto]: !!auto });
