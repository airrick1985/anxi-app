<template>
  <!-- 專案服務（不需訂閱的客製服務）：新增／編輯案件資料 -->
  <v-dialog :model-value="modelValue" persistent max-width="760px" scrollable>
    <v-card v-if="form">
      <v-card-title class="bg-blue-darken-4 text-white d-flex align-center">
        <span class="text-h6">{{ isEditing ? '案件資料' : '新增專案服務' }}</span>
        <v-spacer></v-spacer>
        <v-btn icon="mdi-close" variant="text" :disabled="saving" @click="close"></v-btn>
      </v-card-title>
      <v-card-text>
        <v-row dense class="pt-2">
          <v-col v-if="!isEditing && copySources.length" cols="12">
            <v-autocomplete
              v-model="copyIndex"
              :items="copyItems"
              label="從舊案複製"
              variant="outlined"
              density="compact"
              hide-details
              clearable
              @update:model-value="applyCopy"
            ></v-autocomplete>
          </v-col>
          <v-col cols="12" sm="6">
            <v-text-field v-model="form.serviceName" label="服務名稱*" variant="outlined" density="compact" hide-details="auto" :error-messages="nameError"></v-text-field>
          </v-col>
          <v-col cols="12" sm="6">
            <v-combobox
              v-model="form.projectName"
              :items="projectNames"
              label="建案"
              variant="outlined"
              density="compact"
              hide-details
              clearable
            ></v-combobox>
          </v-col>

          <v-col cols="12"><div class="form-section">買受人</div></v-col>
          <v-col cols="12" sm="8">
            <v-text-field v-model="form.billTo.name" label="公司名稱" variant="outlined" density="compact" hide-details autocomplete="off"></v-text-field>
            <BillToSuggest :query="form.billTo.name" :history="billToHistory" @select="applyBillTo" />
          </v-col>
          <v-col cols="12" sm="4"><v-text-field v-model="form.billTo.taxId" label="統編" variant="outlined" density="compact" hide-details></v-text-field></v-col>
          <v-col cols="12" sm="4"><v-text-field v-model="form.contactName" label="聯絡人" variant="outlined" density="compact" hide-details></v-text-field></v-col>
          <v-col cols="12" sm="4"><v-text-field v-model="form.contactPhone" label="聯絡人手機" variant="outlined" density="compact" hide-details></v-text-field></v-col>
          <v-col cols="12" sm="4"><v-text-field v-model="form.contactEmail" label="聯絡人Email" variant="outlined" density="compact" hide-details="auto" :error-messages="emailError"></v-text-field></v-col>

          <v-col cols="12">
            <div class="form-section">附件</div>
            <AttachmentField v-model="form.attachments" :path-prefix="`subscriptions/misc/${form.id}/attachments`" />
          </v-col>
          <v-col cols="12" class="mt-2">
            <v-textarea v-model="form.remarks" label="備註" rows="2" auto-grow variant="outlined" density="compact" hide-details></v-textarea>
          </v-col>
        </v-row>
      </v-card-text>
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn color="blue-darken-1" variant="text" :disabled="saving" @click="close">取消</v-btn>
        <v-btn color="blue-darken-1" variant="flat" :loading="saving" @click="save">{{ isEditing ? '儲存' : '建立並開始報價' }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import AttachmentField from './AttachmentField.vue';
import BillToSuggest from './BillToSuggest.vue';
import { saveServiceProject } from '@/api.js';
import { createCycle } from '@/utils/subscriptionPipeline';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  item: { type: Object, default: null },            // 編輯的案件；null＝新增
  projectNames: { type: Array, default: () => [] },
  resolveProjectId: { type: Function, default: () => '' }, // (建案名稱) => 建案 ID
  copySources: { type: Array, default: () => [] },  // [{ title, quote, sub }]
  billToHistory: { type: Array, default: () => [] },
  user: { type: Object, default: () => ({}) },
  adminKey: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'saved']);

