const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
const extraId = entry => typeof entry === 'string' ? entry : entry?.id;
const rupiah = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });

function optionField(option = {}, index) {
  return `<div class="ops-extra-option" data-extra-option ${index == null ? '' : `data-original-index="${index}"`}>
    <label class="field ops-field"><span>Nama opsi</span><input class="input" data-extra-option-name maxlength="200" value="${escape(option.name)}" placeholder="Contoh: Susu oat"></label>
    <label class="field ops-field"><span>Tambahan (Rp)</span><input class="input" data-extra-option-price inputmode="numeric" value="${escape(option.price ?? 0)}"></label>
    <button class="btn btn-secondary" type="button" data-extra-action="remove-option">Hapus opsi</button>
  </div>`;
}

export function mountProductExtraEditor(host, { groups, assignments, saveGroup, nextId, onSaved, active, signal }) {
  const product = assignments !== undefined;
  const original = Array.isArray(assignments) ? assignments : [];
  const entries = new Map(groups.map(group => [group.id, group]));
  const originalById = new Map(original.map(entry => [extraId(entry), entry]));
  const chosen = new Map([...originalById].map(([id, entry]) => [id, {
    required: entry?.required === true, multiple: entry?.multiple === true,
  }]));
  const unavailable = original.map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => !entries.has(extraId(entry)));
  const keptUnavailable = new Set(unavailable.map(({ index }) => index));
  let editing = null;
  let saving = false;

  host.innerHTML = `<div class="ops-extra-toolbar">
    <p>${product ? 'Pilih grup yang tersedia di kasir untuk produk ini.' : 'Buat grup pilihan seperti topping, ukuran, atau jenis susu.'}</p>
    <button type="button" class="btn btn-secondary" data-extra-action="new">Tambah grup ekstra</button>
  </div><div data-extra-editor></div><div data-extra-list></div>`;
  const editor = host.querySelector('[data-extra-editor]');
  const list = host.querySelector('[data-extra-list]');
  function setGroupButtonsDisabled(disabled) {
    host.querySelectorAll('[data-extra-action="new"], [data-extra-action="edit"]').forEach(button => { button.disabled = disabled; });
  }
  function updateRemoveButtons() {
    const buttons = editor.querySelectorAll('[data-extra-action="remove-option"]');
    buttons.forEach(button => { button.disabled = buttons.length === 1; });
  }

  function renderList() {
    const groups = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, 'id'));
    const rows = groups.map(group => {
      const id = escape(group.id), name = escape(group.name), selection = chosen.get(group.id);
      const options = Array.isArray(group.options) ? group.options : [];
      const preview = options.slice(0, 3).map(option =>
        `${escape(option?.name)}${Number(option?.price) ? ` (+${escape(rupiah.format(Number(option.price)))})` : ''}`).join(' · ');
      return `<div class="ops-extra-group" data-extra-group="${id}">
        <div class="ops-extra-group-header">
          ${product ? `<label><input type="checkbox" data-extra-id="${id}" ${selection ? 'checked' : ''}>${name}</label>` : `<strong>${name}</strong>`}
          <button type="button" class="ops-text-button" data-extra-action="edit" data-group-id="${id}" aria-label="Edit grup ${name}">Edit grup</button>
        </div>
        <p class="ops-extra-preview">${preview || 'Belum ada opsi'}${options.length > 3 ? ` · +${options.length - 3} opsi` : ''}</p>
        ${product ? `<div class="ops-extra-rules">
          <label><input type="checkbox" data-extra-required="${id}" ${selection?.required ? 'checked' : ''} ${selection ? '' : 'disabled'}>Wajib dipilih</label>
          <label><input type="checkbox" data-extra-multiple="${id}" ${selection?.multiple ? 'checked' : ''} ${selection ? '' : 'disabled'}>Bisa pilih lebih dari satu</label>
        </div>` : ''}
      </div>`;
    });
    list.innerHTML = (rows.join('') || '<p class="ops-footnote">Belum ada grup ekstra di outlet ini.</p>') +
      unavailable.map(({ entry, index }) => `<div class="ops-extra-group"><label>
        <input type="checkbox" data-extra-unavailable="${index}" ${keptUnavailable.has(index) ? 'checked' : ''}>
        Pertahankan grup lama yang sudah tidak tersedia${extraId(entry) ? ` (${escape(extraId(entry))})` : ''}
      </label><p class="ops-extra-preview">Lepas grup lama ini jika ingin mengubah pilihan ekstra produk.</p></div>`).join('');
  }

  function openEditor(group) {
    editing = { group, id: group?.id || nextId() };
    setGroupButtonsDisabled(true);
    const options = Array.isArray(group?.options) && group.options.length ? group.options : [null];
    editor.innerHTML = `<section class="ops-extra-edit" role="group" aria-label="${group ? 'Edit grup ekstra' : 'Grup ekstra baru'}">
      <label class="field ops-field"><span>Nama grup</span><input class="input" data-extra-name maxlength="200" value="${escape(group?.name)}" placeholder="Contoh: Pilihan susu"></label>
      ${group ? '<p class="ops-footnote">Perubahan grup berlaku untuk semua produk yang memakainya setelah kasir sinkron.</p>' : ''}
      <div data-extra-options>${options.map((option, index) => optionField(option || {}, option ? index : null)).join('')}</div>
      <button type="button" class="btn btn-secondary" data-extra-action="add-option">Tambah opsi</button>
      <p class="ops-inline-error" role="alert" data-extra-error hidden></p>
      <div class="ops-extra-editor-actions">
        <button type="button" class="btn btn-secondary" data-extra-action="cancel">Batal edit grup</button>
        <button type="button" class="btn btn-primary" data-extra-action="save">Simpan grup ekstra</button>
      </div>
    </section>`;
    updateRemoveButtons();
    editor.querySelector('[data-extra-name]').focus();
  }

  function closeEditor() {
    editing = null;
    editor.replaceChildren();
    setGroupButtonsDisabled(false);
    host.querySelector('[data-extra-action="new"]').focus();
  }

  async function save() {
    if (!editing || saving || !active()) return;
    const { group, id } = editing;
    const options = [...editor.querySelectorAll('[data-extra-option]')].map(row => ({
      name: row.querySelector('[data-extra-option-name]').value,
      price: row.querySelector('[data-extra-option-price]').value,
      ...(row.dataset.originalIndex === undefined ? {} : { originalIndex: Number(row.dataset.originalIndex) }),
    }));
    const draft = { id, name: editor.querySelector('[data-extra-name]').value, options };
    const errorBox = editor.querySelector('[data-extra-error]');
    const controls = [...editor.querySelectorAll('input,button:not(:disabled)')];
    saving = true;
    errorBox.hidden = true;
    editor.setAttribute('aria-busy', 'true');
    controls.forEach(control => { control.disabled = true; });
    try {
      const saved = await saveGroup(draft, group);
      if (!active()) return;
      entries.set(saved.id, saved);
      if (product && !group) chosen.set(saved.id, { required: false, multiple: false });
      onSaved(saved);
      renderList();
      closeEditor();
    } catch (error) {
      if (!active() || error?.name === 'AbortError') return;
      errorBox.textContent = error?.message || 'Grup ekstra belum dapat disimpan. Coba lagi.';
      errorBox.hidden = false;
    } finally {
      saving = false;
      editor.removeAttribute('aria-busy');
      controls.forEach(control => { control.disabled = false; });
    }
  }

  host.addEventListener('change', event => {
    const el = event.target;
    if (el.matches('[data-extra-unavailable]')) {
      const index = Number(el.dataset.extraUnavailable);
      if (el.checked) keptUnavailable.add(index);
      else keptUnavailable.delete(index);
      return;
    }
    const row = el.closest('[data-extra-group]');
    if (!product || !row) return;
    const id = row.dataset.extraGroup;
    const assigned = row.querySelector('[data-extra-id]');
    const required = row.querySelector('[data-extra-required]');
    const multiple = row.querySelector('[data-extra-multiple]');
    required.disabled = multiple.disabled = !assigned.checked;
    if (assigned.checked) chosen.set(id, { required: required.checked, multiple: multiple.checked });
    else chosen.delete(id);
  }, { signal });
  host.addEventListener('click', event => {
    const button = event.target.closest('[data-extra-action]');
    if (!button || saving || !active()) return;
    const action = button.dataset.extraAction;
    if (action === 'new' && !editing) openEditor(null);
    if (action === 'edit' && !editing) openEditor(entries.get(button.dataset.groupId));
    if (action === 'cancel') closeEditor();
    if (action === 'save') void save();
    if (action === 'add-option') {
      editor.querySelector('[data-extra-options]').insertAdjacentHTML('beforeend', optionField());
      updateRemoveButtons();
      [...editor.querySelectorAll('[data-extra-option-name]')].at(-1).focus();
    }
    if (action === 'remove-option') {
      button.closest('[data-extra-option]').remove();
      updateRemoveButtons();
      editor.querySelector('[data-extra-action="add-option"]').focus();
    }
  }, { signal });
  host.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('[data-extra-editor] input')) {
      event.preventDefault();
      void save();
    }
  }, { signal });

  renderList();
  return { readAssignments() {
    if (editing) throw new Error('Simpan atau batalkan perubahan grup ekstra terlebih dahulu.');
    const seen = new Set();
    const output = [];
    original.forEach((entry, index) => {
      const id = extraId(entry), config = chosen.get(id);
      seen.add(id);
      if (!entries.has(id)) {
        if (keptUnavailable.has(index)) output.push(entry);
      } else if (config) {
        output.push(config.required === (entry?.required === true) && config.multiple === (entry?.multiple === true)
          ? entry : { ...(typeof entry === 'object' ? entry : {}), id, ...config });
      }
    });
    for (const [id, config] of chosen) if (!seen.has(id)) output.push({ id, ...config });
    if (keptUnavailable.size && JSON.stringify(output) !== JSON.stringify(original)) {
      throw new Error('Lepas grup ekstra lama yang sudah tidak tersedia sebelum menyimpan perubahan ekstra.');
    }
    return output;
  } };
}
