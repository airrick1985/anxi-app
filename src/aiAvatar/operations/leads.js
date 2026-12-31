// AI 助理：客資與賞屋的預覽與儲存（格式見 ../registry.js）
import * as lead from './leads/lead.js';
import * as customer from './leads/customer.js';
import * as viewing from './leads/viewing.js';
import * as admin from './leads/admin.js';

export default {
  'leads.add_leads': lead.addLeads,
  'leads.reassign': lead.reassign,
  'leads.report': lead.report,
  'leads.rename_lead': lead.rename,
  'leads.trash_lead': lead.trash,
  'leads.restore_lead': lead.restore,
  'leads.update_lead_settings': lead.settings,
  'leads.add_customer': customer.addCustomer,
  'leads.update_customer': customer.updateCustomer,
  'leads.add_log': customer.addLog,
  'leads.update_log': customer.updateLog,
  'leads.delete_log': customer.deleteLog,
  'leads.hide_customer': customer.hideCustomer,
  'leads.restore_customer': customer.showCustomer,
  'leads.arbitrate_customer': customer.arbitrateCustomer,
  'leads.add_reservation': viewing.addReservation,
  'leads.update_reservation': viewing.updateReservation,
  'leads.cancel_reservation': viewing.cancelReservation,
  'leads.delete_form_response': viewing.deleteResponse,
  'leads.restore_form_response': viewing.restoreResponse,
  'leads.create_form_link': viewing.createFormLink,
  'leads.purge_lead': admin.purgeLeadOp,
  'leads.purge_customer': admin.purgeCustomer,
  'leads.purge_form_response': admin.purgeResponse,
  'leads.import_customers': admin.importCustomers,
  'leads.update_projects': admin.updateProjects,
  'leads.viewing_hidden_sales': admin.viewingHiddenSales,
  'leads.set_reminder': viewing.setReminder,
  'leads.update_form': admin.updateForm,
  'leads.update_form_response': admin.updateResponse,
  'leads.update_crm_settings': admin.crmSettings,
  'leads.sheet_sync': admin.sheetSync,
};
