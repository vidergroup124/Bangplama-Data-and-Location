// Native <dialog> modals ตามแนวทาง Modern Web Guidance (closedby="any" + fallback, overscroll-behavior)
import {
  el,
  clearNode,
  formatThaiDateTime,
  compressImageFile,
  shrinkPhotosToFit,
  parseCoordinatesInput,
  buildGoogleMapsUrl,
  isValidLatLng,
  BANGPLAMA_SUBDISTRICTS,
  CATEGORY_COLOR_PRESETS,
  CATEGORY_ICON_PRESETS,
} from '../utils/helpers.js';
import { dataService } from '../services/dataService.js';
import { showToast } from './toast.js';

function attachLightDismissFallback(dialog) {
  if ('closedBy' in HTMLDialogElement.prototype) return;
  const outside = (e) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', (e) => {
    pressedOutside = outside(e);
  });
  dialog.addEventListener('pointerup', (e) => {
    if (pressedOutside && outside(e)) dialog.close('');
  });
}

let confirmDialog = null;
let lightboxDialog = null;
let detailDialog = null;
let categoryDialog = null;
let placeFormDialog = null;
let pdfExportDialog = null;

// =========================================================================
// 1. Confirmation Dialog
// =========================================================================
export function openConfirmDialog({ title, message, confirmLabel = 'ยืนยัน', danger = false }) {
  return new Promise((resolve) => {
    if (!confirmDialog) {
      confirmDialog = el('dialog', {
        id: 'confirm-dialog',
        class: 'confirm-dialog',
        'aria-labelledby': 'confirm-dialog-title',
      });
      document.body.appendChild(confirmDialog);
    }

    clearNode(confirmDialog);

    const cancelBtn = el(
      'button',
      { type: 'submit', value: 'cancel', class: 'btn btn-outline', autofocus: true },
      'ยกเลิก'
    );
    const okBtn = el(
      'button',
      { type: 'submit', value: 'confirm', class: `btn ${danger ? 'btn-danger' : 'btn-maroon'}` },
      confirmLabel
    );

    confirmDialog.appendChild(
      el(
        'div',
        { class: 'dialog-header', style: danger ? 'background:#b91c1c;border-bottom-color:#fca5a5;' : '' },
        el('h1', { id: 'confirm-dialog-title' }, title || 'ยืนยันการดำเนินการ')
      )
    );
    confirmDialog.appendChild(
      el(
        'form',
        { method: 'dialog', class: 'dialog-body' },
        el('p', { style: 'margin:0 0 1.25rem;color:#334155;' }, message || ''),
        el('div', { class: 'dialog-footer' }, cancelBtn, okBtn)
      )
    );

    const onClose = () => {
      const val = confirmDialog.returnValue;
      confirmDialog.returnValue = '';
      resolve(val === 'confirm');
    };
    confirmDialog.addEventListener('close', onClose, { once: true });
    confirmDialog.showModal();
  });
}

// =========================================================================
// 2. Photo Lightbox Dialog
// =========================================================================
export function openPhotoLightbox(src, title = 'ภาพถ่ายสถานที่') {
  if (!lightboxDialog) {
    lightboxDialog = el('dialog', {
      class: 'lightbox-dialog',
      closedby: 'any',
      'aria-label': 'ดูภาพถ่ายขนาดเต็ม',
    });
    attachLightDismissFallback(lightboxDialog);
    document.body.appendChild(lightboxDialog);
  }
  clearNode(lightboxDialog);
  lightboxDialog.appendChild(
    el(
      'div',
      { class: 'dialog-header' },
      el('h1', {}, title),
      el(
        'button',
        {
          type: 'button',
          class: 'dialog-close-btn',
          'aria-label': 'ปิดหน้าต่างภาพถ่าย',
          onClick: () => lightboxDialog.close(),
        },
        '✕'
      )
    )
  );
  lightboxDialog.appendChild(el('img', { src, alt: title, class: 'lightbox-img' }));
  lightboxDialog.showModal();
}

