/* Interactive 3D Water Cycle — 5-Step Game-Style Guided Tutorial */
(() => {
	'use strict';

	const triggerBtn = document.getElementById('wc-tut-trigger');
	const canvas = document.getElementById('cyw-wc-gl');
	const labelsWrap = document.getElementById('cyw-wc-labels');
	const subbar = document.getElementById('cyw-wc-subbar');
	const archGroup = document.getElementById('cyw-wc-arch-mode');
	if (!triggerBtn || !canvas) return;

	const PREFERRED_LABELS = [
		'p_ocean_mix',
		'p_rivers',
		'p_glacier',
		'p_atm_land',
		'p_gw',
		'p_reservoirs',
		'p_lake_fresh',
		'f_prec_land',
		'f_evap_ocean',
	];

	const CALLOUT_DURATION = 5000;
	const STEP_FLASH_MS = 850;

	const STEPS = [
		{
			id: 'rotate',
			title: 'Rotate the 3D basin',
			desc: 'Drag anywhere on the basin to orbit and inspect it from another angle.',
			mode: 'canvas',
			gesture: 'drag',
		},
		{
			id: 'zoom',
			title: 'Zoom closer',
			desc: 'Scroll your mouse wheel (or pinch) to zoom into surface and underground layers.',
			mode: 'canvas',
			gesture: 'zoom',
		},
		{
			id: 'inspect',
			title: 'Inspect a pool or flux',
			desc: 'Click the highlighted label to view its volume, sources, and pathways.',
			mode: 'element',
		},
		{
			id: 'subsystem',
			title: 'Jump to a subsystem',
			desc: 'Click any subsystem below to focus on a regional hydrological process.',
			mode: 'element',
		},
		{
			id: 'explode',
			title: 'Separate the 6 modules',
			desc: 'Click Modules Exploded at the top to take the water cycle apart module by module.',
			mode: 'element',
		},
	];

	let active = false;
	let stepIdx = 0;
	let stepCompleting = false;
	let stepCleanup = null;
	let rafId = 0;
	let flashTimer = 0;
	let calloutEl = null;
	let calloutRaf = 0;
	let calloutPaused = false;
	let calloutRemaining = CALLOUT_DURATION;
	let calloutLastTick = 0;
	let calloutBarFill = null;

	let exitBtn = null;
	let spotEl = null;
	let gestureEl = null;
	let coachEl = null;
	let doneEl = null;

	function api() {
		return window.CYWaterCycle || null;
	}

	function clamp(val, min, max) {
		return Math.max(min, Math.min(max, val));
	}

	function closeLegendIfOpen() {
		const leg = document.getElementById('cyw-wc-legend');
		const collapse = document.getElementById('cyw-wc-legend-collapse');
		if (leg && !leg.classList.contains('is-collapsed') && collapse) {
			collapse.click();
		}
	}

	/* ---------- Entry Callout (auto-fades after 5s) ---------- */
	function positionCallout() {
		if (!calloutEl) return;
		const r = triggerBtn.getBoundingClientRect();
		const cw = calloutEl.offsetWidth || 320;
		const left = clamp(r.left - 12, 12, window.innerWidth - cw - 12);
		const top = r.bottom + 12;
		const arrowX = clamp(r.left + r.width / 2 - left - 6, 18, cw - 30);
		calloutEl.style.left = Math.round(left) + 'px';
		calloutEl.style.top = Math.round(top) + 'px';
		calloutEl.style.setProperty('--tut-arrow-x', Math.round(arrowX) + 'px');
	}

	function dismissCallout(immediate = false) {
		cancelAnimationFrame(calloutRaf);
		calloutRaf = 0;
		triggerBtn.classList.remove('is-pulsing');
		if (!calloutEl) return;
		const node = calloutEl;
		calloutEl = null;
		calloutBarFill = null;
		if (immediate) {
			node.remove();
			return;
		}
		node.classList.remove('is-visible');
		node.classList.add('is-fading');
		setTimeout(() => node.remove(), 380);
	}

	function tickCallout(now) {
		if (!calloutEl) return;
		if (!calloutPaused) {
			const dt = calloutLastTick ? (now - calloutLastTick) : 0;
			calloutRemaining = Math.max(0, calloutRemaining - dt);
			if (calloutBarFill) {
				calloutBarFill.style.transform = 'scaleX(' + (calloutRemaining / CALLOUT_DURATION).toFixed(4) + ')';
			}
			if (calloutRemaining <= 0) {
				dismissCallout(false);
				return;
			}
		}
		calloutLastTick = now;
		calloutRaf = requestAnimationFrame(tickCallout);
	}

	function showCallout() {
		if (active) return;
		dismissCallout(true);

		const box = document.createElement('div');
		box.className = 'wc-tut-callout';
		box.setAttribute('role', 'dialog');
		box.setAttribute('aria-label', 'Interactive tutorial prompt');
		box.innerHTML =
			'<div class="wc-tut-callout-arrow" aria-hidden="true"></div>' +
			'<div class="wc-tut-callout-inner">' +
				'<div class="wc-tut-callout-head">' +
					'<span class="wc-tut-callout-title"><i class="wc-tut-callout-dot" aria-hidden="true"></i>Interactive Tutorial</span>' +
					'<button type="button" class="wc-tut-callout-close" aria-label="Dismiss prompt">' +
						'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>' +
					'</button>' +
				'</div>' +
				'<p class="wc-tut-callout-body">New here? Click to launch a quick 5-step hands-on guide to the 3D water cycle.</p>' +
				'<div class="wc-tut-callout-actions">' +
					'<button type="button" class="wc-tut-btn-primary" data-tut-start>Start tutorial</button>' +
					'<span class="wc-tut-callout-hint">Auto-hides in 5s</span>' +
				'</div>' +
			'</div>' +
			'<div class="wc-tut-callout-bar" aria-hidden="true"><i></i></div>';

		document.body.appendChild(box);
		calloutEl = box;
		calloutBarFill = box.querySelector('.wc-tut-callout-bar > i');
		calloutRemaining = CALLOUT_DURATION;
		calloutPaused = false;
		calloutLastTick = 0;

		positionCallout();
		triggerBtn.classList.add('is-pulsing');
		requestAnimationFrame(() => box.classList.add('is-visible'));

		box.querySelector('.wc-tut-callout-close')?.addEventListener('click', () => dismissCallout(false));
		box.querySelector('[data-tut-start]')?.addEventListener('click', () => {
			dismissCallout(true);
			start(0);
		});
		box.addEventListener('pointerenter', () => { calloutPaused = true; });
		box.addEventListener('pointerleave', () => { calloutPaused = false; calloutLastTick = performance.now(); });
		box.addEventListener('focusin', () => { calloutPaused = true; });
		box.addEventListener('focusout', () => { calloutPaused = false; calloutLastTick = performance.now(); });

		calloutRaf = requestAnimationFrame(tickCallout);
	}

	/* ---------- Active Tutorial Overlay ---------- */
	function clearStepResources() {
		if (stepCleanup) {
			try { stepCleanup(); } catch (_) {}
			stepCleanup = null;
		}
		cancelAnimationFrame(rafId);
		rafId = 0;
		clearTimeout(flashTimer);
		flashTimer = 0;
		if (spotEl) { spotEl.remove(); spotEl = null; }
		if (gestureEl) { gestureEl.remove(); gestureEl = null; }
		if (coachEl) { coachEl.remove(); coachEl = null; }
		if (doneEl) { doneEl.remove(); doneEl = null; }
	}

	function stop() {
		clearStepResources();
		if (exitBtn) { exitBtn.remove(); exitBtn = null; }
		active = false;
		stepCompleting = false;
		document.body.classList.remove('wc-tut-active');
	}

	function ensureExitButton() {
		if (exitBtn) return;
		const btn = document.createElement('button');
		btn.type = 'button';
		btn.className = 'wc-tut-exit';
		btn.setAttribute('aria-label', 'Exit tutorial');
		btn.innerHTML =
			'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>' +
			'<span>Exit tutorial</span>';
		btn.addEventListener('click', stop);
		document.body.appendChild(btn);
		exitBtn = btn;
	}

	function buildCoach(idx) {
		const s = STEPS[idx];
		const card = document.createElement('div');
		card.className = 'wc-tut-coach';
		card.setAttribute('role', 'region');
		card.setAttribute('aria-live', 'polite');

		let bars = '';
		for (let i = 0; i < STEPS.length; i++) {
			const cls = i < idx ? 'is-done' : (i === idx ? 'is-now' : '');
			bars += '<i class="' + cls + '"></i>';
		}

		card.innerHTML =
			'<div class="wc-tut-coach-top">' +
				'<span class="wc-tut-step-label">Step ' + (idx + 1) + ' of ' + STEPS.length + '</span>' +
				'<button type="button" class="wc-tut-skip">Skip step</button>' +
			'</div>' +
			'<div class="wc-tut-bars" aria-hidden="true">' + bars + '</div>' +
			'<h3 class="wc-tut-coach-title">' + s.title + '</h3>' +
			'<p class="wc-tut-coach-desc">' + s.desc + '</p>';

		card.querySelector('.wc-tut-skip')?.addEventListener('click', () => {
			if (stepCompleting) return;
			advanceTo(idx + 1);
		});

		document.body.appendChild(card);
		coachEl = card;
		return card;
	}

	function positionCoach(placement, targetRect) {
		if (!coachEl) return;
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const cw = coachEl.offsetWidth || 380;
		const ch = coachEl.offsetHeight || 136;
		const barRect = document.querySelector('.wc-standalone-bar')?.getBoundingClientRect();
		const subRect = subbar?.getBoundingClientRect();
		const topSafe = (barRect ? barRect.bottom : 54) + 14;
		const botSafe = (subRect && subRect.height > 0 ? subRect.top : vh) - 18;

		let left = (vw - cw) / 2;
		let top = botSafe - ch;

		if (placement === 'below-target' && targetRect) {
			left = clamp(targetRect.left + targetRect.width / 2 - cw / 2, 12, vw - cw - 12);
			top = clamp(targetRect.bottom + 18, topSafe, vh - ch - 16);
		} else if (placement === 'above-subbar') {
			left = (vw - cw) / 2;
			top = clamp(botSafe - ch - 10, topSafe, vh - ch - 16);
		} else if (placement === 'smart' && targetRect) {
			/* Prefer bottom-center above subbar; if target overlaps that box, place above/below */
			const defaultTop = clamp(botSafe - ch, topSafe, vh - ch - 16);
			const overlapsDefault = !(targetRect.bottom < defaultTop - 16 || targetRect.top > defaultTop + ch + 16);
			if (!overlapsDefault) {
				top = defaultTop;
				left = (vw - cw) / 2;
			} else if (targetRect.top - ch - 24 >= topSafe) {
				top = targetRect.top - ch - 22;
				left = clamp(targetRect.left + targetRect.width / 2 - cw / 2, 12, vw - cw - 12);
			} else {
				top = clamp(targetRect.bottom + 22, topSafe, vh - ch - 16);
				left = clamp(targetRect.left + targetRect.width / 2 - cw / 2, 12, vw - cw - 12);
			}
		}

		coachEl.style.left = Math.round(clamp(left, 12, vw - cw - 12)) + 'px';
		coachEl.style.top = Math.round(clamp(top, topSafe, vh - ch - 12)) + 'px';
	}

	function buildGesture(kind) {
		const g = document.createElement('div');
		g.className = 'wc-tut-gesture';
		g.setAttribute('aria-hidden', 'true');
		if (kind === 'drag') {
			g.innerHTML =
				'<div class="wc-tut-gesture-row">' +
					'<div class="wc-tut-drag-track"><div class="wc-tut-drag-line"></div><div class="wc-tut-drag-knob"></div></div>' +
					'<span>Drag to rotate</span>' +
				'</div>';
		} else {
			g.innerHTML =
				'<div class="wc-tut-gesture-row">' +
					'<div class="wc-tut-wheel-icon"><div class="wc-tut-wheel-dot"></div></div>' +
					'<span>Scroll or pinch to zoom</span>' +
				'</div>';
		}
		document.body.appendChild(g);
		gestureEl = g;
	}

	function ensureSpotlight(withPointer = true) {
		if (spotEl) return spotEl;
		const s = document.createElement('div');
		s.className = 'wc-tut-spot';
		s.setAttribute('aria-hidden', 'true');
		if (withPointer) {
			s.innerHTML =
				'<span class="wc-tut-spot-pointer">' +
					'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 2.5l7.5 5.2-3.4.8 1.6 3.5-1.6.7-1.6-3.5-2.5 2.3V2.5z" fill="currentColor"/></svg>' +
				'</span>';
		}
		document.body.appendChild(s);
		spotEl = s;
		return s;
	}

	function updateSpotlightRect(rect, pad = 6) {
		if (!spotEl || !rect || rect.width <= 0 || rect.height <= 0) return null;
		const r = {
			left: rect.left - pad,
			top: rect.top - pad,
			width: rect.width + pad * 2,
			height: rect.height + pad * 2,
			right: rect.right + pad,
			bottom: rect.bottom + pad,
		};
		spotEl.style.left = Math.round(r.left) + 'px';
		spotEl.style.top = Math.round(r.top) + 'px';
		spotEl.style.width = Math.round(r.width) + 'px';
		spotEl.style.height = Math.round(r.height) + 'px';
		return r;
	}

	function findBestVisibleLabel() {
		if (!labelsWrap) return null;
		const vw = window.innerWidth;
		const vh = window.innerHeight;
		const isGood = el => {
			if (!el) return false;
			if (el.classList.contains('is-hidden-scale') || el.classList.contains('is-hidden-filter') || el.classList.contains('is-occluded')) {
				return false;
			}
			const r = el.getBoundingClientRect();
			return r.width > 20 && r.height > 14 && r.left >= 24 && r.right <= vw - 24 && r.top >= 80 && r.bottom <= vh - 120;
		};

		for (const id of PREFERRED_LABELS) {
			const candidate = labelsWrap.querySelector('.wc-lb[data-nid="' + id + '"]');
			if (isGood(candidate)) return candidate;
		}
		const all = labelsWrap.querySelectorAll('.wc-lb');
		for (const candidate of all) {
			if (isGood(candidate)) return candidate;
		}
		return null;
	}

	function completeCurrentStep(note = 'Nice!') {
		if (stepCompleting || !active) return;
		stepCompleting = true;
		if (stepCleanup) {
			try { stepCleanup(); } catch (_) {}
			stepCleanup = null;
		}
		cancelAnimationFrame(rafId);
		rafId = 0;

		if (coachEl) {
			coachEl.classList.add('is-complete');
			const bars = coachEl.querySelectorAll('.wc-tut-bars > i');
			if (bars[stepIdx]) {
				bars[stepIdx].classList.remove('is-now');
				bars[stepIdx].classList.add('is-done');
			}
			const status = document.createElement('div');
			status.className = 'wc-tut-coach-status';
			status.innerHTML =
				'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.2 8.4l3.1 3.1 6.5-6.8"/></svg>' +
				'<span>' + note + '</span>';
			coachEl.appendChild(status);
		}
		if (gestureEl) gestureEl.style.opacity = '0';

		flashTimer = setTimeout(() => {
			stepCompleting = false;
			advanceTo(stepIdx + 1);
		}, STEP_FLASH_MS);
	}

	function showDone() {
		clearStepResources();
		if (!active) {
			active = true;
			document.body.classList.add('wc-tut-active');
			ensureExitButton();
		}

		const card = document.createElement('div');
		card.className = 'wc-tut-done';
		card.setAttribute('role', 'dialog');
		card.setAttribute('aria-label', 'Tutorial complete');
		card.innerHTML =
			'<div class="wc-tut-done-badge" aria-hidden="true">' +
				'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5l3.6 3.6 7.4-8.2"/></svg>' +
			'</div>' +
			'<h3>You’re all set</h3>' +
			'<p>You can orbit, zoom, inspect any pool or flux, jump into subsystems, and separate all 6 water-cycle modules.</p>' +
			'<div class="wc-tut-done-actions">' +
				'<button type="button" class="wc-tut-btn-primary" data-tut-overview>Back to overview</button>' +
				'<button type="button" class="wc-tut-btn-quiet" data-tut-close>Keep exploring</button>' +
			'</div>';

		card.querySelector('[data-tut-overview]')?.addEventListener('click', () => {
			const c = api();
			if (c) {
				c.clearFocus?.();
				c.setArchitectureMode?.('coupled');
				c.zoomToSubsystem?.('overview');
			}
			stop();
		});
		card.querySelector('[data-tut-close]')?.addEventListener('click', stop);

		document.body.appendChild(card);
		doneEl = card;
	}

	function runStep(idx) {
		clearStepResources();
		stepIdx = idx;
		stepCompleting = false;
		const s = STEPS[idx];
		if (!s) {
			showDone();
			return;
		}

		buildCoach(idx);
		const c = api();

		if (s.id === 'rotate') {
			buildGesture('drag');
			positionCoach('above-subbar');
			let dragging = false;
			let last = null;
			let dist = 0;

			const onDown = e => {
				dragging = true;
				last = { x: e.clientX, y: e.clientY };
			};
			const onMove = e => {
				if (!dragging || !last) return;
				dist += Math.hypot(e.clientX - last.x, e.clientY - last.y);
				last = { x: e.clientX, y: e.clientY };
				if (dist >= 110) completeCurrentStep('Nice rotation!');
			};
			const onUp = () => { dragging = false; last = null; };

			canvas.addEventListener('pointerdown', onDown);
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onUp);
			window.addEventListener('pointercancel', onUp);
			stepCleanup = () => {
				canvas.removeEventListener('pointerdown', onDown);
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onUp);
				window.removeEventListener('pointercancel', onUp);
			};
			return;
		}

		if (s.id === 'zoom') {
			buildGesture('zoom');
			positionCoach('above-subbar');
			let wheelSum = 0;
			const touches = new Map();
			let startPinch = 0;

			const onWheel = e => {
				wheelSum += Math.abs(e.deltaY || 0);
				if (wheelSum >= 200) completeCurrentStep('Great zoom!');
			};
			const onPtrDown = e => {
				if (e.pointerType !== 'touch') return;
				touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
				if (touches.size === 2) {
					const pts = [...touches.values()];
					startPinch = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
				}
			};
			const onPtrMove = e => {
				if (!touches.has(e.pointerId)) return;
				touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
				if (touches.size === 2 && startPinch > 0) {
					const pts = [...touches.values()];
					const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
					if (Math.abs(d - startPinch) >= 28) completeCurrentStep('Great zoom!');
				}
			};
			const onPtrUp = e => { touches.delete(e.pointerId); if (touches.size < 2) startPinch = 0; };

			canvas.addEventListener('wheel', onWheel, { passive: true });
			canvas.addEventListener('pointerdown', onPtrDown);
			window.addEventListener('pointermove', onPtrMove);
			window.addEventListener('pointerup', onPtrUp);
			window.addEventListener('pointercancel', onPtrUp);
			stepCleanup = () => {
				canvas.removeEventListener('wheel', onWheel);
				canvas.removeEventListener('pointerdown', onPtrDown);
				window.removeEventListener('pointermove', onPtrMove);
				window.removeEventListener('pointerup', onPtrUp);
				window.removeEventListener('pointercancel', onPtrUp);
			};
			return;
		}

		if (s.id === 'inspect') {
			c?.clearFocus?.();
			ensureSpotlight(true);
			let targetEl = findBestVisibleLabel();
			const track = () => {
				if (!active || stepCompleting) return;
				const st = api()?.getArchitectureState?.();
				const insp = document.getElementById('cyw-wc-inspector');
				if ((st && st.inspectorOpen) || (insp && !insp.classList.contains('is-closed'))) {
					completeCurrentStep('Inspector opened!');
					return;
				}
				if (!targetEl || !document.contains(targetEl) || targetEl.classList.contains('is-occluded') || targetEl.classList.contains('is-hidden-scale')) {
					targetEl = findBestVisibleLabel();
				}
				if (targetEl) {
					const rect = updateSpotlightRect(targetEl.getBoundingClientRect(), 8);
					positionCoach('smart', rect);
				} else {
					positionCoach('above-subbar');
				}
				rafId = requestAnimationFrame(track);
			};
			rafId = requestAnimationFrame(track);
			return;
		}

		if (s.id === 'subsystem') {
			c?.clearFocus?.();
			if (c?.getArchitectureState?.()?.archMode !== 'coupled') {
				c?.setArchitectureMode?.('coupled', { fly: false });
			}
			c?.zoomToSubsystem?.('overview');
			ensureSpotlight(true);
			const track = () => {
				if (!active || stepCompleting) return;
				const cur = api()?.getActiveSubsystem?.();
				if (cur && cur !== 'overview') {
					completeCurrentStep('Subsystem focused!');
					return;
				}
				if (subbar) {
					const rect = updateSpotlightRect(subbar.getBoundingClientRect(), 6);
					positionCoach('above-subbar', rect);
				}
				rafId = requestAnimationFrame(track);
			};
			rafId = requestAnimationFrame(track);
			return;
		}

		if (s.id === 'explode') {
			c?.clearFocus?.();
			ensureSpotlight(true);
			const expBtn = archGroup?.querySelector('button[data-arch="exploded"]');
			const track = () => {
				if (!active || stepCompleting) return;
				const st = api()?.getArchitectureState?.();
				if (st && st.archMode === 'exploded') {
					completeCurrentStep('Modules separated!');
					return;
				}
				if (expBtn) {
					const rect = updateSpotlightRect(expBtn.getBoundingClientRect(), 5);
					positionCoach('below-target', rect);
				}
				rafId = requestAnimationFrame(track);
			};
			rafId = requestAnimationFrame(track);
		}
	}

	function advanceTo(nextIdx) {
		if (!active) return;
		if (nextIdx >= STEPS.length) {
			showDone();
		} else {
			runStep(nextIdx);
		}
	}

	function start(initialStep = 0) {
		dismissCallout(true);
		window.scrollTo({ top: 0, behavior: 'instant' });
		closeLegendIfOpen();

		const c = api();
		if (c && initialStep === 0) {
			c.clearFocus?.();
			c.setArchitectureMode?.('coupled', { fly: false });
			c.zoomToSubsystem?.('overview');
		}

		active = true;
		document.body.classList.add('wc-tut-active');
		ensureExitButton();
		runStep(clamp(initialStep, 0, STEPS.length - 1));
	}

	/* ---------- Events ---------- */
	triggerBtn.addEventListener('click', () => {
		if (active) stop();
		else start(0);
	});

	window.addEventListener('resize', () => {
		if (calloutEl) positionCallout();
		if (active && !stepCompleting && coachEl) {
			if (stepIdx <= 1) positionCoach('above-subbar');
		}
	});

	document.addEventListener('keydown', e => {
		if (e.key === 'Escape') {
			if (calloutEl) dismissCallout(false);
			else if (active) stop();
		}
	});

	window.CYWTutorial = {
		start,
		stop,
		showCallout,
		goToStep: idx => start(idx),
		showDone,
	};

	/* Wait briefly after load, then display the entry callout */
	window.addEventListener('load', () => {
		const params = new URLSearchParams(location.search);
		const testMode = params.get('tut');
		if (testMode === 'done') {
			setTimeout(() => showDone(), 500);
			return;
		}
		if (testMode && /^[1-5]$/.test(testMode)) {
			setTimeout(() => start(Number(testMode) - 1), 600);
			return;
		}
		setTimeout(() => {
			if (!active) showCallout();
		}, 650);
	});
})();
