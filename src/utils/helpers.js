// ยูทิลิตี้สร้าง DOM อย่างปลอดภัย (หลีกเลี่ยง innerHTML เพื่อป้องกัน XSS)
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class' || k === 'className') {
      node.className = v;
    } else if (k === 'dataset' && typeof v === 'object') {
      for (const [dk, dv] of Object.entries(v)) {
        if (dv !== undefined && dv !== null) node.dataset[dk] = String(dv);
      }
    } else if (k.startsWith('on') && typeof v === 'function') {
      node.addEventListener(k.slice(2).toLowerCase(), v);
    } else if (v === true) {
      node.setAttribute(k, '');
    } else {
      node.setAttribute(k, String(v));
    }
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === 'string' || typeof child === 'number') {
      node.appendChild(document.createTextNode(String(child)));
    } else if (child instanceof Node) {
      node.appendChild(child);
    }
  }
  return node;
}

export function clearNode(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function normalizePhone(value) {
  return String(value || '').replace(/\D/g, '');
}

export function formatPhone(value) {
  const d = normalizePhone(value).slice(0, 10);
  if (d.length === 10) return `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}`;
  return value || '';
}

export function formatThaiDateTime(isoOrDate) {
  if (!isoOrDate) return '-';
  let d;
  if (typeof isoOrDate?.toDate === 'function') {
    d = isoOrDate.toDate();
  } else {
    d = new Date(isoOrDate);
  }
  if (Number.isNaN(d.getTime())) return String(isoOrDate);
  return new Intl.DateTimeFormat('th-TH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d);
}

export async function sha256Hex(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isHeicFile(file) {
  const name = (file?.name || '').toLowerCase();
  const type = (file?.type || '').toLowerCase();
  return name.endsWith('.heic') || name.endsWith('.heif') || type === 'image/heic' || type === 'image/heif';
}

function loadImageFromBlob(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('เบราว์เซอร์ไม่สามารถถอดรหัสภาพนี้โดยตรงได้'));
    };
    img.src = url;
  });
}

