import './styles/main.css';
import logoUrl from './assets/logo-bangplama.jpg';
import { el, clearNode, BANGPLAMA_CENTER } from './utils/helpers.js';
import { dataService } from './services/dataService.js';
import { renderLoginView } from './ui/loginView.js';
import { renderMapView } from './ui/mapView.js';
import { renderImportView } from './ui/importView.js';
import { renderAdminView } from './ui/adminView.js';
import {
  openConfirmDialog,
  openPlaceDetailDialog,
  openCategoryFormDialog,
  openPlaceFormDialog,
} from './ui/dialogs.js';
import { showToast } from './ui/toast.js';

// =========================================================================
// ARIA + :user-invalid Validation Sync (ตามแนวทาง Modern Web Guidance)
// =========================================================================
function initValidationAccessibility() {
  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirtyState = new WeakMap();

  const linkError = (input, shown) => {
    const errorId = input.dataset?.error;
    if (!errorId) return;
    const ids = (input.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) input.setAttribute('aria-describedby', ids.join(' '));
    else input.removeAttribute('aria-describedby');
  };

  const syncControl = (input) => {
    if (!input?.matches?.('input, select, textarea')) return;
    const isInvalid = supportsUserInvalid
      ? input.matches(':user-invalid')
      : input.classList.contains('user-invalid-fallback');
    input.setAttribute('aria-invalid', isInvalid ? 'true' : 'false');
    linkError(input, isInvalid);
  };

  const updateFallback = (input) => {
    if (supportsUserInvalid || !input?.validity) return;
    const valid = input.validity.valid;
    input.classList.toggle('user-invalid-fallback', !valid);
    input.classList.toggle('user-valid-fallback', valid);
    syncControl(input);
  };

  document.addEventListener(
    'blur',
    (e) => {
      const target = e.target;
      if (!target?.matches?.('input, select, textarea')) return;
      if (!supportsUserInvalid) {
        const st = dirtyState.get(target) || { interacted: false, blurred: false };
        st.blurred = true;
        dirtyState.set(target, st);
        if (st.interacted) updateFallback(target);
      } else {
        syncControl(target);
      }
    },
    true
  );

  document.addEventListener('input', (e) => {
    const target = e.target;
    if (!target?.matches?.('input, select, textarea')) return;
    if (!supportsUserInvalid) {
      const st = dirtyState.get(target) || { interacted: false, blurred: false };
      st.interacted = true;
      dirtyState.set(target, st);
      if (st.blurred) updateFallback(target);
    } else if (target.hasAttribute('aria-invalid')) {
      syncControl(target);
    }
  });

  document.addEventListener(
    'invalid',
    (e) => {
      const target = e.target;
      if (!supportsUserInvalid) {
        dirtyState.set(target, { interacted: true, blurred: true });
        updateFallback(target);
      } else {
        syncControl(target);
      }
    },
    true
  );
}

// =========================================================================
// Main App State & Controller
// =========================================================================
const appRoot = document.getElementById('app');

const state = {
  user: null,
  authReady: false,
  activeTab: 'map', // 'map' | 'import' | 'admin'
  categories: [],
  places: [],
  officers: [],
  logs: [],
  mapState: {
    initializedCategories: false,
    visibleCategoryIds: new Set(),
    searchText: '',
    subLayerFilter: 'ALL',
    baseLayer: 'hybrid',
    center: { ...BANGPLAMA_CENTER },
    zoom: 12,
  },
  activeMapHandle: null,
  unsubscribers: [],
};

function cleanupSubscriptions() {
  for (const unsub of state.unsubscribers) {
    try {
      unsub?.();
    } catch {
      // ignore
    }
  }
  state.unsubscribers = [];
}

function startSubscriptions() {
  cleanupSubscriptions();
  if (!state.user) return;

  const unsubCats = dataService.subscribeCategories(
    (list) => {
      const prevIds = new Set(state.categories.map((c) => c.id));
      state.categories = list;
      // เปิดแสดงหมวดหมู่ที่ผู้ใช้เพิ่งสร้างใหม่บนแผนที่ (ไม่รวมการโหลดครั้งแรก)
      if (state.mapState.initializedCategories && prevIds.size > 0) {
        for (const c of list) {
          if (!prevIds.has(c.id)) state.mapState.visibleCategoryIds.add(c.id);
        }
      }
      renderApp();
    },
    () => showToast('ไม่สามารถโหลดหมวดหมู่แผนที่ได้', 'error')
  );

  const unsubPlaces = dataService.subscribePlaces(
    (list) => {
      state.places = list;
      renderApp();
    },
    () => showToast('ไม่สามารถโหลดข้อมูลจุดสถานที่ได้', 'error')
  );

  state.unsubscribers.push(unsubCats, unsubPlaces);

  if (state.user.role === 'admin') {
    dataService.ensureFirebaseSeededIfEmpty().catch((err) => {
      showToast(`นำเข้าข้อมูลตั้งต้นไม่สำเร็จ: ${err?.message || err}`, 'error');
    });
    const unsubLogs = dataService.subscribeAuditLogs((list) => {
      state.logs = list;
      if (state.activeTab === 'admin') renderApp();
    });
    const unsubOfficers = dataService.subscribeOfficers((list) => {
      state.officers = list;
      if (state.activeTab === 'admin') renderApp();
    });
    state.unsubscribers.push(unsubLogs, unsubOfficers);
  }
}

