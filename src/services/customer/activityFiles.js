// 活動訊息檔案的上傳與清除（活動訊息管理畫面與 AI 助理共用）
import { uploadActivityMessage, deleteActivityMessageAssets } from '@/api';
import { prepareActivityFile, fileToBase64 } from '@/utils/activityMessage';
import { buildActivityCover } from '@/utils/activityCover';

export function putActivityFile(projectId, userKey, file, contentType) {
  return fileToBase64(file).then(fileBase64 => uploadActivityMessage({
    projectId,
    userKey,
    fileName: file.name,
    fileBase64,
    contentType,
  }));
}

export function discardActivityFiles(projectId, userKey, storagePaths) {
  const paths = storagePaths.filter(Boolean);
  if (!paths.length) return;
  // 後端只會刪除已無任何活動訊息引用的檔案
  deleteActivityMessageAssets({ projectId, userKey, storagePaths: paths })
    .catch(err => console.warn('清除活動訊息檔案失敗：', err));
}

/** 上傳檔案與封面，回傳要寫進文件的檔案欄位；中途失敗會清掉已上傳的 */
export async function uploadActivityFileWithCover(projectId, userKey, raw) {
  const { file, contentType, isPdf } = await prepareActivityFile(raw);
  const cover = await buildActivityCover(file, contentType);
  const main = await putActivityFile(projectId, userKey, file, contentType);
  let coverInfo = null;
  if (cover.file) {
    // 封面失敗不影響主檔
    coverInfo = await putActivityFile(projectId, userKey, cover.file, 'image/jpeg').catch(() => null);
  }
  return {
    fileName: file.name,
    downloadURL: main.downloadURL,
    storagePath: main.storagePath,
    contentType,
    fileSize: file.size,
    coverURL: coverInfo?.downloadURL || '',
    imagePaths: coverInfo ? [coverInfo.storagePath] : [],
    pageCount: isPdf ? cover.pageCount || 0 : 0,
  };
}
