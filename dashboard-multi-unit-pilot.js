import { createOwnerUnitAdapter, loadMultiUnitOwnerData } from './dashboard-multi-unit-data.js';
import {
  mountUnitEditor, unitAction, unitBaseDisplayPrice, unitEditorAllowed, unitEditorShell, unitStockLabel,
} from './dashboard-multi-unit-editor.js';

const stylesheet = '/dashboard-multi-unit.css?v=20261204.pr1';

export { canConfigureProductUnits, productUnitsSection, mountProductUnits } from './dashboard-product-units.js';

export { loadMultiUnitOwnerData, unitAction, unitBaseDisplayPrice, unitStockLabel };

export function enableUnitStyles() {
  if (document.querySelector('link[data-multi-unit-style]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = stylesheet;
  link.dataset.multiUnitStyle = '';
  document.head.append(link);
}

export function openUnitProductEditor(api, product, { modal, signal, current, onClose, initialRows }) {
  if (!product || !unitEditorAllowed(api.data, api.outlet.id, product.id)) return;
  const panel = modal({
    title: 'Satuan & harga produk',
    description: 'Atur konversi dan harga tiap satuan dari satu saldo stok.',
    content: unitEditorShell(),
  });
  const adapter = createOwnerUnitAdapter({
    client: api.client, user: api.user, outlet: api.outlet, data: api.data, signal: signal(),
  });
  if (!adapter) { onClose(); return; }
  return mountUnitEditor(panel.querySelector('[data-unit-editor]'), {
    data: api.data,
    product,
    adapter,
    initialRows,
    isCurrent: () => current() && panel.isConnected,
    onCancel: onClose,
    onSaved: async () => {
      onClose();
      api.toast('Satuan dan harga tersimpan. Sinkronkan kasir untuk memuat konversi terbaru.');
      await api.refresh();
    },
  });
}
