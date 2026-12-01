// หน้านำเข้าข้อมูลจาก Google My Maps (รองรับไฟล์ .kml และ .kmz ครบทุกเลเยอร์ย่อย)
import { el, clearNode } from '../utils/helpers.js';
import { parseKmlOrKmzFile } from '../utils/kmlParser.js';
import { dataService } from '../services/dataService.js';
import { showToast } from './toast.js';

export function renderImportView({ categories, onImportDone }) {
  let parsedResult = null;
  let selectedFileName = '';

  const root = el('div', { class: 'import-view' });
  const previewContainer = el('div', {});

  const fileInput = el('input', {
    type: 'file',
    id: 'kml-file-input',
    accept: '.kml,.kmz,.xml',
    class: 'visually-hidden',
  });

  const dropzone = el(
    'div',
    { class: 'kml-dropzone' },
    el('div', { class: 'kml-dropzone-icon' }, '🗺️'),
    el('h3', { style: 'margin:0 0 0.3rem;' }, 'ลากไฟล์ .KML หรือ .KMZ จาก Google My Maps มาวางที่นี่'),
    el('p', { class: 'field-hint', style: 'margin:0 0 0.9rem;' }, 'รองรับทั้งไฟล์ .kml และ .kmz (อ่านครบทุกเลเยอร์ย่อย เช่น สายตรวจ, เทศบาล-อบต., ชื่อจุด, คำอธิบาย และพิกัด)'),
    el(
      'label',
      { for: 'kml-file-input', class: 'btn btn-maroon', style: 'cursor:pointer;' },
      '📂 เลือกไฟล์ .KML / .KMZ จากเครื่อง'
    ),
    fileInput
  );

  // Drag & Drop handlers
  dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('dragover');
  });
  dropzone.addEventListener('dragleave', () => {
    dropzone.classList.remove('dragover');
  });
  dropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) await handleFile(file);
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (file) await handleFile(file);
    fileInput.value = '';
  });

  function findBestMatchingCategoryId(mapName) {
    const norm = (s) => String(s || '').trim().toLowerCase();
    const target = norm(mapName);
    if (!target) return categories[0]?.id || '__NEW__';
    const exact = categories.find((c) => norm(c.name) === target);
    if (exact) return exact.id;
    const partial = categories.find((c) => norm(c.name).includes(target) || target.includes(norm(c.name)));
    if (partial) return partial.id;
    return categories[0]?.id || '__NEW__';
  }

  async function handleFile(file) {
    try {
      selectedFileName = file.name;
      parsedResult = await parseKmlOrKmzFile(file);
      if (!parsedResult.items.length) {
        showToast('ไม่พบพิกัดจุดสถานที่ (Placemark) ในไฟล์นี้', 'error');
        parsedResult = null;
        renderPreview();
        return;
      }
      showToast(`อ่านไฟล์ "${file.name}" สำเร็จ พบ ${parsedResult.items.length} จุด`, 'success');
      renderPreview();
    } catch (err) {
      parsedResult = null;
      renderPreview();
      showToast(err?.message || 'ไม่สามารถอ่านไฟล์ KML/KMZ ได้', 'error');
    }
  }

  function renderPreview() {
    clearNode(previewContainer);
    if (!parsedResult) return;

    const bestCatId = findBestMatchingCategoryId(parsedResult.mapName);
    const targetCatSelect = el(
      'select',
      { id: 'import-target-cat' },
      el('option', { value: '__NEW__' }, `➕ สร้างหมวดหมู่ใหม่ชื่อ "${parsedResult.mapName}"`),
      categories.map((c) => el('option', { value: c.id }, `${c.icon || '📍'} ${c.name}`))
    );
    targetCatSelect.value = bestCatId;

    const skipDupCheckbox = el('input', { type: 'checkbox', id: 'import-skip-dup', checked: true });

    const importBtn = el(
      'button',
      {
        type: 'button',
        class: 'btn btn-maroon',
        onClick: async () => {
          importBtn.disabled = true;
          importBtn.textContent = '⏳ กำลังนำเข้าข้อมูล...';
          try {
            let categoryId = targetCatSelect.value;
            let categoryName = '';
            if (categoryId === '__NEW__') {
              const createdCat = await dataService.saveCategory({
                name: parsedResult.mapName,
                icon: '📍',
                color: '#2563eb',
                description: `นำเข้าจาก Google My Maps (${selectedFileName})`,
                sortOrder: categories.length + 1,
              });
              categoryId = createdCat.id;
              categoryName = createdCat.name;
            } else {
              categoryName = categories.find((c) => c.id === categoryId)?.name || categoryId;
            }

            const res = await dataService.bulkImportPlaces({
              items: parsedResult.items,
              categoryId,
              categoryName,
              fileName: selectedFileName,
              skipDuplicates: skipDupCheckbox.checked,
            });

            showToast(
              `นำเข้าสำเร็จ ${res.imported} จุด ลงในหมวด "${categoryName}"${res.skipped ? ` (ข้ามซ้ำ ${res.skipped} จุด)` : ''}`,
              'success',
              6000
            );
            parsedResult = null;
            onImportDone?.(categoryId);
          } catch (err) {
            showToast(err?.message || 'นำเข้าข้อมูลไม่สำเร็จ', 'error');
            importBtn.disabled = false;
            importBtn.textContent = `📥 ยืนยันนำเข้าทั้งหมด (${parsedResult.items.length} จุด)`;
          }
        },
      },
      `📥 ยืนยันนำเข้าทั้งหมด (${parsedResult.items.length} จุด)`
    );

    const sampleRows = parsedResult.items.slice(0, 60);

    previewContainer.appendChild(
      el(
        'section',
        { class: 'table-card', style: 'margin-top:1rem;' },
        el(
          'div',
          { class: 'import-config-box' },
          el(
            'div',
            { style: 'display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;margin-bottom:0.85rem;' },
            el(
              'div',
              {},
              el('h3', { style: 'margin:0;color:#0c2647;' }, `✅ พบข้อมูลจากไฟล์: ${selectedFileName}`),
              el(
                'p',
                { class: 'field-hint', style: 'margin:0.2rem 0 0;' },
                `ชื่อแผนที่: "${parsedResult.mapName}" • ทั้งหมด ${parsedResult.items.length} จุด • ${parsedResult.layers.length} เลเยอร์ย่อย (${parsedResult.layers.join(', ') || 'ไม่มีเลเยอร์ย่อย'})`
              )
            ),
            el(
              'button',
              {
                type: 'button',
                class: 'btn btn-outline btn-sm',
                onClick: () => {
                  parsedResult = null;
                  renderPreview();
                },
              },
              '✕ ล้างไฟล์นี้'
            )
          ),
          el(
            'div',
            { class: 'form-grid-2', style: 'align-items:end;margin-bottom:0.85rem;' },
            el(
              'div',
              { class: 'field' },
              el('label', { for: 'import-target-cat' }, 'เลือกหมวดหมู่ปลายทางที่จะนำเข้า'),
              targetCatSelect
            ),
            el(
              'label',
              { style: 'display:flex;align-items:center;gap:0.5rem;font-weight:600;min-height:46px;cursor:pointer;' },
              skipDupCheckbox,
              'ข้ามจุดที่ชื่อและพิกัดซ้ำกับที่มีอยู่แล้วในหมวดนี้'
            )
          ),
          el('div', { style: 'display:flex;justify-content:flex-end;' }, importBtn)
        ),
        el(
          'div',
          { class: 'table-toolbar' },
          el(
            'h2',
            {},
            `ตัวอย่างจุดที่จะนำเข้า (แสดง ${sampleRows.length} จาก ${parsedResult.items.length} จุด)`
          )
        ),
        el(
          'div',
          { class: 'table-wrapper', tabindex: '0' },
          el(
            'table',
            { class: 'data-table' },
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                el('th', { scope: 'col' }, '#'),
                el('th', { scope: 'col' }, 'ชื่อจุด / สถานที่'),
                el('th', { scope: 'col' }, 'เลเยอร์ย่อย (Folder)'),
                el('th', { scope: 'col' }, 'พิกัด (Lat, Lng)'),
                el('th', { scope: 'col' }, 'รายละเอียด')
              )
            ),
            el(
              'tbody',
              {},
              sampleRows.map((it, idx) =>
                el(
                  'tr',
                  {},
                  el('td', {}, String(idx + 1)),
                  el('th', { scope: 'row' }, it.name),
                  el('td', {}, it.subLayer || '-'),
                  el('td', {}, `${it.lat.toFixed(5)}, ${it.lng.toFixed(5)}`),
                  el('td', {}, it.description ? it.description.slice(0, 80) : '-')
                )
              )
            )
          )
        )
      )
    );
  }

  // คู่มือขั้นตอนการดึงข้อมูลจาก Google My Maps
  const guideCard = el(
    'section',
    { class: 'search-panel', style: 'margin-bottom:1rem;' },
    el('h2', { style: 'margin:0 0 0.65rem;color:#0c2647;' }, '📥 วิธีดึงข้อมูลเดิมจาก Google My Maps มาลงในเว็บนี้'),
    el(
      'div',
      { class: 'import-steps-grid' },
      el(
        'div',
        { class: 'import-step-card' },
        el('span', { class: 'step-num' }, '1'),
        el('strong', {}, 'เปิดแผนที่ใน Google My Maps'),
        el('p', {}, 'เข้าไปที่แผนที่ที่ต้องการ เช่น "สถานที่ที่สำคัญ", "CCTV 254 ตัว" หรือ "จุดเสี่ยง จุดล่อแหลม"')
      ),
      el(
        'div',
        { class: 'import-step-card' },
        el('span', { class: 'step-num' }, '2'),
        el('strong', {}, 'กดปุ่ม ⋮ ข้างชื่อแผนที่ → ส่งออกเป็น KML/KMZ'),
        el('p', {}, 'เลือกส่งออกทั้งแผนที่ (หรือเฉพาะเลเยอร์ที่ต้องการ) จะได้ไฟล์ .kmz หรือ .kml ลงในเครื่องทันที')
      ),
      el(
        'div',
        { class: 'import-step-card' },
        el('span', { class: 'step-num' }, '3'),
        el('strong', {}, 'อัปโหลดไฟล์ด้านล่าง & เลือกหมวดหมู่'),
        el('p', {}, 'ระบบจะอ่านชื่อจุด พิกัด คำอธิบาย และเลเยอร์ย่อย (เช่น สายตรวจ / เทศบาล-อบต.) ให้อัตโนมัติ และบันทึกประวัติผู้นำเข้าไว้ใน Audit Log')
      )
    )
  );

  root.appendChild(guideCard);
  root.appendChild(dropzone);
  root.appendChild(previewContainer);

  return root;
}
