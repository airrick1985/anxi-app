// 客資系統設定預設值（CustomerManagement 與 AI 分身共用）
export const DEFAULT_SETTINGS = {
  fields: {
    gender: {
      label: "性別", order: 1, isRequired: true, allowCustom: false, selectionMode: 'single',
      options: ["男", "女"]
    },
    age: {
      label: "年齡", order: 2, isRequired: false, allowCustom: false, selectionMode: 'single',
      options: ["30以下", "31~35", "36~40", "41~45", "46~50", "51~55", "56~60", "60以上"]
    },
    visitors: {
      label: "來人(位)", order: 3, isRequired: false, allowCustom: true, selectionMode: 'single',
      options: ["1", "2", "3", "4位以上"]
    },
    interactionType: {
      label: "互動方式", order: 4, isRequired: true, allowCustom: true, selectionMode: 'single',
      options: ["現場介紹", "客戶來電", "電話", "LINE", "簡訊","已購回訪"]
    },
    mediaSource: {
      label: "來客媒體", order: 5, isRequired: false, allowCustom: true, selectionMode: 'single',
      options: ["接待中心", "定點", "介紹", "網路", "NP", "海報", "老客戶", "MG", "RD", "SP"]
    },
    region: {
      label: "來客區域", order: 6, isRequired: false, allowCustom: true, selectionMode: 'single',
      options: ["新竹市", "竹北", "竹東", "湖口", "新豐", "二重埔", "寶山", "芎林", "竹縣以北", "竹縣以南"]
    },
    occupation: {
      label: "職業", order: 7, isRequired: false, allowCustom: true, selectionMode: 'single',
      options: ["公務人員", "台元科技", "竹科園區", "園區外圍", "自營商", "工業區", "醫院相關", "上班族", "投資客", "家管"]
    },
  
    noPurchaseReason: {
      label: "未買原因", order: 9, isRequired: false, allowCustom: true, selectionMode: 'multiple', 
      options: ["已下訂", "還要討論比較", "預算不符", "格局不符", "座向不符", "單價不認同", "坪數太大", "坪數太小", "喜歡的戶型樓層沒了", "需要雙車位", "沒有高樓層可選", "沒有低樓層可選", "生活機能不理想", "要問神明或老師", "家人反對", "環境不喜歡"]
    },
    keyTags: {
      label: "重點標籤", order: 10, isRequired: false, allowCustom: true, selectionMode: 'multiple', 
      options: ["在意學區", "關心貸款成數", "首購", "換屋", "需雙車位", "需B1車位", "高樓層偏好", "低樓層偏好", "邊間", "衛浴開窗", "前後陽台", "採光通風", "需家人同意", "需風水老師", "急需入住", "長期置產"]
    },
    rating: {
      label: "等級研判", order: 11, isRequired: true, allowCustom: false, selectionMode: 'single',
      options: ["A意願高", "B有機會", "C需考慮", "D無希望"]
    },
    taskType: {
      label: "任務類型", order: 12, isRequired: true, allowCustom: true, selectionMode: 'single',
      options: ["電話回訪", "LINE回訪", "簡訊回訪", "寄送DM", "寄送格局圖", "提供報價單", "邀約來訪", "安排二次帶看", "提醒下訂", "提醒簽約", "追蹤貸款進度", "客變洽談", "通知驗屋", "生日祝福", "節慶問候"]
    },
    taskStatus: {
      label: "任務狀態", order: 13, isRequired: true, allowCustom: false, selectionMode: 'single',
      options: ["待處理", "已完成", "已逾期"]
    }
  },
  vipFormFields: {
    motivation: {
      label: "購屋動機", order: 1, isRequired: true, allowCustom: false, selectionMode: 'multiple', 
      options: ["自住", "投資", "贈與置產", "幫親友看房"]
    },
    roomType: {
      label: "房型需求", order: 2, isRequired: true, allowCustom: false, selectionMode: 'multiple', 
      options: ["1房", "2房", "3房", "4房", "4房以上", "店面"]
    },
    size: {
      label: "坪數需求", order: 3, isRequired: false, allowCustom: false, selectionMode: 'multiple', 
      options: ["20坪以下", "21~30坪", "31~40坪", "41~50坪", "51~60坪", "61~70坪", "71~80坪", "81~90坪", "90~100坪", "100坪以上"]
    },
    budget: {
      label: "購屋預算", order: 4, isRequired: false, allowCustom: false, selectionMode: 'single',
      options: ["3000萬以下", "3001~3500萬", "3501~4000萬", "4000萬以上"]
    },
    source: {
      label: "從何得知本建案", order: 5, isRequired: true, allowCustom: true, selectionMode: 'multiple', 
      options: ["591網站", "樂居網站", "facebook", "Instagram", "廣告看板", "親友介紹", "基地附近", "富宇已購客戶", "路過接待中心"]
    }
  },
  vipFormConfig: {
    coverImage: {
      show: true,
      url: null,
      storagePath: null
    },
    projectWebsiteUrl: null
  },
  reminderSettings: { 
    counterDuplicate: {
      lineNotify: false,
      emailNotify: false
    },
    salesDuplicate: {
      lineNotify: false,
      emailNotify: false
    }
  },
  anxiSystemConfig: { 
    lineCrmChannelAccessTokenSecretName: ''
  }
};
