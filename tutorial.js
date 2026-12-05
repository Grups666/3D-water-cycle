/* Interactive 3D Water Cycle — 5-Step Game-Style Guided Tutorial (v2.1)
 * Step 1: Orbit & Zoom (dual checklist on live 3D canvas)
 * Step 2: Inspect the wetlands pool (central wetlands label + unmistakable "Click wetlands" beacon)
 * Step 3: Explode into 6 modules (L1 macro deconstruction)
 * Step 4: Open a module's L2 internal layers (L2 stratigraphic deconstruction)
 * Step 5: Unlock Reference & Quantitative Data (bottom-right dock + scroll-lock explanation)
 */
(() => {
	'use strict';

	const triggerBtn = document.getElementById('wc-tut-trigger');
	const canvas = document.getElementById('cyw-wc-gl');
	const labelsWrap = document.getElementById('cyw-wc-labels');
	const subbar = document.getElementById('cyw-wc-subbar');
	const modbar = document.getElementById('cyw-wc-modbar');
	const archGroup = document.getElementById('cyw-wc-arch-mode');
	const refDock = document.querySelector('.cyw-wc-ref-dock');
	const scrollCue = document.getElementById('cyw-wc-scroll-cue');
	if (!triggerBtn || !canvas) return;

	/* Prefer wetlands explicitly in Step 2 so the user has an unambiguous target */
	const PREFERRED_LABELS = [
		'p_wet_fresh',
		'p_wet_brack',
		'p_rivers',
		'p_reservoirs',
		'p_soil',
		'p_lake_fresh',
	];

	const CALLOUT_DURATION = 5000;
	const STEP_FLASH_MS = 850;

	const STEPS = [
		{
			id: 'navigate',
			title: 'Orbit & zoom the 3D basin',
			desc: 'Drag anywhere on the basin to rotate, and scroll your wheel (or pinch) to zoom in.',
		},
		{
			id: 'inspect',
			title: 'Inspect the wetlands pool',
			desc: 'Click the highlighted wetlands label to view its global storage volume, upstream sources, and outflow pathways.',
		},
		{
			id: 'explode',
			title: 'Separate the 6 modules (L1)',
			desc: 'Click Modules Exploded at the top to break the global basin into 6 hydrological domains.',
		},
		{
			id: 'layers',
			title: 'Deconstruct L2 internal layers',
			desc: 'Pick any module below (e.g. Groundwater) to isolate it and expand its internal L2 layers.',
		},
		{
			id: 'data',
			title: 'Explore quantitative data tables',
			desc: 'Page scroll is locked for 3D zoom. Click Reference & Quantitative Data at bottom-right to unlock full USGS tables.',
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
		const cw = calloutEl.offsetWidth || 324;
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
				'<p class="wc-tut-callout-body">New here? Take a 5-step guided tour of 3D navigation, pools &amp; fluxes, L1/L2 deconstruction, and USGS data.</p>' +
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

	function buildCoach(idx, extraHtml = '') {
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
			'<p class="wc-tut-coach-desc">' + s.desc + '</p>' +
			extraHtml;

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
		const cw = coachEl.offsetWidth || 384;
		const ch = coachEl.offsetHeight || 144;
		const barRect = document.querySelector('.wc-standalone-bar')?.getBoundingClientRect();
		const activeBottomBar = (modbar && !modbar.hidden) ? modbar : subbar;
		const botBarRect = activeBottomBar?.getBoundingClientRect();
		const topSafe = (barRect ? barRect.bottom : 54) + 14;
		const botSafe = (botBarRect && botBarRect.height > 0 ? botBarRect.top : vh) - 18;

		let left = (vw - cw) / 2;
		let top = botSafe - ch;

		if (placement === 'below-target' && targetRect) {
			left = clamp(targetRect.left + targetRect.width / 2 - cw / 2, 12, vw - cw - 12);
			top = clamp(targetRect.bottom + 54, topSafe, vh - ch - 16);
		} else if (placement === 'above-bottom-right' && targetRect) {
			left = clamp(targetRect.right - cw, 12, vw - cw - 12);
			top = clamp(targetRect.top - ch - 56, topSafe, vh - ch - 16);
		} else if (placement === 'above-subbar') {
			left = (vw - cw) / 2;
			top = clamp(botSafe - ch - 46, topSafe, vh - ch - 16);
		} else if (placement === 'beside-target' && targetRect) {
			/* Place immediately to the right or left of the highlighted label so the eye sees both together */
			const gap = 26;
			if (targetRect.right + gap + cw <= vw - 16) {
				left = targetRect.right + gap;
				top = clamp(targetRect.top + targetRect.height / 2 - ch / 2, topSafe, botSafe - ch);
			} else if (targetRect.left - gap - cw >= 16) {
				left = targetRect.left - gap - cw;
				top = clamp(targetRect.top + targetRect.height / 2 - ch / 2, topSafe, botSafe - ch);
			} else {
				left = (vw - cw) / 2;
				top = clamp(botSafe - ch, topSafe, vh - ch - 16);
			}
		}

		coachEl.style.left = Math.round(clamp(left, 12, vw - cw - 12)) + 'px';
		coachEl.style.top = Math.round(clamp(top, topSafe, vh - ch - 12)) + 'px';
	}

	function buildNavGesture() {
		const g = document.createElement('div');
		g.className = 'wc-tut-gesture';
		g.setAttribute('aria-hidden', 'true');
		g.innerHTML =
			'<div class="wc-tut-drag-track"><div class="wc-tut-drag-line"></div><div class="wc-tut-drag-knob"></div></div>' +
			'<span>Drag to rotate</span>' +
			'<span style="opacity:.35">·</span>' +
			'<div class="wc-tut-wheel-icon"><div class="wc-tut-wheel-dot"></div></div>' +
			'<span>Scroll to zoom</span>';
		document.body.appendChild(g);
		gestureEl = g;
	}

	function ensureSpotlight(beaconText = 'Click here', beaconBelow = false) {
		if (spotEl) return spotEl;
		const s = document.createElement('div');
		s.className = 'wc-tut-spot';
		s.setAttribute('aria-hidden', 'true');
		s.innerHTML =
			'<span class="wc-tut-beacon' + (beaconBelow ? ' is-below' : '') + '">' + beaconText + '</span>' +
			'<span class="wc-tut-spot-pointer">' +
				'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 2.5l7.5 5.2-3.4.8 1.6 3.5-1.6.7-1.6-3.5-2.5 2.3V2.5z" fill="currentColor"/></svg>' +
			'</span>';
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
		const isGood = (el, strictCenter) => {
			if (!el) return false;
			if (el.classList.contains('is-hidden-scale') || el.classList.contains('is-hidden-filter') || el.classList.contains('is-occluded')) {
				return false;
			}
			const r = el.getBoundingClientRect();
			const padX = strictCenter ? Math.min(180, vw * 0.14) : 24;
			const padTop = strictCenter ? 130 : 80;
			const padBot = strictCenter ? 180 : 110;
			return r.width > 20 && r.height > 14 && r.left >= padX && r.right <= vw - padX && r.top >= padTop && r.bottom <= vh - padBot;
		};

		for (const id of PREFERRED_LABELS) {
			const c = labelsWrap.querySelector('.wc-lb[data-nid="' + id + '"]');
			if (isGood(c, true)) return c;
		}
		for (const id of PREFERRED_LABELS) {
			const c = labelsWrap.querySelector('.wc-lb[data-nid="' + id + '"]');
			if (isGood(c, false)) return c;
		}
		for (const c of labelsWrap.querySelectorAll('.wc-lb')) {
			if (isGood(c, false)) return c;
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
		if (exitBtn) { exitBtn.remove(); exitBtn = null; }
		active = false;
		stepCompleting = false;
		document.body.classList.remove('wc-tut-active');

		const card = document.createElement('div');
		card.className = 'wc-tut-done';
		card.setAttribute('role', 'dialog');
		card.setAttribute('aria-label', 'Tutorial complete');
		card.innerHTML =
			'<div class="wc-tut-done-badge" aria-hidden="true">' +
				'<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 10.5l3.6 3.6 7.4-8.2"/></svg>' +
			'</div>' +
			'<h3>You’re all set</h3>' +
			'<p>You know how to orbit and zoom, inspect pools and fluxes, explode L1 modules, open L2 internal layers, and unlock the USGS data tables.</p>' +
			'<div class="wc-tut-done-actions">' +
				'<button type="button" class="wc-tut-btn-primary" data-tut-overview>' +
					'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:15px;height:15px" aria-hidden="true"><path d="M8 12.5v-9M4 7.5l4-4 4 4"/></svg>' +
					'<span>Back to 3D view</span>' +
				'</button>' +
			'</div>';

		card.querySelector('[data-tut-overview]')?.addEventListener('click', () => {
			stop();
			window.scrollTo({ top: 0, behavior: 'smooth' });
			const c = api();
			if (c) {
				c.clearFocus?.();
				c.setArchitectureMode?.('coupled');
				c.zoomToSubsystem?.('overview');
			}
			setTimeout(() => {
				if (window.scrollY <= 8) {
					window.scrollTo(0, 0);
					window.dispatchEvent(new Event('scroll'));
				}
			}, 1350);
		});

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

		const c = api();

		/* Step 1: Orbit & Zoom (dual interactive checklist) */
		if (s.id === 'navigate') {
			buildCoach(
				idx,
				'<div class="wc-tut-checks">' +
					'<span class="wc-tut-check" data-chk="drag"><i></i>Drag to rotate</span>' +
					'<span class="wc-tut-check" data-chk="zoom"><i></i>Scroll / pinch to zoom</span>' +
				'</div>'
			);
			buildNavGesture();
			positionCoach('above-subbar');

			let dragging = false;
			let last = null;
			let dragDist = 0;
			let wheelSum = 0;
			const touches = new Map();
			let startPinch = 0;
			let dragDone = false;
			let zoomDone = false;

			const checkBoth = () => {
				if (dragDone && zoomDone) completeCurrentStep('Navigation mastered!');
			};
			const mark = key => {
				const el = coachEl?.querySelector('[data-chk="' + key + '"]');
				if (el && !el.classList.contains('is-done')) {
					el.classList.add('is-done');
					const icon = el.querySelector('i');
					if (icon) icon.textContent = '✓';
				}
			};

			const onDown = e => {
				dragging = true;
				last = { x: e.clientX, y: e.clientY };
				if (e.pointerType === 'touch') {
					touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
					if (touches.size === 2) {
						const pts = [...touches.values()];
						startPinch = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
					}
				}
			};
			const onMove = e => {
				if (touches.has(e.pointerId)) {
					touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
					if (touches.size === 2 && startPinch > 0) {
						const pts = [...touches.values()];
						if (Math.abs(Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) - startPinch) >= 24) {
							zoomDone = true;
							mark('zoom');
							checkBoth();
						}
					}
				}
				if (!dragging || !last) return;
				dragDist += Math.hypot(e.clientX - last.x, e.clientY - last.y);
				last = { x: e.clientX, y: e.clientY };
				if (!dragDone && dragDist >= 95) {
					dragDone = true;
					mark('drag');
					checkBoth();
				}
			};
			const onUp = e => {
				dragging = false;
				last = null;
				touches.delete(e.pointerId);
				if (touches.size < 2) startPinch = 0;
			};
			const onWheel = e => {
				wheelSum += Math.abs(e.deltaY || 0);
				if (!zoomDone && wheelSum >= 160) {
					zoomDone = true;
					mark('zoom');
					checkBoth();
				}
			};

			canvas.addEventListener('pointerdown', onDown);
			window.addEventListener('pointermove', onMove);
			window.addEventListener('pointerup', onUp);
			window.addEventListener('pointercancel', onUp);
			canvas.addEventListener('wheel', onWheel, { passive: true });
			stepCleanup = () => {
				canvas.removeEventListener('pointerdown', onDown);
				window.removeEventListener('pointermove', onMove);
				window.removeEventListener('pointerup', onUp);
				window.removeEventListener('pointercancel', onUp);
				canvas.removeEventListener('wheel', onWheel);
			};
			return;
		}

		/* Step 2: Inspect the wetlands pool (central wetlands label + Click wetlands beacon + adjacent coach) */
		if (s.id === 'inspect') {
			c?.clearFocus?.();
			if (c?.getArchitectureState?.()?.archMode !== 'coupled') {
				c?.setArchitectureMode?.('coupled', { fly: false });
			}
			const wetCandidate =
				labelsWrap?.querySelector('.wc-lb[data-nid="p_wet_fresh"]') ||
				labelsWrap?.querySelector('.wc-lb[data-nid="p_wet_brack"]');
			const wetRect = wetCandidate?.getBoundingClientRect();
			const wetVisible =
				wetCandidate &&
				!wetCandidate.classList.contains('is-hidden-scale') &&
				!wetCandidate.classList.contains('is-occluded') &&
				wetRect &&
				wetRect.width > 20 &&
				wetRect.left >= 40 &&
				wetRect.right <= window.innerWidth - 40 &&
				wetRect.top >= 80 &&
				wetRect.bottom <= window.innerHeight - 120;
			if (!wetVisible) {
				c?.zoomToSubsystem?.('overview');
			}
			buildCoach(idx);
			ensureSpotlight('Click wetlands', false);
			let targetEl = findBestVisibleLabel();
			const track = () => {
				if (!active || stepCompleting) return;
				const st = api()?.getArchitectureState?.();
				const insp = document.getElementById('cyw-wc-inspector');
				if ((st && st.inspectorOpen) || (insp && !insp.classList.contains('is-closed'))) {
					completeCurrentStep('Wetlands inspected!');
					return;
				}
				const freshWet = labelsWrap?.querySelector('.wc-lb[data-nid="p_wet_fresh"]');
				if (freshWet && !freshWet.classList.contains('is-occluded') && !freshWet.classList.contains('is-hidden-scale')) {
					targetEl = freshWet;
				} else if (!targetEl || !document.contains(targetEl) || targetEl.classList.contains('is-occluded') || targetEl.classList.contains('is-hidden-scale')) {
					targetEl = findBestVisibleLabel();
				}
				if (targetEl) {
					const rect = updateSpotlightRect(targetEl.getBoundingClientRect(), 8);
					positionCoach('beside-target', rect);
				} else {
					positionCoach('above-subbar');
				}
				rafId = requestAnimationFrame(track);
			};
			rafId = requestAnimationFrame(track);
			return;
		}

		/* Step 3: Explode the 6 modules (L1 macro deconstruction) */
		if (s.id === 'explode') {
			c?.clearFocus?.();
			buildCoach(idx);
			ensureSpotlight('Click Modules Exploded', true);
			const expBtn = archGroup?.querySelector('button[data-arch="exploded"]');
			const track = () => {
				if (!active || stepCompleting) return;
				const st = api()?.getArchitectureState?.();
				if (st && st.archMode === 'exploded') {
					completeCurrentStep('6 modules separated!');
					return;
				}
				if (expBtn) {
					const rect = updateSpotlightRect(expBtn.getBoundingClientRect(), 5);
					positionCoach('below-target', rect);
				}
				rafId = requestAnimationFrame(track);
			};
			rafId = requestAnimationFrame(track);
			return;
		}

		/* Step 4: L2 sub-layer deconstruction (pick any module in exploded mode) */
		if (s.id === 'layers') {
			if (c?.getArchitectureState?.()?.archMode !== 'exploded') {
				c?.setArchitectureMode?.('exploded', { fly: true });
			}
			c?.isolateModule?.('all', { fly: false });
			buildCoach(idx);
			ensureSpotlight('Pick any module for L2 layers', false);
			const track = () => {
				if (!active || stepCompleting) return;
				const st = api()?.getArchitectureState?.();
				if (st && st.archMode === 'exploded' && st.isolatedMod && st.isolatedMod !== 'all') {
					completeCurrentStep('L2 layers opened!');
					return;
				}
				if (modbar && !modbar.hidden) {
					const rect = updateSpotlightRect(modbar.getBoundingClientRect(), 6);
					positionCoach('above-subbar', rect);
				} else {
					positionCoach('above-subbar');
				}
				rafId = requestAnimationFrame(track);
			};
			rafId = requestAnimationFrame(track);
			return;
		}

		/* Step 5: Unlock Reference & Quantitative Data at bottom-right */
		if (s.id === 'data') {
			window.scrollTo({ top: 0, behavior: 'instant' });
			buildCoach(idx);
			ensureSpotlight('Click to unlock data', false);

			const onCueClick = () => {
				completeCurrentStep('Data tables unlocked!');
			};
			scrollCue?.addEventListener('click', onCueClick);
			stepCleanup = () => {
				scrollCue?.removeEventListener('click', onCueClick);
			};

			const track = () => {
				if (!active || stepCompleting) return;
				if (api()?.isScrollLocked && api().isScrollLocked() === false) {
					completeCurrentStep('Data tables unlocked!');
					return;
				}
				const target = refDock || scrollCue;
				if (target) {
					const rect = updateSpotlightRect(target.getBoundingClientRect(), 6);
					positionCoach('above-bottom-right', rect);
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
		if (active && !stepCompleting && coachEl && stepIdx === 0) {
			positionCoach('above-subbar');
		}
	});

	document.addEventListener('keydown', e => {
		if (e.key === 'Escape') {
			if (calloutEl) dismissCallout(false);
			else if (doneEl) stop();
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

	window.addEventListener('load', () => {
		const params = new URLSearchParams(location.search);
		const testMode = params.get('tut');
		if (testMode === 'done') {
			setTimeout(() => showDone(), 550);
			return;
		}
		if (testMode && /^[1-5]$/.test(testMode)) {
			setTimeout(() => start(Number(testMode) - 1), 650);
			return;
		}
		setTimeout(() => {
			if (!active) showCallout();
		}, 650);
	});
})();
