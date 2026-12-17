// หน้าตรวจสอบและค้นหาข้อมูลบุคคลวิกลจริต + ตารางรายชื่อทั้งหมด
import {
  el,
  clearNode,
  normalizeDigits,
  getColorMeta,
  getPatientStatusFlags,
  getPatientStatusLabels,
  formatThaiDateTime,
  BANGPLAMA_SUBDISTRICTS,
} from '../utils/helpers.js';
import { showToast } from './toast.js';
import logoUrl from '../assets/logo-bangplama.jpg';

export function renderSearchView({
  patients,
  isAdmin,
  searchState = {
    queryText: '',
    colorFilter: 'ALL',
    subdistrictFilter: 'ALL',
    sortMode: 'seq',
    viewMode: 'standard',
    statusGroupView: 'overview',
    includeDeceased: false,
    includeIncarcerated: false,
    includeOutsideArea: false,
  },
  onSelectDetail,
  onEditPatient,
  onDeletePatient,
  onQuickAdd,
}) {
  const getQuery = () => searchState.queryText || '';
  const setQuery = (v) => { searchState.queryText = v; };
  const getColorFilter = () => searchState.colorFilter || 'ALL';
  const setColorFilter = (v) => { searchState.colorFilter = v; };
  const getSubdistrictFilter = () => searchState.subdistrictFilter || 'ALL';
  const setSubdistrictFilter = (v) => { searchState.subdistrictFilter = v; };
  const getSortMode = () => searchState.sortMode || 'seq';
  const setSortMode = (v) => { searchState.sortMode = v; };
  const getViewMode = () => searchState.viewMode || 'standard';
  const setViewMode = (v) => { searchState.viewMode = v; };
  const getStatusGroupView = () => searchState.statusGroupView || 'overview';
  const setStatusGroupView = (v) => { searchState.statusGroupView = v; };
  const getIncludeDeceased = () => Boolean(searchState.includeDeceased);
  const setIncludeDeceased = (v) => { searchState.includeDeceased = Boolean(v); };
  const getIncludeIncarcerated = () => Boolean(searchState.includeIncarcerated);
  const setIncludeIncarcerated = (v) => { searchState.includeIncarcerated = Boolean(v); };
  const getIncludeOutsideArea = () => Boolean(searchState.includeOutsideArea);
  const setIncludeOutsideArea = (v) => { searchState.includeOutsideArea = Boolean(v); };

  const container = el('div', {});
  const statusControlCard = el('section', { class: 'status-overview-card' });
  const statsWrap = el('div', { class: 'stats-grid' });
  const verifyArea = el('div', {});
  const tableTitle = el('h2', { id: 'patients-table-caption' }, 'ทะเบียนรายชื่อบุคคลวิกลจริตทั้งหมด');
  const tableWrapper = el('div', {
    class: 'table-wrapper',
    tabindex: '0',
    role: 'region',
    'aria-labelledby': 'patients-table-caption',
  });
  const thead = el('thead', {});
  const tbody = el('tbody', {});
  const dataTable = el(
    'table',
    { class: 'data-table' },
    el('caption', {}, 'รายชื่อบุคคลวิกลจริต สภ.บางปลาม้า'),
    thead,
    tbody
  );

  const searchInput = el('input', {
    type: 'search',
    id: 'patient-search-input',
    name: 'q',
    value: getQuery(),
    placeholder: 'พิมพ์เลขบัตรประชาชน 13 หลัก หรือ ชื่อ-นามสกุล / ชื่อเล่น เพื่อตรวจสอบ...',
    autocorrect: 'off',
    autocapitalize: 'none',
    spellcheck: 'false',
    enterkeyhint: 'search',
  });

  const colorSelect = el(
    'select',
    { id: 'filter-color', 'aria-label': 'กรองตามกลุ่มสี' },
    el('option', { value: 'ALL' }, 'ทุกกลุ่มสี'),
    el('option', { value: 'แดง' }, '🔴 แดง (อันตรายสูง)'),
    el('option', { value: 'ส้ม' }, '🟠 ส้ม (เฝ้าระวัง)'),
    el('option', { value: 'เหลือง' }, '🟡 เหลือง (ติดตาม)'),
    el('option', { value: 'เขียว' }, '🟢 เขียว (ทั่วไป)'),
    el('option', { value: 'NONE' }, '⚪ ยังไม่ระบุสี')
  );
  colorSelect.value = getColorFilter();

  const allSubdistricts = Array.from(
    new Set([
      ...BANGPLAMA_SUBDISTRICTS,
      ...patients.map((p) => String(p.subdistrict || '').trim()).filter(Boolean),
    ])
  );

  const subdistrictSelect = el(
    'select',
    { id: 'filter-subdistrict', 'aria-label': 'กรองตามตำบล' },
    el('option', { value: 'ALL' }, 'ทุกตำบล'),
    ...allSubdistricts.map((sd) => el('option', { value: sd }, sd))
  );
  subdistrictSelect.value = getSubdistrictFilter();

  const sortSelect = el(
    'select',
    { id: 'sort-mode', 'aria-label': 'จัดลำดับข้อมูล' },
    el('option', { value: 'seq' }, 'เรียงตามลำดับเดิม (1, 2, 3...)'),
    el('option', { value: 'subdistrict' }, 'จัดลำดับแบ่งตามตำบล (ก-ฮ)'),
    el('option', { value: 'severity' }, 'เรียงตามระดับสี (แดง → เขียว)')
  );
  sortSelect.value = getSortMode();

  const clearBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-outline btn-sm',
      onClick: () => {
        setQuery('');
        setColorFilter('ALL');
        setSubdistrictFilter('ALL');
        setSortMode('seq');
        setStatusGroupView('overview');
        setIncludeDeceased(false);
        setIncludeIncarcerated(false);
        setIncludeOutsideArea(false);
        searchInput.value = '';
        colorSelect.value = 'ALL';
        subdistrictSelect.value = 'ALL';
        sortSelect.value = 'seq';
        updateViewToggleButtons();
        updateDisplay();
      },
    },
    'ล้างตัวกรอง'
  );

  const searchForm = el(
    'search',
    {},
    el(
      'form',
      {
        class: 'search-panel',
        onSubmit: (e) => {
          e.preventDefault();
          setQuery(searchInput.value.trim());
          updateDisplay();
        },
      },
      el('h2', {}, '🔍 ตรวจสอบรายชื่อบุคคลวิกลจริต สภ.บางปลาม้า'),
      el(
        'div',
        { class: 'search-row' },
        el(
          'div',
          { class: 'field' },
          el('label', { for: 'patient-search-input' }, 'เลขบัตรประจำตัวประชาชน หรือ ชื่อ-นามสกุล / ชื่อเล่น'),
          searchInput
        ),
        el('button', { type: 'submit', class: 'btn btn-maroon' }, '🔍 ตรวจสอบ')
      ),
      el(
        'div',
        { class: 'filter-row' },
        colorSelect,
        subdistrictSelect,
        sortSelect,
        clearBtn,
        el(
          'button',
          {
            type: 'button',
            class: 'btn btn-navy btn-sm',
            style: 'margin-inline-start: auto;',
            onClick: () => onQuickAdd(''),
          },
          '➕ เพิ่มข้อมูลบุคคลใหม่'
        )
      ),
      verifyArea
    )
  );

  searchInput.addEventListener('input', () => {
    setQuery(searchInput.value.trim());
    updateDisplay();
  });

  colorSelect.addEventListener('change', () => {
    setColorFilter(colorSelect.value);
    updateDisplay();
  });

  subdistrictSelect.addEventListener('change', () => {
    setSubdistrictFilter(subdistrictSelect.value);
    updateDisplay();
  });

  sortSelect.addEventListener('change', () => {
    setSortMode(sortSelect.value);
    updateViewToggleButtons();
    updateDisplay();
  });

  function matchesStatusScope(p) {
    const flags = getPatientStatusFlags(p);
    const groupView = getStatusGroupView();

    if (groupView === 'deceased') return flags.isDeceased;
    if (groupView === 'incarcerated') return flags.isIncarcerated;
    if (groupView === 'outside') return flags.isOutsideArea;

    // โหมดภาพรวม ('overview'): เริ่มต้นซ่อนคนตาย / ติดคุก / นอกพื้นที่ จนกว่าจะติ๊กเปิด
    if (flags.isDeceased && !getIncludeDeceased()) return false;
    if (flags.isIncarcerated && !getIncludeIncarcerated()) return false;
    if (flags.isOutsideArea && !getIncludeOutsideArea()) return false;
    return true;
  }

  function renderStatusControls() {
    clearNode(statusControlCard);

    const activeLivingCount = patients.filter((p) => getPatientStatusFlags(p).isActiveLivingInArea).length;
    const deceasedCount = patients.filter((p) => getPatientStatusFlags(p).isDeceased).length;
    const incarceratedCount = patients.filter((p) => getPatientStatusFlags(p).isIncarcerated).length;
    const outsideCount = patients.filter((p) => getPatientStatusFlags(p).isOutsideArea).length;
    const groupView = getStatusGroupView();

    const pills = [
      { id: 'overview', label: `🟢 ภาพรวมผู้มีชีวิตในพื้นที่ (${activeLivingCount} ราย)` },
      { id: 'deceased', label: `⚰️ ประวัติผู้เสียชีวิตแล้ว (${deceasedCount} ราย)` },
      { id: 'incarcerated', label: `⛓️ ผู้ติดคุกอยู่ (${incarceratedCount} ราย)` },
      { id: 'outside', label: `📍 นอกพื้นที่ สภ.บางปลาม้า (${outsideCount} ราย)` },
    ];

    const pillsRow = el(
      'div',
      { class: 'status-group-pills' },
      pills.map((pill) =>
        el(
          'button',
          {
            type: 'button',
            class: `status-pill ${groupView === pill.id ? 'active' : ''}`,
            'aria-pressed': groupView === pill.id ? 'true' : 'false',
            onClick: () => {
              setStatusGroupView(pill.id);
              updateDisplay();
            },
          },
          pill.label
        )
      )
    );

    statusControlCard.appendChild(
      el(
        'div',
        { class: 'status-overview-head' },
        el('strong', {}, '📂 เลือกดูกลุ่มสถานะผู้ป่วย'),
        el(
          'span',
          { class: 'field-hint' },
          `ยอดผู้ป่วยจิตยังมีชีวิตอยู่ในพื้นที่จริง: ${activeLivingCount} ราย (จากทั้งหมด ${patients.length} รายในฐานข้อมูล)`
        )
      )
    );
    statusControlCard.appendChild(pillsRow);

    if (groupView === 'overview') {
      const decChk = el('input', {
        type: 'checkbox',
        id: 'ov-inc-deceased',
        checked: getIncludeDeceased(),
      });
      decChk.addEventListener('change', () => {
        setIncludeDeceased(decChk.checked);
        updateDisplay();
      });

      const incChk = el('input', {
        type: 'checkbox',
        id: 'ov-inc-incarcerated',
        checked: getIncludeIncarcerated(),
      });
      incChk.addEventListener('change', () => {
        setIncludeIncarcerated(incChk.checked);
        updateDisplay();
      });

      const outChk = el('input', {
        type: 'checkbox',
        id: 'ov-inc-outside',
        checked: getIncludeOutsideArea(),
      });
      outChk.addEventListener('change', () => {
        setIncludeOutsideArea(outChk.checked);
        updateDisplay();
      });

      statusControlCard.appendChild(
        el(
          'div',
          { class: 'overview-toggles-row' },
          el('span', { class: 'overview-toggles-title' }, 'ติ๊กเปิดเพื่อดูข้อมูลรวมในภาพรวม (เริ่มต้นปิดทั้งหมด):'),
          el(
            'label',
            { for: 'ov-inc-deceased', class: 'inline-checkbox-row' },
            decChk,
            el('span', {}, `รวมข้อมูลผู้เสียชีวิต (${deceasedCount})`)
          ),
          el(
            'label',
            { for: 'ov-inc-incarcerated', class: 'inline-checkbox-row' },
            incChk,
            el('span', {}, `รวมข้อมูลผู้ติดคุกอยู่ (${incarceratedCount})`)
          ),
          el(
            'label',
            { for: 'ov-inc-outside', class: 'inline-checkbox-row' },
            outChk,
            el('span', {}, `รวมข้อมูลผู้อยู่นอกพื้นที่ (${outsideCount})`)
          )
        )
      );
    }
  }

  function renderStats(scopedPatients) {
    clearNode(statsWrap);
    const total = scopedPatients.length;
    const redCount = scopedPatients.filter((p) => p.colorGroup === 'แดง').length;
    const orangeCount = scopedPatients.filter((p) => p.colorGroup === 'ส้ม').length;
    const yellowCount = scopedPatients.filter((p) => p.colorGroup === 'เหลือง').length;
    const greenCount = scopedPatients.filter((p) => p.colorGroup === 'เขียว').length;

    const groupView = getStatusGroupView();
    const totalLabel =
      groupView === 'deceased'
        ? 'ผู้เสียชีวิตแล้วทั้งหมด'
        : groupView === 'incarcerated'
          ? 'ผู้ติดคุกอยู่ทั้งหมด'
          : groupView === 'outside'
            ? 'อยู่นอกพื้นที่ทั้งหมด'
            : !getIncludeDeceased() && !getIncludeIncarcerated() && !getIncludeOutsideArea()
              ? 'ผู้ยังมีชีวิตในพื้นที่'
              : 'รายชื่อตามตัวกรองภาพรวม';

    const cards = [
      { key: 'ALL', label: totalLabel, val: total, cls: '' },
      { key: 'แดง', label: '🔴 กลุ่มสีแดง (อันตราย)', val: redCount, cls: 'red' },
      { key: 'ส้ม', label: '🟠 กลุ่มสีส้ม (เฝ้าระวัง)', val: orangeCount, cls: 'orange' },
      { key: 'เหลือง', label: '🟡 กลุ่มสีเหลือง (ติดตาม)', val: yellowCount, cls: 'yellow' },
      { key: 'เขียว', label: '🟢 กลุ่มสีเขียว (ทั่วไป)', val: greenCount, cls: 'green' },
    ];

    const activeColor = getColorFilter();
    for (const c of cards) {
      statsWrap.appendChild(
        el(
          'button',
          {
            type: 'button',
            class: `stat-card ${c.cls} ${activeColor === c.key ? 'active' : ''}`,
            onClick: () => {
              setColorFilter(c.key);
              colorSelect.value = c.key;
              updateDisplay();
            },
          },
          el('span', { class: 'stat-label' }, c.label),
          el('span', { class: 'stat-value' }, `${c.val} ราย`)
        )
      );
    }
  }

  function parseMooNumber(moo) {
    const m = String(moo || '').match(/\d+/);
    return m ? Number(m[0]) : 9999;
  }

  function getSubdistrictGroupName(p) {
    const sd = String(p?.subdistrict || '').trim();
    return sd || 'ไม่ระบุตำบล';
  }

  function sortPatients(list) {
    const sortMode = getSortMode();
    const copy = [...list];
    if (sortMode === 'subdistrict') {
      copy.sort((a, b) => {
        const sa = String(a.subdistrict || '').trim();
        const sb = String(b.subdistrict || '').trim();
        if (!sa && sb) return 1;
        if (sa && !sb) return -1;
        const cmpSd = sa.localeCompare(sb, 'th');
        if (cmpSd !== 0) return cmpSd;
        const cmpMoo = parseMooNumber(a.moo) - parseMooNumber(b.moo);
        if (cmpMoo !== 0) return cmpMoo;
        return Number(a.seqNo || 999999) - Number(b.seqNo || 999999);
      });
    } else if (sortMode === 'severity') {
      const rank = { 'แดง': 1, 'ส้ม': 2, 'เหลือง': 3, 'เขียว': 4, 'ทดสอบ': 5, '': 6 };
      copy.sort((a, b) => {
        const ra = rank[String(a.colorGroup || '').trim()] ?? 6;
        const rb = rank[String(b.colorGroup || '').trim()] ?? 6;
        if (ra !== rb) return ra - rb;
        return Number(a.seqNo || 999999) - Number(b.seqNo || 999999);
      });
    } else {
      copy.sort((a, b) => Number(a.seqNo || 999999) - Number(b.seqNo || 999999));
    }
    return copy;
  }

  function matchesSearchCriteria(p) {
    const queryText = getQuery();
    const colorFilter = getColorFilter();
    const subdistrictFilter = getSubdistrictFilter();
    const q = queryText.trim().toLowerCase();
    const qDigits = normalizeDigits(queryText);

    if (colorFilter === 'NONE') {
      if (p.colorGroup && p.colorGroup.trim()) return false;
    } else if (colorFilter !== 'ALL') {
      if ((p.colorGroup || '').trim() !== colorFilter) return false;
    }

    if (subdistrictFilter !== 'ALL') {
      if (String(p.subdistrict || '').trim() !== subdistrictFilter) return false;
    }

    if (!q) return true;

    const nameMatch = (p.fullName || '').toLowerCase().includes(q);
    const nickMatch = (p.nickname || '').toLowerCase().includes(q);
    const addrMatch = [p.addressNo, p.moo, p.subdistrict, p.note]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(q);
    const idMatch = qDigits.length >= 3 && (p.nationalIdDigits || normalizeDigits(p.nationalId)).includes(qDigits);

    return nameMatch || nickMatch || idMatch || addrMatch;
  }

  function filterPatients() {
    const matched = patients.filter((p) => matchesStatusScope(p) && matchesSearchCriteria(p));
    return sortPatients(matched);
  }

  function findHiddenStatusMatches() {
    const queryText = getQuery();
    if (!queryText || queryText.length < 2) return [];
    return patients.filter((p) => !matchesStatusScope(p) && matchesSearchCriteria(p));
  }

  function renderVerifyBanner(filtered) {
    clearNode(verifyArea);
    const queryText = getQuery();
    if (!queryText || queryText.length < 2) return;

    const hiddenMatches = findHiddenStatusMatches();

    if (filtered.length > 0) {
      const box = el(
        'div',
        { class: 'verify-box found', role: 'status' },
        el('h3', {}, `⚠️ พบข้อมูลในรายชื่อที่แสดงอยู่ จำนวน ${filtered.length} รายการ`),
        el(
          'div',
          { class: 'verify-cards' },
          filtered.slice(0, 5).map((p) => {
            const cm = getColorMeta(p.colorGroup);
            const sBadges = getPatientStatusLabels(p);
            const addr = [p.addressNo, p.moo, p.subdistrict, p.district].filter(Boolean).join(' ');
            return el(
              'div',
              { class: 'verify-hit-card' },
              el(
                'div',
                {},
                el('strong', {}, p.fullName || '-'),
                p.nickname ? el('span', { class: 'muted-sub', style: 'display:inline;margin-inline-start:6px;' }, `(${p.nickname})`) : null,
                ' ',
                el('span', { class: `color-badge ${cm.key}` }, cm.label),
                ...sBadges.map((b) => el('span', { class: `status-badge ${b.key}`, style: 'margin-inline-start:4px;' }, b.text)),
                el('div', { class: 'muted-sub' }, `เลขบัตร ปชช.: ${p.nationalId || '-'} | อายุ: ${p.age ? `${p.age} ปี` : '-'} | ที่อยู่: ${addr || '-'}`),
                p.note ? el('div', { style: 'font-size:0.84rem;color:#b91c1c;margin-top:2px;' }, `หมายเหตุ: ${p.note}`) : null,
                isAdmin && p.updatedBy
                  ? el(
                      'div',
                      { style: 'font-size:0.8rem;color:#1e40af;margin-top:2px;' },
                      `ผู้บันทึก/แก้ไขล่าสุด: ${p.updatedBy.fullName} (${p.updatedBy.callsign || '-'}) • ${formatThaiDateTime(p.updatedAt)}`
                    )
                  : null
              ),
              el(
                'div',
                { class: 'table-actions' },
                el('button', { type: 'button', class: 'btn btn-outline btn-sm', onClick: () => onSelectDetail(p) }, 'ดูข้อมูล'),
                el('button', { type: 'button', class: 'btn btn-navy btn-sm', onClick: () => onEditPatient(p) }, 'แก้ไข')
              )
            );
          })
        )
      );
      verifyArea.appendChild(box);
    } else {
      verifyArea.appendChild(
        el(
          'div',
          { class: 'verify-box not-found', role: 'status' },
          el('h3', {}, `✅ ไม่พบ "${queryText}" ในกลุ่มข้อมูลที่กำลังแสดง`),
          el(
            'div',
            { style: 'display:flex;flex-wrap:wrap;gap:0.65rem;align-items:center;' },
            el('span', { style: 'font-size:0.9rem;' }, 'หากต้องการบันทึกบุคคลนี้เข้าสู่ระบบฐานข้อมูลโรงพัก สามารถกดปุ่มด้านข้างได้ทันที'),
            el(
              'button',
              {
                type: 'button',
                class: 'btn btn-maroon btn-sm',
                onClick: () => onQuickAdd(queryText),
              },
              '➕ เพิ่มบุคคลนี้เข้าระบบ'
            )
          )
        )
      );
    }

    if (hiddenMatches.length > 0) {
      verifyArea.appendChild(
        el(
          'div',
          { class: 'alert-banner warning', style: 'margin-top:0.65rem;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:0.5rem;' },
          el(
            'span',
            {},
            `ℹ️ พบในประวัติกลุ่มอื่นที่ปิดการแสดงผลอยู่อีก ${hiddenMatches.length} รายการ: `,
            hiddenMatches
              .slice(0, 3)
              .map((m) => {
                const tags = getPatientStatusLabels(m).map((t) => t.text).join(', ');
                return `${m.fullName} (${tags})`;
              })
              .join(' | ')
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'btn btn-outline btn-sm',
              onClick: () => {
                setStatusGroupView('overview');
                setIncludeDeceased(true);
                setIncludeIncarcerated(true);
                setIncludeOutsideArea(true);
                updateDisplay();
              },
            },
            '👁️ เปิดดูรวมทุกสถานะ'
          )
        )
      );
    }
  }

  const groupBySubdistrictBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-outline btn-sm',
      onClick: () => {
        const nextMode = getSortMode() === 'subdistrict' ? 'seq' : 'subdistrict';
        setSortMode(nextMode);
        sortSelect.value = nextMode;
        updateViewToggleButtons();
        updateDisplay();
      },
    },
    '🏘️ แบ่งตามตำบล'
  );

  const standardViewBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-maroon btn-sm',
      onClick: () => {
        setViewMode('standard');
        updateViewToggleButtons();
        updateDisplay();
      },
    },
    '📋 มุมมองปกติ'
  );

  const excelViewBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-outline btn-sm',
      onClick: () => {
        setViewMode('excel');
        updateViewToggleButtons();
        updateDisplay();
      },
    },
    '📊 มุมมองแบบ Excel'
  );

  const exportExcelBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-excel btn-sm',
      onClick: async () => {
        const filtered = filterPatients();
        if (!filtered.length) {
          showToast('ไม่มีข้อมูลสำหรับส่งออก', 'error');
          return;
        }
        exportExcelBtn.disabled = true;
        exportExcelBtn.textContent = '⏳ กำลังสร้างไฟล์ Excel...';
        try {
          const XLSX = await import('xlsx');
          const sortMode = getSortMode();
          let currentSd = '';
          let subIdx = 0;
          const rows = filtered.map((p, idx) => {
            const sdName = getSubdistrictGroupName(p);
            if (sdName !== currentSd) {
              currentSd = sdName;
              subIdx = 1;
            } else {
              subIdx += 1;
            }
            const statusText = getPatientStatusLabels(p).map((b) => b.text).join(', ') || 'ยังมีชีวิตในพื้นที่';
            const row = {
              'ลำดับ': sortMode === 'subdistrict' ? subIdx : (p.seqNo || idx + 1),
              ...(sortMode === 'subdistrict' ? { 'ลำดับเดิม': p.seqNo || idx + 1 } : {}),
              'ชื่อ-นามสกุล ผู้ป่วย': p.fullName || '',
              'สถานะปัจจุบัน': statusText,
              'อายุ (ปี)': p.age || '',
              'วินิจฉัยโรค': p.diagnosis || '',
              'รหัส': p.diagnosisCode || '',
              'เลขบัตรประจำตัวประชาชน': p.nationalId || '',
              'ปี พ.ศ. ที่เริ่มเป็น': p.startYearBE || '',
              'ที่อยู่ (บ้านเลขที่)': p.addressNo || '',
              'หมู่': p.moo || '',
              'ตำบล': p.subdistrict || '',
              'อำเภอ': p.district || '',
              'จังหวัด': p.province || '',
              'กลุ่มสี': p.colorGroup || '',
              'ชื่อเล่น': p.nickname || '',
              'หมายเหตุ': p.note || '',
              'พิกัด GPS': p.gps ? `${Number(p.gps.lat).toFixed(6)}, ${Number(p.gps.lng).toFixed(6)}` : '',
              'จำนวนภาพถ่าย': p.photos?.length || 0,
            };
            if (isAdmin) {
              const actor = p.updatedBy || p.createdBy;
              row['ผู้บันทึก/แก้ไขล่าสุด'] = actor?.fullName ? `${actor.fullName} (${actor.callsign || '-'})` : '';
              row['เวลาอัปเดตล่าสุด'] = p.updatedAt ? formatThaiDateTime(p.updatedAt) : '';
            }
            return row;
          });

          const ws = XLSX.utils.json_to_sheet(rows);
          ws['!cols'] = [
            { wch: 12 }, { wch: 28 }, { wch: 10 }, { wch: 14 }, { wch: 8 },
            { wch: 20 }, { wch: 16 }, { wch: 16 }, { wch: 8 }, { wch: 16 },
            { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 12 }, { wch: 28 },
            { wch: 22 }, { wch: 14 },
            ...(isAdmin ? [{ wch: 28 }, { wch: 20 }] : []),
          ];
          const wb = XLSX.utils.book_new();
          XLSX.utils.book_append_sheet(wb, ws, 'บุคคลวิกลจริต สภ.บางปลาม้า');
          const dateStr = new Date().toISOString().slice(0, 10);
          XLSX.writeFile(wb, `ทะเบียนบุคคลวิกลจริต_สภ_บางปลาม้า_${dateStr}.xlsx`);
          showToast(`ดาวน์โหลดไฟล์ Excel (${filtered.length} รายการ) สำเร็จแล้ว`, 'success');
        } catch (err) {
          showToast(`ไม่สามารถสร้างไฟล์ Excel ได้: ${err?.message || err}`, 'error');
        } finally {
          exportExcelBtn.disabled = false;
          exportExcelBtn.textContent = '📥 ดาวน์โหลด Excel (.xlsx)';
        }
      },
    },
    '📥 ดาวน์โหลด Excel (.xlsx)'
  );

  const exportPdfBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-pdf btn-sm',
      onClick: () => {
        const filtered = filterPatients();
        if (!filtered.length) {
          showToast('ไม่มีข้อมูลสำหรับสร้างไฟล์ PDF', 'error');
          return;
        }
        const printSheet = document.getElementById('print-sheet');
        if (!printSheet) return;
        clearNode(printSheet);

        const nowText = formatThaiDateTime(new Date().toISOString());
        const colorFilter = getColorFilter();
        const subdistrictFilter = getSubdistrictFilter();
        const queryText = getQuery();
        const filterSummary = [
          colorFilter !== 'ALL' ? `กลุ่มสี: ${colorFilter === 'NONE' ? 'ไม่ระบุ' : colorFilter}` : null,
          subdistrictFilter !== 'ALL' ? `พื้นที่: ${subdistrictFilter}` : null,
          getSortMode() === 'subdistrict' ? 'จัดลำดับแบ่งตามตำบล' : null,
          getSortMode() === 'severity' ? 'เรียงตามระดับความรุนแรง' : null,
          queryText ? `คำค้น: "${queryText}"` : null,
        ]
          .filter(Boolean)
          .join(' | ');

        const header = el(
          'div',
          { class: 'print-header' },
          el('img', { src: logoUrl, alt: 'ตรา สภ.บางปลาม้า', class: 'print-logo' }),
          el(
            'div',
            { class: 'print-title-block' },
            el('h1', {}, 'ทะเบียนข้อมูลบุคคลวิกลจริต — สถานีตำรวจภูธรบางปลาม้า จังหวัดสุพรรณบุรี'),
            el(
              'p',
              {},
              `จำนวน ${filtered.length} รายการ | พิมพ์เมื่อ: ${nowText}${filterSummary ? ` | ตัวกรอง: ${filterSummary}` : ''}`
            )
          )
        );

        const pCols = [
          'ลำดับ', 'ชื่อ-นามสกุล ผู้ป่วย', 'อายุ', 'วินิจฉัย/รหัส',
          'เลขบัตรประชาชน', 'ปี พ.ศ.', 'ที่อยู่', 'กลุ่มสี', 'ชื่อเล่น', 'หมายเหตุ', 'GPS',
        ];
        const pHead = el('thead', {}, el('tr', {}, pCols.map((c) => el('th', {}, c))));
        const sortMode = getSortMode();
        const printRows = [];
        const pSdTotals = {};
        if (sortMode === 'subdistrict') {
          for (const item of filtered) {
            const sdName = getSubdistrictGroupName(item);
            pSdTotals[sdName] = (pSdTotals[sdName] || 0) + 1;
          }
        }
        let pCurrentGroup = null;
        let pGroupIndex = 0;

        filtered.forEach((p, idx) => {
          if (sortMode === 'subdistrict') {
            const sdName = getSubdistrictGroupName(p);
            if (sdName !== pCurrentGroup) {
              pCurrentGroup = sdName;
              pGroupIndex = 0;
              printRows.push(
                el(
                  'tr',
                  { class: 'print-group-row' },
                  el('td', { colspan: '11' }, `${sdName} (${pSdTotals[sdName]} รายการ)`)
                )
              );
            }
            pGroupIndex += 1;
          }
          const cm = getColorMeta(p.colorGroup);
          const rowCls = cm.key === 'red' ? 'row-red' : cm.key === 'orange' ? 'row-orange' : cm.key === 'yellow' ? 'row-yellow' : cm.key === 'green' ? 'row-green' : '';
          const addr = [p.addressNo, p.moo, p.subdistrict, p.district, p.province].filter(Boolean).join(' ');
          const diag = [p.diagnosis, p.diagnosisCode].filter(Boolean).join(' / ');
          const gpsText = p.gps ? `${Number(p.gps.lat).toFixed(5)}, ${Number(p.gps.lng).toFixed(5)}` : '-';
          const seqLabel = sortMode === 'subdistrict' ? `${pGroupIndex}` : String(p.seqNo || idx + 1);
          const noteAndStatus = [
            ...getPatientStatusLabels(p).map((b) => b.text),
            p.note || '',
          ]
            .filter(Boolean)
            .join(' | ');
          printRows.push(
            el(
              'tr',
              { class: rowCls },
              el('td', { style: 'text-align:center;' }, seqLabel),
              el('td', { style: 'font-weight:600;' }, p.fullName || '-'),
              el('td', {}, p.age ? `${p.age} ปี` : '-'),
              el('td', {}, diag || '-'),
              el('td', {}, p.nationalId || '-'),
              el('td', {}, p.startYearBE || '-'),
              el('td', {}, addr || '-'),
              el('td', { style: 'font-weight:700;' }, p.colorGroup || '-'),
              el('td', {}, p.nickname || '-'),
              el('td', {}, noteAndStatus || '-'),
              el('td', {}, gpsText)
            )
          );
        });

        const pBody = el('tbody', {}, printRows);

        printSheet.appendChild(header);
        printSheet.appendChild(el('table', { class: 'print-table' }, pHead, pBody));

        const cleanup = () => {
          clearNode(printSheet);
          window.removeEventListener('afterprint', cleanup);
        };
        window.addEventListener('afterprint', cleanup);
        window.print();
      },
    },
    '📄 ดาวน์โหลด PDF'
  );

  function updateViewToggleButtons() {
    const viewMode = getViewMode();
    const isGrouped = getSortMode() === 'subdistrict';
    groupBySubdistrictBtn.className = `btn btn-sm ${isGrouped ? 'btn-navy' : 'btn-outline'}`;
    groupBySubdistrictBtn.setAttribute('aria-pressed', isGrouped ? 'true' : 'false');
    standardViewBtn.className = `btn btn-sm ${viewMode === 'standard' ? 'btn-maroon' : 'btn-outline'}`;
    excelViewBtn.className = `btn btn-sm ${viewMode === 'excel' ? 'btn-maroon' : 'btn-outline'}`;
  }

  function renderTableHeader() {
    clearNode(thead);
    if (getViewMode() === 'excel') {
      const excelCols = [
        'ลำดับ', 'ชื่อ-นามสกุล ผู้ป่วย', 'อายุ', 'วินิจฉัยโรค', 'รหัส',
        'เลขบัตรประจำตัวประชาชน', 'ปี พ.ศ. ที่เริ่มเป็น', 'บ้านเลขที่', 'หมู่',
        'ตำบล', 'อำเภอ', 'จังหวัด', 'กลุ่มสี', 'ชื่อเล่น', 'หมายเหตุ', 'พิกัด GPS', 'ภาพถ่าย',
      ];
      if (isAdmin) excelCols.push('ผู้บันทึกล่าสุด');
      excelCols.push('จัดการ');

      const colLettersRow = el(
        'tr',
        { class: 'excel-col-letters' },
        excelCols.map((_, idx) => el('th', { scope: 'col' }, String.fromCharCode(65 + idx)))
      );
      const headerRow = el(
        'tr',
        {},
        excelCols.map((title) => el('th', { scope: 'col' }, title))
      );
      thead.appendChild(colLettersRow);
      thead.appendChild(headerRow);
    } else {
      const headCols = [
        el('th', { scope: 'col' }, 'ลำดับ'),
        el('th', { scope: 'col' }, 'ชื่อ-นามสกุล ผู้ป่วย'),
        el('th', { scope: 'col' }, 'เลขบัตรประจำตัวประชาชน'),
        el('th', { scope: 'col' }, 'อายุ'),
        el('th', { scope: 'col' }, 'ที่อยู่'),
        el('th', { scope: 'col' }, 'กลุ่มสี'),
        el('th', { scope: 'col' }, 'หมายเหตุ'),
      ];
      if (isAdmin) {
        headCols.push(el('th', { scope: 'col' }, 'ผู้บันทึกล่าสุด'));
      }
      headCols.push(el('th', { scope: 'col' }, 'จัดการ'));
      thead.appendChild(el('tr', {}, ...headCols));
    }
  }

  function updateDisplay() {
    renderStatusControls();
    const scopedPatients = patients.filter((p) => matchesStatusScope(p));
    renderStats(scopedPatients);
    const viewMode = getViewMode();
    const sortMode = getSortMode();
    const filtered = filterPatients();
    renderVerifyBanner(filtered);

    const groupView = getStatusGroupView();
    const groupLabel =
      groupView === 'deceased'
        ? 'ประวัติผู้เสียชีวิตแล้ว'
        : groupView === 'incarcerated'
          ? 'ผู้ติดคุกอยู่'
          : groupView === 'outside'
            ? 'อยู่นอกพื้นที่ สภ.บางปลาม้า'
            : 'ทะเบียนรายชื่อบุคคลวิกลจริต';
    const sortLabel = sortMode === 'subdistrict' ? ' • จัดลำดับแบ่งตามตำบล' : sortMode === 'severity' ? ' • เรียงตามระดับสี' : '';
    tableTitle.textContent = `${groupLabel} (แสดง ${filtered.length} จาก ${scopedPatients.length} รายการในกลุ่มนี้${sortLabel})`;

    dataTable.className = viewMode === 'excel' ? 'data-table excel-mode' : 'data-table';
    tableWrapper.className = viewMode === 'excel' ? 'table-wrapper excel-wrapper' : 'table-wrapper';
    renderTableHeader();

    clearNode(tbody);
    const colSpan = viewMode === 'excel' ? (isAdmin ? 19 : 18) : (isAdmin ? 8 : 7);
    if (!filtered.length) {
      tbody.appendChild(
        el(
          'tr',
          {},
          el('td', { colspan: String(colSpan), style: 'text-align:center;padding:2rem;color:#64748b;' }, 'ไม่พบข้อมูลตามเงื่อนไขที่ค้นหา')
        )
      );
      return;
    }

    // นับจำนวนแต่ละตำบลล่วงหน้าสำหรับแสดงหัวข้อกลุ่มเมื่อเลือกจัดลำดับแบ่งตามตำบล
    const sdTotals = {};
    if (sortMode === 'subdistrict') {
      for (const item of filtered) {
        const sdName = getSubdistrictGroupName(item);
        sdTotals[sdName] = (sdTotals[sdName] || 0) + 1;
      }
    }

    let currentGroup = null;
    let groupIndex = 0;

    for (const p of filtered) {
      if (sortMode === 'subdistrict') {
        const sdName = getSubdistrictGroupName(p);
        if (sdName !== currentGroup) {
          currentGroup = sdName;
          groupIndex = 0;
          tbody.appendChild(
            el(
              'tr',
              { class: 'subdistrict-group-row' },
              el(
                'td',
                { colspan: String(colSpan) },
                el(
                  'div',
                  { class: 'subdistrict-group-header' },
                  el('span', {}, `🏘️ ${sdName}`),
                  el('span', { class: 'subdistrict-group-count' }, `${sdTotals[sdName]} รายการ`)
                )
              )
            )
          );
        }
        groupIndex += 1;
      }

      const cm = getColorMeta(p.colorGroup);
      const statusBadges = getPatientStatusLabels(p);
      const rowCls = cm.key === 'red' ? 'row-red' : cm.key === 'orange' ? 'row-orange' : cm.key === 'yellow' ? 'row-yellow' : cm.key === 'green' ? 'row-green' : '';
      const photoCount = p.photos?.length || 0;

      if (viewMode === 'excel') {
        const gpsText = p.gps ? `${Number(p.gps.lat).toFixed(5)}, ${Number(p.gps.lng).toFixed(5)}` : '';
        const seqDisplay = sortMode === 'subdistrict'
          ? `${groupIndex}${p.seqNo ? ` (#${p.seqNo})` : ''}`
          : (p.seqNo ? String(p.seqNo) : '-');
        const noteParts = [...statusBadges.map((b) => b.text), p.note || ''].filter(Boolean).join(' | ');
        const cells = [
          el('td', { class: 'excel-num' }, seqDisplay),
          el('th', { scope: 'row' }, p.fullName || '-'),
          el('td', {}, p.age || '-'),
          el('td', {}, p.diagnosis || '-'),
          el('td', {}, p.diagnosisCode || '-'),
          el('td', { class: 'excel-mono' }, p.nationalId || '-'),
          el('td', {}, p.startYearBE || '-'),
          el('td', {}, p.addressNo || '-'),
          el('td', {}, p.moo || '-'),
          el('td', {}, p.subdistrict || '-'),
          el('td', {}, p.district || '-'),
          el('td', {}, p.province || '-'),
          el('td', {}, p.colorGroup ? el('span', { class: `color-badge ${cm.key}` }, cm.short) : '-'),
          el('td', {}, p.nickname || '-'),
          el('td', {}, noteParts || '-'),
          el('td', { class: 'excel-mono' }, gpsText || '-'),
          el('td', {}, photoCount > 0 ? `${photoCount} ภาพ` : '-'),
        ];
        if (isAdmin) {
          const actor = p.updatedBy || p.createdBy;
          cells.push(el('td', {}, actor?.fullName ? `${actor.fullName} (${actor.callsign || '-'})` : '-'));
        }
        cells.push(
          el(
            'td',
            {},
            el(
              'div',
              { class: 'table-actions' },
              el('button', { type: 'button', class: 'btn btn-outline btn-sm', onClick: () => onSelectDetail(p) }, 'ดู'),
              el('button', { type: 'button', class: 'btn btn-navy btn-sm', onClick: () => onEditPatient(p) }, 'แก้ไข')
            )
          )
        );
        tbody.appendChild(el('tr', { class: rowCls }, ...cells));
      } else {
        const addr = [p.addressNo, p.moo, p.subdistrict].filter(Boolean).join(' ');
        const seqCell = sortMode === 'subdistrict'
          ? el(
              'td',
              { 'data-label': 'ลำดับ' },
              el('strong', {}, String(groupIndex)),
              p.seqNo ? el('span', { class: 'muted-sub' }, `เดิม #${p.seqNo}`) : null
            )
          : el('td', { 'data-label': 'ลำดับ' }, p.seqNo ? String(p.seqNo) : '-');
        const cells = [
          seqCell,
          el(
            'th',
            { scope: 'row' },
            p.fullName || '-',
            p.nickname ? el('span', { class: 'muted-sub' }, `ชื่อเล่น: ${p.nickname}`) : null,
            statusBadges.length
              ? el(
                  'div',
                  { class: 'status-badges-wrap', style: 'margin-top:3px;' },
                  statusBadges.map((b) => el('span', { class: `status-badge ${b.key}` }, b.text))
                )
              : null,
            photoCount > 0 || p.gps
              ? el('span', { class: 'muted-sub' }, `${photoCount > 0 ? `📷 ${photoCount} ` : ''}${p.gps ? '📍 มีพิกัด GPS' : ''}`)
              : null
          ),
          el('td', { 'data-label': 'เลขบัตร ปชช.' }, p.nationalId || '-'),
          el('td', { 'data-label': 'อายุ' }, p.age ? `${p.age} ปี` : '-'),
          el('td', { 'data-label': 'ที่อยู่' }, addr || '-'),
          el('td', { 'data-label': 'กลุ่มสี' }, el('span', { class: `color-badge ${cm.key}` }, cm.short)),
          el('td', { 'data-label': 'หมายเหตุ' }, p.note || '-'),
        ];

        if (isAdmin) {
          const actor = p.updatedBy || p.createdBy;
          cells.push(
            el(
              'td',
              { 'data-label': 'ผู้บันทึกล่าสุด' },
              actor?.fullName || '-',
              actor?.callsign ? el('span', { class: 'muted-sub' }, `${actor.callsign} (${actor.username})`) : null
            )
          );
        }

        cells.push(
          el(
            'td',
            { 'data-label': 'จัดการ' },
            el(
              'div',
              { class: 'table-actions' },
              el('button', { type: 'button', class: 'btn btn-outline btn-sm', onClick: () => onSelectDetail(p) }, 'ดู'),
              el('button', { type: 'button', class: 'btn btn-navy btn-sm', onClick: () => onEditPatient(p) }, 'แก้ไข'),
              el('button', { type: 'button', class: 'btn btn-danger-outline btn-sm', onClick: () => onDeletePatient(p) }, 'ลบ')
            )
          )
        );

        tbody.appendChild(el('tr', { class: rowCls }, ...cells));
      }
    }
  }

  tableWrapper.appendChild(dataTable);

  const tableCard = el(
    'section',
    { class: 'table-card' },
    el(
      'div',
      { class: 'table-toolbar' },
      tableTitle,
      el(
        'div',
        { class: 'toolbar-actions' },
        groupBySubdistrictBtn,
        standardViewBtn,
        excelViewBtn,
        exportExcelBtn,
        exportPdfBtn
      )
    ),
    tableWrapper
  );

  container.appendChild(statusControlCard);
  container.appendChild(statsWrap);
  container.appendChild(searchForm);
  container.appendChild(tableCard);

  updateViewToggleButtons();
  updateDisplay();
  return container;
}
