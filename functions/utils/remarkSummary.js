// 備註留言摘要（index.js 與 AI 分身共用）：與前端 src/utils/remarkNotes.js 對應

/** 各種來源（admin/client Timestamp、callable 序列化物件、字串）轉毫秒，失敗回 0 */
function remarkNoteTimeMs(v) {
  if (!v) return 0;
  try {
    if (typeof v.toDate === 'function') return v.toDate().getTime();
    if (typeof v.seconds === 'number') return v.seconds * 1000;
    if (typeof v._seconds === 'number') return v._seconds * 1000;
    const d = new Date(v);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  } catch (e) { return 0; }
}

/** 向下相容回填字串（remarks）：置頂優先、新到舊，格式與前端 buildRemarksSummary 一致 */
function buildRemarksSummaryFromNotes(notes) {
  const list = (Array.isArray(notes) ? notes : []).filter(n => n && typeof n.content === 'string');
  const sorted = [...list].sort((a, b) => {
    if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
    return remarkNoteTimeMs(b.createdAt) - remarkNoteTimeMs(a.createdAt);
  });
  const CATEGORY_LABELS = { general: '一般', customer: '客況', reminder: '提醒', finance: '財務', contract: '合約' };
  return sorted.map(n => {
    const ms = remarkNoteTimeMs(n.createdAt);
    const dateStr = ms
      ? new Date(ms).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit' })
      : '';
    let name = n.authorName || '';
    if (n.type === 'legacy') name = '舊備註';
    else if (n.type === 'system') name = n.authorName ? `系統·${n.authorName}` : '系統';
    const catLabel = (n.type === 'user' && n.category && n.category !== 'general')
      ? (CATEGORY_LABELS[n.category] || '') : '';
    const head = [dateStr, name, catLabel].filter(Boolean).join(' ');
    const pin = n.pinned ? '📌' : '';
    return head ? `${pin}[${head}] ${n.content}` : `${pin}${n.content}`;
  }).join('\n');
}

module.exports = { remarkNoteTimeMs, buildRemarksSummaryFromNotes };
