// Subtract one calendar year in local time, clamping Feb 29 to Feb 28.
export function yearStart(now) {
  const date = new Date(now);
  const month = date.getMonth();
  date.setFullYear(date.getFullYear() - 1);
  if (date.getMonth() !== month) date.setDate(0);
  return date.getTime();
}

export function localDay(ms) {
  const date = new Date(ms);
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
}
