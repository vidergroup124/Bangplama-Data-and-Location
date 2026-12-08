// หน้าจอแผนที่หลัก (Interactive Leaflet Map + ตัวกรองหมวดหมู่ 14 หมวด + ปักหมุดเพิ่มจุด + รายการสถานที่)
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import * as XLSX from 'xlsx';
import {
  el,
  clearNode,
  BANGPLAMA_CENTER,
  buildGoogleMapsUrl,
  formatThaiDateTime,
} from '../utils/helpers.js';
import { exportPlacesToKml } from '../utils/kmlParser.js';
import { openPdfExportDialog } from './dialogs.js';
import { showToast } from './toast.js';
import logoUrl from '../assets/logo-bangplama.jpg';

function createPinIcon(color, iconText, hasPhotos) {
  const safeColor = color || '#2563eb';
  const badgeHtml = hasPhotos ? `<span class="pin-photo-dot" title="มีภาพถ่ายสถานที่จริง">📷</span>` : '';
  return L.divIcon({
    className: 'bpm-custom-pin-wrap',
    html: `<div class="bpm-pin" style="--pin-color:${safeColor};"><span class="bpm-pin-emoji">${iconText || '📍'}</span>${badgeHtml}</div>`,
    iconSize: [34, 42],
    iconAnchor: [17, 40],
    popupAnchor: [0, -36],
  });
}

