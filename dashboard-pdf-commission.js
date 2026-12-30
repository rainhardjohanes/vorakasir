// Use the same validated, filtered ledger as the workbook. A shared service
// can credit several staff, so neither their units nor their bases are additive.
const number = new Intl.NumberFormat('id-ID', {maximumFractionDigits: 20});
const money = n => n == null ? '—' : 'Rp ' + number.format(n);
const dates = new Intl.DateTimeFormat('id-ID', {timeZone:'UTC',day:'numeric',month:'short',year:'numeric'});
const nameOf = row => String(row.staff_name || '').trim() || 'Tanpa nama';
const keyOf = row => nameOf(row).normalize('NFC').toLocaleLowerCase('id-ID');
const rateOf = row => row.commission_value == null ? '—' :
  row.commission_kind === 'percent' ? number.format(row.commission_value) + '%' :
  row.commission_kind === 'fixed' ? money(row.commission_value) : '—';

export function commissionLayout(m) {
  const historical = m.hasHistorical;
  const totals = m.totals;
  const metrics = [
    ['Karyawan', number.format(m.summary.length)],
    [historical ? 'Komisi termasuk arsip' : 'Komisi lunas', money(totals.earned)],
    [historical ? 'Koreksi refund VORA' : 'Pengurang refund', money(totals.reversed)],
    [m.totalLabel, money(totals.net)]
  ];
  const names = new Map(), byStaff = new Map();
  for (const row of m.summary) {
    names.set(keyOf(row), (names.get(keyOf(row)) || 0) + 1);
    byStaff.set(row.staff_id, []);
  }
  const label = row => names.get(keyOf(row)) === 1 ? nameOf(row) : nameOf(row) + ' · ' + row.staff_id;
  const heads = ['Karyawan', 'Struk komisi transaksi', 'Unit produk', historical ? 'Komisi tercatat' : 'Komisi lunas',
    ...(historical ? ['Termasuk arsip'] : []), historical ? 'Refund VORA' : 'Pengurang refund',
    historical ? 'Setelah koreksi' : 'Komisi bersih'];
  const summary = m.summary.map(row => [label(row), row.transaction_count ?? '—', row.product_quantity ?? '—',
    row.earned, ...(historical ? [row.source] : []), row.reversed, row.net]);
  if (summary.length) summary.push([m.totalLabel,'','',totals.earned,...(historical ? [totals.source] : []),totals.reversed,totals.net]);
  const sections = [{
    name:'Ringkasan per karyawan', headers: heads, rows:summary, totals:summary.length ? [summary.length-1] : [],
    widths:[2.15,.78,.85,1.15,...(historical?[1.1]:[]),1.12,1.18],
    moneyColumns:heads.map((_,i)=>i>=3), right:heads.slice(1).map((_,i)=>i+1)
  }];

  // Retain different snapshots of the same group. Flexible rates can also
  // differ inside one version, so the lookup includes the actual terms.
  const rules = new Map(), ruleRows = [], references = new Map();
  for (const row of m.items) {
    byStaff.get(row.staff_id).push(row);
    if (row.source_archive) continue;
    const discount = ({before:'Sebelum diskon',after:'Setelah diskon'})[row.discount_basis] || '—';
    const sharing = ({split:'Dibagi rata',full:'Penuh per staf'})[row.multi_staff_mode] || '—';
    if (!(row.rule_name || row.rule_id || row.rule_version != null || row.commission_value != null || row.discount_basis || row.multi_staff_mode)) continue;
    const terms = [row.rule_name || '—',row.rule_version ?? '—',row.scope==='transaction'?'Transaksi':'Produk',
      rateOf(row),discount,sharing];
    const key = JSON.stringify([row.rule_id, ...terms]);
    if (!rules.has(key)) {
      const code = 'K' + (rules.size + 1);
      rules.set(key, code);
      ruleRows.push([code, ...terms]);
    }
    references.set(row.id, rules.get(key));
  }
  if (ruleRows.length) sections.push({
    name:'Aturan komisi saat transaksi', headers:['Kode','Grup','Versi','Cakupan','Tarif','Dasar hitung','Pembagian'],
    rows:ruleRows, widths:[.52,2,.5,.92,.95,1.24,1.2], right:[2,4], moneyColumns:Array(7).fill(false)
  });
  const hasRefund = m.items.some(row=>row.event_type==='refund');
  const notes = [
    historical
      ? 'Transaksi menghitung checkout unik berkomisi transaksi di VORA. Unit produk mencakup VORA dan arsip Majoo per penerima.'
      : 'Transaksi menghitung checkout unik berkomisi transaksi. Unit produk dihitung per penerima komisi produk sebelum refund.',
    'Layanan bersama dapat muncul pada beberapa karyawan. Komisi produk tetap tercatat meskipun komisi transaksi tidak digunakan.',
    ...m.warnings, 'Laporan ini tidak membuktikan pembayaran gaji.'
  ];
  if (hasRefund) notes.push('Koreksi refund mengurangi komisi. Kolom Unit pada baris refund menunjukkan jumlah yang dikembalikan jika diketahui.');
  const clock = new Intl.DateTimeFormat('en-GB',{timeZone:m.timeZone,day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  for (const person of m.summary) {
    const rows = [], details = [];
    for (const row of byStaff.get(person.staff_id)) {
      const credit = row.event_type==='earned', transaction = row.scope==='transaction';
      const qty = credit ? row.product_quantity : row.refund_quantity;
      const item = transaction ? 'Komisi transaksi' : row.product_name || 'Produk tanpa nama';
      const day = /^\d{4}-\d{2}-\d{2}$/.test(row.sale_date||'') && Number.isFinite(Date.parse(row.sale_date)) ?
        dates.format(new Date(row.sale_date)) : row.sale_date || '—';
      const code = references.get(row.id);
      const rate = rateOf(row);
      rows.push([day, row.source_invoice_id || row.sale_id || row.checkout_id || '—',
        row.source_archive?'Arsip Majoo':credit?'Lunas':'Refund', item, qty ?? '—',
        code ? code + (rate==='—'?'':' · '+rate) : '—', row.basis ?? '—', row.amount]);
      const extra = [];
      if (!credit) {
        if (row.refund_id) extra.push('Refund '+row.refund_id);
        if (row.created_at && Number.isFinite(Date.parse(row.created_at))) extra.push('Dicatat '+clock.format(new Date(row.created_at)));
        if (row.quantity_source==='payment_ratio') extra.push('Koreksi proporsional');
      }
      if (row.product_name_source==='current_product') extra.push('Nama dari katalog saat ini');
      if (row.staff_name && nameOf(row)!==nameOf(person)) extra.push('Nama saat transaksi '+nameOf(row));
      details.push(extra.join('  ·  '));
    }
    if (!rows.length) continue;
    sections.push({
      name: label(person)+'   /   '+number.format(rows.length)+' catatan   /   '+money(person.net),
      headers:['Tanggal struk','No. struk','Catatan','Produk / layanan','Unit','Aturan · tarif','Dasar','Komisi'],
      rows, details, widths:[68,128,69,185,43,108,89,89],
      right:[4,6,7], moneyColumns:[false,false,false,false,false,false,true,true]
    });
  }
  return {metrics,sections,notes,landscape:true};
}
