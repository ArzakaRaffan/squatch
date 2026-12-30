// Sambungan yang dibiarin kebuka selama di room. Begitu ada yang berubah, keadaannya langsung dikirim ke semua yang nonton.
// Yang nonton room yang sama di server yang sama numpang satu langganan Redis, jadi sekali baca buat semuanya
import { hear, receive } from './_shared.mjs';
import { isCode, playerOf, readTable, spotOf } from './_table.mjs';
import { isStale, moveTurn, nextChange } from './_turns.mjs';
import { viewOf } from './_view.mjs';

// Ditutup sebelum batas waktu Vercel, browsernya nyambung lagi sendiri. BEAT_MS: dibaca ulang, jaga-jaga ada kabar yang ga nyampe
const STAY_MS = 50000, BEAT_MS = 8000, PER_MINUTE = 600;
const rooms = new Map(), letters = new TextEncoder();

function openRoom(code) {
  const room = { code, viewers: new Set(), line: new AbortController(), table: null, typed: null, isReading: false, isBehind: false, alarm: 0 };
  room.beat = setInterval(refresh, BEAT_MS, room);
  rooms.set(code, room);
  hear(spotOf(code), room.line.signal, () => refresh(room), note => note === 'stir' ? refresh(room) : overhear(room, note))
    .catch(failed => { if (!room.line.signal.aborted) console.error('Room line', failed.message); })
    .finally(() => closeRoom(room));
  return room;
}
function closeRoom(room) {
  if (rooms.get(room.code) === room) rooms.delete(room.code);
  clearInterval(room.beat);
  clearTimeout(room.alarm);
  room.line.abort();
  for (const viewer of [...room.viewers]) viewer.close();
}

// Kabar yang dateng pas lagi baca ditandain aja, abis itu dibaca sekali lagi
async function refresh(room) {
  if (room.isReading) {
    room.isBehind = true;
    return;
  }
  room.isReading = true;
  try {
    do {
      room.isBehind = false;
      const table = await readTable(room.code);
      room.table = table?.turn ? await moveTurn(table) : table;
    } while (room.isBehind);
    tell(room);
  } catch (failed) {
    console.error('Room read', failed.message);
    closeRoom(room);
  }
  room.isReading = false;
}
function overhear(room, note) {
  room.typed = JSON.parse(note);
  if (room.table) tell(room);
}

function tell(room) {
  const { table, viewers } = room;
  if (table) table.typed = room.typed;
  for (const viewer of [...viewers]) viewer.send(table ? viewOf(table, viewer.player) : { lost: true });
  clearTimeout(room.alarm);
  const at = table?.turn ? nextChange(table) : null;
  if (at) room.alarm = setTimeout(() => isStale(table) ? refresh(room) : tell(room), Math.max(0, at - Date.now()));
}

function watch(code, player, signal) {
  const room = rooms.get(code) ?? openRoom(code), viewer = { player };
  return new ReadableStream({
    start(out) {
      const bedtime = setTimeout(() => viewer.close(), STAY_MS);
      viewer.send = view => out.enqueue(letters.encode(`${JSON.stringify(view)}\n`));
      viewer.leave = () => {
        clearTimeout(bedtime);
        if (room.viewers.delete(viewer) && !room.viewers.size) closeRoom(room);
      };
      viewer.close = () => {
        if (!room.viewers.has(viewer)) return;
        viewer.leave();
        out.close();
      };
      room.viewers.add(viewer);
      signal.addEventListener('abort', viewer.close);
      if (room.table) viewer.send(viewOf(room.table, player));
    },
    cancel: () => viewer.leave(),
  });
}

export async function POST(request) {
  const { refusal, sent } = await receive(request, PER_MINUTE);
  if (refusal) return refusal;
  if (!isCode(sent?.code)) return new Response(null, { status: 400 });
  return new Response(watch(sent.code, playerOf(request), request.signal), { headers: { 'Content-Type': 'application/x-ndjson' } });
}
