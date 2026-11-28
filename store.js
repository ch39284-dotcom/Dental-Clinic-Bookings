// Local storage + helpers for Clinic Appointment Automation (Vercel version).
// Data lives in the browser's localStorage, per browser / device.

export const STORAGE_KEY = 'clinic-appointment-automation-v1'
export const PIN_KEY = 'clinic-appointment-automation-pin'

export function todayISO() {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatDateUS(iso) {
  if (!iso) return ''
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function seedData() {
  const today = todayISO()
  return {
    settings: {
      clinicName: 'City Care Clinic',
      clinicPhone: '+971 50 123 4567',
      whatsappNumber: '+971 50 123 4567',
      address: 'Business Bay, Dubai, UAE',
      sheetWebAppUrl: '',
      sheetId: '',
    },
    doctors: [
      {
        id: 1,
        name: 'Dr Ayesha',
        specialty: 'General Physician',
        phone: '+971 55 765 4321',
        startTime: '10:00',
        endTime: '14:00',
        slotMinutes: 30,
        isActive: true,
      },
    ],
    services: [
      { id: 1, name: 'General Consultation', description: 'General health consultation with the doctor', durationMinutes: 30, fee: 25, isActive: true },
      { id: 2, name: 'Follow-up Visit', description: 'Follow-up visit for ongoing treatment', durationMinutes: 20, fee: 15, isActive: true },
      { id: 3, name: 'Skin Consultation', description: 'Skin check and consultation', durationMinutes: 30, fee: 30, isActive: true },
    ],
    holidays: [],
    appointments: [
      {
        id: 1,
        patientName: 'Sara Ahmed',
        phone: '+971 50 111 2222',
        problem: 'Fever and cough',
        doctorId: 1,
        serviceId: 1,
        date: today,
        time: '11:00',
        status: 'confirmed',
        source: 'whatsapp',
        reminderSent: false,
        bookedAt: new Date().toISOString(),
      },
    ],
    syncLog: [],
  }
}

export function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      const seed = seedData()
      localStorage.setItem(STORAGE_KEY, JSON.stringify(seed))
      return seed
    }
    const parsed = JSON.parse(raw)
    // Backfill any missing keys so older saved data keeps working.
    const seed = seedData()
    return {
      settings: { ...seed.settings, ...(parsed.settings || {}) },
      doctors: parsed.doctors || seed.doctors,
      services: parsed.services || seed.services,
      holidays: parsed.holidays || [],
      appointments: parsed.appointments || [],
      syncLog: parsed.syncLog || [],
    }
  } catch (e) {
    return seedData()
  }
}

export function saveData(data) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
}

export function nextId(items) {
  return items.reduce((max, item) => Math.max(max, item.id || 0), 0) + 1
}

export function timeToMinutes(t) {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function minutesToTime(mins) {
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

export function formatTime12(t) {
  const [h, m] = t.split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  const hour = h % 12 || 12
  return `${hour}:${String(m).padStart(2, '0')} ${ampm}`
}

export function getAvailableSlots(doctor, date, appointments, holidays) {
  if (!doctor || !doctor.isActive) return { slots: [], holiday: null }
  const holiday = holidays.find(
    (h) => h.date === date && (h.scope === 'clinic' || h.doctorId === doctor.id)
  )
  if (holiday) return { slots: [], holiday }
  const slots = []
  let cur = timeToMinutes(doctor.startTime)
  const end = timeToMinutes(doctor.endTime)
  const step = doctor.slotMinutes || 30
  while (cur + step <= end) {
    const time = minutesToTime(cur)
    const booked = appointments.some(
      (a) =>
        a.doctorId === doctor.id &&
        a.date === date &&
        a.time === time &&
        a.status !== 'cancelled'
    )
    if (!booked) slots.push(time)
    cur += step
  }
  return { slots, holiday: null }
}

export function isHoliday(date, doctorId, holidays) {
  return holidays.find(
    (h) => h.date === date && (h.scope === 'clinic' || h.doctorId === doctorId)
  )
}

export async function sha256Hex(text) {
  try {
    if (window.crypto && window.crypto.subtle) {
      const buf = await window.crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(text)
      )
      return [...new Uint8Array(buf)]
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
    }
  } catch (e) {
    // Fall through to the simple hash below (preview / non-secure contexts).
  }
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const ch = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return `fallback-${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`
}

// Push one appointment to the configured Google Apps Script web app.
// Never throws for a Sheets failure — the booking must never be blocked.
export async function pushToSheet(webAppUrl, action, appointment) {
  if (!webAppUrl) return { ok: false, skipped: true, message: 'No sheet connected' }
  try {
    const res = await fetch(webAppUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, appointment }),
    })
    const text = await res.text()
    let data = {}
    try {
      data = JSON.parse(text)
    } catch (e) {
      data = { ok: res.ok, raw: text.slice(0, 200) }
    }
    if (res.ok && data.ok !== false) return { ok: true, message: 'Sheet updated' }
    return { ok: false, message: data.error || `Sheet returned HTTP ${res.status}` }
  } catch (e) {
    return { ok: false, message: e.message || 'Could not reach the Sheet' }
  }
}

export async function pingSheet(webAppUrl) {
  if (!webAppUrl) return { ok: false, message: 'Paste your Apps Script Web App URL first.' }
  try {
    const sep = webAppUrl.includes('?') ? '&' : '?'
    const res = await fetch(`${webAppUrl}${sep}action=ping`, { method: 'GET' })
    const text = await res.text()
    if (res.ok) return { ok: true, message: 'Connection successful — the Sheet is responding.' }
    return { ok: false, message: `Sheet returned HTTP ${res.status}: ${text.slice(0, 120)}` }
  } catch (e) {
    return { ok: false, message: e.message || 'Could not reach the Sheet. Check the URL and that the web app is deployed for anyone to access.' }
  }
}
