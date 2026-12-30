import { loadReport, validateRange } from '/dashboard-data.js';
import { validateSalesRange } from '/dashboard-date-range.js?v=reportwindow1';
import { loadStaffPerformance } from '/dashboard-staff-performance-data.js?v=reportwindow1';
import { loadCommissionReport } from '/dashboard-commissions-data.js?v=reportwindow1';
import { loadSalesAnalysis } from '/dashboard-sales-analysis.js';
import { loadAttendanceReport } from '/dashboard-attendance-data.js';
import { loadUnpaidOrders } from '/dashboard-unpaid-orders-data.js';
import { loadShiftReportSnapshot } from '/dashboard-shift-report-data.js';
import { loadRefundRegister } from '/dashboard-refund-register.js';

export const peopleViews=['commission-report','staff-performance','attendance-report','tax-report'];
export const orderViews=['saved-orders','shift-report'];
export const reportViews=new Set([...peopleViews,...orderViews,'overview','reports','profit','product-report','sales',
  'payments','staff-report','expenses','refunds','sales-analysis']);

export function checkPeriod(view,range) {
  if(!reportViews.has(view)) throw new TypeError('Jenis laporan tidak sesuai.');
  return ['sales','overview','reports'].includes(view)?validateSalesRange(range):validateRange(range);
}

export async function readSnapshot({client,user,outlet,outlets,features,signal,view,range,all,eventRegister,readers={}}) {
  checkPeriod(view,range);
  if(!user?.id||outlet?.merchant_id!==user.id||outlet.is_deleted!==false) throw new Error('Outlet tidak tersedia.');
  switch(view){
    case 'commission-report':
      if(!features?.pilot_enabled)throw new Error('Laporan komisi tidak tersedia.');
      return loadCommissionReport(client,user,outlet,range,signal,{features,...readers});
    case 'staff-performance': return loadStaffPerformance(client,user,outlet,range,features,signal,undefined,readers);
    case 'saved-orders': return loadUnpaidOrders(client,user,outlet,signal);
    case 'shift-report': return loadShiftReportSnapshot(client,user,outlet,range,signal);
    case 'sales-analysis': return loadSalesAnalysis(client,user.id,outlet,outlets,range,signal,all===true);
    case 'attendance-report': return loadAttendanceReport(client,user,outlet,range,signal);
    case 'refunds': if(eventRegister)return loadRefundRegister(client,user.id,outlet,range,signal);
  }
  return loadReport(client,user.id,outlet,range,signal,{inventoryFinance:['overview','reports','profit'].includes(view),...readers});
}
