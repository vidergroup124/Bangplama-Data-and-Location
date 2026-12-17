// ระบบจัดการข้อมูลแผนที่และสถานที่สำคัญ สภ.บางปลาม้า (รองรับทั้ง Firebase Firestore และโหมดทดสอบในเครื่อง)
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  deleteDoc,
  writeBatch,
  query,
  orderBy,
  limit,
  onSnapshot,
} from 'firebase/firestore';

import { firebaseConfig, isFirebaseConfigured } from '../config/firebaseConfig.js';
import { OFFICERS_SEED } from '../data/officersSeed.js';
import { CATEGORIES_SEED, PLACES_SEED } from '../data/categoriesSeed.js';
import {
  normalizePhone,
  formatPhone,
  sha256Hex,
  diffPlaceRecords,
  diffCategoryRecords,
  isValidLatLng,
} from '../utils/helpers.js';

export const ADMIN_USERNAME = 'bangplama001';
const ADMIN_AUTH_EMAIL = 'bangplama001@bangplama.local';
// เก็บเฉพาะแฮช SHA-256 เดียวกับระบบบุคคลวิกลจริต สภ.บางปลาม้า
const ADMIN_PASS_HASH = '49073c81ad561de4ba604af5bd155c97216d1c0828fc14dac2e2bad08b6827a2';
const DEFAULT_STATION_PASSWORD = '1234';

function officerAuthEmail(phone) {
  return `p_${normalizePhone(phone)}@bangplama.local`;
}

function deriveOfficerAuthPassword(stationPassword) {
  return `BPM#${stationPassword}#Station2026`;
}

const LOCAL_KEYS = {
  categories: 'bpm_map_categories_v1',
  places: 'bpm_map_places_v1',
  officers: 'bpm_map_officers_v1',
  logs: 'bpm_map_logs_v1',
  session: 'bpm_map_session_v1',
};

function loadLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveLocal(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

function systemActor() {
  return {
    username: 'system',
    fullName: 'ข้อมูลตั้งต้นระบบ สภ.บางปลาม้า',
    callsign: 'ระบบ',
    position: 'ตั้งต้น',
    role: 'system',
  };
}

function ensureLocalSeeded() {
  const now = new Date().toISOString();

  const existingCats = loadLocal(LOCAL_KEYS.categories, null);
  if (!existingCats || !existingCats.length) {
    const seededCats = CATEGORIES_SEED.map((c) => ({
      ...c,
      createdBy: systemActor(),
      createdAt: now,
      updatedBy: systemActor(),
      updatedAt: now,
    }));
    saveLocal(LOCAL_KEYS.categories, seededCats);
  }

  const existingPlaces = loadLocal(LOCAL_KEYS.places, null);
  if (!existingPlaces) {
    const seededPlaces = PLACES_SEED.map((p) => ({
      ...p,
      createdBy: systemActor(),
      createdAt: now,
      updatedBy: systemActor(),
      updatedAt: now,
    }));
    saveLocal(LOCAL_KEYS.places, seededPlaces);
  }

  const existingOfficers = loadLocal(LOCAL_KEYS.officers, null);
  if (!existingOfficers || !existingOfficers.length) {
    const seededOfficers = OFFICERS_SEED.map((o) => ({ ...o, active: true }));
    saveLocal(LOCAL_KEYS.officers, seededOfficers);
  }

  const existingLogs = loadLocal(LOCAL_KEYS.logs, null);
  if (!existingLogs) {
    saveLocal(LOCAL_KEYS.logs, []);
  }
}

function compactPlaceSnapshotForAudit(place, keepPhotosUnderBytes = 250000) {
  if (!place) return null;
  const photos = Array.isArray(place.photos) ? place.photos : [];
  const totalBytes = photos.reduce((s, p) => s + (p.dataUrl?.length || 0), 0);
  if (totalBytes <= keepPhotosUnderBytes) return place;
  return {
    ...place,
    photos: photos.map((p) => ({
      id: p.id || '',
      name: p.name || 'photo.jpg',
      caption: p.caption || '',
      sizeBytes: p.sizeBytes || 0,
      uploadedAt: p.uploadedAt || '',
    })),
  };
}

function withTimeout(promise, ms, timeoutMessage) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error(timeoutMessage)), ms)),
  ]);
}