function downloadBlob(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function renderMapView({
  categories,
  places,
  mapState,
  onSelectPlaceDetail,
  onAddPlace,
  onEditPlace,
  onDeletePlace,
  onAddCategory,
  onEditCategory,
  onDeleteCategory,
  onGoImport,
}) {
  const categoryById = Object.fromEntries(categories.map((c) => [c.id, c]));

  // เริ่มต้นปิดทุกหมวดไว้ก่อน เพื่อไม่ให้โหลดหมุดจำนวนมากพร้อมกันจนค้าง (ผู้ใช้เลือกเปิดเฉพาะหมวดที่ต้องการดูได้)
  if (!mapState.initializedCategories && categories.length) {
    mapState.visibleCategoryIds = new Set();
    mapState.initializedCategories = true;
  }

  let mapInstance = null;
  let markerLayerGroup = null;
  let markersByPlaceId = new Map();
  let baseLayers = null;
  let currentBaseLayerKey = mapState.baseLayer || 'hybrid';
  let pinModeActive = false;

  const root = el('div', { class: 'map-workspace' });

  // =========================================================================
  // Left Sidebar: หมวดหมู่แผนที่ + ค้นหา + จัดการหมวด
  // =========================================================================
  const searchInput = el('input', {
    type: 'search',
    placeholder: '🔍 ค้นหาชื่อสถานที่แล้วกด Enter...',
    enterkeyhint: 'search',
    value: mapState.searchText || '',
    class: 'map-search-input',
  });

  const subLayerSelect = el('select', { 'aria-label': 'กรองตามกลุ่มย่อย/เลเยอร์' });
  const categoryListNode = el('div', { class: 'category-list' });
  const countSummaryNode = el('div', { class: 'map-summary-pill' }, '');
  const pinModeBanner = el(
    'div',
    { class: 'pin-mode-banner', hidden: true },
    '📌 โหมดปักหมุดเปิดอยู่ — คลิกตำแหน่งใดก็ได้บนแผนที่เพื่อเพิ่มจุดสถานที่ใหม่ (กดอีกครั้งเพื่อยกเลิก)'
  );

  // ปุ่มควบคุมใน Sidebar
  const sidebar = el(
    'aside',
    { class: 'map-sidebar', 'aria-label': 'หมวดหมู่แผนที่' },
    el(
      'div',
      { class: 'sidebar-header' },
      el('h2', {}, '🗂️ หมวดหมู่แผนที่'),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-maroon btn-xs',
          onClick: () => onAddCategory(),
        },
        '➕ เพิ่มหมวด'
      )
    ),
    el(
      'div',
      { class: 'sidebar-search-wrap' },
      searchInput,
      el(
        'div',
        { style: 'margin-top:0.45rem;' },
        subLayerSelect
      )
    ),
    el(
      'div',
      { class: 'sidebar-bulk-actions' },
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-outline btn-xs',
          onClick: () => {
            mapState.visibleCategoryIds = new Set(categories.map((c) => c.id));
            refreshAll();
          },
        },
        '☑️ เปิดทั้งหมด'
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-outline btn-xs',
          onClick: () => {
            mapState.visibleCategoryIds = new Set();
            refreshAll();
          },
        },
        '⬜ ปิดทั้งหมด'
      )
    ),
    categoryListNode
  );

  // =========================================================================
  // Right Area: Map Toolbar + Leaflet Map + Places List
  // =========================================================================
  const pinModeBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-maroon btn-sm',
      onClick: () => {
        pinModeActive = !pinModeActive;
        pinModeBanner.hidden = !pinModeActive;
        pinModeBtn.classList.toggle('btn-danger', pinModeActive);
        pinModeBtn.classList.toggle('btn-maroon', !pinModeActive);
        pinModeBtn.textContent = pinModeActive ? '✕ ยกเลิกโหมดปักหมุด' : '📌 คลิกแผนที่เพื่อปักหมุด';
        if (mapContainer) {
          mapContainer.classList.toggle('pin-cursor', pinModeActive);
        }
      },
    },
    '📌 คลิกแผนที่เพื่อปักหมุด'
  );

  const baseLayerSelect = el(
    'select',
    { class: 'basemap-select', 'aria-label': 'เลือกชนิดแผนที่พื้นหลัง' },
    el('option', { value: 'hybrid' }, '🛰️ ดาวเทียม + ถนน Google (แบบ My Maps)'),
    el('option', { value: 'satellite' }, '🛰️ ดาวเทียมล้วน Google'),
    el('option', { value: 'esri_hybrid' }, '🌍 ดาวเทียม Esri (สำรอง)'),
    el('option', { value: 'street' }, '🗺️ แผนที่ถนน (OpenStreetMap)')
  );
  baseLayerSelect.value = currentBaseLayerKey;

  const mapToolbar = el(
    'div',
    { class: 'map-toolbar' },
    el(
      'div',
      { class: 'map-toolbar-group' },
      pinModeBtn,
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-navy btn-sm',
          onClick: () => onAddPlace(null),
        },
        '➕ เพิ่มจุดด้วยฟอร์ม'
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-outline btn-sm',
          onClick: () => onGoImport(),
        },
        '📥 นำเข้า Google My Maps'
      )
    ),
    el(
      'div',
      { class: 'map-toolbar-group' },
      baseLayerSelect,
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-outline btn-sm',
          title: 'ซูมให้เห็นหมุดทั้งหมดที่กำลังแสดง',
          onClick: () => fitVisibleMarkers(),
        },
        '📐 พอดีหมุด'
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-outline btn-sm',
          title: 'กลับไปกึ่งกลาง อ.บางปลาม้า',
          onClick: () => mapInstance?.setView([BANGPLAMA_CENTER.lat, BANGPLAMA_CENTER.lng], 12),
        },
        '🎯 บางปลาม้า'
      )
    )
  );

  const mapContainer = el('div', { id: 'bpm-leaflet-map', class: 'leaflet-map-box' });
  const placesTableBody = el('tbody', {});
  const listHeaderTitle = el('h2', { id: 'places-list-heading' }, 'รายการจุดสถานที่ที่กำลังแสดงบนแผนที่');

  const exportExcelBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-excel btn-sm',
      onClick: () => {
        const filtered = getFilteredPlaces();
        if (!filtered.length) {
          showToast('ไม่มีรายการสถานที่สำหรับส่งออก', 'info');
          return;
        }
        const rows = filtered.map((p, idx) => ({
          ลำดับ: idx + 1,
          หมวดหมู่: categoryById[p.categoryId]?.name || '-',
          กลุ่มย่อย_เลเยอร์: p.subLayer || '-',
          ชื่อสถานที่: p.name || '-',
          ตำบล: p.subdistrict || '-',
          ที่อยู่: p.address || '-',
          ผู้รับผิดชอบ_ติดต่อ: p.contactInfo || '-',
          รายละเอียด: p.description || '-',
          ละติจูด: p.lat,
          ลองจิจูด: p.lng,
          จำนวนภาพถ่าย: Array.isArray(p.photos) ? p.photos.length : 0,
          ผู้แก้ไขล่าสุด: p.updatedBy?.fullName || '-',
          อัปเดตล่าสุด: formatThaiDateTime(p.updatedAt),
        }));
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'สถานที่สำคัญ');
        XLSX.writeFile(wb, `แผนที่สถานที่สำคัญ_สภ_บางปลาม้า.xlsx`);
        showToast(`ส่งออก Excel จำนวน ${filtered.length} จุดเรียบร้อย`, 'success');
      },
    },
    '📊 ส่งออก Excel'
  );

  const exportPdfBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-pdf btn-sm',
      onClick: () => {
        const filtered = getFilteredPlaces();
        if (!filtered.length) {
          showToast('ไม่มีรายการสถานที่สำหรับส่งออก PDF', 'info');
          return;
        }
        const activeCats = categories.filter((c) => mapState.visibleCategoryIds.has(c.id));
        const filterParts = [
          activeCats.length < categories.length ? `หมวดหมู่: ${activeCats.map((c) => c.name).join(', ')}` : null,
          mapState.subLayerFilter && mapState.subLayerFilter !== 'ALL' ? `เลเยอร์: ${mapState.subLayerFilter}` : null,
          mapState.searchText ? `คำค้น: "${mapState.searchText}"` : null,
        ].filter(Boolean);
        openPdfExportDialog({
          places: filtered,
          categoryById,
          logoUrl,
          filterSummary: filterParts.join(' | '),
        });
      },
    },
    '📄 ส่งออก PDF นำเสนอ'
  );

  const exportKmlBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-outline btn-sm',
      onClick: () => {
        const filtered = getFilteredPlaces();
        if (!filtered.length) {
          showToast('ไม่มีรายการสถานที่สำหรับส่งออก KML', 'info');
          return;
        }
        const kml = exportPlacesToKml(filtered, 'แผนที่สถานที่สำคัญ สภ.บางปลาม้า');
        downloadBlob(kml, 'bangplama_places.kml', 'application/vnd.google-earth.kml+xml');
        showToast(`ส่งออกไฟล์ KML จำนวน ${filtered.length} จุดเรียบร้อย`, 'success');
      },
    },
    '🌍 ส่งออก KML'
  );

  const placesTableCard = el(
    'section',
    { class: 'table-card', style: 'margin-top:1rem;' },
    el(
      'div',
      { class: 'table-toolbar' },
      listHeaderTitle,
      el('div', { style: 'display:flex;gap:0.45rem;flex-wrap:wrap;' }, exportPdfBtn, exportExcelBtn, exportKmlBtn)
    ),
    el(
      'div',
      { class: 'table-wrapper', tabindex: '0', role: 'region', 'aria-labelledby': 'places-list-heading' },
      el(
        'table',
        { class: 'data-table' },
        el(
          'thead',
          {},
          el(
            'tr',
            {},
            el('th', { scope: 'col' }, 'สถานที่ / จุด'),
            el('th', { scope: 'col' }, 'หมวดหมู่ & เลเยอร์'),
            el('th', { scope: 'col' }, 'ตำบล / พิกัด'),
            el('th', { scope: 'col' }, 'ภาพถ่าย'),
            el('th', { scope: 'col' }, 'ผู้แก้ไขล่าสุด'),
            el('th', { scope: 'col' }, 'จัดการ')
          )
        ),
        placesTableBody
      )
    )
  );

  const mainColumn = el(
    'div',
    { class: 'map-main-col' },
    mapToolbar,
    pinModeBanner,
    el('div', { class: 'map-frame-wrap' }, mapContainer, countSummaryNode),
    placesTableCard
  );

  root.appendChild(sidebar);
  root.appendChild(mainColumn);

  // =========================================================================
  // Filtering & Rendering Logic
  // =========================================================================
  function getFilteredPlaces() {
    const q = (mapState.searchText || '').trim().toLowerCase();
    const sl = mapState.subLayerFilter || 'ALL';
    return places.filter((p) => {
      if (!mapState.visibleCategoryIds.has(p.categoryId)) return false;
      if (sl !== 'ALL' && (p.subLayer || '') !== sl) return false;
      if (!q) return true;
      const catName = categoryById[p.categoryId]?.name || '';
      const hay = [p.name, p.subLayer, p.subdistrict, p.address, p.description, p.contactInfo, catName]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  function renderSubLayerOptions() {
    const activePlaces = places.filter((p) => mapState.visibleCategoryIds.has(p.categoryId));
    const subLayers = [...new Set(activePlaces.map((p) => p.subLayer).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, 'th')
    );
    clearNode(subLayerSelect);
    subLayerSelect.appendChild(el('option', { value: 'ALL' }, `ทุกกลุ่มย่อย/เลเยอร์ (${subLayers.length})`));
    for (const layerName of subLayers) {
      subLayerSelect.appendChild(el('option', { value: layerName }, `📂 ${layerName}`));
    }
    if (mapState.subLayerFilter && subLayers.includes(mapState.subLayerFilter)) {
      subLayerSelect.value = mapState.subLayerFilter;
    } else {
      mapState.subLayerFilter = 'ALL';
      subLayerSelect.value = 'ALL';
    }
  }

  function renderCategoriesSidebar() {
    clearNode(categoryListNode);
    const countByCat = {};
    for (const p of places) {
      countByCat[p.categoryId] = (countByCat[p.categoryId] || 0) + 1;
    }

    for (const cat of categories) {
      const checked = mapState.visibleCategoryIds.has(cat.id);
      const count = countByCat[cat.id] || 0;

      const cb = el('input', {
        type: 'checkbox',
        checked,
        'aria-label': `แสดงหมวด ${cat.name}`,
        onChange: () => {
          if (cb.checked) mapState.visibleCategoryIds.add(cat.id);
          else mapState.visibleCategoryIds.delete(cat.id);
          refreshAll();
        },
      });

      const row = el(
        'div',
        { class: `category-row ${checked ? 'active' : ''}` },
        el(
          'label',
          { class: 'category-toggle-label' },
          cb,
          el('span', { class: 'cat-color-dot', style: `background:${cat.color || '#2563eb'};` }),
          el('span', { class: 'cat-icon' }, cat.icon || '📍'),
          el('span', { class: 'cat-name' }, cat.name),
          el('span', { class: 'cat-count' }, String(count))
        ),
        el(
          'div',
          { class: 'cat-row-actions' },
          el(
            'button',
            {
              type: 'button',
              class: 'icon-mini-btn',
              title: 'ดูเฉพาะหมวดนี้',
              onClick: () => {
                mapState.visibleCategoryIds = new Set([cat.id]);
                refreshAll();
                fitVisibleMarkers();
              },
            },
            '👁️'
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'icon-mini-btn',
              title: 'แก้ไขหมวดหมู่',
              onClick: () => onEditCategory(cat),
            },
            '✏️'
          ),
          el(
            'button',
            {
              type: 'button',
              class: 'icon-mini-btn danger',
              title: 'ลบหมวดหมู่',
              onClick: () => onDeleteCategory(cat, count),
            },
            '🗑️'
          )
        )
      );
      categoryListNode.appendChild(row);
    }
  }

  function renderMarkersAndTable() {
    const filtered = getFilteredPlaces();
    countSummaryNode.textContent = `📍 กำลังแสดง ${filtered.length} จุด (จากทั้งหมด ${places.length} จุด)`;
    listHeaderTitle.textContent = `รายการจุดสถานที่ที่กำลังแสดง (${filtered.length} จุด)`;

    // 1) Update Leaflet Markers
    if (markerLayerGroup) {
      markerLayerGroup.clearLayers();
      markersByPlaceId = new Map();
      for (const p of filtered) {
        const cat = categoryById[p.categoryId];
        const photos = Array.isArray(p.photos) ? p.photos : [];
        const marker = L.marker([p.lat, p.lng], {
          icon: createPinIcon(cat?.color, cat?.icon, photos.length > 0),
        });

        marker.bindTooltip(`${cat?.icon || '📍'} ${p.name}`, {
          direction: 'top',
          offset: [0, -34],
        });

        // สร้าง Popup DOM อย่างปลอดภัย (ไม่ใช้ innerHTML กับข้อมูลผู้ใช้)
        const popupEl = el(
          'div',
          { class: 'map-popup-card' },
          el(
            'div',
            { class: 'map-popup-cat', style: `background:${cat?.color || '#2563eb'};` },
            `${cat?.icon || '📍'} ${cat?.name || 'ไม่ระบุหมวด'}`
          ),
          el('h3', { class: 'map-popup-title' }, p.name),
          p.subLayer ? el('div', { class: 'map-popup-sub' }, `📂 ${p.subLayer}`) : null,
          p.description
            ? el(
                'p',
                { class: 'map-popup-desc' },
                p.description.length > 120 ? `${p.description.slice(0, 120)}...` : p.description
              )
            : null,
          photos.length
            ? el(
                'div',
                { class: 'map-popup-thumb-wrap' },
                el('img', {
                  src: photos[0].dataUrl,
                  alt: p.name,
                  class: 'map-popup-thumb',
                  onClick: () => onSelectPlaceDetail(p),
                }),
                photos.length > 1
                  ? el('span', { class: 'map-popup-thumb-badge' }, `+${photos.length - 1} ภาพ`)
                  : null
              )
            : null,
          el(
            'div',
            { class: 'map-popup-actions' },
            el(
              'button',
              {
                type: 'button',
                class: 'btn btn-maroon btn-xs',
                onClick: () => onSelectPlaceDetail(p),
              },
              '🔍 รายละเอียด/ภาพ'
            ),
            el(
              'button',
              {
                type: 'button',
                class: 'btn btn-outline btn-xs',
                onClick: () => onEditPlace(p),
              },
              '✏️ แก้ไข'
            ),
            el(
              'a',
              {
                href: buildGoogleMapsUrl(p.lat, p.lng),
                target: '_blank',
                rel: 'noopener noreferrer',
                class: 'btn btn-navy btn-xs',
              },
              '🧭 นำทาง'
            )
          )
        );

        marker.bindPopup(popupEl, { maxWidth: 280 });
        markerLayerGroup.addLayer(marker);
        markersByPlaceId.set(p.id, marker);
      }
    }

    // 2) Update Table
    clearNode(placesTableBody);
    if (!filtered.length) {
      placesTableBody.appendChild(
        el(
          'tr',
          {},
          el(
            'td',
            { colspan: '6', style: 'text-align:center;padding:2rem;color:#64748b;' },
            'ยังไม่ได้เลือกหมวดหมู่หรือยังไม่มีจุดสถานที่ — ติ๊กเลือกหมวดหมู่ที่ต้องการดูจากแถบ "หมวดหมู่แผนที่" (หรือพิมพ์ค้นหาแล้วกด Enter)'
          )
        )
      );
      return;
    }

    for (const p of filtered) {
      const cat = categoryById[p.categoryId];
      const photos = Array.isArray(p.photos) ? p.photos : [];
      const u = p.updatedBy || {};
      placesTableBody.appendChild(
        el(
          'tr',
          {},
          el(
            'th',
            { scope: 'row' },
            el(
              'button',
              {
                type: 'button',
                class: 'link-btn',
                onClick: () => {
                  focusOnPlace(p);
                },
              },
              p.name
            ),
            p.description
              ? el(
                  'span',
                  { class: 'muted-sub' },
                  p.description.length > 60 ? `${p.description.slice(0, 60)}...` : p.description
                )
              : null
          ),
          el(
            'td',
            { 'data-label': 'หมวดหมู่' },
            el(
              'span',
              { class: 'cat-pill', style: `--cat-c:${cat?.color || '#2563eb'};` },
              `${cat?.icon || '📍'} ${cat?.name || '-'}`
            ),
            p.subLayer ? el('span', { class: 'muted-sub' }, `📂 ${p.subLayer}`) : null
          ),
          el(
            'td',
            { 'data-label': 'ตำบล/พิกัด' },
            p.subdistrict || '-',
            el('span', { class: 'muted-sub' }, `${Number(p.lat).toFixed(5)}, ${Number(p.lng).toFixed(5)}`)
          ),
          el(
            'td',
            { 'data-label': 'ภาพถ่าย' },
            photos.length
              ? el(
                  'button',
                  {
                    type: 'button',
                    class: 'photo-count-pill has-photo',
                    onClick: () => onSelectPlaceDetail(p),
                  },
                  `📷 ${photos.length} ภาพ`
                )
              : el('span', { class: 'photo-count-pill' }, 'ไม่มีภาพ')
          ),
          el(
            'td',
            { 'data-label': 'ผู้แก้ไขล่าสุด' },
            u.fullName || '-',
            el('span', { class: 'muted-sub' }, formatThaiDateTime(p.updatedAt))
          ),
          el(
            'td',
            { 'data-label': 'จัดการ' },
            el(
              'div',
              { style: 'display:flex;gap:0.35rem;flex-wrap:wrap;' },
              el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-outline btn-xs',
                  onClick: () => onSelectPlaceDetail(p),
                },
                '🔍 ดู'
              ),
              el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-navy btn-xs',
                  onClick: () => onEditPlace(p),
                },
                '✏️ แก้ไข'
              ),
              el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-danger-outline btn-xs',
                  onClick: () => onDeletePlace(p),
                },
                '🗑️'
              )
            )
          )
        )
      );
    }
  }

  function focusOnPlace(place) {
    if (!mapInstance || !place) return;
    mapContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
    mapInstance.flyTo([place.lat, place.lng], 17, { duration: 0.7 });
    const marker = markersByPlaceId.get(place.id);
    if (marker) {
      mapInstance.once('moveend', () => {
        marker.openPopup();
      });
    }
  }

  function fitVisibleMarkers() {
    if (!mapInstance) return;
    const filtered = getFilteredPlaces();
    if (!filtered.length) {
      mapInstance.setView([BANGPLAMA_CENTER.lat, BANGPLAMA_CENTER.lng], 12);
      return;
    }
    const bounds = L.latLngBounds(filtered.map((p) => [p.lat, p.lng]));
    mapInstance.fitBounds(bounds.pad(0.18), { maxZoom: 16 });
  }

  function refreshAll() {
    renderCategoriesSidebar();
    renderSubLayerOptions();
    renderMarkersAndTable();
  }

  function handleSearchEnter() {
    const raw = searchInput.value.trim();
    mapState.searchText = searchInput.value;
    if (!raw) {
      renderMarkersAndTable();
      fitVisibleMarkers();
      return;
    }

    const q = raw.toLowerCase();
    let filtered = getFilteredPlaces();

    // หากไม่พบในหมวดหมู่ที่เปิดอยู่ ให้ค้นหาจากทุกหมวดแล้วเปิดหมวดนั้นให้อัตโนมัติ
    if (!filtered.length) {
      const hiddenMatches = places.filter((p) => {
        const catName = categoryById[p.categoryId]?.name || '';
        const hay = [p.name, p.subLayer, p.subdistrict, p.address, p.description, p.contactInfo, catName]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });
      if (hiddenMatches.length) {
        for (const m of hiddenMatches) {
          mapState.visibleCategoryIds.add(m.categoryId);
        }
        mapState.subLayerFilter = 'ALL';
        refreshAll();
        filtered = getFilteredPlaces();
      }
    }

    if (!filtered.length) {
      showToast(`ไม่พบสถานที่ที่ตรงกับ "${raw}"`, 'info');
      return;
    }

    // ถ้าพบ 1 จุด หรือชื่อตรงเป๊ะ → เลื่อนแผนที่ไปหาจุดนั้นและเปิด Popup ทันที
    const exactMatch = filtered.find((p) => (p.name || '').trim().toLowerCase() === q);
    if (exactMatch) {
      focusOnPlace(exactMatch);
      return;
    }
    if (filtered.length === 1) {
      focusOnPlace(filtered[0]);
      return;
    }

    const startsMatches = filtered.filter((p) => (p.name || '').trim().toLowerCase().startsWith(q));
    if (startsMatches.length === 1) {
      focusOnPlace(startsMatches[0]);
      return;
    }

    // หากพบหลายจุด ให้ซูมพอดีให้เห็นทุกจุดที่ค้นพบ
    mapContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
    fitVisibleMarkers();
    showToast(`พบ ${filtered.length} จุดที่ตรงกับ "${raw}" (ซูมแสดงทั้งหมดแล้ว)`, 'info');
  }

  searchInput.addEventListener('input', () => {
    mapState.searchText = searchInput.value;
    renderMarkersAndTable();
  });

  searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSearchEnter();
    }
  });

  subLayerSelect.addEventListener('change', () => {
    mapState.subLayerFilter = subLayerSelect.value;
    renderMarkersAndTable();
  });

  baseLayerSelect.addEventListener('change', () => {
    const nextKey = baseLayerSelect.value;
    if (!mapInstance || !baseLayers) return;
    if (baseLayers[currentBaseLayerKey]) {
      mapInstance.removeLayer(baseLayers[currentBaseLayerKey]);
    }
    currentBaseLayerKey = nextKey;
    mapState.baseLayer = nextKey;
    baseLayers[currentBaseLayerKey].addTo(mapInstance);
  });

  // ฟังก์ชันเริ่มต้น Leaflet หลังจาก DOM ถูก mount ลงเอกสารแล้ว
  function mountLeaflet() {
    if (mapInstance) return;
    const googleHybrid = L.tileLayer('https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      attribution: 'Map data © Google',
      maxNativeZoom: 20,
      maxZoom: 21,
    });
    const googleSatellite = L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
      subdomains: ['0', '1', '2', '3'],
      attribution: 'Imagery © Google',
      maxNativeZoom: 20,
      maxZoom: 21,
    });
    const esriSatellite = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { attribution: 'Imagery © Esri', maxNativeZoom: 17, maxZoom: 21 }
    );
    const esriLabels = L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxNativeZoom: 16, maxZoom: 21, opacity: 0.9 }
    );
    const esriRoads = L.tileLayer(
      'https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}',
      { maxNativeZoom: 16, maxZoom: 21, opacity: 0.85 }
    );
    const streetTiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '© OpenStreetMap contributors',
      maxNativeZoom: 19,
      maxZoom: 21,
    });

    baseLayers = {
      hybrid: googleHybrid,
      satellite: googleSatellite,
      esri_hybrid: L.layerGroup([esriSatellite, esriRoads, esriLabels]),
      street: streetTiles,
    };

    mapInstance = L.map(mapContainer, {
      center: [mapState.center?.lat || BANGPLAMA_CENTER.lat, mapState.center?.lng || BANGPLAMA_CENTER.lng],
      zoom: mapState.zoom || 12,
      maxZoom: 21,
      zoomControl: true,
    });

    baseLayers[currentBaseLayerKey].addTo(mapInstance);
    markerLayerGroup = L.layerGroup().addTo(mapInstance);

    mapInstance.on('moveend', () => {
      const c = mapInstance.getCenter();
      mapState.center = { lat: c.lat, lng: c.lng };
      mapState.zoom = mapInstance.getZoom();
    });

    mapInstance.on('click', (e) => {
      if (!pinModeActive) return;
      pinModeActive = false;
      pinModeBanner.hidden = true;
      pinModeBtn.classList.remove('btn-danger');
      pinModeBtn.classList.add('btn-maroon');
      pinModeBtn.textContent = '📌 คลิกแผนที่เพื่อปักหมุด';
      mapContainer.classList.remove('pin-cursor');
      onAddPlace({
        lat: Number(e.latlng.lat.toFixed(6)),
        lng: Number(e.latlng.lng.toFixed(6)),
      });
    });

    refreshAll();
    setTimeout(() => mapInstance?.invalidateSize(), 120);
  }

  function flyToPlace(place) {
    if (!mapInstance || !place) return;
    mapInstance.flyTo([place.lat, place.lng], 16, { duration: 0.6 });
    mapContainer.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function destroy() {
    if (mapInstance) {
      mapInstance.remove();
      mapInstance = null;
    }
  }

  return {
    node: root,
    mountLeaflet,
    flyToPlace,
    destroy,
  };
}