// =========================================================================
// 3. Place Detail Dialog (ดูรายละเอียด + คลังภาพถ่ายสถานที่จริง + ประวัติผู้แก้ไข)
// =========================================================================
export function openPlaceDetailDialog(place, { category, onEdit, onDelete, onZoomToMap }) {
  if (!detailDialog) {
    detailDialog = el('dialog', {
      id: 'place-detail-dialog',
      closedby: 'any',
      'aria-labelledby': 'place-detail-title',
    });
    attachLightDismissFallback(detailDialog);
    document.body.appendChild(detailDialog);
  }

  clearNode(detailDialog);
  const catColor = category?.color || '#2563eb';
  const catLabel = category ? `${category.icon || '📍'} ${category.name}` : 'ไม่ระบุหมวดหมู่';

  const infoItems = [
    ['หมวดหมู่', catLabel],
    ['กลุ่มย่อย / เลเยอร์', place.subLayer || '-'],
    ['ตำบล', place.subdistrict || '-'],
    ['ที่อยู่ / จุดอ้างอิง', place.address || '-'],
    ['ผู้รับผิดชอบ / เบอร์ติดต่อ', place.contactInfo || '-'],
    ['พิกัด GPS', `${Number(place.lat).toFixed(6)}, ${Number(place.lng).toFixed(6)}`],
  ];

  const photos = Array.isArray(place.photos) ? place.photos : [];
  const photoSection = el(
    'div',
    { class: 'detail-section' },
    el(
      'h2',
      { class: 'detail-section-title' },
      `📷 ภาพถ่ายสถานที่จริงจากพื้นที่ (${photos.length} ภาพ)`
    ),
    photos.length
      ? el(
          'div',
          { class: 'photo-gallery-grid' },
          photos.map((ph, idx) =>
            el(
              'figure',
              { class: 'photo-gallery-card' },
              el('img', {
                src: ph.dataUrl,
                alt: ph.caption || `ภาพถ่าย ${place.name} #${idx + 1}`,
                loading: 'lazy',
                onClick: () =>
                  openPhotoLightbox(ph.dataUrl, ph.caption || `${place.name} (ภาพที่ ${idx + 1})`),
              }),
              el(
                'figcaption',
                {},
                ph.caption || `ภาพที่ ${idx + 1}`,
                ph.uploadedBy ? el('span', { class: 'muted-sub' }, `โดย ${ph.uploadedBy}`) : null
              )
            )
          )
        )
      : el(
          'p',
          { class: 'empty-hint' },
          'ยังไม่มีภาพถ่ายสถานที่จริง กดปุ่ม "แก้ไข / เพิ่มภาพถ่าย" ด้านล่างเพื่ออัปโหลดภาพที่ถ่ายเองได้ทันที'
        )
  );

  const cBy = place.createdBy || {};
  const uBy = place.updatedBy || {};
  const auditBox = el(
    'div',
    { class: 'audit-meta-box' },
    el('div', {}, el('strong', {}, 'ผู้บันทึกตั้งต้น: '), `${cBy.fullName || '-'} (${cBy.callsign || '-'}) • ${formatThaiDateTime(place.createdAt)}`),
    el('div', {}, el('strong', {}, 'แก้ไขล่าสุดโดย: '), `${uBy.fullName || '-'} (${uBy.callsign || '-'}) • ${formatThaiDateTime(place.updatedAt)}`)
  );

  detailDialog.appendChild(
    el(
      'div',
      { class: 'dialog-header' },
      el(
        'div',
        { style: 'display:flex;align-items:center;gap:0.6rem;min-width:0;' },
        el(
          'span',
          {
            class: 'cat-dot-lg',
            style: `background:${catColor};`,
          },
          category?.icon || '📍'
        ),
        el('h1', { id: 'place-detail-title' }, place.name || 'รายละเอียดสถานที่')
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'dialog-close-btn',
          'aria-label': 'ปิดหน้าต่าง',
          onClick: () => detailDialog.close(),
        },
        '✕'
      )
    )
  );

  detailDialog.appendChild(
    el(
      'div',
      { class: 'dialog-body' },
      el(
        'div',
        { class: 'detail-grid' },
        infoItems.map(([label, val]) =>
          el(
            'div',
            { class: 'detail-item' },
            el('div', { class: 'detail-label' }, label),
            el('div', { class: 'detail-value' }, val)
          )
        )
      ),
      place.description
        ? el(
            'div',
            { class: 'detail-section' },
            el('h2', { class: 'detail-section-title' }, '📝 รายละเอียด / หมายเหตุ'),
            el('div', { class: 'detail-desc-box' }, place.description)
          )
        : null,
      photoSection,
      auditBox,
      el(
        'div',
        { class: 'dialog-footer', style: 'justify-content:space-between;flex-wrap:wrap;' },
        el(
          'div',
          { style: 'display:flex;gap:0.5rem;flex-wrap:wrap;' },
          el(
            'a',
            {
              href: buildGoogleMapsUrl(place.lat, place.lng),
              target: '_blank',
              rel: 'noopener noreferrer',
              class: 'btn btn-navy btn-sm',
            },
            '🧭 นำทาง Google Maps'
          ),
          onZoomToMap
            ? el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-outline btn-sm',
                  onClick: () => {
                    detailDialog.close();
                    onZoomToMap(place);
                  },
                },
                '🎯 ซูมดูบนแผนที่'
              )
            : null
        ),
        el(
          'div',
          { style: 'display:flex;gap:0.5rem;flex-wrap:wrap;' },
          el(
            'button',
            {
              type: 'button',
              class: 'btn btn-maroon btn-sm',
              onClick: () => {
                detailDialog.close();
                onEdit?.(place);
              },
            },
            '✏️ แก้ไข / เพิ่มภาพถ่าย'
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'btn btn-danger-outline btn-sm',
              onClick: () => {
                detailDialog.close();
                onDelete?.(place);
              },
            },
            '🗑️ ลบจุดนี้'
          )
        )
      )
    )
  );

  detailDialog.showModal();
}

