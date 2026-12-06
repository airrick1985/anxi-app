import { defineStore } from 'pinia';
import { db } from '@/firebase';
import { 
  collection, 
  query, 
  where, 
  getDocs, 
  addDoc, 
  updateDoc, 
  doc, 
  getDoc, 
  setDoc, // ✅ 用於儲存設定
  Timestamp, 
  serverTimestamp, 
  orderBy 
} from "firebase/firestore";
import { normalizeReminder } from '@/utils/viewingReminder';

// 使用者是否綁定 LINE（提醒對象顯示「未綁定 LINE」用）
const hasLineId = (userData) => String(userData?.lineId || '').trim().startsWith('U');
const lineStatusCache = new Map();

export const useReservationStore = defineStore('reservation', {
  state: () => ({
    reservations: [], 
    salesList: [], 
    hiddenSalesIds: [],
    // ✅ [新增] 用來記錄目前 salesList 是屬於哪個建案的
    currentSalesListProjectId: null, 
    loading: false,
    error: null,
  }),

  getters: {
    // 取得所有有效的預約
    activeReservations: (state) => {
      return state.reservations.filter(r => r.status === 'active');
    },
    // 根據日期排序
    sortedReservations: (state) => {
      return [...state.reservations].sort((a, b) => {
        return a.reservationTime.seconds - b.reservationTime.seconds;
      });
    },
    // ✅ 新增：取得「未被隱藏」的銷售人員 (供預約 Dialog 下拉選單使用)
    visibleSalesList: (state) => {
      // 過濾掉在 hiddenSalesIds 中的人員
      return state.salesList.filter(s => !state.hiddenSalesIds.includes(s.id));
    }
  },

  actions: {
    /**
     * 讀取指定建案的預約資料
     */
    async fetchReservations(projectId, startDate = null, endDate = null) {
      if (!projectId) return;
      
      this.loading = true;
      this.error = null;
      
      try {
        const collectionRef = collection(db, "viewing_reservations");
        
        let conditions = [
          where("projectId", "==", projectId),
          where("status", "==", "active") 
        ];

        // 如果有指定日期範圍
        if (startDate && endDate) {
          conditions.push(where("reservationTime", ">=", Timestamp.fromDate(startDate)));
          conditions.push(where("reservationTime", "<=", Timestamp.fromDate(endDate)));
        }

        const q = query(collectionRef, ...conditions, orderBy("reservationTime", "asc"));
        
        const querySnapshot = await getDocs(q);
        
        this.reservations = querySnapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data()
        }));

      } catch (err) {
        console.error("fetchReservations Error:", err);
        if (err.message.includes('index')) {
            this.error = "系統需要建立索引才能查詢，請通知管理員查看 Console。";
        } else {
            this.error = "載入預約資料失敗";
        }
      } finally {
        this.loading = false;
      }
    },

    /**
     * 讀取指定銷售在所有建案的有效預約（個人賞屋預約頁）
     * 只用等值條件，不需複合索引；排序在前端處理
     */
    async fetchMyReservations(salesId) {
      if (!salesId) return;

      this.loading = true;
      this.error = null;

      try {
        const snap = await getDocs(query(
          collection(db, "viewing_reservations"),
          where("salesId", "==", salesId),
          where("status", "==", "active")
        ));
        this.reservations = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .sort((a, b) => (a.reservationTime?.seconds || 0) - (b.reservationTime?.seconds || 0));
      } catch (err) {
        console.error("fetchMyReservations Error:", err);
        this.error = "載入預約資料失敗";
      } finally {
        this.loading = false;
      }
    },

    /**
     * 撞期檢查：該銷售在所有建案中，與指定時間相差 windowMinutes 分鐘以內的有效預約
     */
    async findSalesTimeConflicts(salesId, time, excludeId = null, windowMinutes = 60) {
      if (!salesId || !(time instanceof Date) || isNaN(time.getTime())) return [];

      try {
        const snap = await getDocs(query(
          collection(db, "viewing_reservations"),
          where("salesId", "==", salesId),
          where("status", "==", "active")
        ));
        const target = time.getTime();
        return snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(r => {
            if (r.id === excludeId) return false;
            const t = r.reservationTime?.toDate?.().getTime();
            return t != null && Math.abs(t - target) / 60000 < windowMinutes;
          })
          .sort((a, b) => a.reservationTime.seconds - b.reservationTime.seconds);
      } catch (err) {
        console.error("findSalesTimeConflicts Error:", err);
        return [];
      }
    },

