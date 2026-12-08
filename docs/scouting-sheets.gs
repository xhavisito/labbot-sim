/**
 * Scouting compartido LabBot: Google Apps Script (web app) sobre una hoja de Google Sheets.
 * Pasos en docs/scouting-sheets.md. Los PINs viven en Propiedades del script (PINS), no en el repo ni en la hoja.
 * Hoja "registros": columnas id | ts | json. Un registro por match+equipo; gana el ts más reciente.
 */
function sheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName('registros');
  if (!sh) { sh = ss.insertSheet('registros'); sh.appendRow(['id', 'ts', 'json']); }
  return sh;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

// Lectura: cualquiera con la URL del web app.
function doGet() {
  var v = sheet_().getDataRange().getValues(); v.shift();
  return out_({ ok: true, recs: v.filter(function (r) { return r[2]; }).map(function (r) { return JSON.parse(r[2]); }) });
}

// Escritura: body JSON (text/plain) { pin, recs:[...] }. PIN validado aquí.
function doPost(e) {
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var b = JSON.parse(e.postData.contents);
    var pins = (PropertiesService.getScriptProperties().getProperty('PINS') || '').split(',')
      .map(function (p) { return p.split(':').pop().trim(); }).filter(String);
    if (!b.pin || pins.indexOf(String(b.pin)) < 0) return out_({ ok: false, error: 'PIN incorrecto' });
    if (!b.recs || b.recs.length > 200) return out_({ ok: false, error: 'demasiados registros' });
    var sh = sheet_(), data = sh.getDataRange().getValues(), idx = {};
    for (var i = 1; i < data.length; i++) idx[data[i][0]] = i + 1;
    b.recs.forEach(function (r) {
      if (!r.id || typeof r.ts !== 'number') return;
      var row = idx[r.id];
      if (!row) { sh.appendRow([r.id, r.ts, JSON.stringify(r)]); idx[r.id] = sh.getLastRow(); }
      else if (r.ts > Number(sh.getRange(row, 2).getValue())) sh.getRange(row, 1, 1, 3).setValues([[r.id, r.ts, JSON.stringify(r)]]);
    });
    return out_({ ok: true });
  } finally { lock.releaseLock(); }
}
