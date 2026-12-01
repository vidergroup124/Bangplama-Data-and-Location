// หน้าผู้ดูแลระบบ (Admin): ตรวจสอบประวัติการเพิ่ม/แก้ไข/ลบข้อมูลแผนที่ของตำรวจ + จัดการรายชื่อตำรวจ สภ.บางปลาม้า
import { el, clearNode, formatThaiDateTime } from '../utils/helpers.js';
import { dataService } from '../services/dataService.js';
import { showToast } from './toast.js';
import { openConfirmDialog } from './dialogs.js';

const ACTION_LABELS = {
  PLACE_CREATE: 'เพิ่มจุดสถานที่',
  PLACE_UPDATE: 'แก้ไขจุดสถานที่',
  PLACE_DELETE: 'ลบจุดสถานที่',
  PLACE_RESTORE: 'กู้คืนจุดสถานที่',
  CATEGORY_CREATE: 'เพิ่มหมวดหมู่',
  CATEGORY_UPDATE: 'แก้ไขหมวดหมู่',
  CATEGORY_DELETE: 'ลบหมวดหมู่',
  CATEGORY_RESTORE: 'กู้คืนหมวดหมู่',
  KML_IMPORT: 'นำเข้า My Maps',
  OFFICER_UPDATE: 'จัดการตำรวจ',
};

