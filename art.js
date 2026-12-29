'use strict';
/* رسومات توضيحية أصلية (SVG) للمنتجات. استبدلها بصور حقيقية من لوحة التحكم. */
const rng = (seed) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const svg = (body, bg, w = 800, h = 800) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${bg}"/>${body}</svg>`;
const hex = (x, y, r, fill, stroke = 'none') => `<polygon points="${[0, 1, 2, 3, 4, 5].map((i) => { const a = Math.PI / 3 * i; return `${(x + r * Math.cos(a)).toFixed(1)},${(y + r * Math.sin(a)).toFixed(1)}`; }).join(' ')}" fill="${fill}" stroke="${stroke}" stroke-width="5"/>`;
const emblem = (x, y, s, kind) => {
  const icon = {
    honey: hex(0, 0, 30, '#c9972f') + hex(0, 0, 14, '#f6efe0'),
    sesame: [0, 72, 144, 216, 288].map((a) => `<ellipse cx="0" cy="-19" rx="9" ry="17" fill="#c9972f" transform="rotate(${a})"/>`).join(''),
    oil: '<path d="M0 -34C16 -10 25 2 25 13a25 25 0 0 1-50 0C-25 2-16-10 0-34Z" fill="#c9972f"/>',
    dates: '<ellipse rx="18" ry="31" fill="#c9972f" transform="rotate(25)"/><path d="M12-27q10-12 24-8" stroke="#f6efe0" stroke-width="5" fill="none"/>',
    grain: '<path d="M0 34V-30" stroke="#c9972f" stroke-width="5"/>' + [-22, -6, 10].map((y2) => `<ellipse cx="-11" cy="${y2}" rx="7" ry="14" fill="#c9972f" transform="rotate(-35 -11 ${y2})"/><ellipse cx="11" cy="${y2}" rx="7" ry="14" fill="#c9972f" transform="rotate(35 11 ${y2})"/>`).join(''),
  }[kind];
  return `<g transform="translate(${x} ${y}) scale(${s})">${icon}</g>`;
};
function seeds(n, cx, cy, rx, ry, colors, w, h, seed) {
  const r = rng(seed); let out = '';
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2; const d = Math.sqrt(r());
    const x = (cx + Math.cos(a) * d * rx).toFixed(0); const y = (cy + Math.sin(a) * d * ry).toFixed(0);
    out += `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${colors[i % colors.length]}" stroke="#00000022" transform="rotate(${(r() * 180).toFixed(0)} ${x} ${y})"/>`;
  }
  return out;
}
const shadow = (y, rx) => `<ellipse cx="400" cy="${y}" rx="${rx}" ry="30" fill="#2b1d0a" opacity=".14"/>`;