function getExistingSubLayers() {
  return [...new Set(state.places.map((p) => p.subLayer).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'th')
  );
}

async function handleDeletePlace(place) {
  const confirmed = await openConfirmDialog({
    title: '⚠️ คุณแน่ใจว่าจะลบจุดนี้ใช่ไหม?',
    message: `คุณแน่ใจว่าจะลบจุด "${place.name || 'ไม่ระบุชื่อ'}" ออกจากแผนที่ใช่หรือไม่? (ประวัติการลบจะถูกบันทึกไว้ในแผงควบคุมแอดมิน)`,
    confirmLabel: '🗑️ ยืนยันลบจุดนี้',
    danger: true,
  });
  if (!confirmed) return;

  try {
    const catMap = Object.fromEntries(state.categories.map((c) => [c.id, c.name]));
    await dataService.deletePlace(place, catMap);
    showToast(`ลบจุด "${place.name}" เรียบร้อยแล้ว`, 'success');
  } catch (err) {
    showToast(err?.message || 'ลบข้อมูลไม่สำเร็จ', 'error');
  }
}

async function handleDeleteCategory(category, placesCount) {
  const warningExtra =
    placesCount > 0
      ? ` (หมายเหตุ: ขณะนี้มี ${placesCount} จุดอยู่ในหมวดนี้ จุดเหล่านี้จะยังไม่ถูกลบแต่จะไม่แสดงจนกว่าจะย้ายหมวด)`
      : '';
  const confirmed = await openConfirmDialog({
    title: 'ยืนยันการลบหมวดหมู่แผนที่',
    message: `ต้องการลบหมวดหมู่ "${category.name}" ใช่หรือไม่?${warningExtra}`,
    confirmLabel: 'ยืนยันลบหมวดหมู่',
    danger: true,
  });
  if (!confirmed) return;

  try {
    await dataService.deleteCategory(category);
    state.mapState.visibleCategoryIds.delete(category.id);
    showToast(`ลบหมวดหมู่ "${category.name}" เรียบร้อยแล้ว`, 'success');
  } catch (err) {
    showToast(err?.message || 'ลบหมวดหมู่ไม่สำเร็จ', 'error');
  }
}

function openEditPlaceModal(place) {
  openPlaceFormDialog({
    place,
    categories: state.categories,
    existingSubLayers: getExistingSubLayers(),
    onDelete: handleDeletePlace,
  });
}

function openAddPlaceModal(defaultLatLng = null) {
  const activeCatIds = Array.from(state.mapState.visibleCategoryIds);
  const defaultCategoryId = activeCatIds.length === 1 ? activeCatIds[0] : state.categories[0]?.id || '';
  openPlaceFormDialog({
    place: null,
    categories: state.categories,
    existingSubLayers: getExistingSubLayers(),
    defaultCategoryId,
    defaultLatLng,
  });
}