// =========================================================================
// 4. Category Add / Edit Dialog (เพิ่ม / แก้ไขหมวดหมู่)
// =========================================================================
export function openCategoryFormDialog({ category = null, nextSortOrder = 15, onSaved }) {
  if (!categoryDialog) {
    categoryDialog = el('dialog', {
      id: 'category-form-dialog',
      closedby: 'any',
      'aria-labelledby': 'category-form-title',
    });
    attachLightDismissFallback(categoryDialog);
    document.body.appendChild(categoryDialog);
  }

  clearNode(categoryDialog);
  const isEdit = Boolean(category?.id);

  let selectedColor = category?.color || '#2563eb';
  let selectedIcon = category?.icon || '📍';

  const nameInput = el('input', {
    type: 'text',
    id: 'cat-name-input',
    required: true,
    value: category?.name || '',
    placeholder: 'เช่น จุดเสี่ยง, CCTV, สถานที่ที่สำคัญ, จับยาเสพติด...',
    autofocus: true,
  });

  const iconInput = el('input', {
    type: 'text',
    id: 'cat-icon-input',
    value: selectedIcon,
    maxlength: '4',
    style: 'width:80px;text-align:center;font-size:1.3rem;',
  });

  const colorInput = el('input', {
    type: 'color',
    id: 'cat-color-input',
    value: selectedColor,
    style: 'width:64px;height:44px;padding:3px;cursor:pointer;',
  });

  const descInput = el('textarea', {
    id: 'cat-desc-input',
    placeholder: 'คำอธิบายสั้นๆ ของหมวดหมู่นี้ (ไม่บังคับ)',
  });
  descInput.value = category?.description || '';

  const sortInput = el('input', {
    type: 'number',
    id: 'cat-sort-input',
    min: '1',
    max: '999',
    value: String(category?.sortOrder ?? nextSortOrder),
  });

  const iconPalette = el(
    'div',
    { class: 'preset-chips' },
    CATEGORY_ICON_PRESETS.map((ic) =>
      el(
        'button',
        {
          type: 'button',
          class: `preset-icon-btn ${ic === selectedIcon ? 'active' : ''}`,
          onClick: (e) => {
            selectedIcon = ic;
            iconInput.value = ic;
            iconPalette.querySelectorAll('.preset-icon-btn').forEach((b) => b.classList.remove('active'));
            e.currentTarget.classList.add('active');
          },
        },
        ic
      )
    )
  );

  const colorPalette = el(
    'div',
    { class: 'preset-chips' },
    CATEGORY_COLOR_PRESETS.map((clr) =>
      el('button', {
        type: 'button',
        class: `preset-color-btn ${clr === selectedColor ? 'active' : ''}`,
        style: `background:${clr};`,
        'aria-label': `เลือกสี ${clr}`,
        onClick: (e) => {
          selectedColor = clr;
          colorInput.value = clr;
          colorPalette.querySelectorAll('.preset-color-btn').forEach((b) => b.classList.remove('active'));
          e.currentTarget.classList.add('active');
        },
      })
    )
  );

  iconInput.addEventListener('input', () => {
    selectedIcon = iconInput.value.trim() || '📍';
  });
  colorInput.addEventListener('input', () => {
    selectedColor = colorInput.value;
  });

  const saveBtn = el('button', { type: 'submit', class: 'btn btn-maroon' }, isEdit ? '💾 บันทึกการแก้ไขหมวดหมู่' : '➕ สร้างหมวดหมู่ใหม่');

  const form = el(
    'form',
    {
      class: 'dialog-body',
      onSubmit: async (e) => {
        e.preventDefault();
        if (!form.reportValidity()) return;
        saveBtn.disabled = true;
        saveBtn.textContent = 'กำลังบันทึก...';
        try {
          const saved = await dataService.saveCategory(
            {
              name: nameInput.value,
              icon: selectedIcon,
              color: selectedColor,
              description: descInput.value,
              sortOrder: Number(sortInput.value) || nextSortOrder,
            },
            category
          );
          categoryDialog.close();
          showToast(isEdit ? `แก้ไขหมวดหมู่ "${saved.name}" เรียบร้อย` : `เพิ่มหมวดหมู่ "${saved.name}" เรียบร้อย`, 'success');
          onSaved?.(saved);
        } catch (err) {
          showToast(err?.message || 'บันทึกหมวดหมู่ไม่สำเร็จ', 'error');
          saveBtn.disabled = false;
          saveBtn.textContent = isEdit ? '💾 บันทึกการแก้ไขหมวดหมู่' : '➕ สร้างหมวดหมู่ใหม่';
        }
      },
    },
    el(
      'div',
      { class: 'field', style: 'margin-bottom:0.85rem;' },
      el('label', { for: 'cat-name-input' }, 'ชื่อหมวดหมู่', el('span', { class: 'req-star' }, '*')),
      nameInput
    ),
    el(
      'div',
      { class: 'form-grid-2', style: 'margin-bottom:0.85rem;' },
      el(
        'div',
        { class: 'field' },
        el('label', { for: 'cat-icon-input' }, 'ไอคอนหมุด'),
        el('div', { style: 'display:flex;gap:0.5rem;align-items:center;' }, iconInput, el('span', { class: 'field-hint' }, 'เลือกด้านล่างหรือพิมพ์อิโมจิ')),
        iconPalette
      ),
      el(
        'div',
        { class: 'field' },
        el('label', { for: 'cat-color-input' }, 'สีหมุดบนแผนที่'),
        el('div', { style: 'display:flex;gap:0.5rem;align-items:center;' }, colorInput, el('span', { class: 'field-hint' }, 'เลือกสีที่แยกความต่างได้ง่าย')),
        colorPalette
      )
    ),
    el(
      'div',
      { class: 'form-grid-2', style: 'margin-bottom:0.85rem;' },
      el('div', { class: 'field' }, el('label', { for: 'cat-desc-input' }, 'คำอธิบายหมวดหมู่'), descInput),
      el('div', { class: 'field' }, el('label', { for: 'cat-sort-input' }, 'ลำดับการแสดงผล'), sortInput)
    ),
    el(
      'div',
      { class: 'dialog-footer' },
      el('button', { type: 'button', class: 'btn btn-outline', onClick: () => categoryDialog.close() }, 'ยกเลิก'),
      saveBtn
    )
  );

  categoryDialog.appendChild(
    el(
      'div',
      { class: 'dialog-header' },
      el('h1', { id: 'category-form-title' }, isEdit ? `✏️ แก้ไขหมวดหมู่: ${category.name}` : '➕ เพิ่มหมวดหมู่แผนที่ใหม่'),
      el(
        'button',
        { type: 'button', class: 'dialog-close-btn', 'aria-label': 'ปิด', onClick: () => categoryDialog.close() },
        '✕'
      )
    )
  );
  categoryDialog.appendChild(form);
  categoryDialog.showModal();
}

