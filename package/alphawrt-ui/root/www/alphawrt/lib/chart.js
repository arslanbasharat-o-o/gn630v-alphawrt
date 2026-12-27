// SPDX-License-Identifier: GPL-2.0-only
// Copyright (C) 2026 Razman Zaidi
/*
 * Download/upload chart: download as a soft filled curve, upload as a quiet
 * grey line, gaps where the box had no reading, and a readout that follows
 * the pointer (or a tap on a phone). points: [ [ time s, down bit/s, up bit/s ] ],
 * step: seconds between points (a longer jump is drawn as a gap); avg:
 * seconds per drawn point, so 24 h of minutes reads as a calm line.
 */
import { h, fmtClock } from './ui.js';

const W = 600, H = 128;

/* bit/s, as speed tests and ISP plans say it */
export function mbps(b, zero) {
	if (b == null || (zero != null && !b)) return b == null ? '—' : zero;
	return b < 1e6 ? `${Math.max(zero != null ? 1 : 0, Math.round(b / 1e3))} kbps` : `${(b / 1e6).toFixed(b < 1e7 ? 1 : 0)} Mbps`;
}

/* a round axis top: 1, 2, 5, 10, 20, 50 … Mbps */
function top(max) {
	for (let e = 1e6; ; e *= 10)
		for (const m of [ 1, 2, 5 ])
			if (m * e >= max) return m * e;
}

/* averages over avg-second buckets: [ time, down, up ] */
function bucket(points, avg) {
	if (!avg) return points;
	const out = new Map();
	for (const [ t, d, u ] of points) {
		const k = Math.floor(t / avg), b = out.get(k) || [ 0, 0, 0, 0 ];
		out.set(k, [ b[0] + t, b[1] + d, b[2] + u, b[3] + 1 ]);
	}
	return [ ...out.values() ].map(([ t, d, u, n ]) => [ t / n, d / n, u / n ]);
}

/* a smooth path through the points: straight to the first, then curves through midpoints */
function curve(xy) {
	if (!xy.length) return '';
	if (xy.length < 3) return xy.map(([ x, y ], i) => `${i ? 'L' : 'M'}${x},${y}`).join('');
	let d = `M${xy[0][0]},${xy[0][1]}`;
	for (let i = 1; i < xy.length - 1; i++)
		d += `Q${xy[i][0]},${xy[i][1]} ${((xy[i][0] + xy[i + 1][0]) / 2).toFixed(1)},${((xy[i][1] + xy[i + 1][1]) / 2).toFixed(1)}`;
	return d + `L${xy.at(-1)[0]},${xy.at(-1)[1]}`;
}

/* shared chart shell with aligned Y labels and time axis */
export function plot(yLabels, body, from, cls = '') {
	return h('div', { class: `grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-xs tabular-nums ${cls}` },
		h('div', { class: 'flex flex-col justify-between text-right opacity-60 whitespace-nowrap select-none' }, yLabels.map(t => h('span', {}, t))),
		body, h('span', {}),
		h('div', { class: 'flex justify-between opacity-60' }, h('span', {}, fmtClock(from)), h('span', {}, 'now')));
}

export function trafficChart(raw, step, { from, to, avg, live, dot } = {}) {
	let points = bucket(raw, avg);
	to ??= points.at(-1)?.[0] ?? Date.now() / 1000;
	if (live && points.length && to > points.at(-1)[0])
		points = [ ...points, [ to, live[0] || 0, live[1] || 0 ] ];
	from ??= points[0]?.[0] ?? to - step;
	const gap = Math.max(step, avg || 0) * 2.5;
	const max = top(Math.max(1, ...points.map(p => Math.max(p[1] || 0, p[2] || 0)), live?.[0] || 0, live?.[1] || 0));
	const span = Math.max(to - from, step);
	const X = t => +Math.max(0, Math.min(W, (t - from) / span * W)).toFixed(1);
	const Y = v => +(H - 2 - (v || 0) / max * (H - 8)).toFixed(1);

	const runs = [];
	points.forEach((p, i) => {
		if (!i || p[0] - points[i - 1][0] > gap) runs.push([]);
		runs.at(-1).push(p);
	});
	const path = k => runs.filter(r => r.length > 1).map(r => curve(r.map(p => [ X(p[0]), Y(p[k]) ]))).join('');
	const area = runs.filter(r => r.length > 1).map(r => curve(r.map(p => [ X(p[0]), Y(p[1]) ])) + `L${X(r.at(-1)[0])},${H - 2}L${X(r[0][0])},${H - 2}Z`).join('');
	const lastPt = points.at(-1), prim = 'var(--color-primary)';

	const box = h('div', { class: 'relative h-28 sm:h-32 touch-pan-y select-none' });
	box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="block w-full h-full overflow-visible" role="img" aria-label="Download and upload">` +
		`<g stroke="currentColor" vector-effect="non-scaling-stroke"><path d="M0,${Y(max)}H${W}M0,${Y(max / 2)}H${W}" stroke-opacity=".08" stroke-dasharray="3 4"/><path d="M0,${H - 2}H${W}" stroke-opacity=".15"/></g>` +
		(area ? `<path d="${area}" fill="${prim}" fill-opacity=".12"/>` : '') +
		(path(1) ? `<path d="${path(1)}" fill="none" stroke="${prim}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>` : '') +
		(path(2) ? `<path d="${path(2)}" fill="none" stroke="currentColor" stroke-opacity=".4" stroke-width="1.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>` : '') +
		`<line class="aw-cursor" y1="0" y2="${H - 2}" stroke="currentColor" stroke-opacity=".35" vector-effect="non-scaling-stroke" visibility="hidden"/></svg>`;
	if (lastPt && (dot || points.length == 1))
		box.append(h('span', { class: 'size-2 rounded-full bg-primary absolute pointer-events-none',
			style: `left:${(X(lastPt[0]) / W * 100).toFixed(2)}%;top:${(Y(lastPt[1]) / H * 100).toFixed(2)}%;transform:translate(-50%,-50%)` }));

	const tip = h('div', { class: 'aw-well absolute top-0 z-10 hidden bg-base-100 shadow-sm px-2.5 py-1.5 tabular-nums whitespace-nowrap pointer-events-none' });
	box.append(tip);
	const cursor = box.querySelector('.aw-cursor');
	const show = e => {
		if (!points.length) return;
		const r = box.getBoundingClientRect(), t = from + Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * span;
		const p = points.reduce((a, b) => Math.abs(b[0] - t) < Math.abs(a[0] - t) ? b : a), x = X(p[0]);
		cursor.setAttribute('x1', x); cursor.setAttribute('x2', x); cursor.setAttribute('visibility', 'visible');
		tip.replaceChildren(h('div', { class: 'opacity-60 mb-1' }, fmtClock(p[0], span < 3600)),
			h('div', {}, h('span', { class: 'text-primary font-medium' }, '↓ '), mbps(p[1])), h('div', { class: 'opacity-70' }, '↑ ', mbps(p[2])));
		tip.classList.remove('hidden');
		tip.style.cssText = x > W * 0.6 ? `right:${100 - x / W * 100}%;margin-right:8px` : `left:${x / W * 100}%;margin-left:8px`;
	};
	box.addEventListener('pointermove', show);
	box.addEventListener('pointerdown', show);
	box.addEventListener('pointerleave', () => { tip.classList.add('hidden'); cursor.setAttribute('visibility', 'hidden'); });

	return plot([ mbps(max), mbps(max / 2), '0' ], box, from, 'pt-2');
}
