import React, { useEffect, useMemo, useState } from 'react'
import {
  loadData, saveData, nextId, todayISO, formatDateUS, formatTime12,
  getAvailableSlots, isHoliday, sha256Hex, pushToSheet, pingSheet, PIN_KEY,
} from './lib/store.js'
import { APPS_SCRIPT_CODE } from './lib/appscript.js'

const TABS = [
  ['queue', "Today's Queue"],
  ['book', 'Book Appointment'],
  ['whatsapp', 'WhatsApp Booking'],
  ['link', 'Booking Link'],
  ['doctors', 'Doctors'],
  ['services', 'Services'],
  ['holidays', 'Holidays'],
  ['sheets', 'Google Sheets'],
  ['report', 'Daily Report'],
  ['guide', 'How It Works'],
  ['settings', 'Settings'],
]

function doctorName(data, id) {
  return data.doctors.find((d) => d.id === id)?.name || 'Doctor'
}
function serviceName(data, id) {
  return data.services.find((s) => s.id === id)?.name || 'Service'
}
function serviceFee(data, id) {
  return data.services.find((s) => s.id === id)?.fee ?? 0
}

export default function App() {
  const params = new URLSearchParams(window.location.search)
  const isPublic = params.get('view') === 'book'
  const [data, setData] = useState(() => loadData())
  const [tab, setTab] = useState('queue')
  const [date, setDate] = useState(todayISO())
  const [unlocked, setUnlocked] = useState(() => sessionStorage.getItem('clinic-admin-unlocked') === '1')
  const [pinHash, setPinHash] = useState(() => localStorage.getItem(PIN_KEY) || '')
  const [pinInput, setPinInput] = useState('')
  const [pinError, setPinError] = useState('')
  const [pinMode, setPinMode] = useState('enter') // enter | set
  const [notice, setNotice] = useState('')
  const [testResult, setTestResult] = useState(null)

  useEffect(() => { saveData(data) }, [data])

  const publicLink = useMemo(() => {
    const base = `${window.location.origin}${window.location.pathname}`
    return `${base}?view=book`
  }, [])

  function logSync(event, status, message, appointmentId = null) {
    const entry = { id: Date.now() + Math.random(), appointmentId, event, status, message, createdAt: new Date().toISOString() }
    setData((d) => ({ ...d, syncLog: [entry, ...(d.syncLog || [])].slice(0, 50) }))
    return entry
  }

  async function syncAppointment(action, appt) {
    if (!data.settings.sheetWebAppUrl) return
    const result = await pushToSheet(data.settings.sheetWebAppUrl, action, {
      ...appt,
      doctor: doctorName(data, appt.doctorId),
      service: serviceName(data, appt.serviceId),
    })
    logSync(action, result.ok ? 'ok' : 'error', result.message || (result.ok ? 'Sheet updated' : 'Sheet sync failed'), appt.id)
  }

  function addAppointment(appt) {
    const id = nextId(data.appointments)
    const full = { ...appt, id, status: 'confirmed', reminderSent: false, bookedAt: new Date().toISOString() }
    setData((d) => ({ ...d, appointments: [...d.appointments, full] }))
    // Sheets sync must never block the booking.
    syncAppointment('upsert', full)
    return full
  }

  function updateAppointment(id, patch, syncAction = 'upsert') {
    let updated = null
    setData((d) => {
      const appointments = d.appointments.map((a) => {
        if (a.id === id) { updated = { ...a, ...patch }; return updated }
        return a
      })
      return { ...d, appointments }
    })
    if (updated && syncAction) syncAppointment(syncAction, updated)
  }

  // ---------- PIN ----------
  async function handleSetPin(e) {
    e.preventDefault()
    if (!/^\d{4}$/.test(pinInput)) { setPinError('Enter a 4-digit PIN.'); return }
    const hash = await sha256Hex(pinInput)
    localStorage.setItem(PIN_KEY, hash)
    setPinHash(hash)
    sessionStorage.setItem('clinic-admin-unlocked', '1')
    setUnlocked(true)
    setPinInput('')
    setPinError('')
    setNotice('PIN set. This admin panel is now claimed.')
  }

  async function handleVerifyPin(e) {
    e.preventDefault()
    const hash = await sha256Hex(pinInput)
    if (hash === pinHash) {
      sessionStorage.setItem('clinic-admin-unlocked', '1')
      setUnlocked(true)
      setPinInput('')
      setPinError('')
    } else {
      setPinError('Wrong PIN. Try again.')
    }
  }

  function lockAdmin() {
    sessionStorage.removeItem('clinic-admin-unlocked')
    setUnlocked(false)
    setPinInput('')
  }

  // Public booking page bypasses the PIN entirely.
  if (isPublic) {
    return <PublicBooking data={data} onBook={addAppointment} />
  }

  // Admin is locked until the PIN gate opens.
  if (!unlocked) {
    return (
      <div className="app">
        <div className="pin-wrap card">
          <h1>Clinic Appointment Automation</h1>
          <p className="muted">{data.settings.clinicName} — Admin Panel</p>
          {!pinHash ? (
            <>
              <h2>Set PIN and Claim This Clinic</h2>
              <p className="muted">Choose a 4-digit PIN for this clinic's admin panel. Patients never see this screen — the public booking page stays open without a PIN.</p>
              <form onSubmit={handleSetPin}>
                <label>Choose a 4-digit PIN</label>
                <input value={pinInput} onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="••••" />
                {pinError && <div className="error">{pinError}</div>}
                <div style={{ marginTop: 14 }}><button className="btn" type="submit">Set PIN and Claim</button></div>
              </form>
            </>
          ) : (
            <>
              <h2>Admin Panel Locked</h2>
              <p className="muted">Enter the clinic's 4-digit PIN to open the admin panel.</p>
              <form onSubmit={handleVerifyPin}>
                <label>4-digit PIN</label>
                <input value={pinInput} onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="••••" />
                {pinError && <div className="error">{pinError}</div>}
                <div style={{ marginTop: 14 }}><button className="btn" type="submit">Unlock Admin Panel</button></div>
              </form>
              <p className="muted" style={{ marginTop: 16 }}>
                Patient? <a href={publicLink}>Open the public booking page</a> — no PIN needed.
              </p>
            </>
          )}
        </div>
        <footer>Clinic Appointment Automation — demo data is stored in this browser only.</footer>
      </div>
    )
  }

  const dayAppts = data.appointments.filter((a) => a.date === date)
  const stats = {
    total: dayAppts.length,
    confirmed: dayAppts.filter((a) => a.status === 'confirmed').length,
    completed: dayAppts.filter((a) => a.status === 'completed').length,
    cancelled: dayAppts.filter((a) => a.status === 'cancelled').length,
  }

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>Clinic Appointment Automation</h1>
          <p>{data.settings.clinicName} • {data.settings.address} • {data.settings.clinicPhone}</p>
          <div style={{ marginTop: 8 }}>
            <span className="badge">English</span>
            {data.settings.sheetWebAppUrl
              ? <span className="badge">Sheets Connected</span>
              : <span className="badge warn">Sheets Not Connected</span>}
            <span className="badge grey">Currency: $ (USD)</span>
          </div>
        </div>
        <button className="btn secondary" onClick={lockAdmin}>Lock Admin</button>
      </header>

      {notice && <div className="success">{notice} <button className="btn small secondary" onClick={() => setNotice('')}>Dismiss</button></div>}

      <nav className="nav">
        {TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>

      {tab === 'queue' && (
        <QueueView data={data} date={date} setDate={setDate} stats={stats} dayAppts={dayAppts}
          onStatus={(id, status) => updateAppointment(id, { status })}
          onReminder={(id) => updateAppointment(id, { reminderSent: true }, null)}
          onDelete={(id) => {
            const appt = data.appointments.find((a) => a.id === id)
            setData((d) => ({ ...d, appointments: d.appointments.filter((a) => a.id !== id) }))
            if (appt) syncAppointment('delete', appt)
          }} />
      )}
      {tab === 'book' && <BookForm data={data} onBook={(a) => { const created = addAppointment(a); setNotice(`Booking confirmed for ${created.patientName} on ${formatDateUS(created.date)} at ${formatTime12(created.time)}. It is saved in Today's Queue${data.settings.sheetWebAppUrl ? ' and will sync to Google Sheets' : ''}. No WhatsApp message was sent.`); setTab('queue'); setDate(created.date) }} source="admin" />}
      {tab === 'whatsapp' && <WhatsAppSimulator data={data} onBook={addAppointment} />}
      {tab === 'link' && <BookingLinkView data={data} publicLink={publicLink} />}
      {tab === 'doctors' && <DoctorsView data={data} setData={setData} />}
      {tab === 'services' && <ServicesView data={data} setData={setData} />}
      {tab === 'holidays' && <HolidaysView data={data} setData={setData} />}
      {tab === 'sheets' && (
        <SheetsView data={data} setData={setData} testResult={testResult} setTestResult={setTestResult}
          onTest={async () => {
            const r = await pingSheet(data.settings.sheetWebAppUrl)
            setTestResult(r)
            logSync('ping', r.ok ? 'ok' : 'error', r.message)
          }}
          onSyncAll={async () => {
            if (!data.settings.sheetWebAppUrl) { setTestResult({ ok: false, message: 'Paste your Apps Script Web App URL first.' }); return }
            let pushed = 0
            for (const a of data.appointments) {
              const r = await pushToSheet(data.settings.sheetWebAppUrl, 'upsert', { ...a, doctor: doctorName(data, a.doctorId), service: serviceName(data, a.serviceId) })
              if (r.ok) pushed++
            }
            logSync('sync-all', 'ok', `${pushed} appointments have been sent to the Sheet.`)
            setTestResult({ ok: true, message: `${pushed} appointments have been sent to the Sheet.` })
          }} />
      )}
      {tab === 'report' && <ReportView data={data} date={date} setDate={setDate} />}
      {tab === 'guide' && <GuideView />}
      {tab === 'settings' && (
        <SettingsView data={data} setData={setData} pinHash={pinHash} setPinHash={setPinHash}
          onPinChanged={() => setNotice('PIN changed.')} />
      )}

      <footer>
        Clinic Appointment Automation — bookings are stored in this browser (localStorage) and in Google Sheets once connected.
        No real WhatsApp message is sent without each clinic's own WhatsApp Cloud API setup.
      </footer>
    </div>
  )
}

