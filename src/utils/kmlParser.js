// ตัวอ่านและแปลงไฟล์ KML / KMZ ที่ส่งออกจาก Google My Maps (รองรับหลายเลเยอร์/Folder)
import JSZip from 'jszip';
import { isValidLatLng } from './helpers.js';

function stripHtmlTags(raw) {
  if (!raw) return '';
  const doc = new DOMParser().parseFromString(String(raw), 'text/html');
  return (doc.body?.textContent || '').replace(/\s+\n/g, '\n').trim();
}

function parseCoordinateTuple(str) {
  const parts = String(str || '')
    .trim()
    .split(',')
    .map((n) => Number(n.trim()));
  if (parts.length < 2) return null;
  const [lng, lat] = parts;
  if (!isValidLatLng(lat, lng)) return null;
  return { lat, lng };
}

function extractPointFromPlacemark(placemark) {
  // 1) Point ปกติ (หมุด)
  const pointCoords = placemark.querySelector('Point > coordinates')?.textContent;
  if (pointCoords) {
    const first = pointCoords.trim().split(/\s+/)[0];
    const parsed = parseCoordinateTuple(first);
    if (parsed) return parsed;
  }

  // 2) Fallback สำหรับ LineString หรือ Polygon: คำนวณจุดกึ่งกลาง
  const anyCoords = placemark.querySelector('coordinates')?.textContent;
  if (anyCoords) {
    const tuples = anyCoords
      .trim()
      .split(/\s+/)
      .map(parseCoordinateTuple)
      .filter(Boolean);
    if (tuples.length) {
      const avgLat = tuples.reduce((s, p) => s + p.lat, 0) / tuples.length;
      const avgLng = tuples.reduce((s, p) => s + p.lng, 0) / tuples.length;
      if (isValidLatLng(avgLat, avgLng)) {
        return { lat: Number(avgLat.toFixed(6)), lng: Number(avgLng.toFixed(6)) };
      }
    }
  }
  return null;
}

function extractExtendedData(placemark) {
  const extra = [];
  const dataNodes = placemark.querySelectorAll('ExtendedData Data, ExtendedData SimpleData');
  for (const node of dataNodes) {
    const key = node.getAttribute('name') || '';
    const valNode = node.querySelector('value') || node;
    const val = (valNode.textContent || '').trim();
    if (key && val && !key.toLowerCase().includes('gx_media_links')) {
      extra.push(`${key}: ${val}`);
    }
  }
  return extra.join('\n');
}

function parseKmlXmlString(xmlText) {
  const parser = new DOMParser();
  const xml = parser.parseFromString(xmlText, 'application/xml');
  const parseError = xml.querySelector('parsererror');
  if (parseError) {
    throw new Error('ไฟล์ KML มีรูปแบบ XML ไม่ถูกต้อง กรุณาส่งออกจาก Google My Maps ใหม่อีกครั้ง');
  }

  const docEl = xml.querySelector('Document') || xml.documentElement;
  const mapName =
    docEl?.querySelector(':scope > name')?.textContent?.trim() || 'แผนที่นำเข้าจาก Google My Maps';

  const items = [];
  const folders = Array.from(xml.querySelectorAll('Folder'));

  if (folders.length > 0) {
    for (const folder of folders) {
      const folderName = folder.querySelector(':scope > name')?.textContent?.trim() || '';
      const placemarks = Array.from(folder.querySelectorAll(':scope > Placemark'));
      for (const pm of placemarks) {
        const pt = extractPointFromPlacemark(pm);
        if (!pt) continue;
        const name = pm.querySelector(':scope > name')?.textContent?.trim() || 'จุดไม่มีชื่อ';
        const rawDesc = pm.querySelector(':scope > description')?.textContent || '';
        const cleanDesc = stripHtmlTags(rawDesc);
        const extDesc = extractExtendedData(pm);
        const description = [cleanDesc, extDesc].filter(Boolean).join('\n');

        items.push({
          name,
          subLayer: folderName,
          description,
          lat: pt.lat,
          lng: pt.lng,
        });
      }
    }
  }

  // เก็บ Placemark ที่อยู่นอก Folder (ถ้ามี)
  const directPlacemarks = Array.from(docEl.querySelectorAll(':scope > Placemark'));
  for (const pm of directPlacemarks) {
    const pt = extractPointFromPlacemark(pm);
    if (!pt) continue;
    const name = pm.querySelector(':scope > name')?.textContent?.trim() || 'จุดไม่มีชื่อ';
    const rawDesc = pm.querySelector(':scope > description')?.textContent || '';
    const cleanDesc = stripHtmlTags(rawDesc);
    const extDesc = extractExtendedData(pm);
    const description = [cleanDesc, extDesc].filter(Boolean).join('\n');

    items.push({
      name,
      subLayer: '',
      description,
      lat: pt.lat,
      lng: pt.lng,
    });
  }

  return {
    mapName,
    layers: [...new Set(items.map((i) => i.subLayer).filter(Boolean))],
    items,
  };
}

export async function parseKmlOrKmzFile(file) {
  const lower = (file?.name || '').toLowerCase();
  if (lower.endsWith('.kmz')) {
    const buf = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buf);
    const kmlEntry =
      zip.file('doc.kml') ||
      Object.values(zip.files).find((f) => !f.dir && f.name.toLowerCase().endsWith('.kml'));
    if (!kmlEntry) {
      throw new Error('ไม่พบไฟล์ .kml ภายในไฟล์ .kmz นี้');
    }
    const xmlText = await kmlEntry.async('string');
    return parseKmlXmlString(xmlText);
  }

  if (lower.endsWith('.kml') || lower.endsWith('.xml')) {
    const xmlText = await file.text();
    return parseKmlXmlString(xmlText);
  }

  throw new Error('รองรับเฉพาะไฟล์ .kml หรือ .kmz ที่ส่งออกจาก Google My Maps เท่านั้น');
}

// ส่งออกข้อมูลสถานที่กลับเป็นไฟล์ KML เพื่อเปิดดูใน Google Earth / Google My Maps ได้
export function exportPlacesToKml(places, categoryName = 'แผนที่ สภ.บางปลาม้า') {
  const esc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const grouped = new Map();
  for (const p of places) {
    const key = p.subLayer || 'ทั่วไป';
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(p);
  }

  const foldersXml = Array.from(grouped.entries())
    .map(([layerName, list]) => {
      const pms = list
        .map(
          (p) => `      <Placemark>
        <name>${esc(p.name)}</name>
        <description>${esc([p.description, p.address, p.subdistrict].filter(Boolean).join(' | '))}</description>
        <Point>
          <coordinates>${p.lng},${p.lat},0</coordinates>
        </Point>
      </Placemark>`
        )
        .join('\n');
      return `    <Folder>
      <name>${esc(layerName)}</name>
${pms}
    </Folder>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${esc(categoryName)}</name>
${foldersXml}
  </Document>
</kml>`;
}
