// 自訂表單回覆與填寫連結（CustomForm 元件與 AI 助理共用）
import { db } from '@/firebase';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';

export const setFormResponseDeleted = (responseId, isDeleted) =>
  updateDoc(doc(db, 'customFormSubmissions', responseId), { isDeleted });

/**
 * 建立公開填寫連結，回傳網址
 * @param {{ projectId: string, formId: string, unitId?: string|null, expiresAt?: Date|null }} options
 */
export async function createFormShareLink({ projectId, formId, unitId = null, expiresAt = null }) {
  const token = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  await addDoc(collection(db, 'formShareLinks'), {
    token,
    projectId,
    formId,
    unitId,
    expiresAt,
    createdAt: serverTimestamp(),
    createdBy: 'currentUser' // TODO: Get actual user ID
  });
  return `${window.location.origin}/#/s/${token}`;
}

export const purgeFormResponse = responseId => deleteDoc(doc(db, 'customFormSubmissions', responseId));

export const updateFormResponse = (responseId, { data, readableSnapshot }) =>
  updateDoc(doc(db, 'customFormSubmissions', responseId), { data, readableSnapshot, snapshotAvailable: true, updatedAt: new Date() });

/** 表單基本設定（名稱、啟用、送出訊息等） */
export const updateFormSettings = (formId, patch) =>
  updateDoc(doc(db, 'customFormTemplates', formId), { ...patch, updatedAt: serverTimestamp() });