class DataService {
  constructor() {
    this.useFirebase = isFirebaseConfigured();
    this.app = null;
    this.auth = null;
    this.db = null;
    this.currentUser = null;
    this.localListeners = {
      categories: new Set(),
      places: new Set(),
      officers: new Set(),
      logs: new Set(),
    };

    if (this.useFirebase) {
      this.app = initializeApp(firebaseConfig);
      this.auth = getAuth(this.app);
      this.db = getFirestore(this.app);
    } else {
      ensureLocalSeeded();
    }
  }

  getMode() {
    return this.useFirebase ? 'firebase' : 'demo';
  }

  _actorSnapshot() {
    const u = this.currentUser;
    if (!u) return systemActor();
    return {
      username: u.username || '-',
      fullName: u.fullName || '-',
      callsign: u.callsign || '-',
      position: u.position || '-',
      role: u.role || 'officer',
    };
  }

  _notifyLocal(channel, data) {
    for (const cb of this.localListeners[channel]) {
      try {
        cb(data);
      } catch (err) {
        console.error(`Listener error (${channel}):`, err);
      }
    }
  }

  // =========================================================================
  // Authentication (รูปแบบเดียวกับเว็บข้อมูลบุคคลวิกลจริต สภ.บางปลาม้า)
  // =========================================================================
  initAuthListener(callback) {
    if (!this.useFirebase) {
      const saved = loadLocal(LOCAL_KEYS.session, null);
      this.currentUser = saved;
      callback(saved);
      return () => {};
    }

    return onAuthStateChanged(this.auth, async (fbUser) => {
      if (!fbUser) {
        this.currentUser = null;
        callback(null);
        return;
      }
      try {
        const email = (fbUser.email || '').toLowerCase();
        if (email === ADMIN_AUTH_EMAIL) {
          this.currentUser = {
            uid: fbUser.uid,
            username: ADMIN_USERNAME,
            role: 'admin',
            fullName: 'ผู้ดูแลระบบ สภ.บางปลาม้า',
            callsign: 'ADMIN',
            position: 'ผู้ดูแลระบบ',
            phone: '-',
          };
          callback(this.currentUser);
          return;
        }

        const m = email.match(/^p_(\d{9,10})@bangplama\.local$/);
        if (!m) {
          await signOut(this.auth);
          this.currentUser = null;
          callback(null);
          return;
        }
        const phone = m[1];
        const snap = await getDoc(doc(this.db, 'officers', phone));
        const officer = snap.exists() ? snap.data() : OFFICERS_SEED.find((o) => o.phone === phone);
        if (!officer || officer.active === false) {
          await signOut(this.auth);
          this.currentUser = null;
          callback(null);
          return;
        }
        this.currentUser = {
          uid: fbUser.uid,
          username: phone,
          role: 'officer',
          fullName: officer.fullName,
          callsign: officer.callsign || '-',
          position: officer.position || '-',
          phone: officer.phone || phone,
          phoneDisplay: officer.phoneDisplay || formatPhone(phone),
          missingOfficerDoc: !snap.exists(),
        };
        callback(this.currentUser);
      } catch (err) {
        console.error('Auth state resolution error:', err);
        this.currentUser = null;
        callback(null);
      }
    });
  }

  async login(rawUsername, password) {
    const trimmedUser = String(rawUsername || '').trim();
    const pass = String(password || '');

    if (!trimmedUser || !pass) {
      throw new Error('กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน');
    }

    // 1) แอดมิน
    if (trimmedUser.toLowerCase() === ADMIN_USERNAME) {
      const passHash = await sha256Hex(pass);
      if (passHash !== ADMIN_PASS_HASH) {
        throw new Error('รหัสผ่านผู้ดูแลระบบไม่ถูกต้อง');
      }

      const adminProfile = {
        username: ADMIN_USERNAME,
        role: 'admin',
        fullName: 'ผู้ดูแลระบบ สภ.บางปลาม้า',
        callsign: 'ADMIN',
        position: 'ผู้ดูแลระบบ',
        phone: '-',
      };

      if (!this.useFirebase) {
        this.currentUser = adminProfile;
        saveLocal(LOCAL_KEYS.session, adminProfile);
        return adminProfile;
      }

      let cred;
      try {
        cred = await signInWithEmailAndPassword(this.auth, ADMIN_AUTH_EMAIL, pass);
      } catch (err) {
        if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
          try {
            cred = await createUserWithEmailAndPassword(this.auth, ADMIN_AUTH_EMAIL, pass);
          } catch (createErr) {
            if (createErr.code === 'auth/email-already-in-use') {
              throw new Error('รหัสผ่านผู้ดูแลระบบไม่ถูกต้อง');
            }
            if (createErr.code === 'auth/operation-not-allowed') {
              throw new Error('กรุณาเปิดใช้งาน Email/Password ใน Firebase Authentication Console ก่อนใช้งาน');
            }
            throw createErr;
          }
        } else {
          throw err;
        }
      }

      this.currentUser = { ...adminProfile, uid: cred.user.uid };
      await this.ensureFirebaseSeededIfEmpty();
      return this.currentUser;
    }

