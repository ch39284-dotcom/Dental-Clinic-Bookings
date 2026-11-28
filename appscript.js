// Copy-paste Google Apps Script (Code.gs) for Clinic Appointment Automation.
// The clinic pastes this into script.google.com, deploys it as a web app,
// and pastes the Web App URL into Settings in the app.

export const APPS_SCRIPT_CODE = String.raw`// Clinic Appointment Automation — Google Apps Script backend (Code.gs)
// 1. Create a Google Sheet with these tabs and headers (first row):
//    Bookings:  Date | Time | Patient Name | Phone | Problem | Service | Doctor | Status | Source | Booked At
//    Doctors:   Name | Specialty | Phone | Start Time | End Time | Slot Minutes
//    Services:  Name | Description | Duration Minutes | Fee
//    Holidays:  Date | Scope | Doctor | Reason
// 2. In the Sheet: Extensions > Apps Script. Delete Code.gs and paste this file.
// 3. Deploy > New deployment > Web app. Execute as: Me.
//    Who has access: Anyone. Copy the Web App URL (/exec) into the app's
//    Google Sheets tab. A booking is never blocked if the Sheet fails.

const BOOKING_HEADERS = ['Date','Time','Patient Name','Phone','Problem','Service','Doctor','Status','Source','Booked At'];

function getSheet(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    if (headers) sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  return sheet;
}

function findRow(sheet, date, time, doctor) {
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    const rowDate = row[0] instanceof Date
      ? Utilities.formatDate(row[0], Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(row[0]);
    if (rowDate === String(date) && String(row[1]) === String(time) && String(row[6]) === String(doctor)) {
      return i + 1; // 1-based row number
    }
  }
  return -1;
}

function isHoliday(date) {
  const sheet = getSheet('Holidays', ['Date','Scope','Doctor','Reason']);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const rowDate = values[i][0] instanceof Date
      ? Utilities.formatDate(values[i][0], Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : String(values[i][0]);
    if (rowDate === String(date)) return true;
  }
  return false;
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'ping') {
    return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'pong' }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true, message: 'Clinic Appointment Automation is running.' }))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const action = body.action || 'upsert';
    const a = body.appointment || {};
    const sheet = getSheet('Bookings', BOOKING_HEADERS);

    if (action === 'delete') {
      const row = findRow(sheet, a.date, a.time, a.doctor || '');
      if (row > 0) sheet.deleteRow(row);
      return json({ ok: true });
    }

    // Block holidays and double bookings on the Sheet side too.
    if (isHoliday(a.date)) {
      return json({ ok: false, error: 'The clinic is closed on this date.' });
    }
    const existing = findRow(sheet, a.date, a.time, a.doctor || '');
    if (existing > 0 && action === 'upsert') {
      const status = sheet.getRange(existing, 8).getValue();
      if (String(status) !== 'cancelled') {
        return json({ ok: false, error: 'This time was just booked by someone else.' });
      }
    }

    const values = [
      a.date || '', a.time || '', a.patientName || '', a.phone || '',
      a.problem || '', a.service || '', a.doctor || '',
      a.status || 'confirmed', a.source || 'link', a.bookedAt || new Date().toISOString(),
    ];
    if (existing > 0) {
      sheet.getRange(existing, 1, 1, values.length).setValues([values]);
    } else {
      sheet.appendRow(values);
    }
    return json({ ok: true });
  } catch (err) {
    return json({ ok: false, error: String(err) });
  }
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`
