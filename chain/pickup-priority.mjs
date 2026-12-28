// Distance is for dispatch priority only. It never limits eligibility by kilometres.
export function distanceMetres(drop, location) {
  if (
    ![drop, location].every(
      (p) =>
        p &&
        Number.isFinite(p.latitude) &&
        Number.isFinite(p.longitude) &&
        Math.abs(p.latitude) <= 90 &&
        Math.abs(p.longitude) <= 180,
    )
  )
    return NaN;
  const rad = Math.PI / 180;
  const h =
    Math.sin(((drop.latitude - location.latitude) * rad) / 2) ** 2 +
    Math.cos(drop.latitude * rad) *
      Math.cos(location.latitude * rad) *
      Math.sin(((drop.longitude - location.longitude) * rad) / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(Math.min(h, 1)));
}

// Default and minimum response time: 30 minutes. Legacy 30-second settings
// cannot accidentally shorten the agreed response window.
export function offerWindowMs(value) {
  const seconds = Number(value);
  return Math.max(1800, Math.min(7200, Number.isFinite(seconds) ? seconds : 1800)) * 1000;
}

// An explicit offline/clear-location action withdraws that rider from the
// current queue. Merely allowing the GPS sample to age does not cancel a turn.
export function withdrawPriority(task, uid, now) {
  task.candidates?.delete(uid);
  if (task.priorityPartner === uid) {
    if (now >= task.turnEnd) task.declined.add(uid);
    task.priorityPartner = null;
    task.turnEnd = 0;
  }
}

// The optional availability map contains recent online inbox heartbeats.
// An offered partner keeps the full response window unless explicitly offline,
// busy, or declined. Unknown-distance partners receive individual turns after
// known-distance candidates, with no distance or accuracy eligibility limit.
export function preferredPartner(task, fixes, now, busy, windowMs, availability) {
  task.candidates ??= new Map();
  const eligible = (uid) =>
    uid !== task.managerId && uid !== task.vendorId &&
    !task.declined.has(uid) && !busy(uid, now);
  const online = uid => availability ? (availability.get(uid) ?? 0) > now : true;
  for (const [uid, fix] of fixes) {
    if (!eligible(uid) || !online(uid) || fix.until <= now) continue;
    const distance = distanceMetres(task.origin, fix);
    if (Number.isFinite(distance)) task.candidates.set(uid, distance);
  }
  const current = task.priorityPartner;
  if (current && now >= task.turnEnd) task.declined.add(current);
  if (current && now < task.turnEnd && eligible(current)) return current;
  const ranked = [...task.candidates]
    .filter(([uid]) => eligible(uid) && online(uid))
    .map(([uid, distance]) => ({ uid, distance }))
    .sort((a, b) => a.distance - b.distance || a.uid.localeCompare(b.uid));
  const unknown = availability
    ? [...availability.keys()].filter(uid => eligible(uid) && online(uid) &&
        !task.candidates.has(uid)).sort()
    : [];
  task.priorityPartner = ranked[0]?.uid ?? unknown[0] ?? null;
  task.turnEnd = task.priorityPartner ? now + windowMs : 0;
  return task.priorityPartner;
}