    // 2) ข้าราชการตำรวจ (เบอร์โทรศัพท์ 10 หลัก + รหัส 1234)
    const phone = normalizePhone(trimmedUser);
    if (phone.length < 9 || phone.length > 10) {
      throw new Error('ไม่พบบัญชีผู้ใช้ กรุณากรอกเบอร์โทรศัพท์ตำรวจ 10 หลักให้ถูกต้อง');
    }

    if (pass !== DEFAULT_STATION_PASSWORD) {
      throw new Error('รหัสผ่านโรงพักไม่ถูกต้อง');
    }

    if (!this.useFirebase) {
      const officers = loadLocal(LOCAL_KEYS.officers, []);
      const officer = officers.find((o) => normalizePhone(o.phone) === phone && o.active !== false);
      if (!officer) {
        throw new Error('ไม่พบเบอร์โทรศัพท์นี้ในรายชื่อข้าราชการตำรวจ สภ.บางปลาม้า');
      }
      const userProfile = {
        username: phone,
        role: 'officer',
        fullName: officer.fullName,
        callsign: officer.callsign || '-',
        position: officer.position || '-',
        phone: officer.phone,
        phoneDisplay: officer.phoneDisplay || formatPhone(phone),
      };
      this.currentUser = userProfile;
      saveLocal(LOCAL_KEYS.session, userProfile);
      return userProfile;
    }

    const seedOfficer = OFFICERS_SEED.find((o) => o.phone === phone);
    if (!seedOfficer) {
      const authHash = await sha256Hex(`${phone}:${pass}`);
      const regSnap = await getDoc(doc(this.db, 'officer_auth', authHash));
      if (!regSnap.exists() || regSnap.data().active === false) {
        throw new Error('ไม่พบเบอร์โทรศัพท์นี้ในรายชื่อข้าราชการตำรวจ สภ.บางปลาม้า');
      }
    }

    const email = officerAuthEmail(phone);
    const derivedPass = deriveOfficerAuthPassword(pass);
    let cred;
    try {
      cred = await signInWithEmailAndPassword(this.auth, email, derivedPass);
    } catch (err) {
      if (err.code === 'auth/user-not-found' || err.code === 'auth/invalid-credential') {
        try {
          cred = await createUserWithEmailAndPassword(this.auth, email, derivedPass);
        } catch (createErr) {
          if (createErr.code === 'auth/email-already-in-use') {
            throw new Error('รหัสผ่านไม่ถูกต้อง กรุณาติดต่อผู้ดูแลระบบ');
          }
          if (createErr.code === 'auth/operation-not-allowed') {
            throw new Error('กรุณาเปิดใช้งาน Email/Password ใน Firebase Authentication Console ก่อนใช้งาน');
          }
          throw createErr;
        }
      } else {
        throw err;
      }
    }

    let officerDoc = await getDoc(doc(this.db, 'officers', phone));
    if (!officerDoc.exists() && seedOfficer) officerDoc = null;
    const officerData = officerDoc?.exists() ? officerDoc.data() : seedOfficer;
    if (!officerData || officerData.active === false) {
      await signOut(this.auth);
      throw new Error('บัญชีตำรวจนี้ถูกระงับการใช้งานหรือไม่พบในระบบ');
    }

