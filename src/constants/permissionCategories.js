// 人員管理的權限分類：依權限名稱含有的關鍵字歸類，由上往下比對，符合第一個就停
export const permissionCategories = [
  {
    id: 'sales',
    label: '銷售系統',
    icon: 'mdi-home-city',
    color: 'blue-darken-2',
    tone: '#0071e3',
    keywords: ['銷控', '報價', '銷售StandBy', '請佣']
  },
  {
    id: 'inspection',
    label: '驗屋系統',
    icon: 'mdi-clipboard-check',
    color: 'teal-darken-2',
    tone: '#0f8a7e',
    keywords: ['驗屋', '客變', '戶別資料總表', '交屋結算']
  },
  {
    id: 'signedCustomer', // 要排在「客資管理」前面：依關鍵字比對，「簽約客戶管理」也含有「客戶管理」
    label: '簽約客戶',
    icon: 'mdi-account-heart',
    color: 'green-darken-2',
    tone: '#248a3d',
    keywords: ['簽約客戶']
  },
  {
    id: 'customer',
    label: '客資管理',
    icon: 'mdi-account-group',
    color: 'purple-darken-2',
    tone: '#8a3ffc',
    keywords: ['客資系統', '貴賓', '客戶管理']
  },
  {
    id: 'message', // 要排在「後台管理」前面：「LINE AI 助理」也含有「AI 助理」
    label: '訊息通知',
    icon: 'mdi-email',
    color: 'amber-darken-4',
    tone: '#b86a00',
    keywords: ['訊息', '寄信', '收信', 'LINE AI']
  },
  {
    id: 'admin',
    label: '後台管理',
    icon: 'mdi-cog',
    color: 'blue-grey',
    tone: '#5b6472',
    keywords: ['人員', '訂閱', '資料庫', 'AI 助理']
  }
];

const OTHER = { id: 'other', label: '其他功能', icon: 'mdi-dots-horizontal', color: 'grey-darken-1', tone: '#6e6e73' };

/** 權限名稱依分類分組（空的分類不列）；firstId 的分類排最前面 */
export function groupPermissions(names, firstId = '') {
  const groups = [...permissionCategories, OTHER].map(category => ({ ...category, items: [] }));
  names.forEach((name) => {
    (groups.find(g => g.keywords?.some(k => name.includes(k))) || groups[groups.length - 1]).items.push(name);
  });
  return groups.filter(g => g.items.length).sort((x, y) => Number(y.id === firstId) - Number(x.id === firstId));
}