export function renderAdminView({ logs, officers, places, categories }) {
  let subTab = 'logs';
  let logFilterAction = 'ALL';
  let logSearch = '';
  let officerSearch = '';

  const categoryById = Object.fromEntries((categories || []).map((c) => [c.id, c]));
  const root = el('div', {});
  const body = el('div', {});

  function renderSubTabs() {
    return el(
      'div',
      { class: 'admin-subtabs' },
      el(
        'button',
        {
          type: 'button',
          class: `btn ${subTab === 'logs' ? 'btn-maroon' : 'btn-outline'}`,
          onClick: () => {
            subTab = 'logs';
            renderContent();
          },
        },
        `📋 ประวัติการแก้ไขข้อมูลตำรวจ (${logs.length})`
      ),
      el(
        'button',
        {
          type: 'button',
          class: `btn ${subTab === 'officers' ? 'btn-maroon' : 'btn-outline'}`,
          onClick: () => {
            subTab = 'officers';
            renderContent();
          },
        },
        `👮 รายชื่อตำรวจที่มีสิทธิ์เข้าใช้ (${officers.length} นาย)`
      ),
      el(
        'button',
        {
          type: 'button',
          class: `btn ${subTab === 'byOfficer' ? 'btn-maroon' : 'btn-outline'}`,
          onClick: () => {
            subTab = 'byOfficer';
            renderContent();
          },
        },
        '📊 สรุปผู้ลงข้อมูลแต่ละจุดสถานที่'
      )
    );
  }

  function renderLogsSection() {
    const searchInput = el('input', {
      type: 'search',
      placeholder: 'ค้นหาชื่อตำรวจ, นามเรียกขาน, เบอร์โทร, ชื่อสถานที่ หรือหมวดหมู่...',
      value: logSearch,
    });
    const actionSelect = el(
      'select',
      { 'aria-label': 'กรองตามประเภทการกระทำ' },
      el('option', { value: 'ALL' }, 'ทุกการกระทำ'),
      Object.entries(ACTION_LABELS).map(([k, lbl]) => el('option', { value: k }, lbl))
    );
    actionSelect.value = logFilterAction;

    const tbody = el('tbody', {});

    function updateLogsTable() {
      clearNode(tbody);
      const q = logSearch.trim().toLowerCase();
      const filtered = logs.filter((l) => {
        if (logFilterAction !== 'ALL' && l.action !== logFilterAction) return false;
        if (!q) return true;
        const hay = [l.actor?.fullName, l.actor?.callsign, l.actor?.username, l.targetName, l.summary]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });

      if (!filtered.length) {
        tbody.appendChild(
          el(
            'tr',
            {},
            el(
              'td',
              { colspan: '6', style: 'text-align:center;padding:2rem;color:#64748b;' },
              'ยังไม่มีประวัติการเพิ่ม/แก้ไข/ลบข้อมูลในระบบ'
            )
          )
        );
        return;
      }

      for (const item of filtered) {
        const actor = item.actor || {};
        const canRestore = Boolean(
          item.previousSnapshot &&
            ['PLACE_DELETE', 'PLACE_UPDATE', 'CATEGORY_DELETE', 'CATEGORY_UPDATE'].includes(item.action)
        );
        const restoreBtn = canRestore
          ? el(
              'button',
              {
                type: 'button',
                class: 'btn btn-navy btn-xs',
                onClick: async () => {
                  const ok = await openConfirmDialog({
                    title: 'ยืนยันการกู้คืนข้อมูลเดิม',
                    message: `ต้องการกู้คืน "${item.targetName || '-'}" กลับเป็นสภาพก่อนที่ ${actor.fullName || '-'} จะดำเนินการเมื่อ ${formatThaiDateTime(item.timestamp)} ใช่หรือไม่?`,
                    confirmLabel: '↩️ ยืนยันกู้คืนข้อมูล',
                    danger: false,
                  });
                  if (!ok) return;
                  try {
                    await dataService.restoreFromAuditLog(item);
                    showToast(`กู้คืนข้อมูล "${item.targetName}" สำเร็จแล้ว`, 'success');
                  } catch (err) {
                    showToast(err?.message || 'กู้คืนข้อมูลไม่สำเร็จ', 'error');
                  }
                },
              },
              '↩️ กู้คืนค่าเดิม'
            )
          : el('span', { style: 'color:#94a3b8;font-size:0.82rem;' }, '-');

        tbody.appendChild(
          el(
            'tr',
            {},
            el('td', { 'data-label': 'วัน-เวลา' }, formatThaiDateTime(item.timestamp)),
            el(
              'th',
              { scope: 'row' },
              actor.fullName || '-',
              el('span', { class: 'muted-sub' }, `${actor.callsign || '-'} | บัญชี: ${actor.username || '-'}`)
            ),
            el(
              'td',
              { 'data-label': 'การดำเนินการ' },
              el('span', { class: `action-badge ${item.action}` }, ACTION_LABELS[item.action] || item.action)
            ),
            el('td', { 'data-label': 'รายการที่ถูกจัดการ' }, el('strong', {}, item.targetName || '-')),
            el('td', { 'data-label': 'รายละเอียด' }, item.summary || '-'),
            el('td', { 'data-label': 'กู้คืน' }, restoreBtn)
          )
        );
      }
    }

    searchInput.addEventListener('input', () => {
      logSearch = searchInput.value;
      updateLogsTable();
    });
    actionSelect.addEventListener('change', () => {
      logFilterAction = actionSelect.value;
      updateLogsTable();
    });
    updateLogsTable();

    const syncBtn =
      dataService.getMode() === 'firebase'
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-outline btn-sm',
              onClick: async (e) => {
                const btn = e.currentTarget;
                btn.disabled = true;
                btn.textContent = '⏳ กำลังซิงค์ข้อมูลตั้งต้น...';
                try {
                  const res = await dataService.ensureFirebaseSeededIfEmpty(true);
                  showToast(
                    `ซิงค์สำเร็จ (ตำรวจ ${res.officersSeeded}, หมวดหมู่ ${res.categoriesSeeded}, จุดตั้งต้น ${res.placesSeeded})`,
                    'success'
                  );
                } catch (err) {
                  showToast(err?.message || 'ซิงค์ไม่สำเร็จ', 'error');
                } finally {
                  btn.disabled = false;
                  btn.textContent = '☁️ ซิงค์ข้อมูลตั้งต้นขึ้น Firebase';
                }
              },
            },
            '☁️ ซิงค์ข้อมูลตั้งต้นขึ้น Firebase'
          )
        : null;

    return el(
      'div',
      {},
      el(
        'div',
        { class: 'search-panel' },
        el(
          'div',
          { style: 'display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:0.5rem;margin-bottom:0.75rem;' },
          el('h2', { style: 'margin:0;' }, '🛡️ ตรวจสอบประวัติการเพิ่ม/แก้ไขข้อมูลแผนที่ของเจ้าหน้าที่ตำรวจ'),
          syncBtn
        ),
        el('div', { class: 'search-row' }, searchInput, actionSelect)
      ),
      el(
        'section',
        { class: 'table-card' },
        el('div', { class: 'table-toolbar' }, el('h2', { id: 'audit-table-caption' }, 'บันทึกกิจกรรมล่าสุด (Audit Log)')),
        el(
          'div',
          { class: 'table-wrapper', tabindex: '0', role: 'region', 'aria-labelledby': 'audit-table-caption' },
          el(
            'table',
            { class: 'data-table' },
            el(
              'thead',
              {},
              el(
                'tr',
                {},
                el('th', { scope: 'col' }, 'วัน-เวลา'),
                el('th', { scope: 'col' }, 'เจ้าหน้าที่ตำรวจผู้ดำเนินการ'),
                el('th', { scope: 'col' }, 'การกระทำ'),
                el('th', { scope: 'col' }, 'สถานที่ / หมวดหมู่'),
                el('th', { scope: 'col' }, 'รายละเอียดการเปลี่ยนแปลง'),
                el('th', { scope: 'col' }, 'กู้คืน')
              )
            ),
            tbody
          )
        )
      )
    );
  }

  function renderByOfficerSection() {
    const modified = places.filter((p) => p.updatedBy?.role && p.updatedBy.role !== 'system');
    const list = modified.length ? modified : places.slice(0, 40);
    const tbody = el('tbody', {});

    for (const p of list) {
      const c = p.createdBy || {};
      const u = p.updatedBy || {};
      const cat = categoryById[p.categoryId];
      tbody.appendChild(
        el(
          'tr',
          {},
          el(
            'th',
            { scope: 'row' },
            p.name || '-',
            el('span', { class: 'muted-sub' }, `${cat?.icon || '📍'} ${cat?.name || '-'}`)
          ),
          el(
            'td',
            { 'data-label': 'ผู้สร้างรายการ' },
            c.fullName || '-',
            el('span', { class: 'muted-sub' }, `${c.callsign || '-'} (${c.username || '-'})`)
          ),
          el(
            'td',
            { 'data-label': 'ผู้แก้ไขล่าสุด' },
            u.fullName || '-',
            el('span', { class: 'muted-sub' }, `${u.callsign || '-'} (${u.username || '-'})`)
          ),
          el('td', { 'data-label': 'เวลาล่าสุด' }, formatThaiDateTime(p.updatedAt))
        )
      );
    }

    return el(
      'section',
      { class: 'table-card' },
      el(
        'div',
        { class: 'table-toolbar' },
        el(
          'h2',
          { id: 'by-officer-caption' },
          modified.length
            ? `จุดสถานที่ที่เจ้าหน้าที่ตำรวจเพิ่ม/ปรับปรุงข้อมูล (${modified.length} จุด)`
            : 'ยังไม่มีรายการที่แก้ไขเพิ่มเติมจากข้อมูลตั้งต้น'
        )
      ),
      el(
        'div',
        { class: 'table-wrapper', tabindex: '0', role: 'region', 'aria-labelledby': 'by-officer-caption' },
        el(
          'table',
          { class: 'data-table' },
          el(
            'thead',
            {},
            el(
              'tr',
              {},
              el('th', { scope: 'col' }, 'สถานที่ / หมวดหมู่'),
              el('th', { scope: 'col' }, 'ผู้บันทึกตั้งต้น'),
              el('th', { scope: 'col' }, 'ผู้แก้ไขล่าสุด'),
              el('th', { scope: 'col' }, 'เวลาล่าสุด')
            )
          ),
          tbody
        )
      )
    );
  }

  function renderOfficersSection() {
    const nameInput = el('input', { type: 'text', required: true, placeholder: 'เช่น ส.ต.ท.สมชาย ใจดี' });
    const phoneInput = el('input', { type: 'text', required: true, inputmode: 'numeric', placeholder: '0812345678' });
    const posInput = el('input', { type: 'text', placeholder: 'เช่น ผบ.หมู่(ป.)ฯ' });
    const callsignInput = el('input', { type: 'text', placeholder: 'เช่น ปลาม้า 2135' });
    const catSelect = el(
      'select',
      {},
      el('option', { value: 'ชั้นสัญญาบัตร' }, 'ชั้นสัญญาบัตร'),
      el('option', { value: 'ชั้นประทวน' }, 'ชั้นประทวน'),
      el('option', { value: 'ช่วยราชการ คฝ.' }, 'ช่วยราชการ คฝ.')
    );
    catSelect.value = 'ชั้นประทวน';

    const addOfficerForm = el(
      'form',
      {
        class: 'officer-form-card',
        onSubmit: async (e) => {
          e.preventDefault();
          try {
            await dataService.saveOfficer({
              fullName: nameInput.value,
              phone: phoneInput.value,
              position: posInput.value,
              callsign: callsignInput.value,
              category: catSelect.value,
              active: true,
            });
            showToast(`บันทึกบัญชีตำรวจ "${nameInput.value}" เรียบร้อยแล้ว`, 'success');
            nameInput.value = '';
            phoneInput.value = '';
            posInput.value = '';
            callsignInput.value = '';
          } catch (err) {
            showToast(err?.message || 'บันทึกไม่สำเร็จ', 'error');
          }
        },
      },
      el('h2', { style: 'margin:0 0 0.75rem;font-size:1rem;' }, '➕ เพิ่ม / อัปเดตข้าราชการตำรวจที่มีสิทธิ์เข้าสู่ระบบ'),
      el(
        'div',
        { class: 'form-grid-3', style: 'margin-bottom:0.75rem;' },
        el('div', { class: 'field' }, el('label', {}, 'ยศ ชื่อ-สกุล *'), nameInput),
        el('div', { class: 'field' }, el('label', {}, 'เบอร์โทรศัพท์ (Username) *'), phoneInput),
        el('div', { class: 'field' }, el('label', {}, 'นามเรียกขาน'), callsignInput)
      ),
      el(
        'div',
        { class: 'form-grid-3', style: 'align-items:end;' },
        el('div', { class: 'field' }, el('label', {}, 'ตำแหน่ง'), posInput),
        el('div', { class: 'field' }, el('label', {}, 'สังกัด/ระดับ'), catSelect),
        el('button', { type: 'submit', class: 'btn btn-navy' }, '💾 บันทึกรายชื่อตำรวจ')
      )
    );

    const searchInput = el('input', {
      type: 'search',
      placeholder: 'ค้นหาชื่อตำรวจ นามเรียกขาน หรือเบอร์โทรศัพท์...',
      value: officerSearch,
      style: 'max-width:360px;',
    });

    const tbody = el('tbody', {});

    function updateOfficersTable() {
      clearNode(tbody);
      const q = officerSearch.trim().toLowerCase();
      const filtered = officers.filter((o) => {
        if (!q) return true;
        return [o.fullName, o.phone, o.phoneDisplay, o.callsign, o.position, o.category]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      });

      for (const o of filtered) {
        const isActive = o.active !== false;
        tbody.appendChild(
          el(
            'tr',
            {},
            el('th', { scope: 'row' }, o.fullName || '-', el('span', { class: 'muted-sub' }, o.position || '-')),
            el('td', { 'data-label': 'นามเรียกขาน' }, o.callsign || '-'),
            el('td', { 'data-label': 'เบอร์โทรศัพท์' }, o.phoneDisplay || o.phone || '-'),
            el('td', { 'data-label': 'ระดับ' }, o.category || '-'),
            el(
              'td',
              { 'data-label': 'สถานะ' },
              el('span', { class: `status-pill ${isActive ? 'active' : 'inactive'}` }, isActive ? 'ใช้งานได้' : 'ระงับสิทธิ์')
            ),
            el(
              'td',
              { 'data-label': 'จัดการ' },
              el(
                'button',
                {
                  type: 'button',
                  class: `btn btn-xs ${isActive ? 'btn-danger-outline' : 'btn-outline'}`,
                  onClick: async () => {
                    try {
                      await dataService.toggleOfficerActive(o);
                      showToast(`${isActive ? 'ระงับสิทธิ์' : 'เปิดใช้งาน'} ${o.fullName} เรียบร้อย`, 'success');
                    } catch (err) {
                      showToast(err?.message || 'เปลี่ยนสถานะไม่สำเร็จ', 'error');
                    }
                  },
                },
                isActive ? 'ระงับสิทธิ์' : 'เปิดใช้งาน'
              )
            )
          )
        );
      }
    }

    searchInput.addEventListener('input', () => {
      officerSearch = searchInput.value;
      updateOfficersTable();
    });
    updateOfficersTable();

    return el(
      'div',
      {},
      addOfficerForm,
      el(
        'section',
        { class: 'table-card', style: 'margin-top:1rem;' },
        el('div', { class: 'table-toolbar' }, el('h2', {}, `รายชื่อข้าราชการตำรวจ (${officers.length} นาย)`), searchInput),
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
                el('th', { scope: 'col' }, 'ยศ ชื่อ-สกุล / ตำแหน่ง'),
                el('th', { scope: 'col' }, 'นามเรียกขาน'),
                el('th', { scope: 'col' }, 'เบอร์โทรศัพท์ (Username)'),
                el('th', { scope: 'col' }, 'ระดับ'),
                el('th', { scope: 'col' }, 'สถานะ'),
                el('th', { scope: 'col' }, 'จัดการ')
              )
            ),
            tbody
          )
        )
      )
    );
  }

  function renderContent() {
    clearNode(root);
    root.appendChild(renderSubTabs());
    clearNode(body);
    if (subTab === 'logs') body.appendChild(renderLogsSection());
    else if (subTab === 'officers') body.appendChild(renderOfficersSection());
    else body.appendChild(renderByOfficerSection());
    root.appendChild(body);
  }

  renderContent();
  return root;
}