const form = ref(null);
const saving = ref(false);
const submitted = ref(false);
const copyIndex = ref(null);
const quoteSeed = ref(null);
const isEditing = computed(() => !!props.item);
const copyItems = computed(() => props.copySources.map((s, i) => ({ title: s.title, value: i })));
const nameError = computed(() => (submitted.value && !form.value.serviceName.trim() ? '請填寫服務名稱' : ''));
const emailError = computed(() => {
  const email = (form.value.contactEmail || '').trim();
  return email && !/.+@.+\..+/.test(email) ? 'E-mail 格式不正確' : '';
});

const clone = (v) => JSON.parse(JSON.stringify(v));

watch(() => props.modelValue, (open) => {
  if (!open) return;
  const item = props.item || {};
  submitted.value = false;
  copyIndex.value = null;
  quoteSeed.value = null;
  form.value = {
    id: item.id || `SVC-${Date.now()}`,
    serviceName: item.serviceName || '',
    projectName: item.projectName || '',
    billTo: { name: '', taxId: '', ...(item.billTo || {}) },
    contactName: item.contactName || '',
    contactPhone: item.contactPhone || '',
    contactEmail: item.contactEmail || '',
    remarks: item.remarks || '',
    attachments: (item.attachments || []).map(a => ({ ...a })),
  };
}, { immediate: true });

function applyBillTo(b) {
  form.value.billTo = { ...form.value.billTo, name: b.name, taxId: b.taxId };
  form.value.contactName = b.contactName;
  form.value.contactPhone = b.phone;
}

// 帶入舊案的買受人、聯絡人與報價內容（品項、備註、付款條件）
function applyCopy(index) {
  const src = props.copySources[index];
  if (!src) {
    quoteSeed.value = null;
    return;
  }
  const { sub, quote } = src;
  const billTo = quote.billTo || sub.billTo || {};
  form.value.billTo = { ...form.value.billTo, name: billTo.name || '', taxId: billTo.taxId || '' };
  form.value.contactName = sub.contactName || billTo.contactName || '';
  form.value.contactPhone = sub.contactPhone || billTo.phone || '';
  form.value.contactEmail = sub.contactEmail || '';
  if (!form.value.serviceName && sub.kind === 'service') form.value.serviceName = sub.serviceName || '';
  if (!form.value.projectName) form.value.projectName = sub.projectName || '';
  quoteSeed.value = clone({
    title: quote.title || '',
    items: quote.items || [],
    discountedTotal: quote.discountedTotal || 0,
    notes: quote.notes || '',
    plan: quote.plan || [],
    images: quote.images || [],
  });
}

async function save() {
  submitted.value = true;
  if (nameError.value || emailError.value) return;
  saving.value = true;
  try {
    const f = form.value;
    const projectName = (typeof f.projectName === 'string' ? f.projectName : '').trim();
    const data = {
      kind: 'service',
      serviceName: f.serviceName.trim(),
      projectName,
      projectId: projectName ? props.resolveProjectId(projectName) || '' : '',
      billTo: { name: (f.billTo.name || '').trim(), taxId: (f.billTo.taxId || '').trim() },
      contactName: f.contactName.trim(),
      contactPhone: f.contactPhone.trim(),
      contactEmail: f.contactEmail.trim(),
      remarks: f.remarks,
      attachments: f.attachments,
    };
    if (!isEditing.value) {
      Object.assign(data, {
        cycles: [createCycle(1, 'service')],
        quoteSeed: quoteSeed.value,
        createdAt: new Date().toISOString(),
        createdBy: props.user.key || '',
        createdByName: props.user.name || '',
      });
    }
    await saveServiceProject(f.id, data, props.adminKey);
    emit('saved', { id: f.id, isNew: !isEditing.value });
    emit('update:modelValue', false);
  } catch (e) {
    console.error('儲存專案服務失敗:', e);
    alert('儲存失敗: ' + e.message);
  } finally {
    saving.value = false;
  }
}

function close() {
  emit('update:modelValue', false);
}
</script>

<style scoped>
.form-section {
  font-size: 13px;
  font-weight: 700;
  color: #004383;
  margin-top: 8px;
}
</style>
