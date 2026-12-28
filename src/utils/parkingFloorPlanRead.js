/**
 * 車位圖資料直讀 Firestore（樓層平面圖清單、車位佈局）
 *
 * 省掉 getFloorPlans／getSpotLayouts 兩支雲端函式的冷啟動等待；回傳格式與那兩支函式相同，欄位要兩邊一起改。
 * 一律從伺服器讀，不用本機快取：編輯圖面會整批存回，讀到不完整的舊快取再存檔會蓋掉原本的位置。
 */
import { collection, doc, getDocFromServer, getDocsFromServer, query, where } from 'firebase/firestore';

// 雲端函式回傳的時間是 { _seconds, _nanoseconds }，畫面依這個格式顯示
const toPlainTime = (value) => (
  typeof value?.seconds === 'number' ? { _seconds: value.seconds, _nanoseconds: value.nanoseconds || 0 } : value ?? null
);
const timeOf = (value) => (value?._seconds || 0) + (value?._nanoseconds || 0) / 1e9;

export async function readFloorPlans(db, projectId) {
  const snapshot = await getDocsFromServer(query(collection(db, 'parkingFloorPlans'), where('projectId', '==', projectId)));
  return snapshot.docs
    .map((d) => ({ id: d.id, data: d.data() }))
    .filter(({ data }) => data.createdAt !== undefined) // 函式以 createdAt 排序，沒有這個欄位的不會列出
    .map(({ id, data }) => ({
      id,
      name: data.name ?? null,
      description: data.description || '',
      floor: data.floor || '',
      backgroundImageUrl: data.backgroundImageUrl || '',
      isActive: data.isActive || false,
      createdAt: toPlainTime(data.createdAt),
      updatedAt: toPlainTime(data.updatedAt),
    }))
    .sort((a, b) => timeOf(b.createdAt) - timeOf(a.createdAt));
}

export async function readSpotLayouts(db, floorPlanId, projectId) {
  const [snapshot, planDoc] = await Promise.all([
    getDocsFromServer(query(
      collection(db, 'parkingSpotLayouts'),
      where('floorPlanId', '==', floorPlanId),
      where('projectId', '==', projectId),
    )),
    getDocFromServer(doc(db, 'parkingFloorPlans', floorPlanId)),
  ]);
  const layouts = snapshot.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      spotId: data.spotId ?? null,
      x: data.x ?? null,
      y: data.y ?? null,
      width: data.width ?? null,
      height: data.height ?? null,
      rotation: data.rotation || 0,
      type: data.type || 'manual',
      salesParkingId: data.salesParkingId ?? null,
      displayMode: data.displayMode || 'backend',
    };
  });
  const plan = planDoc.exists() ? planDoc.data() : null;
  if (plan && ((plan.backgroundImageX !== undefined && plan.backgroundImageY !== undefined) || plan.backgroundImageDisplayScale)) {
    layouts.push({
      type: 'backgroundImage',
      x: plan.backgroundImageX || 0,
      y: plan.backgroundImageY || 0,
      scaleX: plan.backgroundImageScaleX || 1,
      scaleY: plan.backgroundImageScaleY || 1,
      rotation: plan.backgroundImageRotation || 0,
      displayScale: plan.backgroundImageDisplayScale || null,
    });
  }
  return layouts;
}
