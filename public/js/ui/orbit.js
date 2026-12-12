/**
 * Jam orbit di layar masuk: bintang menempuh Senin–Minggu di lintasan luar,
 * titik kecil mengitari lintasan dalam tiap menit. Semua posisi dari waktu sebenarnya.
 */
import { clock, dateKey, formatLongDate } from '../utils.js';

const DAYS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const C = { x: 320, y: 240 };
const TILT = -0.24;
const WEEK = [266, 150];
const MINUTE = [172, 92];
const START = -2.9; // sudut Senin 00.00 (kiri), searah jarum jam
let timer = 0;

/** Titik pada elips miring; turn 0..1 = satu putaran. */
function at([rx, ry], turn, grow = 0) {
  const a = START + turn * 2 * Math.PI;
  const x = (rx + grow) * Math.cos(a);
  const y = (ry + grow) * Math.sin(a);
  return [C.x + x * Math.cos(TILT) - y * Math.sin(TILT), C.y + x * Math.sin(TILT) + y * Math.cos(TILT)].map(
    (n) => n.toFixed(1),
  );
}

/** Busur Senin → turn (dua potong agar tetap benar melewati setengah putaran). */
function arc(turn) {
  const seg = (t) => `A${WEEK.join(' ')} ${(TILT * 180) / Math.PI} 0 1 ${at(WEEK, t).join(' ')}`;
  return `M${at(WEEK, 0).join(' ')}${seg(turn / 2)}${seg(turn)}`;
}

function weekTurn(now) {
  const day = (new Date(`${dateKey(now)}T00:00:00Z`).getUTCDay() + 6) % 7;
  const [h, m] = clock(now).split('.').map(Number);
  return { day, turn: (day + (h * 60 + m) / 1440) / 7 };
}

export function startOrbit(svg) {
  clearInterval(timer);
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const ring = ([rx, ry]) =>
    `<ellipse cx="${C.x}" cy="${C.y}" rx="${rx}" ry="${ry}" pathLength="1" transform="rotate(${(TILT * 180) / Math.PI} ${C.x} ${C.y})"/>`;
  svg.innerHTML = `${ring(WEEK)}${ring(MINUTE)}<path class="o-past"/>${DAYS.map((d, i) => {
    const [x, y] = at(WEEK, (i + 0.5) / 7); // penanda di tengah hari
    const [lx, ly] = at(WEEK, (i + 0.5) / 7, 34);
    return `<g class="o-day"><circle cx="${x}" cy="${y}" r="4"/><text x="${lx}" y="${ly}" dy=".35em">${d}</text></g>`;
  }).join(
    '',
  )}<circle class="o-sec" r="5"/><g class="o-star"><circle r="24"/><use href="/icons/sprite.svg?v=2#star4" x="-17" y="-17" width="34" height="34"/></g><text class="o-time" x="${C.x}" y="${C.y + 12}"></text><text class="o-date" x="${C.x}" y="${C.y + 44}"></text>`;
  const el = (s) => svg.querySelector(s);
  const days = svg.querySelectorAll('.o-day');

  const place = (turn) => {
    el('.o-star').setAttribute('transform', `translate(${at(WEEK, turn).join(' ')})`);
    el('.o-past').setAttribute('d', arc(turn));
  };
  let settled = still;
  const tick = () => {
    const now = new Date();
    const { day, turn } = weekTurn(now);
    el('.o-time').textContent = clock(now);
    el('.o-date').textContent = formatLongDate(now).replace(/ \d{4}$/, '');
    days.forEach((d, i) => d.classList.toggle('is-today', i === day));
    const [x, y] = at(MINUTE, still ? 0 : now.getSeconds() / 60);
    el('.o-sec').style.transform = `translate(${x}px,${y}px)`;
    if (settled) place(turn);
  };
  tick();
  timer = setInterval(() => {
    if (svg.getClientRects().length) tick();
    else clearInterval(timer); // layar masuk sudah ditutup
  }, 1000);
  if (still) return;

  // Sekali saat dibuka: bintang berangkat dari Senin ke posisi sekarang.
  const { turn } = weekTurn(new Date());
  const t0 = performance.now();
  const glide = (t) => {
    const p = Math.min(1, Math.max(0, (t - t0) / 1600));
    place(turn * (1 - (1 - p) ** 4));
    if (p < 1) requestAnimationFrame(glide);
    else settled = true;
  };
  place(0);
  requestAnimationFrame(glide);
}