function container(o) {
  const label = (y, h = 190) => `<rect x="272" y="${y}" width="256" height="${h}" rx="128" fill="#173d2f"/><rect x="286" y="${y + 14}" width="228" height="${h - 28}" rx="100" fill="none" stroke="#c9972f" stroke-width="3"/>${emblem(400, y + h / 2, 1.5, o.kind)}`;
  if (o.shape === 'bottle') return shadow(704, 190) + `<rect x="356" y="96" width="88" height="70" rx="12" fill="#173d2f"/><path d="M365 162h70v76c0 30 85 55 85 130v300q0 32-34 32H314q-34 0-34-32V368c0-75 85-100 85-130Z" fill="${o.color}"/><rect x="306" y="380" width="22" height="270" rx="11" fill="#fff" opacity=".28"/>${label(430)}`;
  if (o.shape === 'bag') return shadow(704, 220) + `<path d="M238 170h324l30 500q2 30-30 30H238q-32 0-30-30Z" fill="#d9bd8d"/><path d="M238 170h324l4 60H234Z" fill="#c4a472"/><path d="M250 200h300" stroke="#8d7043" stroke-width="6" stroke-dasharray="14 10"/><ellipse cx="400" cy="590" rx="115" ry="66" fill="#f8f1e2"/>${seeds(90, 400, 590, 100, 52, o.fill, 14, 8, 7)}${label(270, 210)}`;
  return shadow(704, 225) + `<rect x="262" y="146" width="276" height="76" rx="18" fill="#173d2f"/><path d="M262 196h276" stroke="#c9972f" stroke-width="6"/><path d="M278 222h244c0 28 50 34 50 92v322q0 62-62 62H290q-62 0-62-62V314c0-58 50-64 50-92Z" fill="#fff" opacity=".65"/><path d="M244 320q78-22 156 0t156 0v312q0 50-50 50H294q-50 0-50-50Z" fill="${o.color}"/><rect x="260" y="340" width="24" height="300" rx="12" fill="#fff" opacity=".3"/>${label(390, 210)}`;
}
function bowl(o) {
  const content = o.fill
    ? `<circle cx="400" cy="400" r="232" fill="${o.color}"/>${seeds(520, 400, 400, 215, 215, o.fill, (o.seed || [15, 9])[0], (o.seed || [15, 9])[1], 11)}`
    : `<circle cx="400" cy="400" r="232" fill="${o.color}"/><path d="M400 400c38 0 45 52 2 58-66 10-95-80-35-118 85-52 172 36 134 119-48 100-214 82-227-35" fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="24" stroke-linecap="round"/><ellipse cx="315" cy="300" rx="40" ry="20" fill="#fff" opacity=".35" transform="rotate(-35 315 300)"/>`;
  return `<circle cx="412" cy="420" r="290" fill="#2b1d0a" opacity=".12"/><circle cx="400" cy="400" r="290" fill="#fbf7ee"/><circle cx="400" cy="400" r="262" fill="none" stroke="#c9972f" stroke-width="5"/>${content}`;
}
function scene(o) {
  let deco = '';
  if (o.kind === 'honey') deco = [[150, 160], [252, 219], [150, 278], [650, 520], [548, 579], [650, 638]].map(([x, y]) => hex(x, y, 66, '#e2a93b', '#b57a17')).join('');
  else if (o.scatter || o.fill) deco = seeds(o.kind === 'dates' ? 16 : 140, 170, 190, 150, 130, (o.scatter || o.fill), o.kind === 'dates' ? 44 : 17, o.kind === 'dates' ? 22 : 10, 5) + seeds(o.kind === 'dates' ? 14 : 120, 650, 640, 140, 115, (o.scatter || o.fill), o.kind === 'dates' ? 44 : 17, o.kind === 'dates' ? 22 : 10, 23);
  return deco + `<g transform="translate(400 420) scale(.72) translate(-400 -400)">${container(o)}</g>`;
}
const images = (o) => [svg(container(o), '#f3ecdd'), svg(bowl(o), '#dfe5d6'), svg(scene(o), '#efe3c8')];
const hero = () => svg(
  [[90, 110], [172, 157], [90, 204], [700, 590], [618, 637], [700, 684]].map(([x, y]) => hex(x, y, 52, 'none', '#c9972f')).join('')
  + '<circle cx="400" cy="380" r="300" fill="#e9dcbc"/><ellipse cx="400" cy="690" rx="340" ry="42" fill="#0b241b" opacity=".35"/>'
  + `<g transform="translate(-70 170) scale(.68)">${container({ shape: 'bottle', color: '#8b8f2c', kind: 'oil' }).replace(/<ellipse cx="400" cy="704"[^>]+>/, '')}</g>`
  + `<g transform="translate(330 215) scale(.62)">${container({ shape: 'jar', color: '#cdb07c', kind: 'sesame' }).replace(/<ellipse cx="400" cy="704"[^>]+>/, '')}</g>`
  + `<g transform="translate(64 48) scale(.84)">${container({ shape: 'jar', color: '#c7781a', kind: 'honey' }).replace(/<ellipse cx="400" cy="704"[^>]+>/, '')}</g>`
  + seeds(70, 400, 700, 300, 34, ['#e9d5a3', '#c9a564', '#f4e8c8'], 12, 7, 41), '#173d2f');

module.exports = { images, hero, svg, emblem };