    this.currentUser = {
      uid: cred.user.uid,
      username: phone,
      role: 'officer',
      fullName: officerData.fullName,
      callsign: officerData.callsign || '-',
      position: officerData.position || '-',
      phone,
      phoneDisplay: officerData.phoneDisplay || formatPhone(phone),
    };
    return this.currentUser;
  }

  async logout() {
    this.currentUser = null;
    if (!this.useFirebase) {
      localStorage.removeItem(LOCAL_KEYS.session);
      return;
    }
    await signOut(this.auth);
  }

  // =========================================================================
  // Firebase Seeding
  // =========================================================================
  async ensureFirebaseSeededIfEmpty(force = false) {
    if (!this.useFirebase || this.currentUser?.role !== 'admin') {
      return { officersSeeded: 0, categoriesSeeded: 0, placesSeeded: 0 };
    }

    let officersSeeded = 0;
    let categoriesSeeded = 0;
    let placesSeeded = 0;
    const now = new Date().toISOString();

    const existingOfficers = await getDocs(query(collection(this.db, 'officers'), limit(1)));
    if (force || existingOfficers.empty) {
      const batch = writeBatch(this.db);
      for (const o of OFFICERS_SEED) {
        batch.set(doc(this.db, 'officers', o.phone), { ...o, active: true, updatedAt: now }, { merge: true });
        const hash = await sha256Hex(`${o.phone}:${DEFAULT_STATION_PASSWORD}`);
        batch.set(doc(this.db, 'officer_auth', hash), { active: true }, { merge: true });
        officersSeeded += 1;
      }
      await batch.commit();
    }

    const existingCats = await getDocs(query(collection(this.db, 'map_categories'), limit(1)));
    if (force || existingCats.empty) {
      const batch = writeBatch(this.db);
      for (const c of CATEGORIES_SEED) {
        batch.set(
          doc(this.db, 'map_categories', c.id),
          { ...c, createdBy: systemActor(), createdAt: now, updatedBy: systemActor(), updatedAt: now },
          { merge: true }
        );
        categoriesSeeded += 1;
      }
      await batch.commit();
    }

    const existingPlaces = await getDocs(query(collection(this.db, 'map_places'), limit(1)));
    if (force || existingPlaces.empty) {
      const batch = writeBatch(this.db);
      for (const p of PLACES_SEED) {
        batch.set(
          doc(this.db, 'map_places', p.id),
          { ...p, createdBy: systemActor(), createdAt: now, updatedBy: systemActor(), updatedAt: now },
          { merge: true }
        );
        placesSeeded += 1;
      }
      await batch.commit();
    }

    return { officersSeeded, categoriesSeeded, placesSeeded };
  }

  // =========================================================================
  // Subscriptions
  // =========================================================================
  subscribeCategories(onData, onError) {
    if (!this.useFirebase) {
      const sortFn = (arr) =>
        [...arr].sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || (a.name || '').localeCompare(b.name || '', 'th'));
      this.localListeners.categories.add(onData);
      onData(sortFn(loadLocal(LOCAL_KEYS.categories, [])));
      return () => this.localListeners.categories.delete(onData);
    }

    const q = query(collection(this.db, 'map_categories'), orderBy('sortOrder', 'asc'));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        onData(list);
      },
      (err) => onError?.(err)
    );
  }

  subscribePlaces(onData, onError) {
    if (!this.useFirebase) {
      this.localListeners.places.add(onData);
      onData(loadLocal(LOCAL_KEYS.places, []));
      return () => this.localListeners.places.delete(onData);
    }

    const q = query(collection(this.db, 'map_places'), orderBy('updatedAt', 'desc'));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        onData(list);
      },
      (err) => onError?.(err)
    );
  }

  subscribeAuditLogs(onData, onError) {
    if (!this.useFirebase) {
      this.localListeners.logs.add(onData);
      onData(loadLocal(LOCAL_KEYS.logs, []));
      return () => this.localListeners.logs.delete(onData);
    }

    const q = query(collection(this.db, 'map_audit_logs'), orderBy('timestamp', 'desc'), limit(400));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        onData(list);
      },
      (err) => onError?.(err)
    );
  }

  subscribeOfficers(onData, onError) {
    if (!this.useFirebase) {
      this.localListeners.officers.add(onData);
      onData(loadLocal(LOCAL_KEYS.officers, []));
      return () => this.localListeners.officers.delete(onData);
    }

    const q = query(collection(this.db, 'officers'));
    return onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        onData(list);
      },
      (err) => onError?.(err)
    );
  }

  // =========================================================================
  // Audit Log Writer
  // =========================================================================
  async _writeAuditLog({ action, targetType, targetId, targetName, summary, previousSnapshot = null }) {
    const entry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      actor: this._actorSnapshot(),
      action,
      targetType,
      targetId: targetId || '-',
      targetName: targetName || '-',
      summary: summary || '-',
      previousSnapshot,
    };

    if (!this.useFirebase) {
      const logs = loadLocal(LOCAL_KEYS.logs, []);
      logs.unshift(entry);
      if (logs.length > 500) logs.length = 500;
      saveLocal(LOCAL_KEYS.logs, logs);
      this._notifyLocal('logs', logs);
      return entry;
    }

    const { id: _ignore, ...payload } = entry;
    await addDoc(collection(this.db, 'map_audit_logs'), payload);
    return entry;
  }

  // =========================================================================
  // Categories CRUD (เพิ่ม / แก้ไข / ลบหมวดหมู่)
  // =========================================================================
  async saveCategory(catInput, existingCategory = null) {
    const name = String(catInput.name || '').trim();
    if (!name) throw new Error('กรุณากรอกชื่อหมวดหมู่');

    const now = new Date().toISOString();
    const actor = this._actorSnapshot();
    const isEdit = Boolean(existingCategory?.id);
    const id = isEdit ? existingCategory.id : `cat_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

    const record = {
      id,
      name,
      icon: String(catInput.icon || '📍').trim() || '📍',
      color: String(catInput.color || '#2563eb').trim() || '#2563eb',
      description: String(catInput.description || '').trim(),
      sortOrder: Number.isFinite(Number(catInput.sortOrder))
        ? Number(catInput.sortOrder)
        : existingCategory?.sortOrder ?? 99,
      createdBy: isEdit ? existingCategory.createdBy || actor : actor,
      createdAt: isEdit ? existingCategory.createdAt || now : now,
      updatedBy: actor,
      updatedAt: now,
    };

    if (!this.useFirebase) {
      const list = loadLocal(LOCAL_KEYS.categories, []);
      const idx = list.findIndex((c) => c.id === id);
      if (idx >= 0) list[idx] = record;
      else list.push(record);
      list.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.name.localeCompare(b.name, 'th'));
      saveLocal(LOCAL_KEYS.categories, list);
      this._notifyLocal('categories', list);
    } else {
      await setDoc(doc(this.db, 'map_categories', id), record, { merge: true });
    }

    await this._writeAuditLog({
      action: isEdit ? 'CATEGORY_UPDATE' : 'CATEGORY_CREATE',
      targetType: 'category',
      targetId: id,
      targetName: record.name,
      summary: isEdit
        ? diffCategoryRecords(existingCategory, record)
        : `สร้างหมวดหมู่ใหม่ "${record.name}" (${record.icon})`,
      previousSnapshot: isEdit ? existingCategory : null,
    });

    return record;
  }

  async deleteCategory(category) {
    if (!category?.id) throw new Error('ไม่พบหมวดหมู่ที่ต้องการลบ');

    if (!this.useFirebase) {
      const list = loadLocal(LOCAL_KEYS.categories, []).filter((c) => c.id !== category.id);
      saveLocal(LOCAL_KEYS.categories, list);
      this._notifyLocal('categories', list);
    } else {
      await deleteDoc(doc(this.db, 'map_categories', category.id));
    }

    await this._writeAuditLog({
      action: 'CATEGORY_DELETE',
      targetType: 'category',
      targetId: category.id,
      targetName: category.name,
      summary: `ลบหมวดหมู่ "${category.name}"`,
      previousSnapshot: category,
    });
  }

  // =========================================================================
  // Places CRUD (เพิ่ม / แก้ไข / ลบจุดสถานที่ + ภาพถ่ายสถานที่จริง)
  // =========================================================================
  async savePlace(placeInput, existingPlace = null, categoryNameById = {}, onProgress = null) {
    const name = String(placeInput.name || '').trim();
    const categoryId = String(placeInput.categoryId || '').trim();
    const lat = Number(placeInput.lat);
    const lng = Number(placeInput.lng);

    if (!name) throw new Error('กรุณากรอกชื่อสถานที่/จุด');
    if (!categoryId) throw new Error('กรุณาเลือกหมวดหมู่');
    if (!isValidLatLng(lat, lng)) throw new Error('กรุณาระบุพิกัดละติจูดและลองจิจูดให้ถูกต้อง');

    const now = new Date().toISOString();
    const actor = this._actorSnapshot();
    const isEdit = Boolean(existingPlace?.id);
    const id = isEdit ? existingPlace.id : `pl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const photos = Array.isArray(placeInput.photos)
      ? placeInput.photos.slice(0, 8).map((ph) => ({
          id: ph.id || `ph_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          name: ph.name || 'photo.jpg',
          caption: String(ph.caption || '').trim(),
          dataUrl: ph.dataUrl,
          sizeBytes: ph.sizeBytes || 0,
          uploadedAt: ph.uploadedAt || now,
          uploadedBy: ph.uploadedBy || actor.fullName,
        }))
      : [];

    const record = {
      id,
      categoryId,
      subLayer: String(placeInput.subLayer || '').trim(),
      name,
      description: String(placeInput.description || '').trim(),
      address: String(placeInput.address || '').trim(),
      subdistrict: String(placeInput.subdistrict || '').trim(),
      contactInfo: String(placeInput.contactInfo || '').trim(),
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      photos,
      source: existingPlace?.source || placeInput.source || 'manual',
      createdBy: isEdit ? existingPlace.createdBy || actor : actor,
      createdAt: isEdit ? existingPlace.createdAt || now : now,
      updatedBy: actor,
      updatedAt: now,
    };

    if (!this.useFirebase) {
      const list = loadLocal(LOCAL_KEYS.places, []);
      const idx = list.findIndex((p) => p.id === id);
      if (idx >= 0) list[idx] = record;
      else list.unshift(record);
      try {
        saveLocal(LOCAL_KEYS.places, list);
      } catch {
        throw new Error('พื้นที่จัดเก็บในเบราว์เซอร์เต็ม (ภาพถ่ายมากเกินไป) กรุณาลดจำนวนภาพหรือเชื่อมต่อ Firebase');
      }
      this._notifyLocal('places', list);
    } else {
      try {
        onProgress?.('กำลังอัปโหลดข้อมูลขึ้น Cloud...');
        await withTimeout(
          setDoc(doc(this.db, 'map_places', id), record),
          25000,
          'การส่งข้อมูลขึ้นเซิร์ฟเวอร์ใช้เวลานานเกินไป (อาจเกิดจากเน็ตช้าหรือภาพใหญ่เกินไป) กรุณาลองใหม่อีกครั้ง'
        );
      } catch (err) {
        if (err?.code === 'permission-denied') {
          const maxImgLen = photos.reduce((m, p) => Math.max(m, p.dataUrl?.length || 0), 0);
          let diag = `บัญชี: ${actor.username} (${actor.role}) | photos=${photos.length} maxImg=${maxImgLen}`;
          if (actor.role === 'officer') {
            try {
              const offSnap = await getDoc(doc(this.db, 'officers', actor.username));
              diag += offSnap.exists()
                ? ` | active=${offSnap.data()?.active}`
                : ' | ❌ ไม่พบรายชื่อใน Firestore (แอดมินต้องกดปุ่ม "☁️ ซิงค์ข้อมูลตั้งต้นขึ้น Firebase" ในหน้าแอดมินก่อน)';
            } catch {
              diag += ' | อ่านสิทธิ์ตำรวจไม่สำเร็จ';
            }
          }
          throw new Error(`ไม่มีสิทธิ์บันทึกข้อมูลใน Firestore [${diag}]`);
        }
        throw new Error(err?.message || 'บันทึกจุดสถานที่ลง Firestore ไม่สำเร็จ');
      }
    }

    const diff = isEdit ? diffPlaceRecords(existingPlace, record, categoryNameById) : null;
    try {
      onProgress?.('กำลังบันทึกประวัติ...');
      await withTimeout(
        this._writeAuditLog({
          action: isEdit ? 'PLACE_UPDATE' : 'PLACE_CREATE',
          targetType: 'place',
          targetId: id,
          targetName: record.name,
          summary: isEdit
            ? diff.summary
            : `เพิ่มจุดสถานที่ใหม่ในหมวด "${categoryNameById[categoryId] || categoryId}" (${record.lat}, ${record.lng})${photos.length ? ` พร้อมภาพถ่าย ${photos.length} ภาพ` : ''}`,
          previousSnapshot: isEdit ? compactPlaceSnapshotForAudit(existingPlace, 0) : null,
        }),
        15000,
        'บันทึกข้อมูลสำเร็จแล้ว แต่บันทึกประวัติ Audit Log ล่าช้า'
      );
    } catch (err) {
      console.error('Audit log error after savePlace:', err);
    }

    return record;
  }

  async deletePlace(place, categoryNameById = {}) {
    if (!place?.id) throw new Error('ไม่พบสถานที่ที่ต้องการลบ');

    if (!this.useFirebase) {
      const list = loadLocal(LOCAL_KEYS.places, []).filter((p) => p.id !== place.id);
      saveLocal(LOCAL_KEYS.places, list);
      this._notifyLocal('places', list);
    } else {
      await deleteDoc(doc(this.db, 'map_places', place.id));
    }

    await this._writeAuditLog({
      action: 'PLACE_DELETE',
      targetType: 'place',
      targetId: place.id,
      targetName: place.name,
      summary: `ลบจุดสถานที่ "${place.name}" จากหมวด "${categoryNameById[place.categoryId] || place.categoryId}"`,
      previousSnapshot: place,
    });
  }

  // นำเข้าข้อมูลจำนวนมากจาก Google My Maps (KML / KMZ)
  async bulkImportPlaces({ items, categoryId, categoryName, fileName, skipDuplicates = true }) {
    if (!Array.isArray(items) || !items.length) {
      throw new Error('ไม่มีจุดสถานที่สำหรับนำเข้า');
    }
    const now = new Date().toISOString();
    const actor = this._actorSnapshot();

    const existing = this.useFirebase
      ? (await getDocs(collection(this.db, 'map_places'))).docs.map((d) => ({ id: d.id, ...d.data() }))
      : loadLocal(LOCAL_KEYS.places, []);

    const dupSet = new Set(
      existing
        .filter((p) => p.categoryId === categoryId)
        .map((p) => `${(p.name || '').trim().toLowerCase()}|${Number(p.lat).toFixed(4)}|${Number(p.lng).toFixed(4)}`)
    );

    const toInsert = [];
    let skipped = 0;

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (!isValidLatLng(Number(it.lat), Number(it.lng))) {
        skipped += 1;
        continue;
      }
      const key = `${(it.name || '').trim().toLowerCase()}|${Number(it.lat).toFixed(4)}|${Number(it.lng).toFixed(4)}`;
      if (skipDuplicates && dupSet.has(key)) {
        skipped += 1;
        continue;
      }
      dupSet.add(key);

      toInsert.push({
        id: `kml_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 5)}`,
        categoryId,
        subLayer: String(it.subLayer || '').trim(),
        name: String(it.name || 'จุดไม่มีชื่อ').trim(),
        description: String(it.description || '').trim(),
        address: '',
        subdistrict: '',
        contactInfo: '',
        lat: Number(Number(it.lat).toFixed(6)),
        lng: Number(Number(it.lng).toFixed(6)),
        photos: [],
        source: 'kml_import',
        createdBy: actor,
        createdAt: now,
        updatedBy: actor,
        updatedAt: now,
      });
    }

    if (!toInsert.length) {
      return { imported: 0, skipped };
    }

    if (!this.useFirebase) {
      const merged = [...toInsert, ...existing];
      saveLocal(LOCAL_KEYS.places, merged);
      this._notifyLocal('places', merged);
    } else {
      // แบ่งเขียนเป็นชุดละ 400 รายการตามขีดจำกัด writeBatch ของ Firestore
      for (let i = 0; i < toInsert.length; i += 400) {
        const chunk = toInsert.slice(i, i + 400);
        const batch = writeBatch(this.db);
        for (const rec of chunk) {
          batch.set(doc(this.db, 'map_places', rec.id), rec);
        }
        await batch.commit();
      }
    }

    await this._writeAuditLog({
      action: 'KML_IMPORT',
      targetType: 'import',
      targetId: categoryId,
      targetName: categoryName || categoryId,
      summary: `นำเข้าจาก Google My Maps (${fileName || 'KML/KMZ'}) จำนวน ${toInsert.length} จุด${skipped ? ` (ข้ามซ้ำ ${skipped} จุด)` : ''}`,
      previousSnapshot: null,
    });

    return { imported: toInsert.length, skipped };
  }

  // กู้คืนข้อมูลจาก Audit Log (เฉพาะ Admin)
  async restoreFromAuditLog(logItem) {
    if (this.currentUser?.role !== 'admin') {
      throw new Error('เฉพาะผู้ดูแลระบบเท่านั้นที่สามารถกู้คืนข้อมูลได้');
    }
    const snap = logItem?.previousSnapshot;
    if (!snap || !snap.id) {
      throw new Error('รายการนี้ไม่มีข้อมูลสำรองก่อนหน้าสำหรับกู้คืน');
    }

    const now = new Date().toISOString();
    const actor = this._actorSnapshot();
    const restored = { ...snap, updatedBy: actor, updatedAt: now };

    if (logItem.targetType === 'category') {
      if (!this.useFirebase) {
        const list = loadLocal(LOCAL_KEYS.categories, []);
        const idx = list.findIndex((c) => c.id === restored.id);
        if (idx >= 0) list[idx] = restored;
        else list.push(restored);
        list.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
        saveLocal(LOCAL_KEYS.categories, list);
        this._notifyLocal('categories', list);
      } else {
        await setDoc(doc(this.db, 'map_categories', restored.id), restored);
      }

      await this._writeAuditLog({
        action: 'CATEGORY_RESTORE',
        targetType: 'category',
        targetId: restored.id,
        targetName: restored.name,
        summary: `กู้คืนหมวดหมู่ "${restored.name}" กลับสู่สภาพเดิม`,
      });
      return restored;
    }

    // Default: restore place
    if (!this.useFirebase) {
      const list = loadLocal(LOCAL_KEYS.places, []);
      const idx = list.findIndex((p) => p.id === restored.id);
      if (idx >= 0) list[idx] = restored;
      else list.unshift(restored);
      saveLocal(LOCAL_KEYS.places, list);
      this._notifyLocal('places', list);
    } else {
      await setDoc(doc(this.db, 'map_places', restored.id), restored);
    }

    await this._writeAuditLog({
      action: 'PLACE_RESTORE',
      targetType: 'place',
      targetId: restored.id,
      targetName: restored.name,
      summary: `กู้คืนจุดสถานที่ "${restored.name}" กลับสู่สภาพเดิม`,
    });
    return restored;
  }

  // =========================================================================
  // Officers Management (Admin)
  // =========================================================================
  async saveOfficer(officerInput) {
    if (this.currentUser?.role !== 'admin') {
      throw new Error('เฉพาะผู้ดูแลระบบเท่านั้นที่จัดการรายชื่อตำรวจได้');
    }
    const phone = normalizePhone(officerInput.phone);
    const fullName = String(officerInput.fullName || '').trim();
    if (!fullName || phone.length < 9 || phone.length > 10) {
      throw new Error('กรุณากรอกยศ-ชื่อสกุล และเบอร์โทรศัพท์ 10 หลักให้ถูกต้อง');
    }

    const record = {
      phone,
      phoneDisplay: formatPhone(phone),
      fullName,
      position: String(officerInput.position || '-').trim(),
      callsign: String(officerInput.callsign || '-').trim(),
      category: String(officerInput.category || 'ชั้นประทวน').trim(),
      active: officerInput.active !== false,
      updatedAt: new Date().toISOString(),
    };

    if (!this.useFirebase) {
      const list = loadLocal(LOCAL_KEYS.officers, []);
      const idx = list.findIndex((o) => normalizePhone(o.phone) === phone);
      if (idx >= 0) list[idx] = { ...list[idx], ...record };
      else list.unshift(record);
      saveLocal(LOCAL_KEYS.officers, list);
      this._notifyLocal('officers', list);
    } else {
      await setDoc(doc(this.db, 'officers', phone), record, { merge: true });
      const hash = await sha256Hex(`${phone}:${DEFAULT_STATION_PASSWORD}`);
      await setDoc(doc(this.db, 'officer_auth', hash), { active: record.active }, { merge: true });
    }

    await this._writeAuditLog({
      action: 'OFFICER_UPDATE',
      targetType: 'officer',
      targetId: phone,
      targetName: record.fullName,
      summary: `${record.active ? 'เปิดใช้งาน/บันทึก' : 'ระงับสิทธิ์'}บัญชีตำรวจ (${record.phoneDisplay})`,
    });

    return record;
  }

  async toggleOfficerActive(officer) {
    return this.saveOfficer({ ...officer, active: officer.active === false });
  }
}

export const dataService = new DataService();
