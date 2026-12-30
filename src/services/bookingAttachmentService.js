// 預約頁附件的上傳、勾選、改名、覆蓋與刪除；預約頁面設定與 AI 助理共用，都是立即生效並回傳最新狀態
import { deleteAttachmentImage, updateBookingAttachments, uploadAttachmentImage } from '@/api';
import { addFiles, removeFile, replaceFile, setShown } from '@/utils/bookingAttachments';

const named = (file, name) => (name && name !== file.name ? new File([file], name, { type: file.type }) : file);
const upload = async (projectId, file, name) => {
  const { name: savedName, url, path } = await uploadAttachmentImage(projectId, named(file, name));
  return { name: savedName, url, path };
};
// 新內容已生效，舊檔刪不掉只留下沒人用的檔案，不必讓使用者重做
const discard = path => deleteAttachmentImage(path).catch(error => console.warn('附件檔案沒有刪除:', path, error));

/** @param {{ file: File, name?: string }[]} items @returns {Promise<{ state, added, failed: { name, message }[] }>} */
export async function uploadBookingAttachments(projectId, items) {
  const failed = [];
  const results = await Promise.all(items.map(async ({ file, name }) => {
    try {
      return await upload(projectId, file, name);
    } catch (error) {
      failed.push({ name: name || file.name, message: error.message });
      return null;
    }
  }));
  const added = results.filter(Boolean);
  const state = added.length ? await updateBookingAttachments(projectId, current => addFiles(current, added)) : null;
  return { state, added, failed };
}

/** page：畫面上的頁面設定；資料庫還沒有這個項目的設定時一起寫入，客戶頁才不會缺內容 */
export const showBookingAttachment = (projectId, { title, path, on, page }) =>
  updateBookingAttachments(projectId, state => setShown(state, title, path, on), { [title]: page });

/** 改名、或上傳新檔覆蓋舊檔；各項目的勾選不變 */
export async function editBookingAttachment(projectId, attachment, { name = attachment.name, file = null }) {
  let next;
  if (file) {
    next = await upload(projectId, file, name);
  } else {
    // 下載時的檔名記在檔案本身，改名要用新檔名重新存一份；存不了就只改顯示的名稱
    try {
      const response = await fetch(attachment.url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const blob = await response.blob();
      next = await upload(projectId, new File([blob], name, { type: blob.type }));
    } catch (error) {
      console.warn('附件沒有重新存檔，只更新顯示名稱:', error);
      next = { name };
    }
  }
  let state;
  try {
    state = await updateBookingAttachments(projectId, current => replaceFile(current, attachment.path, next));
  } catch (error) {
    if (next.path) await discard(next.path);
    throw error;
  }
  if (next.path) await discard(attachment.path);
  return state;
}

export async function deleteBookingAttachment(projectId, path) {
  await deleteAttachmentImage(path);
  return updateBookingAttachments(projectId, state => removeFile(state, path));
}
