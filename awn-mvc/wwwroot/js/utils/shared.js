/* Formatting, validation, storage and export utilities without feature dependencies. */
(() => {
  function escapeHtml(value) { const element = document.createElement('span'); element.textContent = String(value ?? ''); return element.innerHTML; }
  function today(timeZone = 'Asia/Amman') {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
  }
  // Times are shown as the school keeps them: the zone of the signed-in school, or of the school an admin chose.
  let chosenZone = null;
  function schoolZone() {
    if (chosenZone) return chosenZone;
    try { const session = JSON.parse(localStorage.getItem('awn_session') || 'null'); if (session?.timeZone) return session.timeZone; } catch { /* storage unavailable */ }
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Amman';
  }
  function setSchoolZone(zone) {
    try { new Intl.DateTimeFormat('en', { timeZone:zone }); chosenZone = zone || null; } catch { chosenZone = null; }
  }
  const calendarDay = /^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.0+)?Z?)?$/;
  // The server sends timestamps in UTC; one without a zone is UTC too, never the device's local time.
  function instant(value) {
    if (value instanceof Date) return value;
    const text = String(value);
    return new Date(/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(text) ? text + 'Z' : text);
  }
  const fieldOptions = ['weekday','year','month','day','hour','minute','second'];
  function formatDate(value, options = {}) {
    if (!value) return '—';
    const day = calendarDay.exec(String(value));
    const date = day ? new Date(`${day[1]}T12:00:00Z`) : instant(value);
    if (Number.isNaN(date.valueOf())) return '—';
    const style = Object.keys(options).some((key) => fieldOptions.includes(key)) ? {} : { dateStyle:'medium' };
    return new Intl.DateTimeFormat('ar-JO-u-nu-latn', { timeZone: day ? 'UTC' : schoolZone(), ...style, ...options }).format(date);
  }
  function dateTime(value, options = {}) {
    if (!value) return '—';
    const date = instant(value);
    if (Number.isNaN(date.valueOf())) return '—';
    const style = Object.keys(options).some((key) => fieldOptions.includes(key)) ? {} : { dateStyle:'medium', timeStyle:'short' };
    return new Intl.DateTimeFormat('ar-JO-u-nu-latn', { timeZone:schoolZone(), ...style, ...options }).format(date);
  }
  function validDate(value) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).valueOf()) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value; }
  function csvCell(value) { const text = String(value ?? ''); return '"' + (/^[\s]*[=+@-]/.test(text) ? "'" + text : text).replace(/"/g, '""') + '"'; }
  function csv(rows) { return '\uFEFF' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n'); }
  function downloadCsv(filename, rows) {
    const url = URL.createObjectURL(new Blob([csv(rows)], { type:'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href=url; link.download=filename; document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const storage = Object.freeze({
    read(key, fallback = null) { try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); } catch { return fallback; } },
    write(key, value) { localStorage.setItem(key, JSON.stringify(value)); return value; },
    remove(key) { localStorage.removeItem(key); },
  });
  const response = (success, data = null, message = '') => ({ success, data, message });
  function unwrap(result) { if (!result || result.success !== true) throw new Error(result?.message || 'تعذر تنفيذ العملية'); return result.data; }
  window.AwnUtils = Object.freeze({ escapeHtml, today, formatDate, dateTime, schoolZone, setSchoolZone, validDate, csvCell, csv, downloadCsv, storage, response, unwrap, number:(value, options={}) => new Intl.NumberFormat('ar-JO-u-nu-latn',options).format(value) });
})();