/**
     * ✅ [修改] 取得該建案符合權限的銷售人員
     * 加入 currentSalesListProjectId 檢查，避免跨建案資料殘留
     */
    async fetchProjectSales(projectId) {
        if (!projectId) return;
        
        try {
            // ✅ 檢查快取：只有當「列表有資料」且「目前快取的建案 ID == 請求的建案 ID」時，才不重抓名單
            const useCache = this.salesList.length > 0 && this.currentSalesListProjectId === projectId;
            if (!useCache) {
                this.salesList = [];
                this.currentSalesListProjectId = projectId;
            }

            // ✅ 建案設定、使用者、權限三個查詢並行（不逐人讀權限，避免數百次往返）
            // 隱藏設定每次都讀取，確保設定最新
            const [projectSnap, usersSnap, permsSnap] = await Promise.all([
                getDoc(doc(db, "projects", projectId)),
                useCache ? null : getDocs(collection(db, "users")),
                useCache ? null : getDocs(collection(db, "userPermissions"))
            ]);

            // 等待期間已切換到其他建案 → 丟棄本次結果
            if (this.currentSalesListProjectId !== projectId) return;

            this.hiddenSalesIds = projectSnap.exists()
                ? (projectSnap.data().viewingSettings?.hiddenSalesIds || [])
                : [];

            if (useCache) return;

            // 每位使用者在本建案的系統權限
            const projectSystemsByUser = new Map();
            permsSnap.forEach(permDoc => {
                const systems = permDoc.data().permissions?.[projectId]?.systems;
                if (Array.isArray(systems)) projectSystemsByUser.set(permDoc.id, systems);
            });

            const qualifiedSales = [];

            for (const userDoc of usersSnap.docs) {
                const userData = userDoc.data();
                const userKey = userDoc.id;

                if (!userData.name) continue;

                // 檢查黑名單
                const roles = userData.roles || [];
                if (roles.includes('超級管理員')) {
                    continue;
                }

                // 檢查權限（客資系統-銷售／客資系統-櫃台，及舊命名向後相容）
                const systems = projectSystemsByUser.get(userKey) || [];
                const hasAuth = systems.some(sys =>
                    sys === '報價系統' ||
                    sys === '銷控系統' ||
                    sys.includes('客資系統')
                );

                if (hasAuth) {
                    qualifiedSales.push({
                        id: userKey,
                        name: userData.name,
                        phone: userData.phone || '',
                        hasLine: hasLineId(userData)
                    });
                }
            }

            this.salesList = qualifiedSales;
            
        } catch (err) {
            console.error("fetchProjectSales Error:", err);
        }
    },
    /**
     * ✅ 新增：更新銷售人員顯示/隱藏設定
     * 將設定儲存至 projects/{projectId} 文件中
     */
    async updateSalesVisibility(projectId, newHiddenIds) {
        try {
            const projectRef = doc(db, "projects", projectId);
            
            // 更新本地 State
            this.hiddenSalesIds = newHiddenIds;

            // 寫入 Firestore (使用 merge 避免覆蓋其他設定)
            await setDoc(projectRef, {
                viewingSettings: {
                    hiddenSalesIds: newHiddenIds
                }
            }, { merge: true });

            return { success: true };
        } catch (err) {
            console.error("updateSalesVisibility Error:", err);
            return { success: false, error: err.message };
        }
    },

    /**
     * ✅ 同步預約資訊到聯絡名單 (leads)
     * 依 projectId + 客戶電話 找出該建案所有符合的名單（含重複電話多筆）：
     * - action = 'add' / 'update'：主檔狀態一律覆蓋為「已約賞屋」（並清除舊的未約原因）
     * - action = 'cancel'：不動主檔狀態，僅補一筆取消日誌
     * 每筆名單各寫入一筆 contactLogs 回報日誌
     * 同客戶他案名單（同電話、同一位負責銷售）一起更新，日誌註明預約所在建案
     * 同步失敗不影響預約本身的成敗（僅記錄於 console）
     */
    async syncReservationToLeads(action, resData, operatorName = '') {
      try {
        const projectId = resData?.projectId;
        const phone = resData?.customerPhone;
        if (!projectId || !phone) return;

        const snap = await getDocs(query(
          collection(db, 'leads'),
          where('projectId', '==', projectId),
          where('phone', '==', phone),
          where('isDeleted', '==', false)
        ));
        if (snap.empty) return;

        // 預約時間格式化 (Timestamp 或 Date 皆可)
        const t = resData.reservationTime;
        const d = t?.toDate ? t.toDate() : (t ? new Date(t) : null);
        const pad = (n) => String(n).padStart(2, '0');
        const timeStr = d && !isNaN(d.getTime())
          ? `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
          : '--';

        const logStatus = { add: '已約賞屋', update: '預約異動', cancel: '預約取消' }[action] || '已約賞屋';
        let summary = `【${logStatus}】\n時間：${timeStr}\n類型：${resData.type || '--'}\n姓名：${resData.customerName || ''}\n電話：${phone}\n銷售：${resData.salesName || '不指定'}\n備註：${resData.note || '無'}`;
        if (action === 'cancel' && resData.cancelReason) {
          summary += `\n取消原因：${resData.cancelReason}`;
        }

        const createdBy = `${operatorName || resData.operatorName || '系統'}（系統自動同步）`;
        const log = { status: logStatus, reason: '', note: summary, createdBy };

        // 同客戶他案名單：同電話、負責銷售與本案名單相同、不在垃圾桶
        const owners = new Set(snap.docs.map(d => d.data().assignedTo).filter(Boolean));
        let linkedDocs = [];
        let linkedNote = summary;
        if (owners.size) {
          // 查他案失敗只略過他案，本案名單照常同步
          try {
            const all = await getDocs(query(collection(db, 'leads'), where('phone', '==', phone)));
            linkedDocs = all.docs.filter(d => {
              const lead = d.data();
              return lead.projectId !== projectId && !lead.isDeleted && owners.has(lead.assignedTo);
            });
          } catch (err) {
            console.warn('查詢同客戶他案名單失敗，僅同步本案名單', err);
          }
        }
        if (linkedDocs.length) {
          let projectName = resData.projectName || '';
          if (!projectName) {
            const pSnap = await getDoc(doc(db, 'projects', projectId)).catch(() => null);
            projectName = pSnap?.exists() ? (pSnap.data().name || projectId) : projectId;
          }
          linkedNote = summary.replace(`【${logStatus}】`, `【${logStatus}】預約在 ${projectName}`);
        }
        const syncGroupId = linkedDocs.length ? crypto.randomUUID() : null;

        const writeLead = async (leadDoc, note) => {
          const leadLog = { ...log, note, ...(syncGroupId ? { syncGroupId } : {}) };
          // lastReport（名單「最新回報」欄）取消也要更新；狀態與最後回報時間取消時不動
          const lastReport = { status: logStatus, reason: '', note, createdBy, createdAt: serverTimestamp() };
          await updateDoc(doc(db, 'leads', leadDoc.id), action !== 'cancel'
            ? { status: '已約賞屋', reason: '', lastReportedAt: serverTimestamp(), lastReport }
            : { lastReport });
          await addDoc(collection(db, `leads/${leadDoc.id}/contactLogs`), {
            ...leadLog,
            projectId: leadDoc.data().projectId || projectId,
            createdAt: serverTimestamp()
          });
        };
        await Promise.all([
          ...snap.docs.map(leadDoc => writeLead(leadDoc, summary)),
          ...linkedDocs.map(leadDoc => writeLead(leadDoc, linkedNote)),
        ]);
      } catch (err) {
        console.error('syncReservationToLeads Error:', err);
      }
    },

    /**
     * ✅ 從賞屋預約自動建立聯絡名單並指派給指定銷售
     * （僅在該電話不存在客資與名單時由 addReservation 呼叫）
     */
    async createLeadFromReservation(payload) {
      const { projectId, customerPhone, customerName, salesId, salesName, operatorName } = payload;

      // 建案名稱以 projects 為準（名單文件慣例會存 projectName）
      let projectName = projectId;
      try {
        const pSnap = await getDoc(doc(db, 'projects', projectId));
        if (pSnap.exists() && pSnap.data().name) projectName = pSnap.data().name;
      } catch (e) { /* 取名失敗以 projectId 代替 */ }

      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const dateStr = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())}`;

      await addDoc(collection(db, 'leads'), {
        name: customerName || '',
        phone: customerPhone,
        date: dateStr,
        source: '賞屋預約',
        statusText: '',
        budget: '',
        note: '',
        rawText: '賞屋預約自動建立',
        projectId,
        projectName,
        status: '', // 狀態交由 syncReservationToLeads 統一改為「已約賞屋」並寫回報日誌
        isDeleted: false,
        createdAt: serverTimestamp(),
        importedBy: operatorName || '系統',
        assignedTo: salesId,
        assignedName: salesName,
        assignedAt: serverTimestamp(),
        lastModifiedAt: serverTimestamp(),
        lastModifiedBy: operatorName || '系統'
      });
    },

    /**
     * ✅ [新客自動建名單] 有指定銷售、且該電話在該建案既無客資也無名單時，
     * 自動建立一筆聯絡名單並分配給該銷售（需在 sync 之前呼叫，讓 sync 一併補上「已約賞屋」＋回報日誌）
     * 回傳 { salesName } 表示已建立，否則 null
     */
    async autoCreateLeadIfNew(payload) {
      if (!payload.salesId || !payload.salesName || payload.salesName === '不指定') return null;
      try {
        const [vipResult, leadResult] = await Promise.all([
          this.checkVipGuestPhone(payload.projectId, payload.customerPhone),
          this.checkLeadAssignee(payload.projectId, payload.customerPhone)
        ]);
        if (vipResult || leadResult) return null;
        await this.createLeadFromReservation(payload);
        return { salesName: payload.salesName };
      } catch (e) {
        console.warn('自動建立名單失敗（不影響預約本身）:', e);
        return null;
      }
    },

    /**
     * 新增預約
     */
    async addReservation(payload) {
      this.loading = true;
      try {
        const docData = {
          projectId: payload.projectId,
          customerName: payload.customerName,
          customerPhone: payload.customerPhone,
          reservationTime: Timestamp.fromDate(payload.reservationTime),
          type: payload.type,

          unitId: payload.unitId || '', // 簽約戶別

          salesId: payload.salesId || null,
          salesName: payload.salesName || '',
          salesPhone: payload.salesPhone || '',

          note: payload.note || '',

          operatorId: payload.operatorId,
          operatorName: payload.operatorName,
          // operator 會在編輯時改成最後操作者；建立者另存，供「不指定銷售」時的 LINE 提醒對象
          creatorId: payload.operatorId,
          creatorName: payload.operatorName,

          lineReminder: normalizeReminder(payload.lineReminder),

          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        };

        const docRef = await addDoc(collection(db, "viewing_reservations"), docData);

        // 更新本地 State
        this.reservations.push({
          id: docRef.id,
          ...docData,
          reservationTime: docData.reservationTime
        });

        const autoAssignedLead = await this.autoCreateLeadIfNew(payload);

        // ✅ 同步到聯絡名單：狀態改「已約賞屋」+ 寫入回報日誌
        await this.syncReservationToLeads('add', docData);

        return { success: true, id: docRef.id, autoAssignedLead };
        
      } catch (err) {
        console.error("addReservation Error:", err);
        return { success: false, error: err.message };
      } finally {
        this.loading = false;
      }
    },

    /**
     * 更新預約
     */
    async updateReservation(id, updateData) {
      this.loading = true;
      try {
        const docRef = doc(db, "viewing_reservations", id);

        if (updateData.reservationTime instanceof Date) {
            updateData.reservationTime = Timestamp.fromDate(updateData.reservationTime);
        }

        // 改到其他建案時，需要原建案資料補寫取消日誌
        let before = null;
        if (updateData.projectId) {
            const beforeSnap = await getDoc(docRef);
            if (beforeSnap.exists()) before = beforeSnap.data();
        }
        const projectChanged = !!before?.projectId && before.projectId !== updateData.projectId;

        // 提醒排程欄位由後端維護，不以表單開啟時的舊值覆蓋
        const { lineReminderNextAt, lineReminderSent, ...formFields } = updateData;
        const finalUpdateData = {
            ...formFields,
            ...(formFields.lineReminder && { lineReminder: normalizeReminder(formFields.lineReminder) }),
            updatedAt: serverTimestamp()
        };

        await updateDoc(docRef, finalUpdateData);

        const index = this.reservations.findIndex(r => r.id === id);
        if (index !== -1) {
            this.reservations[index] = { ...this.reservations[index], ...finalUpdateData };
        }

        // ✅ 同步到聯絡名單：以更新後的完整文件為準，寫入「預約異動」日誌
        // 改建案：原建案名單補「預約取消」，新建案比照新增預約（必要時自動建名單＋「已約賞屋」）
        let autoAssignedLead = null;
        const updatedSnap = await getDoc(docRef);
        if (updatedSnap.exists()) {
            const updated = updatedSnap.data();
            if (projectChanged) {
                await this.syncReservationToLeads('cancel', { ...before, cancelReason: '預約改到其他建案' }, updated.operatorName);
                autoAssignedLead = await this.autoCreateLeadIfNew(updated);
                await this.syncReservationToLeads('add', updated);
            } else {
                await this.syncReservationToLeads('update', updated);
            }
        }

        return { success: true, autoAssignedLead };
      } catch (err) {
        console.error("updateReservation Error:", err);
        return { success: false, error: err.message };
      } finally {
        this.loading = false;
      }
    },

    /**
     * 讀取單筆預約（LINE 訊息「查看／取消預約」開啟用）
     */
    async fetchReservationById(id) {
      try {
        const snap = await getDoc(doc(db, "viewing_reservations", id));
        return snap.exists() ? { id: snap.id, ...snap.data() } : null;
      } catch (err) {
        console.error("fetchReservationById Error:", err);
        return null;
      }
    },

    /**
     * 更新 LINE 預約前提醒（完成畫面就地調整，不寫預約異動日誌）
     */
    async updateReservationReminder(id, lineReminder) {
      try {
        const data = { lineReminder: normalizeReminder(lineReminder), updatedAt: serverTimestamp() };
        await updateDoc(doc(db, "viewing_reservations", id), data);
        const index = this.reservations.findIndex(r => r.id === id);
        if (index !== -1) this.reservations[index] = { ...this.reservations[index], ...data };
        return { success: true };
      } catch (err) {
        console.error("updateReservationReminder Error:", err);
        return { success: false, error: err.message };
      }
    },

    /**
     * 使用者是否綁定 LINE：先查本案銷售名單，不在名單內才讀使用者資料
     */
    async getUserLineStatus(userKey) {
      if (!userKey) return null;
      const sales = this.salesList.find(s => s.id === userKey);
      if (sales) return sales.hasLine;
      if (!lineStatusCache.has(userKey)) {
        try {
          const snap = await getDoc(doc(db, "users", userKey));
          lineStatusCache.set(userKey, hasLineId(snap.data()));
        } catch (err) {
          console.warn("getUserLineStatus Error:", err);
          return null;
        }
      }
      return lineStatusCache.get(userKey);
    },

    /**
     * 取消預約 (冷刪除)
     */
    async cancelReservation(id, cancelReason = '', operatorName = '') {
      this.loading = true;
      try {
        const docRef = doc(db, "viewing_reservations", id);

        await updateDoc(docRef, {
            status: 'deleted',
            cancelReason: cancelReason,
            updatedAt: serverTimestamp()
        });

        const index = this.reservations.findIndex(r => r.id === id);
        if (index !== -1) {
            this.reservations[index].status = 'deleted';
        }

        // ✅ 同步到聯絡名單：僅寫入「預約取消」日誌，不改動名單狀態
        const cancelledSnap = await getDoc(docRef);
        if (cancelledSnap.exists()) {
            await this.syncReservationToLeads('cancel', cancelledSnap.data(), operatorName);
        }

        return { success: true };
      } catch (err) {
        console.error("cancelReservation Error:", err);
        return { success: false, error: err.message };
      } finally {
        this.loading = false;
      }
    },

 /**
     * 檢查電話衝突
     * ✅ [修改] 移除時間檢查，只要是 status === 'active' 都視為衝突
     * 這樣可以捕捉到「剛過時間但尚未結案」或「所有有效」的預約
     */
    async checkPhoneConflict(projectId, phone) {
      if (!phone || !projectId) return null;
      
      try {
        // const now = Timestamp.now(); // ❌ 移除這行
        const q = query(
            collection(db, "viewing_reservations"),
            where("projectId", "==", projectId),
            where("customerPhone", "==", phone),
            where("status", "==", "active") // ✅ 只檢查狀態是否為 active
            // where("reservationTime", ">", now) // ❌ 移除此行
        );

        const snapshot = await getDocs(q);
        
        if (!snapshot.empty) {
            // 回傳第一筆衝突的資料
            const doc = snapshot.docs[0];
            return { id: doc.id, ...doc.data() };
        }
        return null;

      } catch (err) {
        console.error("checkPhoneConflict Error:", err);
        return null; 
      }
    },

    /**
 * 檢查客資資料庫 (vipGuests) 是否已存在此電話
 */
async checkVipGuestPhone(projectId, phone) {
  if (!phone || !projectId) return null;

  try {
    const q = query(
      collection(db, "vipGuests"),
      where("projectId", "==", projectId),
      where("searchablePhones", "array-contains", phone)
    );

    const snapshot = await getDocs(q);

    if (!snapshot.empty) {
      // 取得第一筆匹配的客資資料
      const docSnap = snapshot.docs[0];
      const data = docSnap.data();

      // ✅ 完整銷售人員名單（「自己的客戶」判斷用）：
      // 來源 = profile.銷售人員(+電話) ＋ submissions 歷次提交的銷售 ＋ 主歸屬，
      // 排除已被歸屬裁決冷刪除的銷售 (deletedSales)
      const deleted = new Set(Array.isArray(data.deletedSales) ? data.deletedSales : []);
      const namesSet = new Set();
      const phonesSet = new Set();
      const addName = (n) => { if (n && !deleted.has(n)) namesSet.add(String(n)); };

      const rawNames = data.profile?.['銷售人員'];
      if (Array.isArray(rawNames)) {
        rawNames.forEach(addName);
      } else if (typeof rawNames === 'string') {
        rawNames.split(/[、,/;；]/).map(s => s.trim()).forEach(addName);
      }
      const namesArr = Array.isArray(rawNames) ? rawNames : [];
      const rawPhones = data.profile?.['銷售人員電話'];
      if (Array.isArray(rawPhones)) {
        rawPhones.forEach((p, i) => {
          if (!p) return;
          const pairedName = namesArr[i];
          if (pairedName && deleted.has(pairedName)) return; // 對應銷售已冷刪除
          phonesSet.add(String(p));
        });
      }
      (data.submissions || []).forEach(sub => {
        const n = sub['銷售人員'];
        if (!n || deleted.has(n)) return;
        namesSet.add(String(n));
        if (sub['銷售人員電話']) phonesSet.add(String(sub['銷售人員電話']));
      });
      addName(data.latestSalesName);
      if (data.latestSalesPhone && !(data.latestSalesName && deleted.has(data.latestSalesName))) {
        phonesSet.add(String(data.latestSalesPhone));
      }

      return {
        id: docSnap.id,
        latestSalesName: data.latestSalesName || '未知銷售',
        latestSalesPhone: data.latestSalesPhone || '',
        allSalesNames: [...namesSet],
        allSalesPhones: [...phonesSet]
      };
    }
    return null;
  } catch (err) {
    console.error("checkVipGuestPhone Error:", err);
    return null;
  }
},

    /**
 * ✅ 檢查聯絡名單 (leads) 是否已有此電話，並回傳目前歸屬銷售
 * 回傳：null = 名單中無此電話；
 *      { assigned: true, phone, name } = 已指派（取最近一次指派）；
 *      { assigned: false, phone: '', name: '' } = 名單有此電話但尚未指派
 */
async checkLeadAssignee(projectId, phone) {
  if (!phone || !projectId) return null;

  try {
    const leadSnap = await getDocs(query(
      collection(db, 'leads'),
      where('projectId', '==', projectId),
      where('phone', '==', phone),
      where('isDeleted', '==', false)
    ));
    if (leadSnap.empty) return null;

    const assignedLeads = leadSnap.docs
      .map(d => d.data())
      .filter(l => l.assignedTo);

    if (assignedLeads.length > 0) {
      // 排序在前端處理（避免 where+orderBy 需複合索引）
      assignedLeads.sort((a, b) => (b.assignedAt?.toMillis?.() || 0) - (a.assignedAt?.toMillis?.() || 0));
      return {
        assigned: true,
        phone: assignedLeads[0].assignedTo,
        name: assignedLeads[0].assignedName || ''
      };
    }
    return { assigned: false, phone: '', name: '' };
  } catch (err) {
    console.warn('checkLeadAssignee Error:', err);
    return null;
  }
},


  }
});