// บีบอัดภาพถ่ายสถานที่จริง (ใช้ createImageBitmap ย่อขนาดระดับฮาร์ดแวร์บนมือถือเพื่อไม่ให้ค้าง)
export async function compressImageFile(file, maxDimension = 720, quality = 0.62) {
  let sourceBlob = file;
  let img = null;
  let bitmap = null;

  // 1) ใช้ createImageBitmap ถอดรหัสและย่อขนาดแบบ Native (เร็วมาก ไม่กินแรมบน iPhone/Android)
  if (typeof createImageBitmap === 'function') {
    try {
      const probe = await createImageBitmap(sourceBlob);
      let width = probe.width;
      let height = probe.height;
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
        probe.close();
        bitmap = await createImageBitmap(sourceBlob, {
          resizeWidth: width,
          resizeHeight: height,
          resizeQuality: 'medium',
        });
      } else {
        bitmap = probe;
      }
    } catch {
      bitmap = null;
    }
  }

  // 2) Fallback: ใช้ ObjectURL + Image (และใช้ heic2any เฉพาะเมื่อเบราว์เซอร์ถอดรหัสเองไม่ได้)
  if (!bitmap) {
    try {
      img = await loadImageFromBlob(sourceBlob);
    } catch {
      if (isHeicFile(file)) {
        try {
          const { default: heic2any } = await import('heic2any');
          const converted = await heic2any({
            blob: file,
            toType: 'image/jpeg',
            quality: 0.85,
          });
          sourceBlob = Array.isArray(converted) ? converted[0] : converted;
          img = await loadImageFromBlob(sourceBlob);
        } catch (err) {
          throw new Error(`ไม่สามารถแปลงไฟล์ HEIC (${file.name}) ได้: ${err?.message || 'รูปแบบไม่รองรับ'}`);
        }
      } else {
        throw new Error(`ไฟล์ ${file.name} ไม่ใช่รูปภาพที่รองรับ`);
      }
    }
  }

  const drawable = bitmap || img;
  let width = bitmap ? bitmap.width : img.naturalWidth || img.width;
  let height = bitmap ? bitmap.height : img.naturalHeight || img.height;

  if (width > maxDimension || height > maxDimension) {
    if (width >= height) {
      height = Math.round((height * maxDimension) / width);
      width = maxDimension;
    } else {
      width = Math.round((width * maxDimension) / height);
      height = maxDimension;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(drawable, 0, 0, width, height);
  if (bitmap) bitmap.close();

  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (dataUrl.length > 580000) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.48);
  }
  canvas.width = 0;
  canvas.height = 0;

  return {
    id: `ph_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: (file.name || 'photo.jpg').replace(/\.(heic|heif)$/i, '.jpg').slice(0, 200),
    caption: '',
    dataUrl,
    sizeBytes: Math.round((dataUrl.length * 3) / 4),
    uploadedAt: new Date().toISOString(),
  };
}

// ย่อขนาด dataUrl เพิ่มเติมอัตโนมัติเมื่อรวมหลายภาพแล้วใกล้เกินลิมิต Firestore (1 MB)
export async function shrinkPhotosToFit(photos, maxTotalChars = 560000) {
  let total = photos.reduce((sum, p) => sum + (p.dataUrl?.length || 0), 0);
  if (total <= maxTotalChars) return photos;

  const passes = [
    { maxDim: 640, quality: 0.56 },
    { maxDim: 520, quality: 0.48 },
    { maxDim: 420, quality: 0.42 },
  ];

  let current = photos.map((p) => ({ ...p }));
  for (const pass of passes) {
    for (let i = 0; i < current.length; i += 1) {
      const ph = current[i];
      if (!ph?.dataUrl) continue;
      const img = await new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = ph.dataUrl;
      }).catch(() => null);
      if (!img) continue;

      let w = img.naturalWidth || img.width;
      let h = img.naturalHeight || img.height;
      if (w > pass.maxDim || h > pass.maxDim) {
        if (w >= h) {
          h = Math.round((h * pass.maxDim) / w);
          w = pass.maxDim;
        } else {
          w = Math.round((w * pass.maxDim) / h);
          h = pass.maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      const nextUrl = canvas.toDataURL('image/jpeg', pass.quality);
      canvas.width = 0;
      canvas.height = 0;
      if (nextUrl.length < ph.dataUrl.length) {
        current[i] = {
          ...ph,
          dataUrl: nextUrl,
          sizeBytes: Math.round((nextUrl.length * 3) / 4),
        };
      }
    }
    total = current.reduce((sum, p) => sum + (p.dataUrl?.length || 0), 0);
    if (total <= maxTotalChars) break;
  }
  return current;
}

// แปลงพิกัดจากข้อความหรือลิงก์ Google Maps เช่น "14.3511, 100.0828" หรือ ".../@14.3511,100.0828,15z"
export function parseCoordinatesInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;

  // รูปแบบ URL Google Maps: @lat,lng หรือ ?q=lat,lng หรือ !3dlat!4dlng
  const d3d4 = text.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (d3d4) {
    const lat = Number(d3d4[1]);
    const lng = Number(d3d4[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  const atMatch = text.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const lat = Number(atMatch[1]);
    const lng = Number(atMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }

  const pairMatch = text.match(/(-?\d{1,2}\.\d+)\s*[,\s]\s*(-?\d{1,3}\.\d+)/);
  if (pairMatch) {
    const lat = Number(pairMatch[1]);
    const lng = Number(pairMatch[2]);
    if (isValidLatLng(lat, lng)) return { lat, lng };
  }
  return null;
}

export function isValidLatLng(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export function buildGoogleMapsUrl(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
}

// เปรียบเทียบข้อมูลสถานที่ก่อน-หลังแก้ไขเพื่อเก็บใน Audit Log
const PLACE_FIELD_LABELS = {
  name: 'ชื่อสถานที่',
  categoryId: 'หมวดหมู่',
  subLayer: 'กลุ่มย่อย/เลเยอร์',
  subdistrict: 'ตำบล',
  address: 'ที่อยู่/ตำแหน่งอ้างอิง',
  contactInfo: 'ผู้รับผิดชอบ/เบอร์ติดต่อ',
  description: 'รายละเอียด/หมายเหตุ',
};

export function diffPlaceRecords(before, after, categoryNameById = {}) {
  const changes = {};
  const parts = [];
  for (const [key, label] of Object.entries(PLACE_FIELD_LABELS)) {
    const rawPrev = String(before?.[key] ?? '').trim();
    const rawNext = String(after?.[key] ?? '').trim();
    if (rawPrev !== rawNext) {
      const prevDisplay = key === 'categoryId' ? categoryNameById[rawPrev] || rawPrev : rawPrev;
      const nextDisplay = key === 'categoryId' ? categoryNameById[rawNext] || rawNext : rawNext;
      changes[key] = { from: rawPrev, to: rawNext };
      parts.push(`${label}: "${prevDisplay || '-'}" → "${nextDisplay || '-'}"`);
    }
  }
  const prevCoord = isValidLatLng(before?.lat, before?.lng)
    ? `${Number(before.lat).toFixed(5)},${Number(before.lng).toFixed(5)}`
    : '';
  const nextCoord = isValidLatLng(after?.lat, after?.lng)
    ? `${Number(after.lat).toFixed(5)},${Number(after.lng).toFixed(5)}`
    : '';
  if (prevCoord !== nextCoord) {
    changes.coords = { from: prevCoord, to: nextCoord };
    parts.push(`พิกัด: ${prevCoord || '-'} → ${nextCoord || '-'}`);
  }

  const prevPhotos = Array.isArray(before?.photos) ? before.photos.length : 0;
  const nextPhotos = Array.isArray(after?.photos) ? after.photos.length : 0;
  if (prevPhotos !== nextPhotos) {
    changes.photosCount = { from: prevPhotos, to: nextPhotos };
    parts.push(`ภาพถ่ายสถานที่: ${prevPhotos} → ${nextPhotos} ภาพ`);
  } else if (nextPhotos > 1) {
    const prevOrder = before.photos.map((p) => p.id || p.name).join(',');
    const nextOrder = after.photos.map((p) => p.id || p.name).join(',');
    if (prevOrder !== nextOrder) {
      changes.photosOrder = { reordered: true };
      parts.push('จัดเรียงลำดับภาพถ่ายใหม่');
    }
  }

  return {
    changes,
    summary: parts.length ? parts.join(', ') : 'บันทึกข้อมูลสถานที่ซ้ำโดยไม่มีฟิลด์เปลี่ยนแปลง',
  };
}

export function diffCategoryRecords(before, after) {
  const parts = [];
  if ((before?.name || '') !== (after?.name || '')) {
    parts.push(`ชื่อหมวด: "${before?.name || '-'}" → "${after?.name || '-'}"`);
  }
  if ((before?.icon || '') !== (after?.icon || '')) {
    parts.push(`ไอคอน: ${before?.icon || '-'} → ${after?.icon || '-'}`);
  }
  if ((before?.color || '') !== (after?.color || '')) {
    parts.push(`สีหมุด: ${before?.color || '-'} → ${after?.color || '-'}`);
  }
  if ((before?.description || '') !== (after?.description || '')) {
    parts.push('แก้ไขคำอธิบายหมวดหมู่');
  }
  return parts.length ? parts.join(', ') : 'บันทึกหมวดหมู่ซ้ำโดยไม่มีการเปลี่ยนแปลง';
}

export const BANGPLAMA_CENTER = { lat: 14.3511, lng: 100.0828 };

export const BANGPLAMA_SUBDISTRICTS = [
  'ต.โคกคราม',
  'ต.บางปลาม้า',
  'ต.ตะค่า',
  'ต.บางใหญ่',
  'ต.สาลี',
  'ต.ไผ่กองดิน',
  'ต.องครักษ์',
  'ต.จรเข้ใหญ่',
  'ต.บ้านแหลม',
  'ต.มะขามล้ม',
  'ต.วังน้ำเย็น',
  'ต.วัดโบสถ์',
  'ต.วัดดาว',
  'ต.กฤษณา',
];

export const CATEGORY_COLOR_PRESETS = [
  '#2563eb',
  '#0284c7',
  '#0891b2',
  '#059669',
  '#16a34a',
  '#ca8a04',
  '#ea580c',
  '#dc2626',
  '#b91c1c',
  '#e11d48',
  '#9333ea',
  '#4f46e5',
  '#334155',
];

export const CATEGORY_ICON_PRESETS = [
  '📍',
  '🏛️',
  '⭐',
  '⚠️',
  '🚧',
  '📡',
  '👤',
  '📹',
  '🚨',
  '🚜',
  '🔓',
  '🎥',
  '📷',
  '👁️',
  '💊',
  '🏫',
  '🏥',
  '⛽',
  '🏪',
  '🏦',
  '🚓',
];