// ---------- Queue ----------
function QueueView({ data, date, setDate, stats, dayAppts, onStatus, onReminder, onDelete }) {
  return (
    <div className="card">
      <h2>Today's Queue</h2>
      <p className="muted">Bookings for the selected date. A booking is saved here first, then synced to Google Sheets when connected.</p>
      <label>Date</label>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <div className="grid" style={{ marginTop: 14 }}>
        <div className="stat"><b>{stats.total}</b>Total Today</div>
        <div className="stat"><b>{stats.confirmed}</b>Confirmed</div>
        <div className="stat"><b>{stats.completed}</b>Completed</div>
        <div className="stat"><b>{stats.cancelled}</b>Cancelled</div>
      </div>
      {dayAppts.length === 0 ? (
        <p className="muted" style={{ marginTop: 16 }}>No appointments on this day. Add a doctor first, then book an appointment.</p>
      ) : (
        <table className="table" style={{ marginTop: 16 }}>
          <thead><tr><th>Time</th><th>Patient</th><th>Doctor / Service</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {[...dayAppts].sort((a, b) => a.time.localeCompare(b.time)).map((a) => (
              <tr key={a.id}>
                <td>{formatTime12(a.time)}</td>
                <td><b>{a.patientName}</b><br /><span className="muted">{a.phone}</span><br /><span className="muted">{a.problem || ''}</span></td>
                <td>{doctorName(data, a.doctorId)}<br /><span className="muted">{serviceName(data, a.serviceId)} — ${serviceFee(data, a.serviceId)}</span><br /><span className="muted">Source: {a.source}</span></td>
                <td>{a.status}{a.reminderSent ? <><br /><span className="muted">Reminder sent</span></> : null}</td>
                <td>
                  <div className="row">
                    {a.status !== 'completed' && <button className="btn small" onClick={() => onStatus(a.id, 'completed')}>Complete</button>}
                    {a.status === 'completed' ? null : <button className="btn small secondary" onClick={() => onStatus(a.id, 'confirmed')}>Confirm</button>}
                    <button className="btn small secondary" onClick={() => onStatus(a.id, 'cancelled')}>Cancel</button>
                    <button className="btn small secondary" onClick={() => onStatus(a.id, 'no-show')}>No-show</button>
                    {!a.reminderSent && <button className="btn small secondary" onClick={() => onReminder(a.id)}>Mark Reminder Sent</button>}
                    <button className="btn small danger" onClick={() => onDelete(a.id)}>Delete</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="notice">Reminder: the reminder button only marks a reminder as sent in this demo. In production, the reminder goes by WhatsApp 1 hour before the appointment through n8n / Make — it is not sent automatically here.</div>
    </div>
  )
}

// ---------- Booking form (admin + public share the same logic) ----------
function BookForm({ data, onBook, source }) {
  const activeDoctors = data.doctors.filter((d) => d.isActive)
  const activeServices = data.services.filter((s) => s.isActive)
  const [doctorId, setDoctorId] = useState(activeDoctors[0]?.id || '')
  const [serviceId, setServiceId] = useState(activeServices[0]?.id || '')
  const [bookDate, setBookDate] = useState(todayISO())
  const [time, setTime] = useState('')
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [problem, setProblem] = useState('')
  const [error, setError] = useState('')

  const doctor = data.doctors.find((d) => d.id === Number(doctorId))
  const { slots, holiday } = getAvailableSlots(doctor, bookDate, data.appointments, data.holidays)
  const service = data.services.find((s) => s.id === Number(serviceId))

  function submit(e) {
    e.preventDefault()
    if (!name.trim()) { setError('Enter the patient name.'); return }
    if (!phone.trim()) { setError('Enter a phone number.'); return }
    if (!doctorId || !serviceId) { setError('Choose a doctor and a service.'); return }
    if (holiday) { setError(`The clinic is closed on this date: ${holiday.reason || holiday.title || 'Holiday'}. Please choose another date.`); return }
    if (!time) { setError('Choose a free slot.'); return }
    const clash = data.appointments.some((a) => a.doctorId === Number(doctorId) && a.date === bookDate && a.time === time && a.status !== 'cancelled')
    if (clash) { setError('This time was just booked by someone else. Please choose another slot.'); return }
    onBook({ patientName: name.trim(), phone: phone.trim(), problem: problem.trim(), doctorId: Number(doctorId), serviceId: Number(serviceId), date: bookDate, time, source })
  }

  return (
    <div className="card">
      <h2>Book Appointment</h2>
      {service && <p className="muted">{service.name} — ${service.fee} • {service.durationMinutes} minutes</p>}
      <form onSubmit={submit}>
        <label>Doctor</label>
        <select value={doctorId} onChange={(e) => { setDoctorId(e.target.value); setTime('') }}>
          {activeDoctors.map((d) => <option key={d.id} value={d.id}>{d.name} — {d.specialty} ({d.startTime}–{d.endTime})</option>)}
        </select>
        <label>Service</label>
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
          {activeServices.map((s) => <option key={s.id} value={s.id}>{s.name} — ${s.fee} • {s.durationMinutes} min</option>)}
        </select>
        <label>Date</label>
        <input type="date" value={bookDate} onChange={(e) => { setBookDate(e.target.value); setTime('') }} />
        <label>Free Slot</label>
        {holiday ? (
          <div className="error">The clinic is closed on this date: {holiday.reason || holiday.title || 'Holiday'}. Please choose another date.</div>
        ) : slots.length === 0 ? (
          <p className="muted">No free slots on this date. Choose another date or doctor.</p>
        ) : (
          <div className="slot-grid">
            {slots.map((s) => (
              <button type="button" key={s} className={`slot ${time === s ? 'selected' : ''}`} onClick={() => setTime(s)}>{formatTime12(s)}</button>
            ))}
          </div>
        )}
        <label>Patient Name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Patient name" />
        <label>Phone / WhatsApp</label>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+971 50 123 4567" />
        <label>Problem (optional)</label>
        <input value={problem} onChange={(e) => setProblem(e.target.value)} placeholder="e.g. Fever, tooth pain" />
        {error && <div className="error">{error}</div>}
        <div style={{ marginTop: 16 }}><button className="btn" type="submit">Confirm Booking</button></div>
      </form>
    </div>
  )
}

// ---------- Public booking page (?view=book) ----------
function PublicBooking({ data, onBook }) {
  const [done, setDone] = useState(null)
  if (done) {
    return (
      <div className="app">
        <div className="card" style={{ textAlign: 'center', marginTop: 40 }}>
          <h1>Booking Confirmed</h1>
          <p><b>{done.patientName}</b> — {serviceName(data, done.serviceId)} with {doctorName(data, done.doctorId)}</p>
          <p>{formatDateUS(done.date)} at {formatTime12(done.time)}</p>
          <p className="muted">{data.settings.clinicName} • {data.settings.address} • {data.settings.clinicPhone}</p>
          <p className="muted">Please arrive on time. The clinic will confirm by phone or WhatsApp.</p>
          <button className="btn" onClick={() => setDone(null)}>Book Another Appointment</button>
        </div>
      </div>
    )
  }
  return (
    <div className="app">
      <div className="public-hero">
        <h1>{data.settings.clinicName}</h1>
        <p className="muted">{data.settings.address} • {data.settings.clinicPhone}</p>
        <p>Book an appointment in 5 steps — no sign-in, no password needed.</p>
        <div className="steps">
          <span className="step">1. Service</span><span className="step">2. Doctor</span><span className="step">3. Date</span><span className="step">4. Free Slot</span><span className="step">5. Your Details</span>
        </div>
      </div>
      <BookForm data={data} source="link" onBook={(a) => setDone(a)} />
      <footer>Your booking is saved with the clinic. No account is created.</footer>
    </div>
  )
}

// ---------- WhatsApp simulator ----------
function WhatsAppSimulator({ data, onBook }) {
  const [messages, setMessages] = useState([
    { from: 'bot', text: 'Hello! Welcome to the clinic. I can help you book an appointment.\nWhat is your name?' },
  ])
  const [step, setStep] = useState(0) // 0 name, 1 phone, 2 problem, 3 doctor, 4 date, 5 slot, 6 done
  const [draft, setDraft] = useState({ name: '', phone: '', problem: '', doctorId: '', date: todayISO(), time: '' })
  const [input, setInput] = useState('')

  function say(from, text) { setMessages((m) => [...m, { from, text }]) }

  function send() {
    const value = input.trim()
    if (!value && step < 3) return
    if (step < 3) say('user', value)
    if (step === 0) {
      setDraft((d) => ({ ...d, name: value }))
      say('bot', `Nice to meet you, ${value}. What is your phone / WhatsApp number?`)
      setStep(1)
    } else if (step === 1) {
      setDraft((d) => ({ ...d, phone: value }))
      say('bot', 'What is the problem or reason for the visit?')
      setStep(2)
    } else if (step === 2) {
      setDraft((d) => ({ ...d, problem: value }))
      say('bot', `Thanks. Which doctor? Reply with the number:\n${data.doctors.filter((d) => d.isActive).map((d, i) => `${i + 1}. ${d.name} — ${d.specialty}`).join('\n')}`)
      setStep(3)
    } else if (step === 3) {
      const idx = parseInt(value, 10) - 1
      const doctor = data.doctors.filter((d) => d.isActive)[idx]
      if (!doctor) { say('bot', 'Please reply with a doctor number from the list.'); return }
      setDraft((d) => ({ ...d, doctorId: doctor.id }))
      say('bot', `You chose ${doctor.name}. What date? Reply as YYYY-MM-DD, for example ${todayISO()}.`)
      setStep(4)
    } else if (step === 4) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) { say('bot', 'Please reply with a date as YYYY-MM-DD.'); return }
      const doctor = data.doctors.find((d) => d.id === draft.doctorId)
      const { slots, holiday } = getAvailableSlots(doctor, value, data.appointments, data.holidays)
      if (holiday) { say('bot', `The clinic is closed on that date: ${holiday.reason || 'Holiday'}. Please choose another date.`); return }
      if (slots.length === 0) { say('bot', 'No free slots on that date. Please choose another date.'); return }
      setDraft((d) => ({ ...d, date: value }))
      say('bot', `Free slots on ${value}:\n${slots.map((s, i) => `${i + 1}. ${formatTime12(s)}`).join('\n')}\nReply with the slot number.`)
      setStep(5)
    } else if (step === 5) {
      const doctor = data.doctors.find((d) => d.id === draft.doctorId)
      const { slots } = getAvailableSlots(doctor, draft.date, data.appointments, data.holidays)
      const slot = slots[parseInt(value, 10) - 1]
      if (!slot) { say('bot', 'Please reply with a slot number from the list.'); return }
      const serviceId = data.services.find((s) => s.isActive)?.id || ''
      const created = onBook({ patientName: draft.name, phone: draft.phone, problem: draft.problem, doctorId: draft.doctorId, serviceId, date: draft.date, time: slot, source: 'whatsapp' })
      say('bot', `Booking confirmed! ${created.patientName} — ${serviceName(data, serviceId)} with ${doctor.name} on ${formatDateUS(created.date)} at ${formatTime12(created.time)}.\nYour booking is saved in Today's Queue. This is a simulator — no real WhatsApp message was sent.`)
      setStep(6)
    }
    setInput('')
  }

  return (
    <div className="card">
      <h2>WhatsApp Booking Simulator</h2>
      <p className="muted">This is a working model of the WhatsApp chat, without any API key. In production, the same chat would run through WhatsApp Cloud API + n8n / Make + GPT.</p>
      <div className="chat">
        {messages.map((m, i) => <div key={i} className={`msg ${m.from}`}>{m.text}</div>)}
      </div>
      {step < 6 ? (
        <div className="row" style={{ marginTop: 12 }}>
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Type your reply…" onKeyDown={(e) => { if (e.key === 'Enter') send() }} />
          <button className="btn" onClick={send}>Send</button>
        </div>
      ) : (
        <div style={{ marginTop: 12 }}><button className="btn secondary" onClick={() => { setMessages([{ from: 'bot', text: 'Hello! Welcome to the clinic. I can help you book an appointment.\nWhat is your name?' }]); setStep(0); setDraft({ name: '', phone: '', problem: '', doctorId: '', date: todayISO(), time: '' }) }}>Start New Chat</button></div>
      )}
    </div>
  )
}

// ---------- Booking Link ----------
function BookingLinkView({ data, publicLink }) {
  const [copied, setCopied] = useState(false)
  function copy() {
    if (navigator.clipboard) navigator.clipboard.writeText(publicLink)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div className="card">
      <h2>Booking Link</h2>
      <p className="muted">This is the public booking link for patients. Share it on WhatsApp. The patient picks the doctor, service, date and a free slot — no password needed. The booking goes to Today's Queue and to Google Sheets when connected.</p>
      <label>Your patient booking link — send this to patients</label>
      <input readOnly value={publicLink} onClick={(e) => e.target.select()} />
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn" onClick={copy}>{copied ? 'Copied!' : 'Copy Booking Link'}</button>
        <a className="btn secondary" style={{ textDecoration: 'none', padding: '10px 16px', borderRadius: 9 }} href={`https://wa.me/?text=${encodeURIComponent(`Book your appointment here: ${publicLink}`)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
        <a className="btn secondary" style={{ textDecoration: 'none', padding: '10px 16px', borderRadius: 9 }} href={publicLink} target="_blank" rel="noreferrer">Open Booking Page</a>
      </div>
      <div className="notice">
        <b>What the patient sees:</b> {data.settings.clinicName} — pick service, doctor, date and a free slot, enter name and phone, then a confirmation screen. No sign-in.
      </div>
      <p className="muted">Do not send the admin panel link to patients. The admin panel is PIN-locked and for staff only.</p>
    </div>
  )
}

// ---------- Doctors ----------
function DoctorsView({ data, setData }) {
  const [form, setForm] = useState({ name: '', specialty: 'General Physician', phone: '', startTime: '10:00', endTime: '14:00', slotMinutes: 30 })
  return (
    <div className="card">
      <h2>Doctors / Staff</h2>
      {data.doctors.length === 0 && <p className="muted">Add a doctor first — bookings need a doctor with working hours.</p>}
      <table className="table">
        <thead><tr><th>Name</th><th>Specialty</th><th>Hours</th><th>Slot</th><th>Actions</th></tr></thead>
        <tbody>
          {data.doctors.map((d) => (
            <tr key={d.id}>
              <td><b>{d.name}</b><br /><span className="muted">{d.phone}</span></td>
              <td>{d.specialty}</td>
              <td>{d.startTime}–{d.endTime}</td>
              <td>{d.slotMinutes} min</td>
              <td><button className="btn small danger" onClick={() => setData((x) => ({ ...x, doctors: x.doctors.filter((y) => y.id !== d.id) }))}>Delete</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Add Doctor</h3>
      <label>Name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Dr Ayesha" />
      <label>Specialty</label><input value={form.specialty} onChange={(e) => setForm({ ...form, specialty: e.target.value })} />
      <label>Phone</label><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+971 50 123 4567" />
      <div className="grid">
        <div><label>Start Time</label><input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} /></div>
        <div><label>End Time</label><input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} /></div>
        <div><label>Slot Minutes</label><input type="number" value={form.slotMinutes} onChange={(e) => setForm({ ...form, slotMinutes: Number(e.target.value) })} /></div>
      </div>
      <div style={{ marginTop: 14 }}><button className="btn" onClick={() => {
        if (!form.name.trim()) return
        setData((d) => ({ ...d, doctors: [...d.doctors, { ...form, id: nextId(d.doctors), isActive: true }] }))
        setForm({ name: '', specialty: 'General Physician', phone: '', startTime: '10:00', endTime: '14:00', slotMinutes: 30 })
      }}>Add Doctor</button></div>
    </div>
  )
}

// ---------- Services ----------
function ServicesView({ data, setData }) {
  const [form, setForm] = useState({ name: '', description: '', durationMinutes: 30, fee: 25 })
  return (
    <div className="card">
      <h2>Services</h2>
      <table className="table">
        <thead><tr><th>Service</th><th>Duration</th><th>Fee</th><th>Actions</th></tr></thead>
        <tbody>
          {data.services.map((s) => (
            <tr key={s.id}><td><b>{s.name}</b><br /><span className="muted">{s.description}</span></td><td>{s.durationMinutes} min</td><td>${s.fee}</td>
              <td><button className="btn small danger" onClick={() => setData((d) => ({ ...d, services: d.services.filter((x) => x.id !== s.id) }))}>Delete</button></td></tr>
          ))}
        </tbody>
      </table>
      <h3>Add Service</h3>
      <label>Name</label><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="General Consultation" />
      <label>Description</label><input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <div className="grid">
        <div><label>Duration (minutes)</label><input type="number" value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: Number(e.target.value) })} /></div>
        <div><label>Fee ($)</label><input type="number" value={form.fee} onChange={(e) => setForm({ ...form, fee: Number(e.target.value) })} /></div>
      </div>
      <div style={{ marginTop: 14 }}><button className="btn" onClick={() => {
        if (!form.name.trim()) return
        setData((d) => ({ ...d, services: [...d.services, { ...form, id: nextId(d.services), isActive: true }] }))
        setForm({ name: '', description: '', durationMinutes: 30, fee: 25 })
      }}>Add Service</button></div>
    </div>
  )
}

// ---------- Holidays ----------
function HolidaysView({ data, setData }) {
  const [form, setForm] = useState({ date: todayISO(), scope: 'clinic', doctorId: '', reason: '' })
  return (
    <div className="card">
      <h2>Holidays</h2>
      <p className="muted">Holidays block all slots and bookings on that date — for the whole clinic or for one doctor.</p>
      {data.holidays.length === 0 ? <p className="muted">No holidays yet.</p> : (
        <table className="table">
          <thead><tr><th>Date</th><th>Scope</th><th>Reason</th><th>Actions</th></tr></thead>
          <tbody>
            {data.holidays.map((h) => (
              <tr key={h.id}><td>{formatDateUS(h.date)}</td><td>{h.scope === 'clinic' ? 'Whole Clinic' : doctorName(data, h.doctorId)}</td><td>{h.reason}</td>
                <td><button className="btn small danger" onClick={() => setData((d) => ({ ...d, holidays: d.holidays.filter((x) => x.id !== h.id) }))}>Delete</button></td></tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Add Holiday</h3>
      <label>Date</label><input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
      <label>Scope</label>
      <select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })}>
        <option value="clinic">Whole Clinic</option>
        <option value="doctor">One Doctor</option>
      </select>
      {form.scope === 'doctor' && (<><label>Doctor</label><select value={form.doctorId} onChange={(e) => setForm({ ...form, doctorId: Number(e.target.value) })}><option value="">Choose a doctor</option>{data.doctors.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></>)}
      <label>Reason</label><input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Public holiday, Staff training" />
      <div style={{ marginTop: 14 }}><button className="btn" onClick={() => {
        setData((d) => ({ ...d, holidays: [...d.holidays, { ...form, id: nextId(d.holidays), title: form.reason }] }))
        setForm({ date: todayISO(), scope: 'clinic', doctorId: '', reason: '' })
      }}>Add Holiday</button></div>
    </div>
  )
}

// ---------- Google Sheets ----------
function SheetsView({ data, setData, testResult, setTestResult, onTest, onSyncAll }) {
  const [url, setUrl] = useState(data.settings.sheetWebAppUrl || '')
  const [copied, setCopied] = useState(false)
  return (
    <div className="card">
      <h2>Google Sheets</h2>
      <p className="muted">
        {data.settings.sheetWebAppUrl
          ? <><span className="badge">Sheets Connected</span> Bookings sync to your Google Sheet. A Sheets failure never blocks a booking — it is saved here first.</>
          : <><span className="badge warn">Sheets Not Connected</span> Bookings are saved in this browser only until you connect a Sheet.</>}
      </p>
      <label>Apps Script Web App URL</label>
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://script.google.com/macros/s/YOUR_SCRIPT_ID/exec" />
      <div className="row" style={{ marginTop: 12 }}>
        <button className="btn" onClick={() => { setData((d) => ({ ...d, settings: { ...d.settings, sheetWebAppUrl: url.trim() } })); setTestResult({ ok: true, message: 'Web App URL saved. Use Test Connection to check it.' }) }}>Save URL</button>
        <button className="btn secondary" onClick={onTest}>Test Connection</button>
        <button className="btn secondary" onClick={onSyncAll}>Sync All to Sheet</button>
      </div>
      {testResult && <div className={testResult.ok ? 'success' : 'error'}>{testResult.message}</div>}
      <h3>Sync Log</h3>
      {(data.syncLog || []).length === 0 ? <p className="muted">No sync activity yet.</p> : (
        <table className="table">
          <thead><tr><th>Time</th><th>Event</th><th>Status</th><th>Message</th></tr></thead>
          <tbody>
            {(data.syncLog || []).slice(0, 20).map((e) => (
              <tr key={e.id}><td>{new Date(e.createdAt).toLocaleString('en-US')}</td><td>{e.event}</td><td>{e.status}</td><td>{e.message}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      <h3>Apps Script Code (Code.gs) — copy and paste</h3>
      <p className="muted">Deploy this in your Google Sheet. It creates the Bookings, Doctors, Services and Holidays tabs, blocks double bookings and holidays, and accepts bookings from this app.</p>
      <div className="row"><button className="btn secondary" onClick={() => { if (navigator.clipboard) navigator.clipboard.writeText(APPS_SCRIPT_CODE); setCopied(true); setTimeout(() => setCopied(false), 2000) }}>{copied ? 'Copied!' : 'Copy Code.gs'}</button></div>
      <pre className="code">{APPS_SCRIPT_CODE}</pre>
      <h3>5-Step Deploy Guide</h3>
      <ol className="muted" style={{ lineHeight: 1.7 }}>
        <li>Create a Google Sheet. Add tabs named Bookings, Doctors, Services, Holidays with the headers shown in the code comments.</li>
        <li>In the Sheet, go to Extensions → Apps Script. Delete the default Code.gs and paste the code above.</li>
        <li>Click Deploy → New deployment → Web app. Execute as: Me. Who has access: Anyone.</li>
        <li>Copy the Web App URL (ending in /exec) and paste it in the field above, then click Save URL.</li>
        <li>Click Test Connection. It should say “Connection successful — the Sheet is responding.” Then click Sync All to Sheet.</li>
      </ol>
    </div>
  )
}

// ---------- Daily Report ----------
function ReportView({ data, date, setDate }) {
  const day = data.appointments.filter((a) => a.date === date)
  const byDoctor = {}
  const byService = {}
  const bySource = {}
  day.forEach((a) => {
    const d = doctorName(data, a.doctorId); byDoctor[d] = (byDoctor[d] || 0) + 1
    const s = serviceName(data, a.serviceId); byService[s] = (byService[s] || 0) + 1
    bySource[a.source] = (bySource[a.source] || 0) + 1
  })
  return (
    <div className="card">
      <h2>Daily Report</h2>
      <label>Date</label>
      <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      <div className="grid" style={{ marginTop: 14 }}>
        <div className="stat"><b>{day.length}</b>Total Bookings</div>
        <div className="stat"><b>{day.filter((a) => a.status === 'completed').length}</b>Completed</div>
        <div className="stat"><b>{day.filter((a) => a.status === 'cancelled').length}</b>Cancelled</div>
        <div className="stat"><b>${day.filter((a) => a.status !== 'cancelled').reduce((sum, a) => sum + serviceFee(data, a.serviceId), 0)}</b>Fees (booked)</div>
      </div>
      <h3>By Doctor</h3>
      {Object.keys(byDoctor).length === 0 ? <p className="muted">No bookings on this date.</p> : <ul>{Object.entries(byDoctor).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>}
      <h3>By Service</h3>
      {Object.keys(byService).length === 0 ? null : <ul>{Object.entries(byService).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>}
      <h3>By Source</h3>
      {Object.keys(bySource).length === 0 ? null : <ul>{Object.entries(bySource).map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>}
      <div className="notice"><b>Owner summary for {formatDateUS(date)}:</b> {day.length} booking(s) in total, {day.filter((a) => a.status === 'completed').length} completed, {day.filter((a) => a.status === 'cancelled').length} cancelled. In production this report would be emailed at 9 PM through n8n / Make — here it is shown on screen only.</div>
    </div>
  )
}

// ---------- How It Works ----------
function GuideView() {
  return (
    <div className="card">
      <h2>How It Works</h2>
      <h3>1. Patient books</h3>
      <p className="muted">The patient opens the public booking link, picks a service, doctor, date and a free slot, enters name and phone, and gets a confirmation screen. No sign-in, no password.</p>
      <h3>2. Booking is saved</h3>
      <p className="muted">The booking appears in Today's Queue and is saved in Google Sheets once connected. Double booking is blocked, and holidays block slots.</p>
      <h3>3. Clinic manages it</h3>
      <p className="muted">Staff use the PIN-locked admin panel to confirm, complete or cancel bookings, manage doctors, services and holidays, and check the Daily Report.</p>
      <h3>Phase 1 — No WhatsApp API needed</h3>
      <p className="muted">Booking Link + Queue + Google Sheet work without any WhatsApp API. Staff confirm bookings by phone or WhatsApp manually.</p>
      <h3>Phase 2 — Automatic WhatsApp (optional)</h3>
      <p className="muted">For automatic WhatsApp confirmation and reminders 1 hour before an appointment, each clinic needs its own WhatsApp Cloud API setup from its own Facebook / Meta Business login, with its own phone number verified by OTP. The seller sets it up in n8n / Make for that clinic. One seller account cannot be reused for all clinics.</p>
      <h3>What the clinic provides</h3>
      <p className="muted">Its own WhatsApp number, its own Google account / Sheet, and its doctors, services and clinic details. The seller provides the setup and the booking link.</p>
    </div>
  )
}

// ---------- Settings ----------
function SettingsView({ data, setData, pinHash, setPinHash, onPinChanged }) {
  const [form, setForm] = useState(data.settings)
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [pinMsg, setPinMsg] = useState('')
  return (
    <div className="card">
      <h2>Settings</h2>
      <label>Clinic Name</label>
      <input value={form.clinicName} onChange={(e) => setForm({ ...form, clinicName: e.target.value })} />
      <label>Clinic Phone</label>
      <input value={form.clinicPhone} onChange={(e) => setForm({ ...form, clinicPhone: e.target.value })} />
      <label>WhatsApp Number</label>
      <input value={form.whatsappNumber} onChange={(e) => setForm({ ...form, whatsappNumber: e.target.value })} />
      <label>Address</label>
      <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
      <div style={{ marginTop: 14 }}><button className="btn" onClick={() => setData((d) => ({ ...d, settings: { ...form } }))}>Save Clinic Profile</button></div>

      <h3>Change Admin PIN</h3>
      <p className="muted">The PIN is stored only as a SHA-256 hash. It is needed to open the admin panel.</p>
      <label>Current PIN</label>
      <input value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="••••" />
      <label>New PIN (4 digits)</label>
      <input value={newPin} onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="••••" />
      {pinMsg && <div className="success">{pinMsg}</div>}
      <div style={{ marginTop: 14 }}><button className="btn secondary" onClick={async () => {
        if (!pinHash) { setPinMsg('No PIN is set yet. Set one on first open.'); return }
        const currentHash = await sha256Hex(currentPin)
        if (currentHash !== pinHash) { setPinMsg('Current PIN is wrong.'); return }
        if (!/^\d{4}$/.test(newPin)) { setPinMsg('Enter a 4-digit new PIN.'); return }
        const hash = await sha256Hex(newPin)
        localStorage.setItem(PIN_KEY, hash)
        setPinHash(hash)
        setCurrentPin(''); setNewPin('')
        setPinMsg('PIN changed.')
        onPinChanged()
      }}>Change PIN</button></div>
      <div className="notice">Demo note: data in this Vercel version is stored in this browser (localStorage). Each browser / device has its own copy. Google Sheets is the shared record once connected.</div>
    </div>
  )
}