// =========================================================================
// 5. Place Add / Edit Dialog (เพิ่ม/แก้ไขจุดสถานที่ + อัปโหลดภาพถ่ายจริงหลายภาพ)
// =========================================================================
export function openPlaceFormDialog({
  place = null,
  categories = [],
  existingSubLayers = [],
  defaultCategoryId = '',
  defaultLatLng = null,
  onSaved,
  onDelete,
}) {
  if (!placeFormDialog) {
    placeFormDialog = el('dialog', {
      id: 'place-form-dialog',
      class: 'dialog-wide',
      closedby: 'none',
      'aria-labelledby': 'place-form-title',
    });
    document.body.appendChild(placeFormDialog);
  }

  clearNode(placeFormDialog);
  const isEdit = Boolean(place?.id);
  const categoryNameById = Object.fromEntries(categories.map((c) => [c.id, c.name]));

  // State สำหรับภาพถ่ายสถานที่จริง
  let photos = Array.isArray(place?.photos) ? place.photos.map((p) => ({ ...p })) : [];

  const catSelect = el(
    'select',
    { id: 'pf-category', required: true },
    categories.map((c) => el('option', { value: c.id }, `${c.icon || '📍'} ${c.name}`))
  );
  catSelect.value = place?.categoryId || defaultCategoryId || categories[0]?.id || '';

  const nameInput = el('input', {
    type: 'text',
    id: 'pf-name',
    required: true,
    value: place?.name || '',
    placeholder: 'เช่น เทศบาลตำบลโคกคราม, กล้อง CCTV แยกไฟแดง, จุดเสี่ยงสะพาน...',
    autofocus: true,
  });

  const subLayerListId = 'pf-sublayer-suggestions';
  const subLayerInput = el('input', {
    type: 'text',
    id: 'pf-sublayer',
    list: subLayerListId,
    value: place?.subLayer || '',
    placeholder: 'เช่น เทศบาล - อบต., สายตรวจ, จุดสกัดหลัก (ไม่บังคับ)',
  });
  const subLayerDatalist = el(
    'datalist',
    { id: subLayerListId },
    existingSubLayers.map((sl) => el('option', { value: sl }))
  );

  const subdistrictSelect = el(
    'select',
    { id: 'pf-subdistrict' },
    el('option', { value: '' }, '-- ไม่ระบุตำบล --'),
    BANGPLAMA_SUBDISTRICTS.map((sd) => el('option', { value: sd }, sd))
  );
  subdistrictSelect.value = place?.subdistrict || '';

  const addressInput = el('input', {
    type: 'text',
    id: 'pf-address',
    value: place?.address || '',
    placeholder: 'หมู่บ้าน / ถนน / จุดสังเกตใกล้เคียง',
  });

  const contactInput = el('input', {
    type: 'text',
    id: 'pf-contact',
    value: place?.contactInfo || '',
    placeholder: 'เช่น สายตรวจ ร.ต.อ.อำนาจ / 035-xxx-xxx',
  });

  const descInput = el('textarea', {
    id: 'pf-desc',
    placeholder: 'รายละเอียดเพิ่มเติมของสถานที่ มุมกล้อง เหตุการณ์ หรือข้อควรระวัง...',
  });
  descInput.value = place?.description || '';

  const initialLat = place?.lat ?? defaultLatLng?.lat;
  const initialLng = place?.lng ?? defaultLatLng?.lng;
  let parsedCoords = isValidLatLng(Number(initialLat), Number(initialLng))
    ? { lat: Number(initialLat), lng: Number(initialLng) }
    : null;

  const coordsInput = el('input', {
    type: 'text',
    id: 'pf-coords',
    name: 'coords',
    required: true,
    autocorrect: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    placeholder: 'ละติจูด, ลองจิจูด เช่น 14.351100, 100.082800 (หรือวางลิงก์ Google Maps)',
    value: parsedCoords ? `${parsedCoords.lat}, ${parsedCoords.lng}` : '',
  });

  const gpsStatusBox = el('div', { class: 'gps-status-box', role: 'status' });

  function renderGpsStatus() {
    clearNode(gpsStatusBox);
    if (parsedCoords && isValidLatLng(parsedCoords.lat, parsedCoords.lng)) {
      gpsStatusBox.className = 'gps-status-box captured';
      gpsStatusBox.appendChild(
        el('span', {}, `📍 พิกัดพร้อมบันทึก: ${parsedCoords.lat.toFixed(6)}, ${parsedCoords.lng.toFixed(6)}`)
      );
      gpsStatusBox.appendChild(
        el(
          'div',
          { style: 'display:flex;gap:0.4rem;' },
          el(
            'a',
            {
              href: buildGoogleMapsUrl(parsedCoords.lat, parsedCoords.lng),
              target: '_blank',
              rel: 'noopener noreferrer',
              class: 'btn btn-outline btn-xs',
            },
            'เปิดแผนที่'
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'btn btn-danger-outline btn-xs',
              onClick: () => {
                parsedCoords = null;
                coordsInput.value = '';
                coordsInput.setCustomValidity('');
                renderGpsStatus();
              },
            },
            'ล้างพิกัด'
          )
        )
      );
    } else {
      gpsStatusBox.className = 'gps-status-box';
      gpsStatusBox.textContent = coordsInput.value.trim()
        ? '⚠️ รูปแบบพิกัดยังไม่ถูกต้อง กรุณากรอก "ละติจูด, ลองจิจูด" เช่น 14.3511, 100.0828'
        : 'ยังไม่ได้ระบุพิกัดตำแหน่ง (กรอก "ละติจูด, ลองจิจูด" หรือกดปุ่มดึง GPS ด้านบน)';
    }
  }

  coordsInput.addEventListener('input', () => {
    coordsInput.setCustomValidity('');
    parsedCoords = parseCoordinatesInput(coordsInput.value);
    renderGpsStatus();
  });

  coordsInput.addEventListener('blur', () => {
    const p = parseCoordinatesInput(coordsInput.value);
    if (p) {
      parsedCoords = p;
      coordsInput.value = `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
      coordsInput.setCustomValidity('');
      renderGpsStatus();
    }
  });

  const gpsBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-navy btn-sm',
      onClick: () => {
        if (!navigator.geolocation) {
          showToast('เบราว์เซอร์ไม่รองรับการอ่านพิกัด GPS', 'error');
          return;
        }
        gpsBtn.disabled = true;
        gpsBtn.textContent = '⏳ กำลังจับสัญญาณ GPS...';
        navigator.geolocation.getCurrentPosition(
          (pos) => {
            parsedCoords = {
              lat: Number(pos.coords.latitude.toFixed(6)),
              lng: Number(pos.coords.longitude.toFixed(6)),
            };
            coordsInput.value = `${parsedCoords.lat.toFixed(6)}, ${parsedCoords.lng.toFixed(6)}`;
            coordsInput.setCustomValidity('');
            gpsBtn.disabled = false;
            gpsBtn.textContent = '📍 ดึงพิกัด GPS ปัจจุบัน';
            renderGpsStatus();
            showToast('ดึงพิกัด GPS ปัจจุบันสำเร็จ', 'success');
          },
          (err) => {
            gpsBtn.disabled = false;
            gpsBtn.textContent = '📍 ดึงพิกัด GPS ปัจจุบัน';
            showToast(`ไม่สามารถอ่าน GPS ได้: ${err.message}`, 'error');
          },
          { enableHighAccuracy: true, timeout: 10000 }
        );
      },
    },
    '📍 ดึงพิกัด GPS ปัจจุบัน'
  );

  renderGpsStatus();

  // ส่วนอัปโหลดภาพถ่ายสถานที่จริง (ถ่ายเอง / เลือกจากเครื่อง)
  const photoPreviewList = el('div', { class: 'photo-edit-grid' });
  const photoStatusText = el('span', { class: 'field-hint' }, '');

  function renderPhotoPreviews() {
    clearNode(photoPreviewList);
    photoStatusText.textContent = `อัปโหลดแล้ว ${photos.length}/8 ภาพ (บีบอัดอัตโนมัติเพื่อความรวดเร็ว)`;

    if (!photos.length) {
      photoPreviewList.appendChild(
        el(
          'div',
          { class: 'photo-empty-box' },
          '📷 ยังไม่มีภาพถ่ายสถานที่จริง — กดปุ่ม "เลือก/ถ่ายภาพสถานที่" ด้านบนเพื่อเพิ่มภาพที่เราถ่ายเอง (ไม่ได้ดึงจาก Google Earth)'
        )
      );
      return;
    }

    photos.forEach((ph, idx) => {
      const capInput = el('input', {
        type: 'text',
        value: ph.caption || '',
        placeholder: 'คำอธิบายภาพ เช่น ด้านหน้าอาคาร, มุมกล้อง...',
        class: 'photo-caption-input',
        onInput: (e) => {
          photos[idx].caption = e.target.value;
        },
      });

      const movePhoto = (fromIdx, toIdx) => {
        if (toIdx < 0 || toIdx >= photos.length || fromIdx === toIdx) return;
        const [moved] = photos.splice(fromIdx, 1);
        photos.splice(toIdx, 0, moved);
        renderPhotoPreviews();
      };

      const orderHeader = el(
        'div',
        { class: 'photo-card-top' },
        el(
          'span',
          { class: `photo-order-badge ${idx === 0 ? 'primary' : ''}` },
          idx === 0 ? '⭐ ภาพที่ 1 (ภาพหลัก/PDF)' : `ภาพที่ ${idx + 1}`
        )
      );

      const reorderRow =
        photos.length > 1
          ? el(
              'div',
              { class: 'photo-reorder-row' },
              el(
                'button',
                {
                  type: 'button',
                  class: 'photo-move-btn',
                  disabled: idx === 0,
                  title: 'เลื่อนขึ้น',
                  'aria-label': `เลื่อนภาพที่ ${idx + 1} ขึ้น`,
                  onClick: () => movePhoto(idx, idx - 1),
                },
                '◀'
              ),
              idx > 0
                ? el(
                    'button',
                    {
                      type: 'button',
                      class: 'photo-primary-btn',
                      title: 'ย้ายขึ้นเป็นภาพที่ 1',
                      onClick: () => movePhoto(idx, 0),
                    },
                    '⭐ ตั้งเป็นภาพ 1'
                  )
                : el('span', { class: 'photo-primary-tag' }, '✓ แสดงใน PDF'),
              el(
                'button',
                {
                  type: 'button',
                  class: 'photo-move-btn',
                  disabled: idx === photos.length - 1,
                  title: 'เลื่อนลง',
                  'aria-label': `เลื่อนภาพที่ ${idx + 1} ลง`,
                  onClick: () => movePhoto(idx, idx + 1),
                },
                '▶'
              )
            )
          : null;

      photoPreviewList.appendChild(
        el(
          'div',
          { class: `photo-edit-card ${idx === 0 ? 'is-primary' : ''}` },
          orderHeader,
          el('img', {
            src: ph.dataUrl,
            alt: ph.caption || `ภาพที่ ${idx + 1}`,
            onClick: () => openPhotoLightbox(ph.dataUrl, ph.caption || `ภาพที่ ${idx + 1}`),
          }),
          reorderRow,
          capInput,
          el(
            'button',
            {
              type: 'button',
              class: 'photo-remove-btn',
              'aria-label': `ลบภาพที่ ${idx + 1}`,
              onClick: () => {
                photos.splice(idx, 1);
                renderPhotoPreviews();
              },
            },
            '✕ ลบภาพ'
          )
        )
      );
    });
  }

  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const fileInput = el('input', {
    type: 'file',
    id: 'pf-photo-input',
    accept: isIOS ? 'image/*' : 'image/*,.heic,.heif',
    multiple: true,
    class: 'visually-hidden',
  });

  fileInput.addEventListener('change', async () => {
    const files = Array.from(fileInput.files || []);
    if (!files.length) return;
    const remaining = 8 - photos.length;
    if (remaining <= 0) {
      showToast('อัปโหลดได้สูงสุด 8 ภาพต่อ 1 สถานที่', 'error');
      fileInput.value = '';
      return;
    }
    const chosen = files.slice(0, remaining);
    submitBtn.disabled = true;
    for (let i = 0; i < chosen.length; i += 1) {
      const f = chosen[i];
      photoStatusText.textContent = `⏳ กำลังเตรียมภาพที่ ${i + 1}/${chosen.length}...`;
      await new Promise((r) => setTimeout(r, 16));
      try {
        const compressed = await compressImageFile(f);
        photos.push(compressed);
      } catch (err) {
        showToast(err?.message || `อ่านไฟล์ ${f.name} ไม่สำเร็จ`, 'error');
      }
    }
    submitBtn.disabled = false;
    fileInput.value = '';
    renderPhotoPreviews();
  });

  renderPhotoPreviews();

  const formErrorBox = el('div', {
    class: 'alert-banner error',
    role: 'alert',
    hidden: true,
    style: 'margin-bottom:0.75rem;',
  });

  const submitBtn = el(
    'button',
    { type: 'submit', class: 'btn btn-maroon' },
    isEdit ? '💾 บันทึกการแก้ไขจุดสถานที่' : '💾 บันทึกจุดสถานที่ใหม่'
  );

  const showFormError = (msg, focusEl = null) => {
    formErrorBox.textContent = `⚠️ ${msg}`;
    formErrorBox.hidden = false;
    formErrorBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (focusEl) focusEl.focus();
  };

  const form = el(
    'form',
    {
      class: 'dialog-body',
      novalidate: true,
      onSubmit: async (e) => {
        e.preventDefault();
        formErrorBox.hidden = true;
        formErrorBox.textContent = '';

        if (!catSelect.value) {
          showFormError('กรุณาเลือกหมวดหมู่แผนที่', catSelect);
          return;
        }
        if (!nameInput.value.trim()) {
          showFormError('กรุณากรอกชื่อสถานที่ / ชื่อจุด', nameInput);
          return;
        }

        const latestParsed = parseCoordinatesInput(coordsInput.value);
        if (!latestParsed || !isValidLatLng(latestParsed.lat, latestParsed.lng)) {
          showFormError('กรุณากรอกพิกัดในรูปแบบ "ละติจูด, ลองจิจูด" เช่น 14.3511, 100.0828 หรือกดปุ่มดึงพิกัด GPS', coordsInput);
          return;
        }
        parsedCoords = latestParsed;
        const { lat, lng } = parsedCoords;

        submitBtn.disabled = true;
        submitBtn.textContent = '⏳ กำลังเตรียมภาพและข้อมูล...';

        let photosToSave = photos;
        const totalPhotoBytes = photos.reduce((sum, p) => sum + (p.dataUrl?.length || 0), 0);
        if (totalPhotoBytes > 560000) {
          photosToSave = await shrinkPhotosToFit(photos, 560000);
          const afterBytes = photosToSave.reduce((sum, p) => sum + (p.dataUrl?.length || 0), 0);
          if (afterBytes > 780000) {
            submitBtn.disabled = false;
            submitBtn.textContent = isEdit ? '💾 บันทึกการแก้ไขจุดสถานที่' : '💾 บันทึกจุดสถานที่ใหม่';
            showFormError('ขนาดภาพถ่ายรวมกันใหญ่เกินขีดจำกัดฐานข้อมูล (1 MB) กรุณาลดจำนวนภาพลงเล็กน้อย');
            return;
          }
        }

        try {
          const saved = await dataService.savePlace(
            {
              categoryId: catSelect.value,
              name: nameInput.value,
              subLayer: subLayerInput.value,
              subdistrict: subdistrictSelect.value,
              address: addressInput.value,
              contactInfo: contactInput.value,
              description: descInput.value,
              lat,
              lng,
              photos: photosToSave,
            },
            place,
            categoryNameById,
            (stepMsg) => {
              submitBtn.textContent = `⏳ ${stepMsg}`;
            }
          );
          placeFormDialog.close();
          showToast(
            isEdit
              ? `✅ บันทึกข้อมูล "${saved.name}" เรียบร้อยแล้ว`
              : `✅ บันทึกข้อมูล "${saved.name}" ลงแผนที่เรียบร้อยแล้ว`,
            'success',
            5500
          );
          onSaved?.(saved);
        } catch (err) {
          const msg = err?.message || 'บันทึกข้อมูลไม่สำเร็จ กรุณาลองใหม่อีกครั้ง';
          showFormError(msg);
          showToast(msg, 'error');
          submitBtn.disabled = false;
          submitBtn.textContent = isEdit ? '💾 บันทึกการแก้ไขจุดสถานที่' : '💾 บันทึกจุดสถานที่ใหม่';
        }
      },
    },
    formErrorBox,
    el(
      'div',
      { class: 'form-grid-2', style: 'margin-bottom:0.8rem;' },
      el('div', { class: 'field' }, el('label', { for: 'pf-category' }, 'หมวดหมู่แผนที่', el('span', { class: 'req-star' }, '*')), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'pf-name' }, 'ชื่อสถานที่ / ชื่อจุด', el('span', { class: 'req-star' }, '*')), nameInput)
    ),
    el(
      'div',
      { class: 'form-grid-3', style: 'margin-bottom:0.8rem;' },
      el('div', { class: 'field' }, el('label', { for: 'pf-sublayer' }, 'กลุ่มย่อย / เลเยอร์'), subLayerInput, subLayerDatalist),
      el('div', { class: 'field' }, el('label', { for: 'pf-subdistrict' }, 'ตำบล (อ.บางปลาม้า)'), subdistrictSelect),
      el('div', { class: 'field' }, el('label', { for: 'pf-contact' }, 'ผู้รับผิดชอบ / เบอร์ติดต่อ'), contactInput)
    ),
    el(
      'div',
      { class: 'field', style: 'margin-bottom:0.8rem;' },
      el('label', { for: 'pf-address' }, 'ที่อยู่ / จุดสังเกตใกล้เคียง'),
      addressInput
    ),
    el(
      'div',
      { class: 'coord-box', style: 'margin-bottom:0.85rem;' },
      el(
        'div',
        { style: 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.55rem;' },
        el('label', { for: 'pf-coords', style: 'font-size:0.92rem;font-weight:700;color:#0c2647;' }, '📌 พิกัดสถานที่ (ละติจูด, ลองจิจูด)', el('span', { class: 'req-star' }, '*')),
        gpsBtn
      ),
      coordsInput,
      gpsStatusBox
    ),
    el(
      'div',
      { class: 'field', style: 'margin-bottom:0.85rem;' },
      el('label', { for: 'pf-desc' }, 'รายละเอียด / หมายเหตุ'),
      descInput
    ),
    el(
      'div',
      { class: 'photo-upload-box', style: 'margin-bottom:0.9rem;' },
      el(
        'div',
        { style: 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.5rem;margin-bottom:0.6rem;' },
        el(
          'div',
          {},
          el('strong', { style: 'font-size:0.95rem;color:#0f172a;display:block;' }, '📷 ภาพถ่ายสถานที่จริง (ถ่ายเอง / อัปโหลดจากเครื่อง)'),
          photoStatusText
        ),
        el(
          'label',
          { for: 'pf-photo-input', class: 'btn btn-navy btn-sm', style: 'cursor:pointer;' },
          '📤 เลือก / ถ่ายภาพสถานที่'
        ),
        fileInput
      ),
      photoPreviewList
    ),
    el(
      'div',
      { class: 'dialog-footer', style: 'justify-content:space-between;' },
      isEdit && onDelete
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-danger-outline',
              onClick: () => {
                placeFormDialog.close();
                onDelete(place);
              },
            },
            '🗑️ ลบจุดนี้'
          )
        : el('span', {}),
      el(
        'div',
        { style: 'display:flex;gap:0.5rem;' },
        el('button', { type: 'button', class: 'btn btn-outline', onClick: () => placeFormDialog.close() }, 'ยกเลิก'),
        submitBtn
      )
    )
  );

  placeFormDialog.appendChild(
    el(
      'div',
      { class: 'dialog-header' },
      el('h1', { id: 'place-form-title' }, isEdit ? `✏️ แก้ไขจุดสถานที่: ${place.name}` : '➕ เพิ่มจุดสถานที่ใหม่บนแผนที่'),
      el(
        'button',
        { type: 'button', class: 'dialog-close-btn', 'aria-label': 'ปิด', onClick: () => placeFormDialog.close() },
        '✕'
      )
    )
  );
  placeFormDialog.appendChild(form);
  placeFormDialog.showModal();
}

// =========================================================================
// 6. PDF Presentation Export Dialog (สำหรับนำเสนอในที่ประชุม)
// =========================================================================
export function openPdfExportDialog({ places, categoryById, logoUrl, filterSummary = '' }) {
  if (!pdfExportDialog) {
    pdfExportDialog = el('dialog', {
      id: 'pdf-export-dialog',
      closedby: 'any',
      'aria-labelledby': 'pdf-export-title',
    });
    attachLightDismissFallback(pdfExportDialog);
    document.body.appendChild(pdfExportDialog);
  }

  clearNode(pdfExportDialog);

  const titleInput = el('input', {
    type: 'text',
    id: 'pdf-report-title',
    required: true,
    value: 'รายงานข้อมูลแผนที่และสถานที่สำคัญในพื้นที่ — สภ.บางปลาม้า',
    autofocus: true,
  });

  const layoutSelect = el(
    'select',
    { id: 'pdf-layout-select' },
    el('option', { value: 'table' }, '📋 แบบตารางสรุปรวม (A4 แนวนอน — เห็นครบหลายจุดต่อหน้า)'),
    el('option', { value: 'cards' }, '🖼️ แบบการ์ดนำเสนอพร้อมภาพถ่ายสถานที่ (A4 — เหมาะฉายสไลด์ประชุม)')
  );

  const groupSelect = el(
    'select',
    { id: 'pdf-group-select' },
    el('option', { value: 'subdistrict' }, '🏘️ แยกกลุ่มตามตำบล + สรุปจำนวนแต่ละตำบล (แนะนำ)'),
    el('option', { value: 'none' }, '📑 เรียงรวมทั้งหมด (ไม่แยกตามตำบล)')
  );

  const includeSummaryCb = el('input', { type: 'checkbox', checked: true });
  const includeDetailsCb = el('input', { type: 'checkbox', checked: true });
  const includePhotosCb = el('input', { type: 'checkbox', checked: true });

  const buildGroupedBySubdistrict = (list) => {
    const map = new Map();
    for (const p of list) {
      const key = (p.subdistrict || '').trim() || 'ยังไม่ระบุตำบล';
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    }
    const orderIdx = (name) => {
      if (name === 'ยังไม่ระบุตำบล') return 9999;
      const idx = BANGPLAMA_SUBDISTRICTS.indexOf(name);
      return idx >= 0 ? idx : 500;
    };
    return Array.from(map.entries())
      .sort(([a], [b]) => orderIdx(a) - orderIdx(b) || a.localeCompare(b, 'th'))
      .map(([subdistrict, items]) => ({
        subdistrict,
        items: [...items].sort((a, b) => (a.name || '').localeCompare(b.name || '', 'th')),
      }));
  };

  const renderPlaceCard = (p, displayNo, showDetails, showPhotos) => {
    const cat = categoryById[p.categoryId];
    const photos = showPhotos && Array.isArray(p.photos) ? p.photos.slice(0, 3) : [];
    return el(
      'article',
      { class: 'print-place-card' },
      el(
        'div',
        { class: 'print-place-card-head' },
        el('h2', { class: 'print-place-card-title' }, `${displayNo}. ${p.name || '-'}`),
        el(
          'span',
          { class: 'print-cat-chip', style: `background:${cat?.color || '#2563eb'};` },
          `${cat?.icon || '📍'} ${cat?.name || '-'}`
        )
      ),
      el(
        'div',
        { class: 'print-place-card-meta' },
        p.subLayer ? el('div', {}, el('strong', {}, 'กลุ่มย่อย/เลเยอร์: '), p.subLayer) : null,
        el('div', {}, el('strong', {}, 'ตำบล/ที่อยู่: '), [p.subdistrict, p.address].filter(Boolean).join(' ') || '-'),
        showDetails && p.contactInfo ? el('div', {}, el('strong', {}, 'ผู้รับผิดชอบ/ติดต่อ: '), p.contactInfo) : null,
        el('div', {}, el('strong', {}, 'พิกัด GPS: '), `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`),
        showDetails && p.description ? el('div', {}, el('strong', {}, 'รายละเอียด: '), p.description) : null
      ),
      photos.length
        ? el(
            'div',
            { class: 'print-place-photos' },
            photos.map((ph) => el('img', { src: ph.dataUrl, alt: ph.caption || p.name }))
          )
        : null
    );
  };

  const renderPlaceRow = (p, displayNo, showDetails, showPhotos) => {
    const cat = categoryById[p.categoryId];
    const photos = Array.isArray(p.photos) ? p.photos : [];
    const cells = [
      el('td', { style: 'text-align:center;' }, String(displayNo)),
      el('td', { style: 'font-weight:700;' }, p.name || '-'),
      el('td', {}, `${cat?.icon || '📍'} ${cat?.name || '-'}${p.subLayer ? `\n(${p.subLayer})` : ''}`),
      el('td', {}, [p.subdistrict, p.address].filter(Boolean).join(' ') || '-'),
      el('td', {}, `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`),
    ];
    if (showDetails) {
      cells.push(
        el('td', {}, [p.description, p.contactInfo ? `ติดต่อ: ${p.contactInfo}` : ''].filter(Boolean).join(' | ') || '-')
      );
    }
    if (showPhotos) {
      cells.push(
        el(
          'td',
          { style: 'text-align:center;' },
          photos.length ? el('img', { src: photos[0].dataUrl, alt: p.name, class: 'print-thumb' }) : '-'
        )
      );
    }
    return el('tr', {}, cells);
  };

  const form = el(
    'form',
    {
      class: 'dialog-body',
      onSubmit: (e) => {
        e.preventDefault();
        const printSheet = document.getElementById('print-sheet');
        if (!printSheet) return;
        clearNode(printSheet);

        const nowText = formatThaiDateTime(new Date().toISOString());
        const reportTitle = titleInput.value.trim() || 'รายงานข้อมูลแผนที่และสถานที่สำคัญ — สภ.บางปลาม้า';
        const showSummary = includeSummaryCb.checked;
        const showDetails = includeDetailsCb.checked;
        const showPhotos = includePhotosCb.checked;
        const layout = layoutSelect.value;
        const groupBySubdistrict = groupSelect.value === 'subdistrict';
        const groups = groupBySubdistrict ? buildGroupedBySubdistrict(places) : null;

        printSheet.appendChild(
          el(
            'div',
            { class: 'print-header' },
            el('img', { src: logoUrl, alt: 'ตรา สภ.บางปลาม้า', class: 'print-logo' }),
            el(
              'div',
              { class: 'print-title-block' },
              el('h1', {}, reportTitle),
              el(
                'p',
                {},
                `สถานีตำรวจภูธรบางปลาม้า จังหวัดสุพรรณบุรี | จำนวนทั้งหมด ${places.length} จุด | พิมพ์เมื่อ: ${nowText}${filterSummary ? ` | ${filterSummary}` : ''}`
              )
            )
          )
        );

        if (showSummary) {
          const catCounts = new Map();
          for (const p of places) {
            catCounts.set(p.categoryId, (catCounts.get(p.categoryId) || 0) + 1);
          }
          printSheet.appendChild(
            el(
              'div',
              { class: 'print-cat-summary' },
              Array.from(catCounts.entries()).map(([catId, cnt]) => {
                const cat = categoryById[catId];
                return el(
                  'span',
                  { class: 'print-cat-chip', style: `background:${cat?.color || '#2563eb'};` },
                  `${cat?.icon || '📍'} ${cat?.name || 'ไม่ระบุ'}: ${cnt} จุด`
                );
              })
            )
          );
        }

        if (groupBySubdistrict && groups) {
          printSheet.appendChild(
            el(
              'div',
              { class: 'print-subdistrict-summary' },
              el('strong', { style: 'margin-right:4px;' }, `🏘️ สรุปรายตำบล (${groups.length} กลุ่ม):`),
              groups.map((g) =>
                el('span', { class: 'print-subdistrict-chip' }, `${g.subdistrict}: ${g.items.length} จุด`)
              )
            )
          );
        }

        if (layout === 'cards') {
          if (groupBySubdistrict && groups) {
            for (const g of groups) {
              printSheet.appendChild(
                el(
                  'section',
                  { class: 'print-subdistrict-section' },
                  el(
                    'h2',
                    { class: 'print-subdistrict-banner' },
                    `📍 ${g.subdistrict} — จำนวน ${g.items.length} จุด`
                  ),
                  el(
                    'div',
                    { class: 'print-cards-grid' },
                    g.items.map((p, idx) => renderPlaceCard(p, idx + 1, showDetails, showPhotos))
                  )
                )
              );
            }
          } else {
            printSheet.appendChild(
              el(
                'div',
                { class: 'print-cards-grid' },
                places.map((p, idx) => renderPlaceCard(p, idx + 1, showDetails, showPhotos))
              )
            );
          }
        } else {
          const cols = ['ลำดับ', 'ชื่อสถานที่ / จุด', 'หมวดหมู่ & เลเยอร์', 'ตำบล / ที่อยู่', 'พิกัด GPS'];
          if (showDetails) cols.push('รายละเอียด / ผู้ติดต่อ');
          if (showPhotos) cols.push('ภาพถ่าย');
          const tbodyChildren = [];
          if (groupBySubdistrict && groups) {
            for (const g of groups) {
              tbodyChildren.push(
                el(
                  'tr',
                  { class: 'print-subdistrict-row' },
                  el(
                    'td',
                    { colspan: String(cols.length) },
                    `📍 ${g.subdistrict} — จำนวน ${g.items.length} จุด`
                  )
                )
              );
              g.items.forEach((p, idx) => {
                tbodyChildren.push(renderPlaceRow(p, idx + 1, showDetails, showPhotos));
              });
            }
          } else {
            places.forEach((p, idx) => {
              tbodyChildren.push(renderPlaceRow(p, idx + 1, showDetails, showPhotos));
            });
          }

          printSheet.appendChild(
            el(
              'table',
              { class: 'print-table' },
              el('thead', {}, el('tr', {}, cols.map((c) => el('th', {}, c)))),
              el('tbody', {}, tbodyChildren)
            )
          );
        }

        pdfExportDialog.close();

        const cleanup = () => {
          clearNode(printSheet);
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        setTimeout(() => window.print(), 80);
      },
    },
    el(
      'p',
      { class: 'field-hint', style: 'margin:0 0 0.85rem;' },
      `กำลังเตรียมส่งออกสถานที่ที่แสดงอยู่บนแผนที่จำนวน ${places.length} จุด (เมื่อหน้าต่างพิมพ์เปิดขึ้น ให้เลือกปลายทางเป็น "บันทึกเป็น PDF / Save as PDF")`
    ),
    el(
      'div',
      { class: 'field', style: 'margin-bottom:0.8rem;' },
      el('label', { for: 'pdf-report-title' }, 'หัวข้อรายงานที่จะแสดงบนหัวกระดาษ'),
      titleInput
    ),
    el(
      'div',
      { class: 'field', style: 'margin-bottom:0.8rem;' },
      el('label', { for: 'pdf-layout-select' }, 'รูปแบบเอกสารนำเสนอ'),
      layoutSelect
    ),
    el(
      'div',
      { class: 'field', style: 'margin-bottom:0.8rem;' },
      el('label', { for: 'pdf-group-select' }, 'การจัดกลุ่มและเรียงลำดับ'),
      groupSelect
    ),
    el(
      'div',
      { style: 'display:flex;flex-direction:column;gap:0.45rem;margin-bottom:0.9rem;' },
      el('label', { style: 'display:flex;align-items:center;gap:0.5rem;cursor:pointer;font-weight:600;' }, includeSummaryCb, 'แสดงแถบสรุปจำนวนจุดแยกตามหมวดหมู่'),
      el('label', { style: 'display:flex;align-items:center;gap:0.5rem;cursor:pointer;font-weight:600;' }, includeDetailsCb, 'แสดงช่องรายละเอียด / ผู้ติดต่อ'),
      el('label', { style: 'display:flex;align-items:center;gap:0.5rem;cursor:pointer;font-weight:600;' }, includePhotosCb, 'แสดงรูปภาพสถานที่จริงในรายงาน')
    ),
    el(
      'div',
      { class: 'dialog-footer' },
      el('button', { type: 'button', class: 'btn btn-outline', onClick: () => pdfExportDialog.close() }, 'ยกเลิก'),
      el('button', { type: 'submit', class: 'btn btn-pdf' }, '📄 สร้างไฟล์ PDF / พิมพ์')
    )
  );

  pdfExportDialog.appendChild(
    el(
      'div',
      { class: 'dialog-header' },
      el('h1', { id: 'pdf-export-title' }, '📄 ส่งออกรายงาน PDF สำหรับนำเสนอในที่ประชุม'),
      el('button', { type: 'button', class: 'dialog-close-btn', 'aria-label': 'ปิด', onClick: () => pdfExportDialog.close() }, '✕')
    )
  );
  pdfExportDialog.appendChild(form);
  pdfExportDialog.showModal();
}