function renderApp() {
  if (state.activeMapHandle) {
    state.activeMapHandle.destroy();
    state.activeMapHandle = null;
  }
  clearNode(appRoot);

  if (!state.authReady) {
    appRoot.appendChild(
      el(
        'main',
        { class: 'login-page' },
        el('div', { style: 'text-align:center;color:#475569;font-weight:600;' }, '⏳ กำลังโหลดระบบแผนที่ สภ.บางปลาม้า...')
      )
    );
    return;
  }

  if (!state.user) {
    appRoot.appendChild(
      renderLoginView({
        onLoginSuccess: (user) => {
          state.user = user;
          state.activeTab = 'map';
          startSubscriptions();
          renderApp();
          showToast(`ยินดีต้อนรับ ${user.fullName}`, 'success');
        },
      })
    );
    return;
  }

  const isAdmin = state.user.role === 'admin';
  const mode = dataService.getMode();

  // Header (รูปแบบเดียวกับเว็บข้อมูลบุคคลวิกลจริต สภ.บางปลาม้า)
  const header = el(
    'header',
    { class: 'app-header' },
    el(
      'div',
      { class: 'app-header-inner' },
      el(
        'div',
        { class: 'brand-block' },
        el(
          'div',
          { class: 'brand-icon' },
          el('img', { src: logoUrl, alt: 'ตรา สภ.บางปลาม้า', class: 'brand-logo-img' })
        ),
        el(
          'div',
          {},
          el('h1', { class: 'brand-title' }, 'ระบบแผนที่ข้อมูลและสถานที่สำคัญ สภ.บางปลาม้า'),
          el('p', { class: 'brand-subtitle' }, 'สถานีตำรวจภูธรบางปลาม้า จังหวัดสุพรรณบุรี')
        )
      ),
      el(
        'div',
        { class: 'user-panel' },
        el(
          'span',
          { class: `mode-pill ${mode}` },
          mode === 'firebase' ? '🔥 Firebase Cloud' : '🧪 โหมดทดสอบในเครื่อง'
        ),
        el(
          'div',
          { class: 'user-chip' },
          isAdmin ? el('span', { class: 'role-tag' }, 'ADMIN') : null,
          el(
            'span',
            {},
            isAdmin
              ? `${state.user.fullName} (${state.user.username})`
              : `${state.user.fullName} (${state.user.callsign})`
          )
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn btn-logout',
            onClick: async () => {
              cleanupSubscriptions();
              await dataService.logout();
              state.user = null;
              state.categories = [];
              state.places = [];
              state.logs = [];
              state.officers = [];
              state.mapState.initializedCategories = false;
              state.mapState.visibleCategoryIds = new Set();
              renderApp();
              showToast('ออกจากระบบเรียบร้อยแล้ว', 'info');
            },
          },
          'ออกจากระบบ'
        )
      )
    )
  );

  // Navigation Tabs
  const tabs = [
    { id: 'map', label: `🗺️ แผนที่ & สถานที่สำคัญ (${state.places.length})` },
    { id: 'import', label: '📥 นำเข้าจาก Google My Maps (KML/KMZ)' },
  ];
  if (isAdmin) {
    tabs.push({ id: 'admin', label: '🛡️ แผงควบคุมแอดมิน & ประวัติการแก้ไข' });
  }

  const nav = el(
    'nav',
    { class: 'app-nav', 'aria-label': 'เมนูหลัก' },
    el(
      'div',
      { class: 'app-nav-inner' },
      tabs.map((t) =>
        el(
          'button',
          {
            type: 'button',
            class: 'nav-tab',
            'aria-current': state.activeTab === t.id ? 'page' : null,
            onClick: () => {
              state.activeTab = t.id;
              renderApp();
            },
          },
          t.label
        )
      )
    )
  );

  const demoStrip =
    mode === 'demo'
      ? el(
          'div',
          { class: 'demo-strip' },
          el(
            'div',
            { class: 'alert-banner warning' },
            '⚠️ ขณะนี้ระบบทำงานในโหมดทดสอบในเครื่อง (Local Storage) — สามารถใช้งาน ปักหมุด อัปโหลดภาพ และนำเข้าไฟล์ Google My Maps ได้ครบทุกฟังก์ชันทันที (เมื่อตั้งค่า Firebase ในไฟล์ .env ข้อมูลจะซิงค์ออนไลน์ทุกเครื่องอัตโนมัติ)'
          )
        )
      : null;

  let viewNode = null;
  let mapHandleToMount = null;

  if (state.activeTab === 'map') {
    const categoryById = Object.fromEntries(state.categories.map((c) => [c.id, c]));
    const handle = renderMapView({
      categories: state.categories,
      places: state.places,
      mapState: state.mapState,
      onSelectPlaceDetail: (p) => {
        openPlaceDetailDialog(p, {
          category: categoryById[p.categoryId],
          onEdit: (target) => openEditPlaceModal(target),
          onDelete: handleDeletePlace,
          onZoomToMap: (target) => handle.flyToPlace(target),
        });
      },
      onAddPlace: (latLng) => openAddPlaceModal(latLng),
      onEditPlace: (p) => openEditPlaceModal(p),
      onDeletePlace: handleDeletePlace,
      onAddCategory: () => {
        openCategoryFormDialog({
          category: null,
          nextSortOrder: state.categories.length + 1,
        });
      },
      onEditCategory: (cat) => {
        openCategoryFormDialog({ category: cat });
      },
      onDeleteCategory: handleDeleteCategory,
      onGoImport: () => {
        state.activeTab = 'import';
        renderApp();
      },
    });
    viewNode = handle.node;
    mapHandleToMount = handle;
    state.activeMapHandle = handle;
  } else if (state.activeTab === 'import') {
    viewNode = renderImportView({
      categories: state.categories,
      onImportDone: (importedCategoryId) => {
        if (importedCategoryId) {
          state.mapState.visibleCategoryIds.add(importedCategoryId);
        }
        state.activeTab = 'map';
        renderApp();
      },
    });
  } else if (state.activeTab === 'admin' && isAdmin) {
    viewNode = renderAdminView({
      logs: state.logs,
      officers: state.officers,
      places: state.places,
      categories: state.categories,
    });
  }

  appRoot.appendChild(header);
  appRoot.appendChild(nav);
  if (demoStrip) appRoot.appendChild(demoStrip);
  appRoot.appendChild(el('main', { class: 'app-main' }, viewNode));

  if (mapHandleToMount) {
    mapHandleToMount.mountLeaflet();
  }
}

initValidationAccessibility();
renderApp();

dataService.initAuthListener((user) => {
  state.user = user;
  state.authReady = true;
  if (user) {
    startSubscriptions();
  } else {
    cleanupSubscriptions();
  }
  renderApp();
});
