import * as THREE from '../../assets/vendor/three.module.min.js';
import { OrbitControls } from '../../assets/vendor/OrbitControls.js?v=20261209b';
import { CSS2DRenderer, CSS2DObject } from '../../assets/vendor/CSS2DRenderer.js';

/* ==========================================================================
   Interactive 3D Water Cycle — Three.js Scene & Hydrological Ontology Engine
   - 3D block diagram grounded in USGS "The Water Cycle" (2022)
   - Two-stage visual deconstruction:
     1) Macro exploded view across 6 basin control volumes
     2) Internal stratigraphic layer & component inspection on selection
   - Quantitative data & terminology: USGS (2022), Abbott et al. (2019),
     USGS Circular 1441, USGS WSP 2220, WMO-No. 385, and NOAA
   ========================================================================== */

const stageEl = document.getElementById('cyw-wc-stage');
const canvas = document.getElementById('cyw-wc-gl');
const labelsContainer = document.getElementById('cyw-wc-labels');

if (stageEl && canvas && labelsContainer) {
	initWaterCycleApp();
}

function initWaterCycleApp() {
	/* ================= 1. DOMAIN CONSTANTS & PROCEDURAL TERRAIN ================= */
	const X0 = -30, X1 = 30, Z0 = -18, Z1 = 18, W = X1 - X0, D = Z1 - Z0;
	const YB = -8.0, SEA = 0.25;
	const SX = 300, SZ = 180;
	const IX_COAST = 88;
	const IX_CRYO = 235;     // x = +17.0
	const IZ_CRYO = 101;     // z = +2.2
	const IX_CLOSED = 142;   // x = -1.6 (Endorheic closed-basin east bound)
	const IZ_CLOSED = 38;    // z = -10.4 (Endorheic closed-basin south bound)
	const Y_CRYO_BASE = 0.40;
	const CRUST_THICK = 0.42;

	function mulberry32(a) {
		return function () {
			a |= 0; a = a + 0x6D2B79F5 | 0;
			let t = Math.imul(a ^ a >>> 15, 1 | a);
			t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
			return ((t ^ t >>> 14) >>> 0) / 4294967296;
		};
	}
	function hash(i, j) {
		const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
		return s - Math.floor(s);
	}
	function vnoise(x, z) {
		const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
		const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
		const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
		return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
	}
	function fbm(x, z) {
		let s = 0, a = 0.5, f = 1;
		for (let k = 0; k < 5; k++) { s += a * vnoise(x * f, z * f); f *= 2.03; a *= 0.5; }
		return s / 0.96875;
	}
	const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
	const mix = (a, b, t) => a + (b - a) * t;
	const gauss = (x, z, cx, cz, sx, sz) => Math.exp(-(((x - cx) ** 2) / (2 * sx * sx) + ((z - cz) ** 2) / (2 * sz * sz)));
	const coastX = z => -13 + 1.6 * Math.sin(z * 0.35) + 0.8 * Math.sin(z * 0.9 + 1.3);
	const coastSeamX = z => coastX(z) + 0.35 + 3.55 * Math.exp(-(((z - 10.6) / 1.22) ** 2));

	/* Analytical 3D Subsurface & Marine Contact Surfaces (Matching CUTWALL_MAT) */
	function wtSurfY(x, z, landH) {
		if (landH < SEA + 0.15) return landH - 0.12;
		const coastDist = Math.max(0.0, x + 13.2);
		const wtBase = SEA + 0.055 * Math.pow(coastDist, 0.86) - 0.03 * z;
		const dW0 = Math.hypot(x + 2.2, z - 17.35);
		const dW1 = Math.hypot(x - 9.4, z - 17.35);
		const dW2 = Math.hypot(x - 14.4, z - 17.35);
		const cone = 0.68 * Math.exp(-dW0 * 0.62) + 0.85 * Math.exp(-dW1 * 0.58) + 0.78 * Math.exp(-dW2 * 0.58);
		return Math.max(-2.15, Math.min(landH - 0.52, wtBase - cone));
	}
	function aq1BotY(x, z) {
		return -2.55 + 0.24 * Math.sin(x * 0.13 + z * 0.09);
	}
	function aquitardBotY(x, z) {
		const win = ss(20.5, 25.5, x);
		return aq1BotY(x, z) - 0.58 * (1.0 - 0.78 * win);
	}
	function thermoclineY(x, z) {
		return -2.05 + 0.13 * Math.sin(x * 0.32 + z * 0.28);
	}

	const RES = { x: 13, z: -5, rx: 3.6, rz: 2.4, y: 4.3 };
	const resE = (x, z) => Math.hypot((x - RES.x) / RES.rx, (z - RES.z) / RES.rz);
	const DOWN = new THREE.Vector2(-0.77, 0.64).normalize();
	const DAM = { x: RES.x + DOWN.x * 2.93, z: RES.z + DOWN.y * 2.93 };

	function rawH(x, z) {
		const n = fbm(x * 0.11 + 3.1, z * 0.11 - 1.7);
		let h = 1.05 + (n - 0.5) * 0.5;
		h += 2.3 * gauss(x, z, -3, -13, 7, 3.6);
		h += 1.4 * gauss(x, z, 6, -9, 5, 3);
		h -= 2.6 * gauss(x, z, -5, -14, 2.4, 1.6);
		h -= 1.5 * gauss(x, z, -1, -7, 2, 1.4);
		const mz = ss(4, 14, x), back = 1 - ss(-4, 8, z);
		const rd = 1 - Math.abs(2 * fbm(x * 0.32 + 7, z * 0.32 + 2) - 1);
		const rd2 = 1 - Math.abs(2 * fbm(x * 0.7 + 1, z * 0.7 + 9) - 1);
		h += mz * back * (2.0 + 2.6 * fbm(x * 0.22 + 7, z * 0.22 + 2) + 2.4 * rd * rd + 0.7 * rd2 * rd2);
		h += (0.7 + 0.5 * rd) * (
			5.6 * gauss(x, z, 20, -13, 2.8, 2.4) +
			4.6 * gauss(x, z, 24.5, -9, 2.5, 2.3) +
			3.8 * gauss(x, z, 15.5, -14, 2.3, 2) +
			2.4 * gauss(x, z, 9, -13, 2.4, 2)
		) + 1.2 * gauss(x, z, 17.5, -1.5, 2.4, 2);
		h += 1.5 * ss(17, 27, x) * (1 - back);
		const pl = ss(25, 28.5, x) * (1 - ss(6, 14, z));
		h = mix(h, Math.max(h, 6.4 + n * 0.7), pl);
		const e = resE(x, z);
		if (e < 1.85) h = Math.max(h, mix(4.52, 0, ss(1.25, 1.85, e)));
		if (e < 1.5) { const basin = 2.9 + 1.5 * e * e; h = mix(Math.min(h, basin), h, ss(0.85, 1.45, e)); }
		const tg = gauss(x, z, 5.5, -5.2, 1.5, 1.2);
		if (tg > 0.25) { const q = Math.floor(h / 0.28) * 0.28; h = mix(h, q, ss(0.25, 0.5, tg)); }
		const mg = gauss(x, z, 20, 4, 1.3, 1.1);
		if (mg > 0.12) { const pit = h - 1.4 * mg, q = Math.floor(pit / 0.3) * 0.3; h = mix(h, q, ss(0.12, 0.35, mg)); }
		const cx = coastX(z), land = ss(cx - 2.2, cx + 1.8, x), sea = -1 - 4.8 * ss(cx - 1, -27, x);
		return mix(sea, h, land);
	}

	const RIVERS = [
		{ pts: [[18.4, -9.6], [17.2, -8.4], [16.1, -7.2], [15.2, -6.3]], prof: [[0, null], [1, 4.25]], w: [0.15, 0.34], bk: [0.8, 0.8], n: 60 },
		{ pts: [[23.6, -5.9], [21.4, -5.6], [19, -5.1], [16.4, -4.8]], prof: [[0, null], [1, 4.25]], w: [0.13, 0.3], bk: [0.8, 0.8], n: 60 },
		{
			pts: [[DAM.x, DAM.z], [8.6, -1.2], [6.2, 0.2], [3.5, 1], [1.2, 2.8], [-1.2, 4.3], [-3.6, 4.7], [-6, 5.7], [-8.6, 7.4], [-11.2, 8], [-13.8, 8.6], [-16.5, 9.2]],
			prof: [[0, 2.3], [0.14, 0.55], [0.4, 0.3], [1, -0.25]], w: [0.56, 1.24], bk: [0.8, 2.0], n: 240
		}
	];
	function profAt(prof, t) {
		for (let i = 1; i < prof.length; i++) {
			if (t <= prof[i][0]) {
				const a = prof[i - 1], b = prof[i];
				return mix(a[1], b[1], (t - a[0]) / (b[0] - a[0]));
			}
		}
		return prof[prof.length - 1][1];
	}

	const RS = [], RGRID = new Map(), RG_CELL = 2.5;
	const rgKey = (ix, iz) => ix * 1000 + iz;
	RIVERS.forEach(r => {
		const curve = new THREE.CatmullRomCurve3(r.pts.map(p => new THREE.Vector3(p[0], 0, p[1])));
		const pts = curve.getSpacedPoints(r.n);
		if (r.prof[0][1] === null) r.prof[0][1] = rawH(pts[0].x, pts[0].z) - 0.35;
		r.samples = pts.map((p, i) => {
			const t = i / (pts.length - 1);
			const s = { x: p.x, z: p.z, y: profAt(r.prof, t), w: mix(r.w[0], r.w[1], t), bk: mix(r.bk[0], r.bk[1], ss(0.08, 0.18, t)), t };
			const ix = Math.floor(s.x / RG_CELL), iz = Math.floor(s.z / RG_CELL);
			for (let dx = -1; dx <= 1; dx++) {
				for (let dz = -1; dz <= 1; dz++) {
					const k = rgKey(ix + dx, iz + dz);
					let arr = RGRID.get(k);
					if (!arr) { arr = []; RGRID.set(k, arr); }
					arr.push(s);
				}
			}
			return s;
		});
		RS.push(...r.samples);
	});
	function riverInfo(x, z) {
		const arr = RGRID.get(rgKey(Math.floor(x / RG_CELL), Math.floor(z / RG_CELL)));
		if (!arr) return { d: 99, s: RS[0] };
		let best = 1e9, s0 = RS[0];
		for (let i = 0; i < arr.length; i++) {
			const s = arr[i], d = (s.x - x) ** 2 + (s.z - z) ** 2;
			if (d < best) { best = d; s0 = s; }
		}
		return { d: Math.sqrt(best), s: s0 };
	}
	function heightAt(x, z) {
		let h = rawH(x, z);
		const r = riverInfo(x, z);
		if (r.d < r.s.w + r.s.bk + 0.2) {
			const tgt = mix(r.s.y - 0.15, h, ss(r.s.w * 0.9, r.s.w * 0.9 + r.s.bk, r.d));
			h = Math.min(h, tgt);
		}
		return h;
	}

	/* ================= 2. WEBGL & CSS2D RENDERERS ================= */
	let renderer;
	try {
		renderer = new THREE.WebGLRenderer({
			canvas,
			antialias: true,
			powerPreference: 'high-performance',
			preserveDrawingBuffer: true
		});
	} catch (err) {
		const note = document.createElement('div');
		note.className = 'cyw-wc-noscript';
		note.innerHTML = '<strong>WebGL is unavailable in this browser session.</strong><p>Please enable hardware acceleration or browse the full quantitative Pools &amp; Fluxes inventory below.</p>';
		stageEl.appendChild(note);
		return;
	}

	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	renderer.shadowMap.autoUpdate = false;
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.02;

	const labelRenderer = new CSS2DRenderer({ element: labelsContainer });

	const scene = new THREE.Scene();
	scene.background = new THREE.Color('#F3F2EE');

	const camera = new THREE.PerspectiveCamera(30, 16 / 9, 0.8, 620);
	const CAM_POS = new THREE.Vector3(-7.6, 45.5, 92.5);
	const CAM_TGT = new THREE.Vector3(0.6, -1.7, 0.4);
	const EXP_CAM_POS = new THREE.Vector3(-8.5, 55.2, 182.0);
	const EXP_CAM_TGT = new THREE.Vector3(-8.5, 2.8, 2.5);
	camera.position.copy(CAM_POS);

	const controls = new OrbitControls(camera, canvas);
	controls.target.copy(CAM_TGT);
	controls.recenterOnMove = true;
	controls.enableDamping = true;
	controls.dampingFactor = 0.08;
	controls.zoomToCursor = true;
	controls.minDistance = 14;
	controls.maxDistance = 310;
	controls.maxPolarAngle = 1.48;

	scene.add(new THREE.HemisphereLight(0xFFFFFF, 0xD8D3C7, 1.16));
	const sun = new THREE.DirectionalLight(0xFFFFFF, 2.08);
	sun.position.set(-28, 46, 30);
	sun.castShadow = true;
	sun.shadow.mapSize.set(3072, 3072);
	Object.assign(sun.shadow.camera, { left: -78, right: 78, top: 64, bottom: -64, near: 5, far: 260 });
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.03;
	sun.shadow.camera.updateProjectionMatrix();
	scene.add(sun);
	const fill = new THREE.DirectionalLight(0xE8F0F8, 0.45);
	fill.position.set(30, 20, -20);
	scene.add(fill);

	const uTime = { value: 0 };
	const uShowFlux = { value: 1.0 };
	const uExplode = { value: 0.0 };
	const SUN_DIR = sun.position.clone().normalize();

	/* 6 Macro Visual Domain Groups + Level-2 Internal Sub-Deconstruction Groups */
	const MOD_KEYS = ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'];
	const MOD_GROUPS = Object.fromEntries(MOD_KEYS.map(k => [k, new THREE.Group()]));
	MOD_KEYS.forEach(k => scene.add(MOD_GROUPS[k]));

	const SUB_OFFSETS = {
		// m1 Atmosphere (pull extreme X inward; step evenly in Y/Z)
		at_marine: [5.2, -2.0, 2.8],
		at_advect: [0.6, 3.8, -1.2],
		at_land: [-3.8, -0.8, -2.0],
		// m2 Cryosphere (cohesive vertical-echelon stack over alpine massif)
		cr_snow: [2.2, 5.2, -1.4],
		cr_glacier: [-2.2, 2.2, 1.2],
		cr_perma: [0.4, -2.2, 0.8],
		// m3 Watershed & Rivers (balanced 4-part 3D separation; lakes stay cohesive)
		sf_closed: [-3.2, 2.6, -2.2],
		sf_lakes: [-0.8, 3.5, -0.8],
		sf_fluvial: [1.6, 2.0, 2.6],
		sf_hillslope: [0.4, -1.6, 0.4],
		// m4 Human Water Use (uniform 3x2 grid; Reservoir centered in back row)
		hu_urban: [-3.2, 3.0, -6.5],
		hu_res: [-4.6, 1.8, 2.0],
		hu_ranch: [1.5, 2.4, -10.5],
		hu_aqua_muni: [-2.8, -0.4, 3.4],
		hu_ind: [2.8, -0.6, 5.2],
		hu_ag: [8.8, -0.4, 5.2],
		// m5 Groundwater (uniform WSP-2220 Strata steps)
		gw_vadose: [0.0, 5.7, -0.8],
		gw_unconf: [0.0, 1.9, 0.6],
		gw_aquitard: [0.0, -1.9, -0.6],
		gw_conf: [0.0, -5.7, 0.8],
		// m6 Coast & Ocean
		oc_estuary: [2.4, 3.0, 1.0],
		oc_mixed: [-1.6, 3.2, -0.6],
		oc_deep: [-0.6, -3.2, 0.6]
	};
	const SUB_GROUPS = {};
	const SUB_TO_MOD = {
		at_marine: 'm1', at_advect: 'm1', at_land: 'm1',
		cr_glacier: 'm2', cr_snow: 'm2', cr_perma: 'm2',
		sf_closed: 'm3', sf_lakes: 'm3', sf_fluvial: 'm3', sf_hillslope: 'm3',
		hu_res: 'm4', hu_urban: 'm4', hu_aqua_muni: 'm4', hu_ind: 'm4', hu_ag: 'm4', hu_ranch: 'm4',
		gw_vadose: 'm5', gw_unconf: 'm5', gw_aquitard: 'm5', gw_conf: 'm5',
		oc_estuary: 'm6', oc_mixed: 'm6', oc_deep: 'm6'
	};
	Object.entries(SUB_TO_MOD).forEach(([sk, mk]) => {
		const g = new THREE.Group();
		MOD_GROUPS[mk].add(g);
		SUB_GROUPS[sk] = g;
	});

	/* Intact-vs-Stratified Swap Containers for Continuous Multi-Layer Blocks (M5 & M6) */
	const m5IntactGrp = new THREE.Group();
	const m5StratGrp = new THREE.Group();
	m5StratGrp.visible = false;
	MOD_GROUPS.m5.add(m5IntactGrp, m5StratGrp);
	['gw_vadose', 'gw_unconf', 'gw_aquitard', 'gw_conf'].forEach(sk => m5StratGrp.add(SUB_GROUPS[sk]));

	const m6IntactGrp = new THREE.Group();
	const m6StratGrp = new THREE.Group();
	m6StratGrp.visible = false;
	MOD_GROUPS.m6.add(m6IntactGrp, m6StratGrp);
	['oc_estuary', 'oc_mixed', 'oc_deep'].forEach(sk => m6StratGrp.add(SUB_GROUPS[sk]));

	const internalCutMeshes = [];
	const subOnlyMeshes = { m1: [], m2: [], m3: [] };
	let m1FrameObj = null;
	const fluxVisualMeshes = [];

	const GLSL_NOISE = `
	float h21(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453123);}
	float vn(vec2 p){
		vec2 i=floor(p),f=fract(p),u=f*f*(3.0-2.0*f);
		return mix(mix(h21(i),h21(i+vec2(1,0)),u.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),u.x),u.y);
	}
	float fbm2(vec2 p){
		float s=0.0,a=0.5;
		for(int i=0;i<3;i++){s+=a*vn(p);p=p*2.07+vec2(3.1,-1.7);a*=0.5;}
		return s/0.875;
	}`;

	/* ================= 3. GLSL SHADERS (DOMAIN-LOCKED & PER-MODULE ALPHA) ================= */
	function makeFlowMat(colHex, deepHex, speed = 0.6, foamStart = 0.0) {
		return new THREE.ShaderMaterial({
			uniforms: {
				uTime,
				uAlpha: { value: 1.0 },
				uCol: { value: new THREE.Color(colHex) },
				uDeep: { value: new THREE.Color(deepHex) },
				uSun: { value: SUN_DIR },
				uSpeed: { value: speed },
				uFoam: { value: foamStart }
			},
			side: THREE.DoubleSide,
			polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
			vertexShader: `
				varying vec2 vUv;
				varying vec3 vWPos;
				void main(){
					vUv=uv;
					vec4 wp=modelMatrix*vec4(position,1.0);
					vWPos=wp.xyz;
					gl_Position=projectionMatrix*viewMatrix*wp;
				}`,
			fragmentShader: `
				uniform float uTime,uSpeed,uFoam,uAlpha;
				uniform vec3 uCol,uDeep,uSun;
				varying vec2 vUv;
				varying vec3 vWPos;
				${GLSL_NOISE}
				void main(){
					vec2 uv1=vec2(vUv.x*1.55-uTime*uSpeed, vUv.y*3.2);
					vec2 uv2=vec2(vUv.x*2.7-uTime*uSpeed*1.38+4.2, vUv.y*5.0-uTime*0.16);
					float n1=fbm2(uv1), n2=fbm2(uv2);
					float rip=n1*0.6+n2*0.4;
					float dx=fbm2(uv1+vec2(0.08,0.0))-n1;
					float dz=fbm2(uv1+vec2(0.0,0.08))-n1;
					vec3 N=normalize(vec3(-dx*2.4,1.0,-dz*2.4));
					vec3 V=normalize(cameraPosition-vWPos);
					float spec=pow(max(dot(N,normalize(uSun+V)),0.0),50.0)*0.42;
					float fres=pow(1.0-max(dot(N,V),0.0),3.0)*0.22;
					float mid=1.0-abs(vUv.y*2.0-1.0);
					vec3 col=mix(uCol,uDeep,smoothstep(0.15,0.85,mid));
					float streak=smoothstep(0.55,0.78,rip);
					col=mix(col,vec3(0.85,0.94,0.99),streak*0.26+fres);
					float bank=smoothstep(0.12,0.0,mid)*smoothstep(0.35,0.75,n2);
					float headFoam=uFoam*exp(-vUv.x*0.55)*(0.55+0.45*n2);
					col=mix(col,vec3(0.96,0.985,1.0),clamp(bank*0.32+headFoam*0.8,0.0,0.9));
					gl_FragColor=vec4(col+spec, uAlpha);
				}`
		});
	}

	function makeLakeMat(shallowHex, deepHex, scale = 1.1) {
		return new THREE.ShaderMaterial({
			uniforms: {
				uTime,
				uAlpha: { value: 1.0 },
				uShallow: { value: new THREE.Color(shallowHex) },
				uDeep: { value: new THREE.Color(deepHex) },
				uSun: { value: SUN_DIR },
				uScale: { value: scale }
			},
			polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
			vertexShader: `
				varying vec3 vDomPos;
				varying vec3 vWPos;
				void main(){
					vDomPos=position;
					vec4 wp=modelMatrix*vec4(position,1.0);
					vWPos=wp.xyz;
					gl_Position=projectionMatrix*viewMatrix*wp;
				}`,
			fragmentShader: `
				uniform float uTime,uScale,uAlpha;
				uniform vec3 uShallow,uDeep,uSun;
				varying vec3 vDomPos,vWPos;
				${GLSL_NOISE}
				void main(){
					vec2 p=vDomPos.xz*uScale;
					float n1=fbm2(p+vec2(uTime*0.18,uTime*0.11));
					float n2=fbm2(p*1.7-vec2(uTime*0.14,-uTime*0.16));
					float dx=(fbm2(p+vec2(0.1,0.0)+uTime*0.18)-n1)+(fbm2(p*1.7+vec2(0.1,0.0)-uTime*0.14)-n2)*0.6;
					float dz=(fbm2(p+vec2(0.0,0.1)+uTime*0.18)-n1)+(fbm2(p*1.7+vec2(0.0,0.1)-uTime*0.14)-n2)*0.6;
					vec3 N=normalize(vec3(-dx*2.0,1.0,-dz*2.0));
					vec3 V=normalize(cameraPosition-vWPos);
					float fres=pow(1.0-max(dot(N,V),0.0),3.2)*0.25;
					float spec=pow(max(dot(N,normalize(uSun+V)),0.0),56.0)*0.44;
					vec3 col=mix(uShallow,uDeep,0.35+0.45*n1);
					col=mix(col,vec3(0.9,0.96,1.0),fres+smoothstep(0.66,0.84,0.5*n1+0.5*n2)*0.14)+spec;
					gl_FragColor=vec4(col, uAlpha);
				}`
		});
	}

	const CUTWALL_MAT = new THREE.ShaderMaterial({
		uniforms: {
			uTime,
			uShowFlux,
			uAlpha: { value: 1.0 },
			uSun: { value: SUN_DIR },
			uSea: { value: SEA }
		},
		side: THREE.DoubleSide,
		vertexShader: `
			attribute float aLandH;
			attribute float aArc;
			varying float vLandH;
			varying float vArc;
			varying vec3 vDomPos;
			varying vec3 vWNorm;
			void main(){
				vLandH=aLandH;
				vArc=aArc;
				vDomPos=position;
				vec4 wp=modelMatrix*vec4(position,1.0);
				vWNorm=normalize(mat3(modelMatrix)*normal);
				gl_Position=projectionMatrix*viewMatrix*wp;
			}`,
		fragmentShader: `
			uniform float uTime,uShowFlux,uSea,uAlpha;
			uniform vec3 uSun;
			varying float vLandH,vArc;
			varying vec3 vDomPos,vWNorm;
			${GLSL_NOISE}

			void main(){
				float x=vDomPos.x, y=vDomPos.y, z=vDomPos.z;
				float lit=0.84+0.16*max(dot(vWNorm,uSun),0.0);

				if(y > vLandH){
					float therm=-2.05+0.13*sin(x*0.32+z*0.28+uTime*0.85);
					vec3 cMix=mix(vec3(0.40,0.70,0.82),vec3(0.58,0.83,0.90),clamp((y-therm)/(uSea-therm),0.0,1.0));
					vec3 cDeep=mix(vec3(0.18,0.42,0.58),vec3(0.30,0.56,0.72),clamp((y+6.2)/(therm+6.2),0.0,1.0));
					vec3 col=mix(cDeep,cMix,smoothstep(therm-0.16,therm+0.16,y));

					float ray=fbm2(vec2(vArc*0.42+uTime*0.14, y*0.55));
					col+=vec3(0.07,0.11,0.13)*smoothstep(0.52,0.84,ray)*smoothstep(-3.0,0.2,y);

					float gyreU=x*0.22+y*0.35-uTime*0.36;
					float gyre=fbm2(vec2(gyreU, y*1.15-uTime*0.12));
					float gyreBand=smoothstep(0.60,0.80,gyre)*smoothstep(-5.6,-0.4,y)*smoothstep(-14.0,-21.0,x);
					col=mix(col,vec3(0.76,0.92,0.97),gyreBand*0.30*uShowFlux);

					float sgdZone=smoothstep(-20.5,-13.8,x)*smoothstep(-10.8,-13.2,x)*smoothstep(1.7,0.0,y-vLandH);
					float sgdPlume=fbm2(vec2(x*1.4+uTime*0.55, (y-vLandH)*2.2-uTime*0.75));
					col=mix(col,vec3(0.18,0.58,0.86),sgdZone*smoothstep(0.42,0.78,sgdPlume)*0.65);

					float tLine=1.0-smoothstep(0.0,0.045,abs(y-therm));
					col=mix(col,vec3(0.86,0.95,0.98),tLine*0.34);
					gl_FragColor=vec4(col, uAlpha);
					return;
				}

				float hCoord = x - z*0.28;
				float grain=fbm2(vec2(hCoord*1.4, y*1.4));
				float fine=vn(vec2(hCoord*5.8, y*5.8));

				float coastDist=max(0.0, x+13.2);
				float wtBase=uSea + 0.055*pow(coastDist,0.86) - 0.03*z;
				float dW0=length(vec2(x+2.2, z-17.35));
				float dW1=length(vec2(x-9.4, z-17.35));
				float dW2=length(vec2(x-14.4, z-17.35));
				float cone=0.68*exp(-dW0*0.62) + 0.85*exp(-dW1*0.58) + 0.78*exp(-dW2*0.58);
				float wtY=min(vLandH-0.38, wtBase - cone + 0.03*sin(uTime*0.9+hCoord*0.22));
				if(vLandH < uSea+0.15) wtY=vLandH+0.1;

				float permaMask=smoothstep(23.5,26.8,x)*(1.0-smoothstep(3.5,9.5,z))*smoothstep(vLandH-1.75,vLandH-0.25,y);

				float soilBot=vLandH - (0.72 + 0.20*fbm2(vec2(hCoord*0.22,2.1)));
				float aq1Bot=-2.55 + 0.24*sin(x*0.13+z*0.09) + 0.10*fbm2(vec2(hCoord*0.2,4.7));
				float aquitardWindow=smoothstep(20.5,25.5,x);
				float aquitardBot=aq1Bot - 0.58*(1.0-0.78*aquitardWindow);
				float aq2Bot=-5.78 + 0.22*cos(x*0.11-z*0.08) + 0.12*fbm2(vec2(hCoord*0.18,8.3));

				vec3 col;

				if(y > wtY){
					vec3 topSoil=vec3(0.79,0.75,0.68)*(0.94+0.10*grain);
					vec3 vadose=vec3(0.86,0.85,0.81)*(0.95+0.08*grain);
					col=mix(vadose, topSoil, smoothstep(soilBot-0.2, soilBot+0.25, y));

					if(permaMask > 0.02){
						float iceLens=smoothstep(0.45,0.78,fbm2(vec2(z*2.2, y*4.5)));
						vec3 permaCol=mix(vec3(0.76,0.83,0.88), vec3(0.90,0.96,0.99), iceLens);
						col=mix(col, permaCol, permaMask*0.85);
					}

					float rechBelt=max(smoothstep(14.5,22.5,x)*0.95, smoothstep(4.0,7.5,x)*(1.0-smoothstep(15.5,18.5,x))*0.72);
					float finger=fbm2(vec2(hCoord*2.6, y*1.45 + uTime*1.05));
					float pPulse=smoothstep(0.56,0.82,finger)*rechBelt*(1.0-permaMask*0.8);
					float soilWet=smoothstep(soilBot-0.3, vLandH, y)*0.26*(0.6+0.4*grain);
					col=mix(col, vec3(0.20,0.56,0.84), clamp(pPulse*0.68*uShowFlux + soilWet, 0.0, 0.78));
				}
				else if(y > aq1Bot){
					vec3 matrixCol=vec3(0.85,0.88,0.90)*(0.94+0.10*fine);
					float sNorm=(y - aq1Bot)/max(0.35, wtY - aq1Bot);
					float advX=hCoord*0.48 + uTime*0.58;
					float warp=fbm2(vec2(advX*0.65, sNorm*2.6));
					float stream=0.5+0.5*sin(sNorm*15.5 + warp*3.2);
					float pulse=fbm2(vec2(advX*1.35 + sNorm*0.8, sNorm*3.2 + warp*0.6));
					float flowBand=smoothstep(0.45,0.88,stream)*smoothstep(0.32,0.76,pulse);

					vec3 baseSat=mix(vec3(0.68,0.80,0.88), vec3(0.56,0.73,0.85), 1.0-sNorm);
					vec3 baseCol=mix(matrixCol, baseSat, 0.62);
					col=mix(baseCol, vec3(0.14,0.49,0.80), flowBand*0.72);

					float saltToe=smoothstep(-9.2,-14.8,x)*smoothstep(wtY-0.5,aq1Bot,y);
					col=mix(col, vec3(0.11,0.42,0.52), saltToe*0.55);
				}
				else if(y > aquitardBot){
					float lam=0.5+0.5*sin(y*28.0 + grain*3.5);
					col=mix(vec3(0.60,0.61,0.59), vec3(0.69,0.70,0.68), lam*0.6);
					if(aquitardWindow > 0.05){
						float leak=fbm2(vec2(hCoord*1.8, y*1.6 + uTime*0.85));
						col=mix(col, vec3(0.18,0.52,0.80), aquitardWindow*smoothstep(0.48,0.78,leak)*0.65);
					}
				}
				else if(y > aq2Bot){
					vec3 matrixDeep=vec3(0.80,0.84,0.87)*(0.94+0.10*fine);
					float sNorm2=(y - aq2Bot)/max(0.4, aquitardBot - aq2Bot);
					float screenPull=(exp(-dW0*0.68)+exp(-dW1*0.65)+exp(-dW2*0.65))*0.28*sin((y+4.55)*2.2);
					float advX2=hCoord*0.40 + uTime*0.36;
					float warp2=fbm2(vec2(advX2*0.6, sNorm2*2.2));
					float stream2=0.5+0.5*sin((sNorm2 + screenPull)*13.0 + warp2*2.6);
					float pulse2=fbm2(vec2(advX2*1.2, sNorm2*2.8 + warp2*0.5));
					float flowBand2=smoothstep(0.46,0.88,stream2)*smoothstep(0.32,0.75,pulse2);

					vec3 baseDeep=mix(matrixDeep, vec3(0.52,0.70,0.83), 0.66);
					col=mix(baseDeep, vec3(0.10,0.42,0.73), flowBand2*0.74);

					float deepSaline=smoothstep(-6.0,-16.5,x);
					col=mix(col, vec3(0.09,0.36,0.46), deepSaline*0.52);
				}
				else {
					float frac=smoothstep(0.74,0.82,fbm2(vec2(hCoord*0.9+y*0.6, y*1.3)));
					col=vec3(0.55,0.56,0.58)*(0.93+0.12*grain);
					col=mix(col, vec3(0.42,0.44,0.46), frac*0.65);
				}

				if(vLandH > uSea+0.15){
					float wtLine=1.0-smoothstep(0.0,0.065,abs(y-wtY));
					col=mix(col, vec3(0.14,0.48,0.78), wtLine*0.74);
				}
				float c1=1.0-smoothstep(0.0,0.04,abs(y-aq1Bot));
				float c2=1.0-smoothstep(0.0,0.04,abs(y-aq2Bot));
				col=mix(col, vec3(0.32,0.35,0.38), max(c1*(1.0-aquitardWindow), c2)*0.45);

				gl_FragColor=vec4(col*lit, uAlpha);
			}`
	});

	const VADOSE_CAP_MAT = new THREE.ShaderMaterial({
		uniforms: {
			uTime,
			uShowFlux,
			uAlpha: { value: 1.0 },
			uSun: { value: SUN_DIR }
		},
		vertexShader: `
			attribute float aRiverDist;
			varying float vRiverDist;
			varying vec3 vDomPos;
			varying vec3 vWNorm;
			void main(){
				vRiverDist=aRiverDist;
				vDomPos=position;
				vec4 wp=modelMatrix*vec4(position,1.0);
				vWNorm=normalize(mat3(modelMatrix)*normal);
				gl_Position=projectionMatrix*viewMatrix*wp;
			}`,
		fragmentShader: `
			uniform float uTime,uShowFlux,uAlpha;
			uniform vec3 uSun;
			varying float vRiverDist;
			varying vec3 vDomPos,vWNorm;
			${GLSL_NOISE}
			void main(){
				float x=vDomPos.x, z=vDomPos.z;
				float g=fbm2(vec2(x*0.65, z*0.65));
				vec3 matrix=mix(vec3(0.82,0.79,0.72), vec3(0.75,0.78,0.80), g);

				float rech=max(smoothstep(13.5,22.0,x)*0.82, smoothstep(5.0,16.5,x)*smoothstep(1.5,5.0,z)*0.65);
				float pulse=smoothstep(0.45,0.80,fbm2(vec2(x*0.9-uTime*0.35, z*0.9+uTime*0.25)));
				vec3 col=mix(matrix, vec3(0.34,0.66,0.88), rech*(0.38 + 0.36*pulse*uShowFlux));

				float hypo=1.0-smoothstep(0.4, 2.2, vRiverDist);
				col=mix(col, vec3(0.18,0.54,0.82), hypo*0.72);

				float d0=length(vec2(x+2.2, z-17.35));
				float d1=length(vec2(x-9.4, z-17.35));
				float d2=length(vec2(x-14.4, z-17.35));
				float dMin=min(d0, min(d1, d2));
				float coneZone=exp(-dMin*0.32);
				float ring=smoothstep(0.72, 0.94, sin(dMin*4.2 + uTime*1.8));
				col=mix(col, vec3(0.12,0.44,0.68), coneZone*(0.35 + 0.45*ring*uShowFlux));

				col=mix(col, vec3(0.14,0.44,0.54), smoothstep(-9.8, -13.6, x)*0.48);

				float lit=0.80 + 0.24*max(dot(vWNorm, uSun), 0.0);
				gl_FragColor=vec4(col*lit, uAlpha);
			}`
	});

	const WATER_RIVER = makeFlowMat('#3494D4', '#2173B5', 0.58, 1.0);
	const WATER_TRIB = makeFlowMat('#3E9AD8', '#297BBC', 0.75, 0.0);
	const WATER_CANAL = makeFlowMat('#3592D0', '#2477B6', 0.48, 0.0);
	const WATER_SPILL = makeFlowMat('#7CC2EA', '#3692D1', 1.65, 1.3);
	const WATER_URBAN = makeFlowMat('#4D98C8', '#2B6E9E', 0.88, 0.2);
	const WATER_RES = makeLakeMat('#3B98D4', '#2374B3', 0.85);
	const WATER_FRESH = makeLakeMat('#47A2DA', '#2C82C0', 1.15);
	const WATER_SALINE = makeLakeMat('#8CC2CE', '#5F9BAE', 1.1);

	const MC = {};
	const mat = (c, o = {}) => {
		const k = c + JSON.stringify(o);
		return MC[k] || (MC[k] = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, metalness: 0, ...o }));
	};
	function addToTarget(parentGrp, o, shadow = true, internalOnly = false) {
		if (shadow) {
			o.traverse(m => {
				if (m.isMesh) {
					m.castShadow = true;
					m.receiveShadow = true;
				}
			});
		}
		if (internalOnly) {
			o.visible = false;
			internalCutMeshes.push(o);
		}
		parentGrp.add(o);
		return o;
	}
	function boxGrp(parentGrp, w, h, d, c, x, y, z, ry = 0) {
		const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(c));
		m.position.set(x, y + h / 2, z);
		m.rotation.y = ry;
		return addToTarget(parentGrp, m);
	}
	function cylGrp(parentGrp, rt, rb, h, c, x, y, z, seg = 16) {
		const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat(c));
		m.position.set(x, y + h / 2, z);
		return addToTarget(parentGrp, m);
	}
	const rng = mulberry32(11);

	/* ================= 4. SEAM-ALIGNED MASTER GRID & MULTI-STAGE 3D SOLIDS ================= */
	const VCOUNT = (SX + 1) * (SZ + 1);
	const gX = new Float32Array(VCOUNT);
	const gY = new Float32Array(VCOUNT);
	const gZ = new Float32Array(VCOUNT);
	const gIdx = (ix, iz) => ix + iz * (SX + 1);

	const masterGeo = new THREE.PlaneGeometry(W, D, SX, SZ);
	masterGeo.rotateX(-Math.PI / 2);
	const mPos = masterGeo.attributes.position;

	for (let iz = 0; iz <= SZ; iz++) {
		const z = Z0 + (iz / SZ) * D;
		const cSeam = coastSeamX(z);
		for (let ix = 0; ix <= SX; ix++) {
			let x;
			if (ix <= 68) x = X0 + (ix / SX) * W;
			else if (ix < IX_COAST) x = mix(-16.4, cSeam, (ix - 68) / (IX_COAST - 68));
			else if (ix === IX_COAST) x = cSeam;
			else if (ix < 108) x = mix(cSeam, -8.4, (ix - IX_COAST) / (108 - IX_COAST));
			else x = X0 + (ix / SX) * W;

			const h = heightAt(x, z);
			const i = gIdx(ix, iz);
			gX[i] = x; gY[i] = h; gZ[i] = z;
			mPos.setXYZ(i, x, h, z);
		}
	}
	masterGeo.computeVertexNormals();
	const mNor = masterGeo.attributes.normal;
	const gCol = new Float32Array(VCOUNT * 3);
	{
		const cBase = new THREE.Color('#ECEBE5'), cHill = new THREE.Color('#E0DFD8'), cRock = new THREE.Color('#B3B4B0');
		const cSnow = new THREE.Color('#FFFFFF'), cSea = new THREE.Color('#C3CFD4'), cBeach = new THREE.Color('#EEE8DA'), cPerma = new THREE.Color('#DCE5EB');
		const c = new THREE.Color();
		for (let i = 0; i < VCOUNT; i++) {
			const x = gX[i], y = gY[i], z = gZ[i], ny = mNor.getY(i);
			if (y < SEA - 0.05) { c.copy(cSea); }
			else if (y < SEA + 0.4 && x < coastX(z) + 3) { c.copy(cBeach); }
			else {
				c.lerpColors(cBase, cHill, ss(1.3, 2.6, y));
				c.lerp(cRock, Math.min(1, ss(3.8, 6.6, y) * 0.85 + Math.max(0, 0.82 - ny) * 2.2));
				c.lerp(cPerma, ss(25.2, 28, x) * (1 - ss(5, 13, z)) * 0.88);
				const snow = ss(6.9, 8.0, y + 1.8 * gauss(x, z, 19.4, -10.4, 1.5, 1.3)) * (ny > 0.54 ? 1 : 0.36);
				c.lerp(cSnow, snow);
			}
			c.multiplyScalar(0.87 + 0.13 * ny);
			gCol[i * 3] = c.r; gCol[i * 3 + 1] = c.g; gCol[i * 3 + 2] = c.b;
		}
	}

	function buildTerrainPatch(quadPred, targetGrp) {
		const remap = new Int32Array(VCOUNT).fill(-1);
		const pos = [], nor = [], col = [], idx = [];
		const emitV = gi => {
			if (remap[gi] >= 0) return remap[gi];
			const ni = pos.length / 3;
			remap[gi] = ni;
			pos.push(gX[gi], gY[gi], gZ[gi]);
			nor.push(mNor.getX(gi), mNor.getY(gi), mNor.getZ(gi));
			col.push(gCol[gi * 3], gCol[gi * 3 + 1], gCol[gi * 3 + 2]);
			return ni;
		};
		for (let iz = 0; iz < SZ; iz++) {
			for (let ix = 0; ix < SX; ix++) {
				if (!quadPred(ix, iz)) continue;
				const a = emitV(gIdx(ix, iz));
				const b = emitV(gIdx(ix + 1, iz));
				const c = emitV(gIdx(ix, iz + 1));
				const d = emitV(gIdx(ix + 1, iz + 1));
				idx.push(a, c, b, c, d, b);
			}
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
		g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
		g.setIndex(idx);
		const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
		return addToTarget(targetGrp, mesh, true, false);
	}

	const isCryoQuad = (ix, iz) => (ix >= IX_CRYO && iz < IZ_CRYO);
	const isClosedQuad = (ix, iz) => (ix >= IX_COAST && ix < IX_CLOSED && iz < IZ_CLOSED);

	buildTerrainPatch(ix => ix < IX_COAST, m6IntactGrp);
	buildTerrainPatch((ix, iz) => isCryoQuad(ix, iz), SUB_GROUPS.cr_perma);
	buildTerrainPatch((ix, iz) => isClosedQuad(ix, iz), SUB_GROUPS.sf_closed);
	buildTerrainPatch((ix, iz) => ix >= IX_COAST && !isCryoQuad(ix, iz) && !isClosedQuad(ix, iz), SUB_GROUPS.sf_hillslope);
	masterGeo.dispose();

	/* M3 Underside Crust Surfaces & M5 Intact Vadose/Phreatic Top Deck */
	function buildUndersidePatch(quadPred, targetGrp) {
		const remap = new Int32Array(VCOUNT).fill(-1);
		const pos = [], idx = [];
		const emit = gi => {
			if (remap[gi] >= 0) return remap[gi];
			const ni = pos.length / 3;
			remap[gi] = ni;
			pos.push(gX[gi], gY[gi] - CRUST_THICK, gZ[gi]);
			return ni;
		};
		for (let iz = 0; iz < SZ; iz++) {
			for (let ix = IX_COAST; ix < SX; ix++) {
				if (!quadPred(ix, iz)) continue;
				const a = emit(gIdx(ix, iz)), b = emit(gIdx(ix + 1, iz));
				const c = emit(gIdx(ix, iz + 1)), d = emit(gIdx(ix + 1, iz + 1));
				idx.push(a, b, c, c, b, d);
			}
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		g.setIndex(idx);
		g.computeVertexNormals();
		addToTarget(targetGrp, new THREE.Mesh(g, mat('#B6AEA0', { roughness: 0.96 })), false, true);
	}
	buildUndersidePatch((ix, iz) => isClosedQuad(ix, iz), SUB_GROUPS.sf_closed);
	buildUndersidePatch((ix, iz) => !isCryoQuad(ix, iz) && !isClosedQuad(ix, iz), SUB_GROUPS.sf_hillslope);

	{
		const remap5 = new Int32Array(VCOUNT).fill(-1);
		const pos5 = [], rDist5 = [], idx5 = [];
		const emit5 = gi => {
			if (remap5[gi] >= 0) return remap5[gi];
			const ni = pos5.length / 3;
			remap5[gi] = ni;
			pos5.push(gX[gi], gY[gi] - CRUST_THICK, gZ[gi]);
			rDist5.push(riverInfo(gX[gi], gZ[gi]).d);
			return ni;
		};
		for (let iz = 0; iz < SZ; iz++) {
			for (let ix = IX_COAST; ix < SX; ix++) {
				if (isCryoQuad(ix, iz)) continue;
				const a = emit5(gIdx(ix, iz)), b = emit5(gIdx(ix + 1, iz));
				const c = emit5(gIdx(ix, iz + 1)), d = emit5(gIdx(ix + 1, iz + 1));
				idx5.push(a, c, b, c, d, b);
			}
		}
		const vGeo5 = new THREE.BufferGeometry();
		vGeo5.setAttribute('position', new THREE.Float32BufferAttribute(pos5, 3));
		vGeo5.setAttribute('aRiverDist', new THREE.Float32BufferAttribute(rDist5, 1));
		vGeo5.setIndex(idx5);
		vGeo5.computeVertexNormals();
		addToTarget(m5IntactGrp, new THREE.Mesh(vGeo5, VADOSE_CAP_MAT), true, true);

		const cryoW = X1 - 17.0, cryoD = 2.2 - Z0;
		const shelf5 = new THREE.PlaneGeometry(cryoW, cryoD);
		shelf5.rotateX(-Math.PI / 2);
		shelf5.translate(17.0 + cryoW / 2, Y_CRYO_BASE, Z0 + cryoD / 2);
		addToTarget(m5IntactGrp, new THREE.Mesh(shelf5, mat('#7C848D', { roughness: 0.92 })), true, true);

		const cap2 = new THREE.PlaneGeometry(cryoW, cryoD);
		cap2.rotateX(Math.PI / 2);
		cap2.translate(17.0 + cryoW / 2, Y_CRYO_BASE, Z0 + cryoD / 2);
		addToTarget(SUB_GROUPS.cr_perma, new THREE.Mesh(cap2, mat('#666D75', { roughness: 0.94 })), false, true);
	}

	function buildBedrockFloor(ix0, ix1, targetGrp) {
		const pos = [], idx = [];
		const cols = ix1 - ix0 + 1;
		for (let iz = 0; iz <= SZ; iz++) {
			for (let ix = ix0; ix <= ix1; ix++) {
				const gi = gIdx(ix, iz);
				pos.push(gX[gi], YB, gZ[gi]);
			}
		}
		for (let iz = 0; iz < SZ; iz++) {
			for (let c = 0; c < cols - 1; c++) {
				const a = c + iz * cols, b = a + 1, d = a + cols, e = d + 1;
				idx.push(a, b, d, d, b, e);
			}
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		g.setIndex(idx);
		g.computeVertexNormals();
		addToTarget(targetGrp, new THREE.Mesh(g, mat('#4D5055', { roughness: 0.95 })), false, false);
	}
	buildBedrockFloor(0, IX_COAST, m6IntactGrp);
	buildBedrockFloor(IX_COAST, SX, m5IntactGrp);

	/* Modular Cutaway & Seam Walls */
	function gridRow(iz, ixStart, ixEnd, botFn, topFn) {
		const pts = [], step = ixStart <= ixEnd ? 1 : -1;
		for (let ix = ixStart; step > 0 ? ix <= ixEnd : ix >= ixEnd; ix += step) {
			const gi = gIdx(ix, iz), h = gY[gi];
			pts.push({ x: gX[gi], z: gZ[gi], bot: botFn(h), top: topFn(h), h });
		}
		return pts;
	}
	function gridCol(ix, izStart, izEnd, botFn, topFn) {
		const pts = [], step = izStart <= izEnd ? 1 : -1;
		for (let iz = izStart; step > 0 ? iz <= izEnd : iz >= izEnd; iz += step) {
			const gi = gIdx(ix, iz), h = gY[gi];
			pts.push({ x: gX[gi], z: gZ[gi], bot: botFn(h), top: topFn(h), h });
		}
		return pts;
	}
	function buildModWall(pts, outwardNormal, targetGrp, internalOnly = false, subOnlyMod = null) {
		const pos = [], norm = [], landH = [], arcArr = [], idx = [];
		let arc = 0;
		pts.forEach((p, i) => {
			if (i > 0) arc += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
			pos.push(p.x, p.bot, p.z, p.x, p.top, p.z);
			norm.push(...outwardNormal, ...outwardNormal);
			landH.push(p.h, p.h);
			arcArr.push(arc, arc);
			if (i > 0) { const k = (i - 1) * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
		});
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		g.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
		g.setAttribute('aLandH', new THREE.Float32BufferAttribute(landH, 1));
		g.setAttribute('aArc', new THREE.Float32BufferAttribute(arcArr, 1));
		g.setIndex(idx);
		const m = new THREE.Mesh(g, CUTWALL_MAT);
		if (subOnlyMod) {
			m.visible = false;
			subOnlyMeshes[subOnlyMod].push(m);
			targetGrp.add(m);
			return m;
		}
		return addToTarget(targetGrp, m, false, internalOnly);
	}

	const topSea = h => Math.max(h, SEA);
	const crustBot = h => h - CRUST_THICK;

	// M6 Intact Walls
	buildModWall(gridRow(SZ, 0, IX_COAST, () => YB, topSea), [0, 0, 1], m6IntactGrp, false);
	buildModWall(gridRow(0, 0, IX_COAST, () => YB, topSea), [0, 0, -1], m6IntactGrp, false);
	buildModWall(gridCol(0, 0, SZ, () => YB, topSea), [-1, 0, 0], m6IntactGrp, false);
	buildModWall(gridCol(IX_COAST, 0, SZ, () => YB, topSea), [1, 0, 0], m6IntactGrp, true);

	// M2 Walls
	buildModWall(gridRow(0, IX_CRYO, SX, () => Y_CRYO_BASE, h => h), [0, 0, -1], SUB_GROUPS.cr_perma, false);
	buildModWall(gridCol(SX, 0, IZ_CRYO, () => Y_CRYO_BASE, h => h), [1, 0, 0], SUB_GROUPS.cr_perma, false);
	buildModWall(gridCol(IX_CRYO, 0, IZ_CRYO, () => Y_CRYO_BASE, h => h), [-1, 0, 0], SUB_GROUPS.cr_perma, true);
	buildModWall(gridRow(IZ_CRYO, IX_CRYO, SX, () => Y_CRYO_BASE, h => h), [0, 0, 1], SUB_GROUPS.cr_perma, true);

	// M3 Outer, Internal & Closed-Basin Sub-Seam Rim Skirts
	buildModWall(gridRow(SZ, IX_COAST, SX, crustBot, topSea), [0, 0, 1], SUB_GROUPS.sf_hillslope, false);
	buildModWall(gridCol(SX, IZ_CRYO, SZ, crustBot, topSea), [1, 0, 0], SUB_GROUPS.sf_hillslope, false);
	buildModWall(gridRow(0, IX_COAST, IX_CLOSED, crustBot, topSea), [0, 0, -1], SUB_GROUPS.sf_closed, false);
	buildModWall(gridRow(0, IX_CLOSED, IX_CRYO, crustBot, topSea), [0, 0, -1], SUB_GROUPS.sf_hillslope, false);
	buildModWall(gridCol(IX_COAST, 0, IZ_CLOSED, crustBot, topSea), [-1, 0, 0], SUB_GROUPS.sf_closed, true);
	buildModWall(gridCol(IX_COAST, IZ_CLOSED, SZ, crustBot, topSea), [-1, 0, 0], SUB_GROUPS.sf_hillslope, true);
	buildModWall(gridCol(IX_CRYO, 0, IZ_CRYO, crustBot, h => h), [1, 0, 0], SUB_GROUPS.sf_hillslope, true);
	buildModWall(gridRow(IZ_CRYO, IX_CRYO, SX, crustBot, h => h), [0, 0, -1], SUB_GROUPS.sf_hillslope, true);
	// Closed-basin internal cut walls (visible when M3 sub-explodes)
	buildModWall(gridCol(IX_CLOSED, 0, IZ_CLOSED, crustBot, topSea), [1, 0, 0], SUB_GROUPS.sf_closed, false, 'm3');
	buildModWall(gridRow(IZ_CLOSED, IX_COAST, IX_CLOSED, crustBot, topSea), [0, 0, 1], SUB_GROUPS.sf_closed, false, 'm3');
	buildModWall(gridCol(IX_CLOSED, 0, IZ_CLOSED, crustBot, topSea), [-1, 0, 0], SUB_GROUPS.sf_hillslope, false, 'm3');
	buildModWall(gridRow(IZ_CLOSED, IX_COAST, IX_CLOSED, crustBot, topSea), [0, 0, -1], SUB_GROUPS.sf_hillslope, false, 'm3');

	// M5 Intact Walls
	buildModWall(gridRow(SZ, IX_COAST, SX, () => YB, crustBot), [0, 0, 1], m5IntactGrp, false);
	buildModWall(gridCol(SX, IZ_CRYO, SZ, () => YB, crustBot), [1, 0, 0], m5IntactGrp, false);
	buildModWall(gridCol(SX, 0, IZ_CRYO, () => YB, () => Y_CRYO_BASE), [1, 0, 0], m5IntactGrp, false);
	buildModWall(gridRow(0, IX_COAST, IX_CRYO, () => YB, crustBot), [0, 0, -1], m5IntactGrp, false);
	buildModWall(gridRow(0, IX_CRYO, SX, () => YB, () => Y_CRYO_BASE), [0, 0, -1], m5IntactGrp, false);
	buildModWall(gridCol(IX_COAST, 0, SZ, () => YB, crustBot), [-1, 0, 0], m5IntactGrp, true);
	buildModWall(gridCol(IX_CRYO, 0, IZ_CRYO, () => Y_CRYO_BASE, crustBot), [1, 0, 0], m5IntactGrp, true);
	buildModWall(gridRow(IZ_CRYO, IX_CRYO, SX, () => Y_CRYO_BASE, crustBot), [0, 0, -1], m5IntactGrp, true);

	/* Crisp USGS Block Drafting Lines */
	{
		const lineMat = new THREE.LineBasicMaterial({ color: '#262C34' });
		const subMat = new THREE.LineBasicMaterial({ color: '#485A66' });
		const addPtsLine = (grp, pts, m = lineMat, internal = false) => {
			if (pts.length < 2) return;
			addToTarget(grp, new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m), false, internal);
		};
		const toV3 = (pts, yKey = 'top', dy = 0.01) => pts.map(p => new THREE.Vector3(p.x, p[yKey] + dy, p.z));

		const m6Front = gridRow(SZ, 0, IX_COAST, () => YB, topSea);
		const m6Back = gridRow(0, 0, IX_COAST, () => YB, topSea);
		const m6Left = gridCol(0, 0, SZ, () => YB, topSea);
		const m6Seam = gridCol(IX_COAST, 0, SZ, () => YB, topSea);
		addPtsLine(m6IntactGrp, toV3(m6Front)); addPtsLine(m6IntactGrp, toV3(m6Back)); addPtsLine(m6IntactGrp, toV3(m6Left));
		addPtsLine(m6IntactGrp, toV3(m6Front, 'bot', 0)); addPtsLine(m6IntactGrp, toV3(m6Back, 'bot', 0)); addPtsLine(m6IntactGrp, toV3(m6Left, 'bot', 0));
		addPtsLine(m6IntactGrp, [new THREE.Vector3(X0, YB, Z0), new THREE.Vector3(X0, topSea(heightAt(X0, Z0)), Z0)]);
		addPtsLine(m6IntactGrp, [new THREE.Vector3(X0, YB, Z1), new THREE.Vector3(X0, topSea(heightAt(X0, Z1)), Z1)]);
		addPtsLine(m6IntactGrp, toV3(m6Seam), lineMat, true); addPtsLine(m6IntactGrp, toV3(m6Seam, 'bot', 0), lineMat, true);
		addPtsLine(m6IntactGrp, m6Front.filter(p => p.h < SEA + 0.08).map(p => new THREE.Vector3(p.x, p.h, p.z + 0.02)), subMat);
		addPtsLine(m6IntactGrp, m6Left.filter(p => p.h < SEA + 0.08).map(p => new THREE.Vector3(p.x, p.h, p.z)), subMat);

		const m2Back = gridRow(0, IX_CRYO, SX, () => Y_CRYO_BASE, h => h);
		const m2Right = gridCol(SX, 0, IZ_CRYO, () => Y_CRYO_BASE, h => h);
		const m2West = gridCol(IX_CRYO, 0, IZ_CRYO, () => Y_CRYO_BASE, h => h);
		const m2South = gridRow(IZ_CRYO, IX_CRYO, SX, () => Y_CRYO_BASE, h => h);
		addPtsLine(SUB_GROUPS.cr_perma, toV3(m2Back)); addPtsLine(SUB_GROUPS.cr_perma, toV3(m2Right));
		addPtsLine(SUB_GROUPS.cr_perma, [new THREE.Vector3(X1, Y_CRYO_BASE, Z0), new THREE.Vector3(X1, heightAt(X1, Z0), Z0)]);
		addPtsLine(SUB_GROUPS.cr_perma, toV3(m2West), lineMat, true); addPtsLine(SUB_GROUPS.cr_perma, toV3(m2South), lineMat, true);
		addPtsLine(SUB_GROUPS.cr_perma, toV3(m2Back, 'bot', 0), lineMat, true); addPtsLine(SUB_GROUPS.cr_perma, toV3(m2Right, 'bot', 0), lineMat, true);
		addPtsLine(SUB_GROUPS.cr_perma, toV3(m2West, 'bot', 0), lineMat, true); addPtsLine(SUB_GROUPS.cr_perma, toV3(m2South, 'bot', 0), lineMat, true);

		addPtsLine(SUB_GROUPS.sf_hillslope, toV3(gridRow(SZ, IX_COAST, SX, crustBot, topSea)));
		addPtsLine(SUB_GROUPS.sf_hillslope, toV3(gridCol(SX, IZ_CRYO, SZ, crustBot, topSea)));
		addPtsLine(SUB_GROUPS.sf_closed, toV3(gridRow(0, IX_COAST, IX_CLOSED, crustBot, topSea)));
		addPtsLine(SUB_GROUPS.sf_hillslope, toV3(gridRow(0, IX_CLOSED, IX_CRYO, crustBot, topSea)));

		const m5Front = gridRow(SZ, IX_COAST, SX, () => YB, crustBot);
		const m5Right = gridCol(SX, 0, SZ, () => YB, crustBot);
		const m5Back = gridRow(0, IX_COAST, SX, () => YB, crustBot);
		const m5Seam = gridCol(IX_COAST, 0, SZ, () => YB, crustBot);
		addPtsLine(m5IntactGrp, toV3(m5Front, 'bot', 0)); addPtsLine(m5IntactGrp, toV3(m5Right, 'bot', 0)); addPtsLine(m5IntactGrp, toV3(m5Back, 'bot', 0));
		addPtsLine(m5IntactGrp, [new THREE.Vector3(X1, YB, Z1), new THREE.Vector3(X1, heightAt(X1, Z1) - CRUST_THICK, Z1)]);
		addPtsLine(m5IntactGrp, [new THREE.Vector3(X1, YB, Z0), new THREE.Vector3(X1, Y_CRYO_BASE, Z0)]);
		addPtsLine(m5IntactGrp, toV3(m5Front), lineMat, true);
		addPtsLine(m5IntactGrp, toV3(m5Seam), lineMat, true);
		addPtsLine(m5IntactGrp, toV3(m5Seam, 'bot', 0), lineMat, true);
	}

	/* ================= 4B. LEVEL-2 WATERTIGHT 3D STRATIGRAPHIC & SUB-VOLUME BUILDER ================= */
	function buildStratigraphicSlab(ix0, ix1, iz0, iz1, step, activeFn, botFn, topFn, topColFn, botHex, targetGrp, wallMaterial = CUTWALL_MAT) {
		const nx = Math.ceil((ix1 - ix0) / step);
		const nz = Math.ceil((iz1 - iz0) / step);
		const cols = nx + 1;
		const vCnt = cols * (nz + 1);
		const vx = new Float32Array(vCnt), vz = new Float32Array(vCnt), vh = new Float32Array(vCnt);
		const vBot = new Float32Array(vCnt), vTop = new Float32Array(vCnt);
		const cTmp = new THREE.Color();

		for (let j = 0; j <= nz; j++) {
			const iz = Math.min(iz1, iz0 + j * step);
			for (let i = 0; i <= nx; i++) {
				const ix = Math.min(ix1, ix0 + i * step);
				const gi = gIdx(ix, iz);
				const x = gX[gi], z = gZ[gi], h = gY[gi];
				const k = i + j * cols;
				vx[k] = x; vz[k] = z; vh[k] = h;
				const b = botFn(x, z, h);
				const t = Math.max(b + 0.04, topFn(x, z, h));
				vBot[k] = b; vTop[k] = t;
			}
		}

		const active = new Uint8Array(nx * nz);
		for (let j = 0; j < nz; j++) {
			for (let i = 0; i < nx; i++) {
				const a = i + j * cols, b = a + 1, c = a + cols, d = c + 1;
				const cx = 0.25 * (vx[a] + vx[b] + vx[c] + vx[d]);
				const cz = 0.25 * (vz[a] + vz[b] + vz[c] + vz[d]);
				const ch = 0.25 * (vh[a] + vh[b] + vh[c] + vh[d]);
				const th = 0.25 * ((vTop[a] - vBot[a]) + (vTop[b] - vBot[b]) + (vTop[c] - vBot[c]) + (vTop[d] - vBot[d]));
				active[i + j * nx] = activeFn(cx, cz, ch, th) ? 1 : 0;
			}
		}

		const remapT = new Int32Array(vCnt).fill(-1);
		const posT = [], colT = [], idxT = [];
		const emitT = k => {
			if (remapT[k] >= 0) return remapT[k];
			const ni = posT.length / 3;
			remapT[k] = ni;
			posT.push(vx[k], vTop[k], vz[k]);
			topColFn(vx[k], vTop[k], vz[k], vh[k], cTmp);
			colT.push(cTmp.r, cTmp.g, cTmp.b);
			return ni;
		};

		const remapB = new Int32Array(vCnt).fill(-1);
		const posB = [], idxB = [];
		const emitB = k => {
			if (remapB[k] >= 0) return remapB[k];
			const ni = posB.length / 3;
			remapB[k] = ni;
			posB.push(vx[k], vBot[k], vz[k]);
			return ni;
		};

		const wPos = [], wNorm = [], wLand = [], wArc = [], wIdx = [];
		const rimPts = [];
		const emitEdgeWall = (k0, k1, nx0, nz0) => {
			const base = wPos.length / 3;
			const len = Math.hypot(vx[k1] - vx[k0], vz[k1] - vz[k0]);
			wPos.push(vx[k0], vBot[k0], vz[k0], vx[k0], vTop[k0], vz[k0]);
			wPos.push(vx[k1], vBot[k1], vz[k1], vx[k1], vTop[k1], vz[k1]);
			wNorm.push(nx0, 0, nz0, nx0, 0, nz0, nx0, 0, nz0, nx0, 0, nz0);
			wLand.push(vh[k0], vh[k0], vh[k1], vh[k1]);
			wArc.push(0, 0, len, len);
			wIdx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
			rimPts.push(new THREE.Vector3(vx[k0], vTop[k0] + 0.01, vz[k0]), new THREE.Vector3(vx[k1], vTop[k1] + 0.01, vz[k1]));
		};

		const isAct = (i, j) => (i >= 0 && i < nx && j >= 0 && j < nz) ? active[i + j * nx] === 1 : false;

		for (let j = 0; j < nz; j++) {
			for (let i = 0; i < nx; i++) {
				if (!isAct(i, j)) continue;
				const k00 = i + j * cols, k10 = k00 + 1, k01 = k00 + cols, k11 = k01 + 1;
				const ta = emitT(k00), tb = emitT(k10), tc = emitT(k01), td = emitT(k11);
				idxT.push(ta, tc, tb, tc, td, tb);

				const ba = emitB(k00), bb = emitB(k10), bc = emitB(k01), bd = emitB(k11);
				idxB.push(ba, bb, bc, bc, bb, bd);

				if (!isAct(i, j - 1)) emitEdgeWall(k10, k00, 0, -1);
				if (!isAct(i, j + 1)) emitEdgeWall(k01, k11, 0, 1);
				if (!isAct(i - 1, j)) emitEdgeWall(k00, k01, -1, 0);
				if (!isAct(i + 1, j)) emitEdgeWall(k11, k10, 1, 0);
			}
		}

		const grp = new THREE.Group();
		if (idxT.length) {
			const gT = new THREE.BufferGeometry();
			gT.setAttribute('position', new THREE.Float32BufferAttribute(posT, 3));
			gT.setAttribute('color', new THREE.Float32BufferAttribute(colT, 3));
			gT.setIndex(idxT);
			gT.computeVertexNormals();
			const mT = new THREE.Mesh(gT, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }));
			mT.castShadow = true; mT.receiveShadow = true;
			grp.add(mT);

			const gB = new THREE.BufferGeometry();
			gB.setAttribute('position', new THREE.Float32BufferAttribute(posB, 3));
			gB.setIndex(idxB);
			gB.computeVertexNormals();
			grp.add(new THREE.Mesh(gB, mat(botHex, { roughness: 0.94 })));

			const gW = new THREE.BufferGeometry();
			gW.setAttribute('position', new THREE.Float32BufferAttribute(wPos, 3));
			gW.setAttribute('normal', new THREE.Float32BufferAttribute(wNorm, 3));
			gW.setAttribute('aLandH', new THREE.Float32BufferAttribute(wLand, 1));
			gW.setAttribute('aArc', new THREE.Float32BufferAttribute(wArc, 1));
			gW.setIndex(wIdx);
			grp.add(new THREE.Mesh(gW, wallMaterial));

			if (rimPts.length) {
				const gR = new THREE.BufferGeometry().setFromPoints(rimPts);
				grp.add(new THREE.LineSegments(gR, new THREE.LineBasicMaterial({ color: '#39424E', transparent: true, opacity: 0.55 })));
			}
		}
		targetGrp.add(grp);
		return grp;
	}

	/* Build M5 (Groundwater) 4 USGS WSP-2220 Stratigraphic Slabs */
	{
		const inCryoBox = (x, z) => (x >= 17.0 && z <= 2.2);
		const subTopAt = (x, z, h) => inCryoBox(x, z) ? Y_CRYO_BASE : (h - CRUST_THICK);

		// 1. Soil Moisture & Unsaturated Vadose Zone
		buildStratigraphicSlab(
			IX_COAST, SX, 0, SZ, 3,
			(x, z, h, th) => !inCryoBox(x, z) && th > 0.08,
			(x, z, h) => wtSurfY(x, z, h),
			(x, z, h) => h - CRUST_THICK,
			(x, y, z, h, c) => {
				const rech = Math.max(ss(13.5, 21.5, x) * 0.7, ss(5.0, 16.0, x) * ss(1.5, 5.0, z) * 0.55);
				const rDist = riverInfo(x, z).d;
				c.set('#DDD6C7').lerp(new THREE.Color('#5A9ACF'), Math.min(0.75, rech * 0.65 + (1 - ss(0.4, 2.2, rDist)) * 0.68));
			},
			'#BDB5A6',
			SUB_GROUPS.gw_vadose
		);

		// 2. Unconfined Surficial Aquifer (with sculpted 3D Pumping Drawdown Cones!)
		buildStratigraphicSlab(
			IX_COAST, SX, 0, SZ, 3,
			(x, z, h, th) => th > 0.10,
			(x, z) => aq1BotY(x, z),
			(x, z, h) => Math.min(subTopAt(x, z, h), wtSurfY(x, z, h)),
			(x, y, z, h, c) => {
				const dMin = Math.min(Math.hypot(x + 2.2, z - 17.35), Math.hypot(x - 9.4, z - 17.35), Math.hypot(x - 14.4, z - 17.35));
				const coneT = Math.exp(-dMin * 0.42);
				const ring = 0.5 + 0.5 * Math.sin(dMin * 3.8);
				c.set('#6BAED6').lerp(new THREE.Color('#185A94'), Math.min(0.95, coneT * 0.78 + ring * coneT * 0.22));
				c.lerp(new THREE.Color('#1B5E6E'), ss(-9.5, -13.6, x) * 0.55);
			},
			'#759AB5',
			SUB_GROUPS.gw_unconf
		);

		// 3. Low-Permeability Clay Confining Bed (Aquitard — physically open at mountain-front window!)
		buildStratigraphicSlab(
			IX_COAST, SX, 0, SZ, 3,
			(x, z, h, th) => th > 0.17,
			(x, z) => aquitardBotY(x, z),
			(x, z) => aq1BotY(x, z),
			(x, y, z, h, c) => {
				const n = fbm(x * 0.3, z * 0.3);
				c.set('#9E9F98').lerp(new THREE.Color('#83867E'), n);
			},
			'#7C7F78',
			SUB_GROUPS.gw_aquitard
		);

		// 4. Deep Confined Bedrock Aquifer, Coastal Saltwater Wedge & Basement
		buildStratigraphicSlab(
			IX_COAST, SX, 0, SZ, 3,
			() => true,
			() => YB,
			(x, z) => aquitardBotY(x, z),
			(x, y, z, h, c) => {
				const win = ss(20.0, 25.5, x);
				c.set('#4D8AB8').lerp(new THREE.Color('#2B6CB0'), win * 0.55);
				c.lerp(new THREE.Color('#144B59'), ss(-6.5, -14.0, x) * 0.68);
			},
			'#4D5055',
			SUB_GROUPS.gw_conf
		);
	}

	/* Build M6 (Coast & Ocean) 3 Sub-Deconstructed Marine Volumes */
	{
		const IX_SHELF = 64; // Separates coastal estuarine zone from open mixed/deep ocean

		// 1. Coastal Estuarine Mixing Zone & Brackish Wetlands Block
		buildStratigraphicSlab(
			IX_SHELF, IX_COAST, 0, SZ, 2,
			() => true,
			(x, z, h) => Math.max(YB + 0.5, Math.min(h - 1.8, -2.2)),
			(x, z, h) => Math.max(h, SEA),
			(x, y, z, h, c) => {
				if (h > SEA - 0.03) c.set('#E6E0D0').lerp(new THREE.Color('#C8D4CE'), ss(6.0, 12.0, z) * 0.5);
				else c.set('#6AB2C4').lerp(new THREE.Color('#4793AD'), ss(0.0, 1.8, SEA - h));
			},
			'#68737A',
			SUB_GROUPS.oc_estuary
		);

		// 2. Sunlit Upper Mixed Ocean Slab (SEA down to Thermocline)
		buildStratigraphicSlab(
			0, IX_SHELF, 0, SZ, 2,
			(x, z, h, th) => th > 0.12,
			(x, z, h) => Math.max(h, thermoclineY(x, z)),
			() => SEA,
			(x, y, z, h, c) => {
				const d = SEA - h;
				c.set('#6BC0D4').lerp(new THREE.Color('#3F93B5'), ss(0.5, 4.2, d));
			},
			'#56A2BA',
			SUB_GROUPS.oc_mixed
		);

		// 3. Pycnocline Interface, Deep Abyssal Water Zone & Seabed Block
		buildStratigraphicSlab(
			0, IX_COAST, 0, SZ, 2,
			() => true,
			() => YB,
			(x, z, h) => (x < X0 + (IX_SHELF / SX) * W)
				? Math.max(h, thermoclineY(x, z))
				: Math.max(YB + 0.5, Math.min(h - 1.8, -2.2)),
			(x, y, z, h, c) => {
				const wave = 0.5 + 0.5 * Math.sin(x * 0.4 + z * 0.35);
				if (y > h + 0.06) c.set('#286485').lerp(new THREE.Color('#3B7EA1'), wave * 0.55);
				else c.set('#7A8288');
			},
			'#4D5055',
			SUB_GROUPS.oc_deep
		);
	}

	/* Build M2 High-Elevation Snowpack Cap Slab (Visible when Cryosphere sub-explodes) */
	{
		const snowCap = buildStratigraphicSlab(
			IX_CRYO, SX, 0, IZ_CRYO, 2,
			(x, z, h) => {
				const inGlac = (x > 17.2 && x < 21.0 && z > -13.8 && z < -8.8 && Math.abs((z + 9.2) - (-0.75) * (x - 17.6)) < 1.3);
				return h > 5.85 && !inGlac;
			},
			(x, z, h) => h - 0.10,
			(x, z, h) => h + 0.24,
			(x, y, z, h, c) => { c.set('#FAFCFF'); },
			'#BFDDF0',
			SUB_GROUPS.cr_snow,
			mat('#D6ECF8', { roughness: 0.75 })
		);
		snowCap.visible = false;
		subOnlyMeshes.m2.push(snowCap);
	}

	/* M1 Atmospheric Boundary Wireframe (Visible in Exploded Overview; hides when M1 sub-explodes) */
	{
		const bx0 = -29.2, bx1 = 29.2, by0 = 7.9, by1 = 14.7, bz0 = -17.2, bz1 = 17.2;
		const corners = [
			[bx0, by0, bz0], [bx1, by0, bz0], [bx1, by0, bz1], [bx0, by0, bz1],
			[bx0, by1, bz0], [bx1, by1, bz0], [bx1, by1, bz1], [bx0, by1, bz1]
		].map(p => new THREE.Vector3(...p));
		const segs = [
			corners[0], corners[1], corners[1], corners[2], corners[2], corners[3], corners[3], corners[0],
			corners[4], corners[5], corners[5], corners[6], corners[6], corners[7], corners[7], corners[4],
			corners[0], corners[4], corners[1], corners[5], corners[2], corners[6], corners[3], corners[7]
		];
		const fGeo = new THREE.BufferGeometry().setFromPoints(segs);
		const fMat = new THREE.LineBasicMaterial({ color: '#5D7D99', transparent: true, opacity: 0.34 });
		m1FrameObj = new THREE.LineSegments(fGeo, fMat);
		m1FrameObj.visible = false;
		MOD_GROUPS.m1.add(m1FrameObj);
	}

	/* M4 Architectural Sectoral Mounting Wafers (Split cleanly into 5 Circular-1441 Sub-Groups!) */
	{
		const waferTopMat = mat('#E4E2DA', { roughness: 0.90 });
		const waferBotMat = mat('#BEBBB0', { roughness: 0.92 });
		const waferRimMat = new THREE.LineBasicMaterial({ color: '#6E7580' });
		function buildRectWafer(targetSubGrp, x0, x1, z0, z1, nx = 14, nz = 12, th = 0.16) {
			const grp = new THREE.Group();
			const pos = [], idx = [];
			const cols = nx + 1;
			for (let j = 0; j <= nz; j++) {
				const z = mix(z0, z1, j / nz);
				for (let i = 0; i <= nx; i++) {
					const x = mix(x0, x1, i / nx);
					pos.push(x, Math.max(heightAt(x, z), SEA) - 0.015, z);
				}
			}
			for (let j = 0; j < nz; j++) {
				for (let i = 0; i < nx; i++) {
					const a = i + j * cols, b = a + 1, c = a + cols, d = c + 1;
					idx.push(a, c, b, c, d, b);
				}
			}
			const gTop = new THREE.BufferGeometry();
			gTop.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
			gTop.setIndex(idx);
			gTop.computeVertexNormals();
			grp.add(new THREE.Mesh(gTop, waferTopMat));

			const posB = pos.slice();
			for (let k = 1; k < posB.length; k += 3) posB[k] -= th;
			const idxB = [];
			for (let k = 0; k < idx.length; k += 3) idxB.push(idx[k], idx[k + 2], idx[k + 1]);
			const gBot = new THREE.BufferGeometry();
			gBot.setAttribute('position', new THREE.Float32BufferAttribute(posB, 3));
			gBot.setIndex(idxB);
			gBot.computeVertexNormals();
			grp.add(new THREE.Mesh(gBot, waferBotMat));

			const perim = [];
			for (let i = 0; i <= nx; i++) perim.push(i);
			for (let j = 1; j <= nz; j++) perim.push(nx + j * cols);
			for (let i = nx - 1; i >= 0; i--) perim.push(i + nz * cols);
			for (let j = nz - 1; j >= 0; j--) perim.push(j * cols);
			const sPos = [], sIdx = [], rimPts = [];
			perim.forEach((vi, pIdx) => {
				const x = pos[vi * 3], y = pos[vi * 3 + 1], z = pos[vi * 3 + 2];
				sPos.push(x, y - th, z, x, y, z);
				rimPts.push(new THREE.Vector3(x, y + 0.008, z));
				if (pIdx > 0) { const k = (pIdx - 1) * 2; sIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
			});
			const gSide = new THREE.BufferGeometry();
			gSide.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
			gSide.setIndex(sIdx);
			gSide.computeVertexNormals();
			grp.add(new THREE.Mesh(gSide, waferBotMat));
			grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rimPts), waferRimMat));
			addToTarget(targetSubGrp, grp, true, true);
		}
		buildRectWafer(SUB_GROUPS.hu_res, 9.1, 16.75, -7.5, -2.3, 14, 10, 0.20);
		buildRectWafer(SUB_GROUPS.hu_urban, -9.0, 1.45, 0.8, 10.6, 16, 14, 0.16);
		buildRectWafer(SUB_GROUPS.hu_urban, -10.4, -6.8, -3.8, -1.0, 8, 6, 0.14);
		buildRectWafer(SUB_GROUPS.hu_aqua_muni, -12.4, -9.2, 12.1, 14.7, 8, 6, 0.14);
		buildRectWafer(SUB_GROUPS.hu_aqua_muni, -7.0, -3.7, 11.0, 13.1, 8, 6, 0.14);
		buildRectWafer(SUB_GROUPS.hu_ind, 1.55, 6.2, 6.4, 12.2, 10, 10, 0.16);
		buildRectWafer(SUB_GROUPS.hu_ag, 5.0, 17.7, 1.8, 13.7, 18, 14, 0.16);
		buildRectWafer(SUB_GROUPS.hu_ranch, 19.3, 26.7, 6.8, 14.7, 12, 12, 0.16);
		buildRectWafer(SUB_GROUPS.hu_ranch, 21.2, 22.6, 4.0, 5.2, 4, 4, 0.14);
	}

	/* ================= 5. WATER POOLS, ALPINE GLACIER & DYNAMIC FLUXES ================= */
	{
		const cols = IX_COAST + 1;
		const pos = [], bed = [], edgeMask = [], idx = [];
		for (let iz = 0; iz <= SZ; iz++) {
			for (let ix = 0; ix <= IX_COAST; ix++) {
				const gi = gIdx(ix, iz);
				const x = gX[gi], z = gZ[gi], b = gY[gi];
				pos.push(x, SEA, z);
				bed.push(b);
				const ex = ss(X0, X0 + 0.9, x), ez = ss(0, 0.9, Math.min(z - Z0, Z1 - z)), eshore = ss(-0.05, 0.5, SEA - b);
				edgeMask.push(ex * ez * eshore);
			}
		}
		for (let iz = 0; iz < SZ; iz++) {
			for (let ix = 0; ix < IX_COAST; ix++) {
				const a = ix + iz * cols, b = a + 1, c = a + cols, d = c + 1;
				idx.push(a, c, b, c, d, b);
			}
		}
		const oGeo = new THREE.BufferGeometry();
		oGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		oGeo.setAttribute('aBed', new THREE.Float32BufferAttribute(bed, 1));
		oGeo.setAttribute('aEdge', new THREE.Float32BufferAttribute(edgeMask, 1));
		oGeo.setIndex(idx);
		const oMat = new THREE.ShaderMaterial({
			uniforms: { uTime, uAlpha: { value: 1.0 }, uSun: { value: SUN_DIR }, uSea: { value: SEA } },
			transparent: true,
			vertexShader: `
				uniform float uTime,uSea;
				attribute float aBed,aEdge;
				varying float vDepth;
				varying vec3 vDomPos,vWPos;
				void main(){
					vDepth=uSea-aBed;
					vec3 p=position;
					float w=sin(p.x*0.85+uTime*1.35)*0.042+sin(p.z*0.65-uTime*1.05)*0.032+sin((p.x+p.z)*1.4+uTime*1.9)*0.018;
					p.y+=w*aEdge;
					vDomPos=p;
					vec4 wp=modelMatrix*vec4(p,1.0);
					vWPos=wp.xyz;
					gl_Position=projectionMatrix*viewMatrix*wp;
				}`,
			fragmentShader: `
				uniform float uTime,uAlpha;
				uniform vec3 uSun;
				varying float vDepth;
				varying vec3 vDomPos,vWPos;
				${GLSL_NOISE}
				void main(){
					if(vDepth<-0.02) discard;
					vec2 p=vDomPos.xz*0.52;
					float n1=fbm2(p+vec2(uTime*0.22,uTime*0.08));
					float n2=fbm2(p*2.1-vec2(uTime*0.17,uTime*0.13));
					float dx=(fbm2(p+vec2(0.12,0.0)+uTime*0.22)-n1)+0.5*(fbm2(p*2.1+vec2(0.12,0.0)-uTime*0.17)-n2);
					float dz=(fbm2(p+vec2(0.0,0.12)+uTime*0.22)-n1)+0.5*(fbm2(p*2.1+vec2(0.0,0.12)-uTime*0.17)-n2);
					vec3 N=normalize(vec3(-dx*2.2,1.0,-dz*2.2));
					vec3 V=normalize(cameraPosition-vWPos);
					float fres=pow(1.0-max(dot(N,V),0.0),3.0)*0.28;
					float spec=pow(max(dot(N,normalize(uSun+V)),0.0),52.0)*0.48;
					vec3 col=mix(vec3(0.58,0.82,0.89),vec3(0.40,0.72,0.84),smoothstep(0.0,1.4,vDepth));
					col=mix(col,vec3(0.25,0.58,0.75),smoothstep(1.4,4.6,vDepth));
					float surfZone=1.0-smoothstep(0.04,0.68,vDepth);
					float surfWave=smoothstep(0.55,0.92,sin(vDepth*15.0-uTime*2.1+n1*2.5));
					col=mix(col,vec3(0.95,0.98,1.0),surfZone*surfWave*0.52+fres*0.75)+spec;
					gl_FragColor=vec4(col, smoothstep(-0.02,0.06,vDepth)*0.96*uAlpha);
				}`
		});
		addToTarget(m6IntactGrp, new THREE.Mesh(oGeo, oMat), false, false);
	}

	{
		const ellGrp = (grp, cx, cz, rx, rz, y, m) => {
			const sh = new THREE.Shape();
			sh.absellipse(0, 0, rx, rz, 0, Math.PI * 2);
			const g = new THREE.ShapeGeometry(sh, 56);
			g.rotateX(-Math.PI / 2);
			g.translate(cx, y, cz);
			addToTarget(grp, new THREE.Mesh(g, m), false, false);
		};
		ellGrp(SUB_GROUPS.hu_res, RES.x, RES.z, RES.rx * 1.02, RES.rz * 1.02, RES.y, WATER_RES);
		ellGrp(SUB_GROUPS.sf_lakes, -1, -7, 2.6, 1.9, 0.85, WATER_FRESH);
		ellGrp(SUB_GROUPS.sf_closed, -5, -14, 2.2, 1.5, 1.0, WATER_SALINE);
		{
			const lkGeo = new THREE.CylinderGeometry(1, 0.88, 0.34, 48);
			lkGeo.scale(2.58, 1, 1.88);
			lkGeo.translate(-1, 0.85 - 0.18, -7);
			const lkKeel = new THREE.Mesh(lkGeo, mat('#78AED4', { roughness: 0.78 }));
			lkKeel.visible = false;
			subOnlyMeshes.m3.push(lkKeel);
			SUB_GROUPS.sf_lakes.add(lkKeel);
		}
	}

	function ribbonGrp(grp, samples, yOff, wScale, m, uvFreq = 0.55) {
		if (samples.length < 2) return null;
		const v = [], uv = [], idx = [], n = samples.length;
		let arc = 0;
		for (let i = 0; i < n; i++) {
			const s = samples[i], a = samples[Math.max(0, i - 1)], b = samples[Math.min(n - 1, i + 1)];
			if (i > 0) arc += Math.hypot(s.x - samples[i - 1].x, s.y - samples[i - 1].y, s.z - samples[i - 1].z);
			let tx = b.x - a.x, tz = b.z - a.z;
			const L = Math.hypot(tx, tz) || 1;
			tx /= L; tz /= L;
			const nx = -tz, nz = tx, w = s.w * wScale;
			v.push(s.x + nx * w, s.y + yOff, s.z + nz * w, s.x - nx * w, s.y + yOff, s.z - nz * w);
			uv.push(arc * uvFreq, 0, arc * uvFreq, 1);
			if (i < n - 1) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
		g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
		g.setIndex(idx);
		g.computeVertexNormals();
		return addToTarget(grp, new THREE.Mesh(g, m), false, false);
	}

	/* Extruded 3D Ribbon Keel (Gives Glacier Tongue & Lifted River Network Solid 3D Thickness when Sub-Exploded) */
	function ribbonVolumeKeel(grp, samples, yTopOff, thickness, wScale, colorHex, subModKey) {
		if (samples.length < 2) return;
		const pos = [], idx = [], n = samples.length;
		for (let i = 0; i < n; i++) {
			const s = samples[i], a = samples[Math.max(0, i - 1)], b = samples[Math.min(n - 1, i + 1)];
			let tx = b.x - a.x, tz = b.z - a.z;
			const L = Math.hypot(tx, tz) || 1;
			tx /= L; tz /= L;
			const nx = -tz, nz = tx, w = s.w * wScale;
			const yt = s.y + yTopOff, yb = yt - thickness;
			pos.push(
				s.x + nx * w, yt, s.z + nz * w,
				s.x + nx * w, yb, s.z + nz * w,
				s.x - nx * w, yt, s.z - nz * w,
				s.x - nx * w, yb, s.z - nz * w
			);
			if (i < n - 1) {
				const k = i * 4;
				// Left wall, Right wall, Bottom
				idx.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
				idx.push(k + 2, k + 6, k + 3, k + 3, k + 6, k + 7);
				idx.push(k + 1, k + 3, k + 5, k + 3, k + 7, k + 5);
			}
		}
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		g.setIndex(idx);
		g.computeVertexNormals();
		const m = new THREE.Mesh(g, mat(colorHex, { roughness: 0.82 }));
		m.visible = false;
		subOnlyMeshes[subModKey].push(m);
		grp.add(m);
	}

	function splitSamplesAtBoundary(samples, signFn) {
		const posPart = [], negPart = [];
		for (let i = 0; i < samples.length; i++) {
			const cur = samples[i], val = signFn(cur);
			if (i > 0) {
				const prev = samples[i - 1], pVal = signFn(prev);
				if ((pVal >= 0 && val < 0) || (pVal < 0 && val >= 0)) {
					const t = pVal / (pVal - val);
					const cross = {
						x: mix(prev.x, cur.x, t),
						y: mix(prev.y, cur.y, t),
						z: mix(prev.z, cur.z, t),
						w: mix(prev.w, cur.w, t)
					};
					posPart.push(cross);
					negPart.push(cross);
				}
			}
			if (val >= 0) posPart.push(cur); else negPart.push(cur);
		}
		return [posPart, negPart];
	}

	/* Sculpted 3D Alpine Valley Glacier Tongue + Solid Ice Keel (cr_glacier) */
	{
		const gCurve = new THREE.CatmullRomCurve3([
			[20.2, -13.0], [19.5, -11.9], [18.8, -10.8], [18.1, -9.9], [17.6, -9.2]
		].map(p => new THREE.Vector3(p[0], 0, p[1])));
		const gSamples = gCurve.getSpacedPoints(44).map((p, i) => {
			const u = i / 43;
			return { x: p.x, z: p.z, y: heightAt(p.x, p.z) + 0.22 * (1 - 0.55 * u), w: mix(1.05, 0.38, u * u) };
		});
		const glacierMat = new THREE.ShaderMaterial({
			uniforms: { uSun: { value: SUN_DIR }, uAlpha: { value: 1.0 } },
			polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
			vertexShader: `
				varying vec2 vUv;
				varying vec3 vN;
				void main(){
					vUv=uv;
					vN=normalize(normalMatrix*normal);
					gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
				}`,
			fragmentShader: `
				uniform vec3 uSun;
				uniform float uAlpha;
				varying vec2 vUv;
				varying vec3 vN;
				void main(){
					float ogive=0.5+0.5*sin(vUv.x*14.0 - pow(abs(vUv.y-0.5)*2.0, 1.8)*4.5);
					vec3 iceBlue=vec3(0.69,0.86,0.95);
					vec3 firnWhite=vec3(0.95,0.985,1.0);
					vec3 col=mix(iceBlue, firnWhite, 0.38 + 0.52*ogive);
					float lit=0.86+0.18*max(dot(vN,uSun),0.0);
					gl_FragColor=vec4(col*lit, uAlpha);
				}`
		});
		ribbonGrp(SUB_GROUPS.cr_glacier, gSamples, 0.04, 1.0, glacierMat, 0.9);
		ribbonVolumeKeel(SUB_GROUPS.cr_glacier, gSamples, 0.03, 0.42, 0.98, '#9CC9E4', 'm2');
	}

	/* Tributaries & Mainstem River */
	{
		const [up0, low0] = splitSamplesAtBoundary(RIVERS[0].samples, s => s.x - 17.0);
		ribbonGrp(SUB_GROUPS.cr_glacier, up0, 0.12, 0.92, WATER_TRIB, 0.8);
		ribbonGrp(SUB_GROUPS.sf_fluvial, low0, 0.12, 0.92, WATER_TRIB, 0.8);

		const [up1, low1] = splitSamplesAtBoundary(RIVERS[1].samples, s => s.x - 17.0);
		ribbonGrp(SUB_GROUPS.cr_snow, up1, 0.12, 0.92, WATER_TRIB, 0.8);
		ribbonGrp(SUB_GROUPS.sf_fluvial, low1, 0.12, 0.92, WATER_TRIB, 0.8);

		const [landReach, estReach] = splitSamplesAtBoundary(RIVERS[2].samples, s => s.x - coastSeamX(s.z));
		ribbonGrp(SUB_GROUPS.sf_fluvial, landReach, 0.12, 0.94, WATER_RIVER, 0.42);
		ribbonVolumeKeel(SUB_GROUPS.sf_fluvial, landReach, 0.10, 0.32, 0.92, '#7BAFD4', 'm3');
		ribbonGrp(m6IntactGrp, estReach, 0.12, 0.94, WATER_RIVER, 0.42);
		ribbonGrp(SUB_GROUPS.oc_estuary, estReach, 0.12, 0.94, WATER_RIVER, 0.42);
	}

	const CLOSED_RIV = (() => {
		const c = new THREE.CatmullRomCurve3([[-10.8, -15.8], [-9.2, -15.2], [-7.6, -14.7], [-6.4, -14.3]].map(p => new THREE.Vector3(p[0], 0, p[1])));
		return c.getSpacedPoints(36).map((p, i) => ({ x: p.x, z: p.z, y: mix(heightAt(p.x, p.z) + 0.06, 1.02, i / 35), w: 0.13 }));
	})();
	ribbonGrp(SUB_GROUPS.sf_closed, CLOSED_RIV, 0, 1, WATER_TRIB, 1.1);

	const URBAN_DRAIN = (() => {
		const c = new THREE.CatmullRomCurve3([[-5.8, 7.6], [-7.4, 8.1], [-9.2, 8.4], [-11.1, 8.2]].map(p => new THREE.Vector3(p[0], 0, p[1])));
		return c.getSpacedPoints(32).map(p => ({ x: p.x, z: p.z, y: Math.max(heightAt(p.x, p.z), SEA) + 0.06, w: 0.095 }));
	})();
	ribbonGrp(SUB_GROUPS.hu_urban, URBAN_DRAIN, 0, 1, WATER_URBAN, 1.25);

	const IRR = [[[6.6, 1.2], [10.5, 3.2], [16.5, 5.6]], [[10.5, 3.2], [10.9, 8], [11.3, 13]], [[8.4, 2.2], [6.4, 7.5], [6.2, 12.8]]].map(seg => {
		const c = new THREE.CatmullRomCurve3(seg.map(p => new THREE.Vector3(p[0], 0, p[1])));
		return c.getSpacedPoints(50).map(p => ({ x: p.x, z: p.z, y: heightAt(p.x, p.z) + 0.07, w: 0.078 }));
	});
	IRR.forEach(s => ribbonGrp(SUB_GROUPS.hu_ag, s, 0, 1, WATER_CANAL, 1.1));

	/* Rising Vapor Filaments */
	{
		const vaporMat = new THREE.ShaderMaterial({
			uniforms: {
				uTime,
				uAlpha: { value: 1.0 },
				uColCore: { value: new THREE.Color('#F9D493') },
				uColEdge: { value: new THREE.Color('#D97828') }
			},
			transparent: true, depthWrite: false, side: THREE.DoubleSide,
			vertexShader: `
				uniform float uTime;
				attribute float aSeed;
				varying vec2 vUv;
				varying float vSeed;
				void main(){
					vUv=uv; vSeed=aSeed;
					gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
				}`,
			fragmentShader: `
				uniform float uTime,uAlpha;
				uniform vec3 uColCore,uColEdge;
				varying vec2 vUv;
				varying float vSeed;
				void main(){
					float wave=sin(vUv.y*16.0 - uTime*3.0 + vSeed*6.28)*0.09;
					float xRel=vUv.x - 0.5 + wave;
					float d=min(abs(xRel + 0.23), min(abs(xRel), abs(xRel - 0.23)));
					float line=1.0-smoothstep(0.014, 0.058, d);
					float packet=smoothstep(0.18,0.45,fract(vUv.y*2.4 - uTime*0.58 + vSeed))
								*(1.0-smoothstep(0.72,0.95,fract(vUv.y*2.4 - uTime*0.58 + vSeed)));
					float env=smoothstep(0.0,0.16,vUv.y)*(1.0-smoothstep(0.70,1.0,vUv.y));
					float core=1.0-smoothstep(0.0,0.026,d);
					vec3 col=mix(uColEdge, uColCore, core*0.65 + vUv.y*0.25);
					float alpha=line*(0.32 + 0.68*packet)*env*0.92*uAlpha;
					if(alpha < 0.01) discard;
					gl_FragColor=vec4(col, alpha);
				}`
		});
		function addVaporPlume(grp, x, y0, z, height, width, seed) {
			const g = new THREE.PlaneGeometry(width, height, 2, 28);
			g.translate(0, height * 0.5, 0);
			g.rotateY(-0.14);
			g.translate(x, y0, z);
			g.setAttribute('aSeed', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(seed), 1));
			const me = addToTarget(grp, new THREE.Mesh(g, vaporMat), false, false);
			fluxVisualMeshes.push(me);
		}
		[[-25.2, 9.2, 3.5], [-22.8, 6.4, 3.3], [-21.0, 10.8, 3.4]].forEach(([x, z, h], i) => {
			addVaporPlume(m6IntactGrp, x, SEA + 0.18, z, h, 0.86, 0.27 * i + 0.1);
			addVaporPlume(SUB_GROUPS.oc_mixed, x, SEA + 0.18, z, h, 0.86, 0.27 * i + 0.1);
		});
		[[8.8, -9.6, 3.3], [11.2, -10.4, 3.5]].forEach(([x, z, h], i) =>
			addVaporPlume(SUB_GROUPS.sf_hillslope, x, heightAt(x, z) + 0.25, z, h, 0.82, 0.21 * i + 0.4)
		);
		[[12.4, 6.6, 2.9], [14.6, 8.6, 3.0], [8.4, 7.4, 2.8]].forEach(([x, z, h], i) =>
			addVaporPlume(SUB_GROUPS.hu_ag, x, heightAt(x, z) + 0.25, z, h, 0.82, 0.21 * (i + 2) + 0.4)
		);
		addVaporPlume(SUB_GROUPS.hu_ranch, 22.2, heightAt(22.2, 10.5) + 0.25, 10.5, 2.5, 0.82, 0.21 * 5 + 0.4);
	}

	function addPulseTube(grp, pts, radius, hexCol, speed = 0.42, freq = 7.0, opacity = 0.56) {
		const curve = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)));
		const geo = new THREE.TubeGeometry(curve, 48, radius, 6, false);
		const m = new THREE.ShaderMaterial({
			uniforms: { uTime, uAlpha: { value: 1.0 }, uCol: { value: new THREE.Color(hexCol) }, uSpd: { value: speed }, uFreq: { value: freq }, uOp: { value: opacity } },
			transparent: true, depthWrite: false,
			vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
			fragmentShader: `
				uniform float uTime,uSpd,uFreq,uOp,uAlpha;
				uniform vec3 uCol;
				varying vec2 vUv;
				void main(){
					float ph=fract(vUv.x*uFreq - uTime*uSpd);
					float dash=smoothstep(0.08,0.28,ph)*(1.0-smoothstep(0.62,0.84,ph));
					gl_FragColor=vec4(uCol, dash*sin(vUv.x*3.14159)*uOp*uAlpha);
				}`
		});
		const me = addToTarget(grp, new THREE.Mesh(geo, m), false, false);
		fluxVisualMeshes.push(me);
	}

	addPulseTube(SUB_GROUPS.at_advect, [[-20.5, 11.8, -2.2], [-11.5, 12.8, -6.8], [-2.0, 13.1, -10.2], [9.5, 13.4, -11.6]], 0.058, '#3B7299', 0.38, 8.0, 0.55);
	addPulseTube(SUB_GROUPS.cr_snow, [[23.8, heightAt(23.8, -8.2) + 0.22, -8.2], [22.4, heightAt(22.4, -6.9) + 0.22, -6.9], [20.8, heightAt(20.8, -5.8) + 0.20, -5.8]], 0.042, '#2B7EC2', 0.62, 5.0, 0.68);
	addPulseTube(SUB_GROUPS.sf_hillslope, [[-8.0, heightAt(-8.0, -6.0) + 0.20, -6.0], [-6.5, heightAt(-6.5, -4.6) + 0.20, -4.6], [-4.8, heightAt(-4.8, -3.4) + 0.18, -3.4]], 0.042, '#216CA8', 0.60, 5.0, 0.68);
	addPulseTube(m6IntactGrp, [[-26.8, -0.7, 10.5], [-24.0, -0.45, 12.8], [-22.6, -1.6, 14.2], [-25.4, -2.5, 13.4], [-27.2, -1.5, 11.4]], 0.052, '#1A5E7A', 0.35, 6.0, 0.62);
	addPulseTube(SUB_GROUPS.oc_deep, [[-26.8, -2.6, 10.5], [-24.0, -2.4, 12.8], [-22.6, -3.2, 14.2], [-25.4, -4.0, 13.4], [-27.2, -3.1, 11.4]], 0.058, '#1A5E7A', 0.35, 6.0, 0.72);
	addPulseTube(m6IntactGrp, [[-26.0, -2.8, -6.2], [-24.2, -1.5, -5.2], [-22.4, -0.25, -4.4], [-21.0, -1.2, -5.6], [-23.4, -2.9, -6.8]], 0.050, '#16697A', 0.34, 5.5, 0.62);
	addPulseTube(SUB_GROUPS.oc_deep, [[-26.0, -3.4, -6.2], [-24.2, -2.3, -5.2], [-22.4, -2.1, -4.4], [-21.0, -2.8, -5.6], [-23.4, -3.6, -6.8]], 0.056, '#16697A', 0.34, 5.5, 0.74);

	/* GPU Rain Streaks (Assigned to Marine vs Continental Atmospheric Sub-Zones) */
	{
		const rainMat = new THREE.ShaderMaterial({
			uniforms: { uTime, uExplode, uAlpha: { value: 1.0 } }, transparent: true, depthWrite: false,
			vertexShader: `
				uniform float uTime,uExplode;
				attribute vec4 aMeta;
				attribute float aEnd;
				varying float vFade;
				void main(){
					float u=fract(aMeta.z + uTime*aMeta.w);
					float botTarget=mix(aMeta.y, 8.15, uExplode);
					float yHead=mix(aMeta.x, botTarget, u);
					float yTail=min(aMeta.x, yHead + 0.62);
					vec3 p=position;
					p.y = aEnd < 0.5 ? yHead : yTail;
					p.x += aEnd < 0.5 ? -0.05 : 0.0;
					vFade=sin(u*3.14159265);
					gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);
				}`,
			fragmentShader: `
				uniform float uAlpha;
				varying float vFade;
				void main(){ gl_FragColor=vec4(vec3(0.24,0.54,0.78), vFade*0.56*uAlpha); }`
		});
		function buildGPURain(grp, cx, cz, topY, cnt, spread) {
			const pos = [], meta = [], end = [];
			for (let i = 0; i < cnt; i++) {
				const rx = cx + (rng() - 0.5) * spread, rz = cz + (rng() - 0.5) * spread * 0.65;
				const botY = Math.max(heightAt(rx, rz), SEA) + 0.15;
				const ph = rng(), spd = 0.44 + rng() * 0.2;
				pos.push(rx, 0, rz, rx, 0, rz);
				meta.push(topY, botY, ph, spd, topY, botY, ph, spd);
				end.push(0, 1);
			}
			const g = new THREE.BufferGeometry();
			g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
			g.setAttribute('aMeta', new THREE.Float32BufferAttribute(meta, 4));
			g.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 1));
			const ls = addToTarget(grp, new THREE.LineSegments(g, rainMat), false, false);
			fluxVisualMeshes.push(ls);
		}
		buildGPURain(SUB_GROUPS.at_marine, -17.4, 5.8, 11.2, 48, 3.4);
		buildGPURain(SUB_GROUPS.at_land, -6.5, -8.5, 11.4, 38, 3.2);
		buildGPURain(SUB_GROUPS.at_land, 16.8, -12.0, 13.2, 62, 4.2);
	}

	/* ================= 6. ARCHITECTURAL & HUMAN WATER-USE STRUCTURES (M4 SUB-ISLANDS) ================= */
	const CONCRETE = '#E6E5E0', BLD = '#DEDDD8', ROOF = '#ECEBE6', DARK = '#646970';

	/* 1. Reservoir, Dam, Spillway & Hydropower (hu_res) */
	{
		const pry = Math.atan2(-DOWN.y, DOWN.x);
		const damGrp = new THREE.Group();
		damGrp.position.set(DAM.x, 2.25, DAM.z);
		damGrp.rotation.y = pry;

		const dShape = new THREE.Shape();
		dShape.moveTo(-0.22, 0);
		dShape.lineTo(0.68, 0);
		dShape.lineTo(0.18, 2.18);
		dShape.lineTo(-0.18, 2.18);
		dShape.closePath();
		const dGeo = new THREE.ExtrudeGeometry(dShape, { depth: 1.96, bevelEnabled: false });
		dGeo.translate(0, 0, -0.98);
		damGrp.add(new THREE.Mesh(dGeo, mat('#EAE9E3', { roughness: 0.78 })));
		addToTarget(SUB_GROUPS.hu_res, damGrp);

		const spPts = [
			{ x: DAM.x - DOWN.x * 0.08, z: DAM.z - DOWN.y * 0.08, y: 4.43, w: 0.34 },
			{ x: DAM.x + DOWN.x * 0.25, z: DAM.z + DOWN.y * 0.25, y: 3.45, w: 0.38 },
			{ x: DAM.x + DOWN.x * 0.60, z: DAM.z + DOWN.y * 0.60, y: 2.38, w: 0.44 }
		];
		ribbonGrp(SUB_GROUPS.hu_res, spPts, 0, 1, WATER_SPILL, 1.8);
		const px = DAM.x + DOWN.x * 1.24, pz = DAM.z + DOWN.y * 1.24;
		boxGrp(SUB_GROUPS.hu_res, 1.05, 0.56, 0.68, CONCRETE, px, heightAt(px, pz), pz, pry);
	}

	/* 2. Coastal Metropolis, Bridges, Levees, WTP & Domestic (hu_urban) */
	const CITY = { x0: -8.5, x1: 1.5, z0: 1, z1: 10.5 };
	{
		const geo = new THREE.BoxGeometry(1, 1, 1);
		geo.translate(0, 0.5, 0);
		const im = new THREE.InstancedMesh(geo, mat(BLD, { roughness: 0.8 }), 950);
		let n = 0;
		const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
		for (let x = CITY.x0; x <= CITY.x1; x += 0.58) {
			for (let z = CITY.z0; z <= CITY.z1; z += 0.58) {
				const jx = x + (rng() - 0.5) * 0.12, jz = z + (rng() - 0.5) * 0.12;
				if (riverInfo(jx, jz).d < 1.52) continue;
				const h = heightAt(jx, jz);
				if (h < 0.45) continue;
				if (jz > 8 && jx > -3) continue;
				if (rng() < 0.15) continue;
				const core = gauss(jx, jz, -4.6, 6.9, 1.65, 1.45);
				const ht = 0.22 + rng() * 0.42 + core * (2.5 + rng() * 1.65);
				const w = 0.34 + rng() * 0.16, d = 0.34 + rng() * 0.16;
				p.set(jx, h - 0.02, jz); s.set(w, ht, d); m4.compose(p, q, s); im.setMatrixAt(n++, m4);
				if (ht > 1.6 && n < 940) {
					p.set(jx, h + ht - 0.02, jz); s.set(w * 0.66, 0.32 + rng() * 0.28, d * 0.66); m4.compose(p, q, s); im.setMatrixAt(n++, m4);
				}
			}
		}
		im.count = n;
		addToTarget(SUB_GROUPS.hu_urban, im);
		[128, 162].forEach(idx => {
			const a = RIVERS[2].samples[idx], b = RIVERS[2].samples[idx + 1];
			const ang = Math.atan2(-(b.z - a.z), b.x - a.x) + Math.PI / 2;
			boxGrp(SUB_GROUPS.hu_urban, a.w * 2.5, 0.1, 0.28, CONCRETE, a.x, a.y + 0.46, a.z, ang);
		});
	}

	{
		const main = RIVERS[2].samples, geo = new THREE.BoxGeometry(1, 1, 1);
		geo.translate(0, 0.5, 0);
		const im = new THREE.InstancedMesh(geo, mat('#D3D2CC'), 800);
		let n = 0;
		const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
		for (let i = 1; i < main.length - 1; i++) {
			const a = main[i];
			if (a.x > 5 || a.x < -13) continue;
			const b = main[i + 1];
			let tx = b.x - a.x, tz = b.z - a.z;
			const L = Math.hypot(tx, tz);
			tx /= L; tz /= L;
			[1, -1].forEach(sg => {
				const ox = a.x - tz * (a.w + 0.3) * sg, oz = a.z + tx * (a.w + 0.3) * sg;
				q.setFromAxisAngle(up, Math.atan2(-tz, tx));
				p.set(ox, heightAt(ox, oz) - 0.05, oz);
				s.set(L * 1.15, 0.26, 0.18);
				m4.compose(p, q, s);
				im.setMatrixAt(n++, m4);
			});
		}
		im.count = n;
		addToTarget(SUB_GROUPS.hu_urban, im);
	}

	const WTP = { x: -6.4, z: 11.6 };
	const wtpArms = [];
	[[0, 0], [0.98, 0], [0, 0.98], [0.98, 0.98]].forEach(([dx, dz]) => {
		const x = WTP.x + dx, z = WTP.z + dz, h = heightAt(x, z);
		cylGrp(SUB_GROUPS.hu_aqua_muni, 0.42, 0.42, 0.22, CONCRETE, x, h, z, 28);
		const wg = new THREE.CylinderGeometry(0.36, 0.36, 0.03, 28);
		wg.translate(x, h + 0.21, z);
		addToTarget(SUB_GROUPS.hu_aqua_muni, new THREE.Mesh(wg, WATER_FRESH), false);
		const arm = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.025, 0.035), mat(DARK));
		arm.position.set(x, h + 0.24, z);
		addToTarget(SUB_GROUPS.hu_aqua_muni, arm, false);
		wtpArms.push(arm);
	});
	boxGrp(SUB_GROUPS.hu_aqua_muni, 0.95, 0.44, 0.62, BLD, WTP.x + 2.15, heightAt(WTP.x + 2.15, WTP.z + 0.5), WTP.z + 0.5);

	const DOM_CLUSTER = { x: -8.6, z: -2.4 };
	for (let i = 0; i < 11; i++) {
		const x = DOM_CLUSTER.x + (rng() - 0.5) * 3.2, z = DOM_CLUSTER.z + (rng() - 0.5) * 2.4;
		const h = heightAt(x, z);
		if (h < SEA + 0.25) continue;
		boxGrp(SUB_GROUPS.hu_urban, 0.32, 0.24, 0.28, BLD, x, h, z, rng() * 0.8);
	}

	/* 3. Industrial, Mining & Thermoelectric Cooling Towers (hu_ind) */
	const IND = { x: 3.6, z: 7.2 };
	[[0, 0, 1.8, 0.46, 0.72], [0.1, 1, 1.5, 0.38, 0.62], [1.7, 0.5, 0.82, 0.62, 0.82]].forEach(([dx, dz, w, h, d]) => {
		const x = IND.x + dx, z = IND.z + dz;
		boxGrp(SUB_GROUPS.hu_ind, w, h, d, BLD, x, heightAt(x, z), z);
	});
	cylGrp(SUB_GROUPS.hu_ind, 0.08, 0.11, 1.65, '#BDBDB8', IND.x + 2.3, heightAt(IND.x + 2.3, IND.z + 1.1), IND.z + 1.1, 12);

	const TPP = { x: 2.2, z: 11 };
	{
		const pts = [];
		for (let i = 0; i <= 12; i++) {
			const u = i / 12;
			pts.push(new THREE.Vector2(0.42 + 0.24 * Math.pow((u - 0.66) * 1.9, 2), u * 1.75));
		}
		const tg = new THREE.LatheGeometry(pts, 28);
		[[0, 0], [1.3, 0.4]].forEach(([dx, dz], idx) => {
			const x = TPP.x + dx, z = TPP.z + dz, baseH = heightAt(x, z);
			const m = new THREE.Mesh(tg, mat(CONCRETE, { side: THREE.DoubleSide }));
			m.position.set(x, baseH - 0.02, z);
			addToTarget(SUB_GROUPS.hu_ind, m);
			for (let k = 0; k < 3; k++) {
				const puff = new THREE.Mesh(
					new THREE.SphereGeometry(0.28 + k * 0.11, 12, 10),
					new THREE.MeshBasicMaterial({ color: '#FBFBFD', transparent: true, opacity: 0.62 - k * 0.14, depthWrite: false })
				);
				puff.position.set(x + k * 0.18 + idx * 0.04, baseH + 1.92 + k * 0.34, z - k * 0.12);
				addToTarget(SUB_GROUPS.hu_ind, puff, false);
				fluxVisualMeshes.push(puff);
			}
		});
		boxGrp(SUB_GROUPS.hu_ind, 1.45, 0.56, 0.72, BLD, TPP.x + 0.6, heightAt(TPP.x + 0.6, TPP.z - 1.1), TPP.z - 1.1);
	}
	const MINE = { x: 20, z: 4 };
	boxGrp(SUB_GROUPS.hu_ranch, 0.7, 0.4, 0.5, BLD, MINE.x + 1.9, heightAt(MINE.x + 1.9, MINE.z + 0.6), MINE.z + 0.6);

	/* 4. Irrigated Cropland, Canals, Center-Pivots & Wellheads (hu_ag) */
	const FARM = { x0: 5, x1: 17.5, z0: 2, z1: 13.5 };
	const PIVOTS = [{ x: 14.6, z: 10.6 }, { x: 15.6, z: 3.9 }];
	const pivotArms = [];
	{
		const tex = (a, b) => {
			const cv = document.createElement('canvas');
			cv.width = 64; cv.height = 64;
			const g = cv.getContext('2d');
			for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(0, i * 4, 64, 4); }
			const t = new THREE.CanvasTexture(cv);
			t.colorSpace = THREE.SRGBColorSpace;
			return t;
		};
		const mats = [tex('#E3E2DB', '#D9D8D0'), tex('#D6D5CD', '#CBCAC2'), tex('#E8E7E1', '#DFDED7')].map(t => new THREE.MeshStandardMaterial({ map: t, roughness: 0.95 }));
		const geo = new THREE.BoxGeometry(1, 0.05, 1);
		const ims = mats.map(m => new THREE.InstancedMesh(geo, m, 260));
		const cnt = [0, 0, 0];
		const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
		for (let x = FARM.x0; x < FARM.x1; x += 1.32) {
			for (let z = FARM.z0; z < FARM.z1; z += 1.02) {
				const cx = x + 0.62, cz = z + 0.47;
				if (cx < 6.3 && cz > 6.3) continue; // Keep clear of IND/TPP island
				if (riverInfo(cx, cz).d < 1.1) continue;
				if (PIVOTS.some(pv => Math.hypot(pv.x - cx, pv.z - cz) < 1.35)) continue;
				if (IRR.some(seg => seg.some(s0 => Math.hypot(s0.x - cx, s0.z - cz) < 0.35))) continue;
				const k = Math.floor(rng() * 3);
				p.set(cx, heightAt(cx, cz) + 0.01, cz);
				s.set(1.2, 1, 0.9);
				m4.compose(p, q, s);
				ims[k].setMatrixAt(cnt[k]++, m4);
			}
		}
		ims.forEach((im, k) => { im.count = cnt[k]; im.receiveShadow = true; SUB_GROUPS.hu_ag.add(im); });
		PIVOTS.forEach(pv => {
			const h = heightAt(pv.x, pv.z);
			const d = new THREE.Mesh(new THREE.CircleGeometry(1.15, 40), mat('#CFD3C9'));
			d.rotation.x = -Math.PI / 2;
			d.position.set(pv.x, h + 0.05, pv.z);
			d.receiveShadow = true;
			SUB_GROUPS.hu_ag.add(d);
			const piv = new THREE.Group();
			piv.position.set(pv.x, h + 0.16, pv.z);
			const bar = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.035, 0.035), mat(DARK));
			bar.position.x = 0.56;
			piv.add(bar);
			SUB_GROUPS.hu_ag.add(piv);
			pivotArms.push(piv);
		});
	}

	/* 5. Grazing Rangeland & Aquaculture Ponds (hu_ranch) */
	const PAST = { x0: 19.5, x1: 26.5, z0: 7, z1: 14.5 };
	{
		const lm = new THREE.LineBasicMaterial({ color: '#8A8E92' });
		const fence = (x0, z0, x1, z1) => {
			const pts = [];
			const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.4);
			for (let i = 0; i <= n; i++) {
				const x = mix(x0, x1, i / n), z = mix(z0, z1, i / n);
				pts.push(new THREE.Vector3(x, heightAt(x, z) + 0.08, z));
			}
			addToTarget(SUB_GROUPS.hu_ranch, new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lm), false);
		};
		[[PAST.x0, PAST.z0, PAST.x1, PAST.z0], [PAST.x1, PAST.z0, PAST.x1, PAST.z1], [PAST.x1, PAST.z1, PAST.x0, PAST.z1], [PAST.x0, PAST.z1, PAST.x0, PAST.z0], [23, PAST.z0, 23, PAST.z1], [PAST.x0, 10.8, PAST.x1, 10.8]].forEach(f => fence(...f));
		[[21, 9], [24.8, 12.6]].forEach(([x, z]) => {
			const h = heightAt(x, z);
			boxGrp(SUB_GROUPS.hu_ranch, 0.8, 0.36, 0.5, BLD, x, h, z);
			const rf = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.82, 3), mat(ROOF));
			rf.rotation.z = Math.PI / 2;
			rf.position.set(x, h + 0.5, z);
			addToTarget(SUB_GROUPS.hu_ranch, rf);
		});
		for (let i = 0; i < 34; i++) {
			const x = mix(PAST.x0 + 0.3, PAST.x1 - 0.3, rng()), z = mix(PAST.z0 + 0.3, PAST.z1 - 0.3, rng());
			boxGrp(SUB_GROUPS.hu_ranch, 0.14, 0.08, 0.07, '#9A9D9F', x, heightAt(x, z), z, rng() * 3);
		}
	}

	const AQ = { x: -11.8, z: 12.6 };
	for (let i = 0; i < 3; i++) {
		for (let j = 0; j < 3; j++) {
			const x = AQ.x + i * 1.0, z = AQ.z + j * 0.78, h = heightAt(x, z);
			boxGrp(SUB_GROUPS.hu_aqua_muni, 0.92, 0.1, 0.7, '#D6D5CF', x, h - 0.04, z);
			const wg = new THREE.PlaneGeometry(0.76, 0.54);
			wg.rotateX(-Math.PI / 2);
			wg.translate(x, h + 0.07, z);
			addToTarget(SUB_GROUPS.hu_aqua_muni, new THREE.Mesh(wg, WATER_FRESH), false);
		}
	}

	/* Wetlands & Cutaway Extraction Wells */
	function wetlandGrp(grpList, cx, cz, n, r, m) {
		for (let i = 0; i < n; i++) {
			const x = cx + (rng() - 0.5) * r * 2, z = cz + (rng() - 0.5) * r * 1.3;
			const h = heightAt(x, z);
			if (h < SEA) continue;
			const rad = 0.15 + rng() * 0.28;
			grpList.forEach(grp => {
				const dg = new THREE.CircleGeometry(rad, 16);
				dg.rotateX(-Math.PI / 2);
				dg.translate(x, h + 0.03, z);
				addToTarget(grp, new THREE.Mesh(dg, m), false);
			});
		}
	}
	wetlandGrp([m6IntactGrp, SUB_GROUPS.oc_estuary], -12.6, 10.8, 28, 1.25, WATER_SALINE);
	wetlandGrp([SUB_GROUPS.sf_lakes], 2.5, -4.3, 26, 1.15, WATER_FRESH);

	[
		{ x: -2.2, botY: -1.65, aqGrp: SUB_GROUPS.gw_unconf },
		{ x: 11.9, botY: -4.65, aqGrp: SUB_GROUPS.gw_conf }
	].forEach(({ x, botY, aqGrp }) => {
		const z = 17.55, h = heightAt(x, z);
		boxGrp(m5IntactGrp, 0.30, 0.24, 0.26, BLD, x, h - CRUST_THICK, z);
		boxGrp(SUB_GROUPS.gw_vadose, 0.30, 0.24, 0.26, BLD, x, h - CRUST_THICK, z);
		const wMat = new THREE.LineBasicMaterial({ color: '#286494', transparent: true, opacity: 0.72 });
		addToTarget(m5IntactGrp, new THREE.Line(
			new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, h - CRUST_THICK, 18.03), new THREE.Vector3(x, botY, 18.03)]),
			wMat
		), false);
		addToTarget(aqGrp, new THREE.Line(
			new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(x, botY + 1.6, 18.03), new THREE.Vector3(x, botY, 18.03)]),
			wMat
		), false);
	});

	/* Conifer Forest Vegetation */
	function excluded(x, z) {
		const inR = (r, pad = 0) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
		if (inR(CITY, 0.2) || inR(FARM, 0.2) || inR(PAST, 0.2)) return true;
		if (x < coastSeamX(z) + 0.5) return true;
		if (resE(x, z) < 1.15) return true;
		if (Math.hypot((x + 1) / 2.8, (z + 7) / 2.1) < 1 || Math.hypot((x + 5) / 2.4, (z + 14) / 1.7) < 1) return true;
		if (gauss(x, z, 20, 4, 1.3, 1.1) > 0.08 || gauss(x, z, 5.5, -5.2, 1.5, 1.2) > 0.2) return true;
		const pts = [WTP, IND, TPP, AQ, DOM_CLUSTER, { x: 2.5, z: -4.3 }, { x: -12.6, z: 10.8 }];
		if (pts.some(p => Math.hypot(p.x - x, p.z - z) < 1.9)) return true;
		if (riverInfo(x, z).d < 1.15) return true;
		return false;
	}
	{
		const geo = new THREE.ConeGeometry(0.2, 0.62, 6);
		geo.translate(0, 0.31, 0);
		const imHill = new THREE.InstancedMesh(geo, mat('#ABB2A7', { roughness: 0.95 }), 2500);
		const imClosed = new THREE.InstancedMesh(geo, mat('#ABB2A7', { roughness: 0.95 }), 600);
		const imCryo = new THREE.InstancedMesh(geo, mat('#ABB2A7', { roughness: 0.95 }), 900);
		let nH = 0, nCl = 0, nCr = 0;
		const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
		for (let k = 0; k < 25000 && (nH + nCl + nCr) < 2700; k++) {
			const x = X0 + 0.6 + rng() * (W - 1.2), z = Z0 + 0.6 + rng() * (D - 1.2);
			const h = heightAt(x, z);
			if (h < 0.7 || h > 6.8) continue;
			const thr = h > 1.6 ? 0.44 : 0.6;
			if (fbm(x * 0.35 + 11, z * 0.35 + 4) < thr) continue;
			if (excluded(x, z)) continue;
			const sl = Math.hypot(heightAt(x + 0.3, z) - h, heightAt(x, z + 0.3) - h);
			if (sl > 0.5) continue;
			const sc = (0.7 + rng() * 0.6) * (h > 5 ? 0.8 : 1);
			p.set(x, h - 0.02, z);
			s.set(sc, sc * (0.9 + rng() * 0.4), sc);
			m4.compose(p, q, s);
			if (x >= 17.0 && z <= 2.2) {
				if (nCr < 900) imCryo.setMatrixAt(nCr++, m4);
			} else if (x < -1.6 && z < -10.4) {
				if (nCl < 600) imClosed.setMatrixAt(nCl++, m4);
			} else {
				if (nH < 2500) imHill.setMatrixAt(nH++, m4);
			}
		}
		imHill.count = nH; addToTarget(SUB_GROUPS.sf_hillslope, imHill);
		imClosed.count = nCl; addToTarget(SUB_GROUPS.sf_closed, imClosed);
		imCryo.count = nCr; addToTarget(SUB_GROUPS.cr_perma, imCryo);
	}

	/* Soft Volumetric Cloud Decks (Partitioned into Marine, Advection & Continental Sub-Groups) */
	{
		const cloudShader = new THREE.ShaderMaterial({
			uniforms: { uSun: { value: SUN_DIR }, uAlpha: { value: 1.0 } },
			transparent: true, depthWrite: false,
			vertexShader: `varying vec3 vN;varying float vLocalY;void main(){vLocalY=position.y;vN=normalize(normalMatrix*normal);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
			fragmentShader: `uniform vec3 uSun;uniform float uAlpha;varying vec3 vN;varying float vLocalY;void main(){
				float lit=clamp(dot(vN,uSun)*0.5+0.55,0.0,1.0);
				float baseShade=smoothstep(-0.35,0.45,vLocalY);
				vec3 col=mix(vec3(0.83,0.86,0.90),vec3(0.995,0.995,1.0),clamp(lit*0.65+baseShade*0.45,0.0,1.0));
				gl_FragColor=vec4(col, 0.92*uAlpha);}`
		});
		function buildCloudDeck(grp, cx, cy, cz, sx, sz, seed) {
			const g = new THREE.Group();
			g.position.set(cx, cy, cz);
			const r2 = mulberry32(seed);
			for (let i = 0; i < 12; i++) {
				const rad = 0.75 + r2() * 0.75;
				const sg = new THREE.IcosahedronGeometry(rad, 3);
				const sp = sg.attributes.position;
				for (let k = 0; k < sp.count; k++) {
					let vx = sp.getX(k), vy = sp.getY(k), vz = sp.getZ(k);
					const n = fbm(vx * 1.4 + seed, vz * 1.4 + i), disp = 0.84 + 0.28 * n;
					vx *= disp * 1.45; vz *= disp * 1.15;
					vy = vy < 0 ? vy * 0.22 : vy * 0.46 * (0.8 + 0.35 * n);
					sp.setXYZ(k, vx, vy, vz);
				}
				sg.computeVertexNormals();
				const m = new THREE.Mesh(sg, cloudShader);
				const a = r2() * 6.28, d = Math.sqrt(r2());
				m.position.set(Math.cos(a) * d * sx, (1 - d) * 0.32 + (r2() - 0.5) * 0.08, Math.sin(a) * d * sz);
				g.add(m);
			}
			addToTarget(grp, g, false);
		}
		buildCloudDeck(SUB_GROUPS.at_marine, -22.5, 10.6, -2.0, 2.2, 1.2, 101);
		buildCloudDeck(SUB_GROUPS.at_marine, -17.4, 11.6, 5.8, 2.0, 1.1, 202);
		buildCloudDeck(SUB_GROUPS.at_advect, -6.5, 11.8, -8.5, 2.0, 1.1, 260);
		buildCloudDeck(SUB_GROUPS.at_land, 2.5, 12.2, -11.0, 2.1, 1.1, 303);
		buildCloudDeck(SUB_GROUPS.at_land, 16.8, 13.6, -12.0, 2.7, 1.4, 404);
		buildCloudDeck(SUB_GROUPS.at_land, 24.2, 12.4, -4.5, 1.7, 1.0, 505);
	}

	/* Per-Module Material Isolation Pass */
	const MOD_MATS = Object.fromEntries(MOD_KEYS.map(k => [k, []]));
	const MOD_SHADOW_MESHES = Object.fromEntries(MOD_KEYS.map(k => [k, []]));
	MOD_KEYS.forEach(modKey => {
		const clonedMap = new Map();
		MOD_GROUPS[modKey].traverse(obj => {
			if (obj.isMesh && obj.castShadow) {
				MOD_SHADOW_MESHES[modKey].push(obj);
			}
			if (!obj.material) return;
			const cloneOne = orig => {
				if (clonedMap.has(orig)) return clonedMap.get(orig);
				const cm = orig.clone();
				if (orig.map) cm.map = orig.map;
				if (cm.isShaderMaterial && orig.uniforms) {
					if (orig.uniforms.uTime) cm.uniforms.uTime = uTime;
					if (orig.uniforms.uShowFlux) cm.uniforms.uShowFlux = uShowFlux;
					if (orig.uniforms.uExplode) cm.uniforms.uExplode = uExplode;
					if (orig.uniforms.uSun) cm.uniforms.uSun = orig.uniforms.uSun;
				}
				cm.userData = {
					baseOpacity: orig.opacity !== undefined ? orig.opacity : 1.0,
					baseTransparent: Boolean(orig.transparent),
					baseDepthWrite: orig.depthWrite !== undefined ? orig.depthWrite : true,
					isLineMat: Boolean(obj.isLine || obj.isLineSegments),
					isDenseInst: Boolean(obj.isInstancedMesh)
				};
				clonedMap.set(orig, cm);
				MOD_MATS[modKey].push(cm);
				return cm;
			};
			obj.material = Array.isArray(obj.material) ? obj.material.map(cloneOne) : cloneOne(obj.material);
		});
	});

	const lastModAlpha = Object.fromEntries(MOD_KEYS.map(k => [k, 1.0]));

	function setModuleVisualAlpha(modKey, alpha) {
		const grp = MOD_GROUPS[modKey];
		if (alpha <= 0.001) {
			if (grp.visible) grp.visible = false;
			if (lastModAlpha[modKey] !== 0) {
				lastModAlpha[modKey] = 0;
				MOD_SHADOW_MESHES[modKey].forEach(mesh => { mesh.castShadow = false; });
			}
			return;
		}
		if (!grp.visible) grp.visible = true;
		if (Math.abs(lastModAlpha[modKey] - alpha) < 0.0004) return;
		lastModAlpha[modKey] = alpha;

		const ghost = alpha < 0.995;
		MOD_MATS[modKey].forEach(m => {
			const wantTrans = ghost || m.userData.baseTransparent;
			const wantDepthWrite = ghost ? false : m.userData.baseDepthWrite;
			if (m.transparent !== wantTrans || m.depthWrite !== wantDepthWrite) {
				m.transparent = wantTrans;
				m.depthWrite = wantDepthWrite;
				m.needsUpdate = true;
			}
			let effAlpha = alpha;
			if (ghost) {
				if (m.userData.isLineMat) effAlpha = alpha * 0.40;
				else if (m.userData.isDenseInst) effAlpha = alpha * 0.34;
			}
			if (m.isShaderMaterial && m.uniforms && m.uniforms.uAlpha) {
				m.uniforms.uAlpha.value = effAlpha;
			} else {
				m.opacity = m.userData.baseOpacity * effAlpha;
			}
		});
		const allowShadow = alpha > 0.5;
		MOD_SHADOW_MESHES[modKey].forEach(mesh => { mesh.castShadow = allowShadow; });
	}

	renderer.shadowMap.needsUpdate = true;

	/* ================= 7. MULTI-SCALE SUBSYSTEMS, VISUAL REGIONS & AUTHORITATIVE ONTOLOGY ================= */
	const gnd = (x, z, dy = 0.14) => Math.max(heightAt(x, z), SEA) + dy;

	const CLUSTERS = {
		overview: {
			id: 'overview', level: 0, title: 'L0 OVERVIEW',
			source: 'USGS Water Science School (2022)',
			camPos: CAM_POS.clone(), camTgt: CAM_TGT.clone()
		},
		cryosphere: {
			id: 'cryosphere', level: 1, title: 'L1 · ALPINE CRYOSPHERE',
			source: 'WMO Glossary (WMO-No. 385) & IPCC SROCC',
			anchor: new THREE.Vector3(21.0, 6.2, -8.8), radius: 17.5,
			camPos: new THREE.Vector3(9.5, 22.0, 11.5), camTgt: new THREE.Vector3(20.5, 5.6, -8.8)
		},
		watershed: {
			id: 'watershed', level: 1, title: 'L1 · WATERSHED & RUNOFF',
			source: 'WMO / UNESCO International Glossary (WMO-No. 385)',
			anchor: new THREE.Vector3(5.2, 2.6, -4.8), radius: 17.5,
			camPos: new THREE.Vector3(-6.8, 19.2, 19.5), camTgt: new THREE.Vector3(5.0, 2.2, -4.8)
		},
		human_use: {
			id: 'human_use', level: 1, title: 'L1 · HUMAN WATER USE',
			source: 'USGS Circular 1441 (Dieter et al., 2018)',
			anchor: new THREE.Vector3(5.8, 1.4, 8.2), radius: 18.5,
			camPos: new THREE.Vector3(-2.5, 18.0, 31.5), camTgt: new THREE.Vector3(5.5, 1.2, 8.0)
		},
		groundwater: {
			id: 'groundwater', level: 1, title: 'L1 · GROUNDWATER CUTAWAY',
			source: 'USGS Water-Supply Paper 2220 (Heath, 1983)',
			anchor: new THREE.Vector3(8.5, -2.5, 18.0), radius: 18.5,
			camPos: new THREE.Vector3(7.5, 5.0, 43.0), camTgt: new THREE.Vector3(8.5, -2.6, 17.6)
		},
		coastal_ocean: {
			id: 'coastal_ocean', level: 1, title: 'L1 · COASTAL & OCEAN',
			source: 'USGS / NOAA Coastal & Estuarine Framework',
			anchor: new THREE.Vector3(-18.5, -1.2, 11.0), radius: 19.0,
			camPos: new THREE.Vector3(-27.0, 13.5, 38.0), camTgt: new THREE.Vector3(-18.5, -1.5, 11.2)
		}
	};

	/* 6 Wide-Exploded 3D Visual Regions (Strictly Source-Credited USGS / WMO / NOAA Content) */
	const MODULES = {
		m1: {
			id: 'm1', short: 'Atmosphere',
			title: 'Atmospheric Moisture, Transport & Precipitation',
			quant: 'Global Storage: ~13,000 km³ (Ocean 10,000 + Land 3,000 km³)',
			offset: [0.0, 27.5, -3.5],
			expCenter: [0.0, 39.5, -8.5],
			badgeDom: [-1.5, 15.0, -6.0],
			camPos: new THREE.Vector3(-3.0, 55.0, 84.5),
			camTgt: new THREE.Vector3(-0.8, 38.2, -4.5),
			desc: 'Separates marine atmospheric vapor and precipitation, synoptic ocean-to-land moisture transport (46,000 km³/yr), and continental cloud condensation and precipitation.',
			src: 'USGS Water Science School, The Water Cycle (2022); Abbott et al. (2019), Nature Geoscience.'
		},
		m2: {
			id: 'm2', short: 'Cryosphere',
			title: 'Ice Sheets, Glaciers, Snowpack & Permafrost',
			quant: 'Global Storage: ~26,009,900 km³ (~69% of Earth’s Freshwater)',
			offset: [14.5, 9.5, -10.5],
			expCenter: [36.0, 15.7, -19.0],
			badgeDom: [22.2, 10.2, -12.5],
			camPos: new THREE.Vector3(28.0, 37.5, 42.5),
			camTgt: new THREE.Vector3(38.0, 16.8, -18.4),
			desc: 'Separates seasonal high-elevation snowpack, valley glacier accumulation and ablation zones, and perennial permafrost ground ice with its seasonal active layer.',
			src: 'USGS The Water Cycle (2022); Abbott et al. (2019); WMO International Glossary of Hydrology (WMO-No. 385, 2012) & IPCC SROCC (2019).'
		},
		m3: {
			id: 'm3', short: 'Watershed & Rivers',
			title: 'Watershed Surface Storage, Runoff & Rivers',
			quant: 'Freshwater Lakes (108,000 km³), Saline Lakes (94,700 km³), Wetlands & Rivers (1,900 km³)',
			offset: [-1.5, 0.6, -4.5],
			expCenter: [-3.0, 2.8, -10.0],
			badgeDom: [-7.5, 4.2, -15.5],
			camPos: new THREE.Vector3(-2.5, 35.5, 74.0),
			camTgt: new THREE.Vector3(4.2, 3.4, -4.5),
			desc: 'Separates hillslope overland and shallow subsurface stormflow generation, closed-basin saline lake drainage, open-basin freshwater lakes and wetlands, and river networks.',
			src: 'USGS The Water Cycle (2022); Abbott et al. (2019); WMO / UNESCO International Glossary of Hydrology (WMO-No. 385, 2012); USGS Circular 1139.'
		},
		m4: {
			id: 'm4', short: 'Human Water Use',
			title: 'Reservoirs & Human Water-Use Categories',
			quant: 'Reservoirs: 10,800 km³ · Direct Human Water Use: ~22,560 km³/yr',
			offset: [6.5, 21.5, 22.5],
			expCenter: [14.0, 23.0, 28.0],
			badgeDom: [7.5, 5.2, 12.8],
			camPos: new THREE.Vector3(5.8, 59.5, 111.5),
			camTgt: new THREE.Vector3(12.4, 24.2, 26.0),
			desc: 'Separates impounded reservoirs, municipal public supply and aquaculture, urban stormwater and domestic supply, thermoelectric cooling and industrial intakes, crop irrigation, and rangeland grazing.',
			src: 'USGS The Water Cycle (2022); Abbott et al. (2019); USGS Circular 1441: Estimated Use of Water in the United States (Dieter et al., 2018).'
		},
		m5: {
			id: 'm5', short: 'Groundwater',
			title: 'Soil Moisture, Vadose Zone & Aquifers',
			quant: 'Groundwater: 22,600,000 km³ · Root-Zone Soil Moisture: 54,100 km³',
			offset: [1.8, -16.5, 4.0],
			expCenter: [9.3, -19.0, 9.0],
			badgeDom: [8.5, -6.8, 18.2],
			camPos: new THREE.Vector3(5.5, 10.5, 96.5),
			camTgt: new THREE.Vector3(10.2, -18.8, 4.5),
			desc: 'Separates subsurface zones vertically along the water table and confining contacts: unsaturated vadose zone, unconfined surficial aquifer with well drawdown cones, clay confining bed (aquitard), and confined bedrock aquifer.',
			src: 'USGS Water-Supply Paper 2220: Basic Ground-Water Hydrology (Heath, 1983); USGS Circular 1262 (Barlow, 2003); USGS The Water Cycle (2022).'
		},
		m6: {
			id: 'm6', short: 'Coast & Ocean',
			title: 'Coastal Estuaries, Mixed Zone & Deep Ocean',
			quant: 'Ocean Storage: ~1,340,000,000 km³ (Deep 1,206M + Mixed 134M km³)',
			offset: [-19.5, -2.5, 2.0],
			expCenter: [-40.5, -4.0, 6.0],
			badgeDom: [-27.5, 2.2, 15.5],
			camPos: new THREE.Vector3(-50.5, 23.5, 69.5),
			camTgt: new THREE.Vector3(-39.8, -6.2, 2.2),
			desc: 'Separates estuarine brackish mixing and tidal wetlands, the sunlit wind-stirred upper ocean mixed zone, and sub-pycnocline deep ocean circulation with submarine groundwater discharge.',
			src: 'USGS The Water Cycle (2022); Abbott et al. (2019); NOAA / USGS Estuarine & Ocean Classification.'
		}
	};

	const GLYPHS = {
		evap: '<svg class="wc-glyph" viewBox="0 0 18 14" aria-hidden="true"><path d="M4 13c-1-1.8 1-3.6 0-5.4S5 4 4 2.2M9 13c-1-1.8 1-3.6 0-5.4S10 4 9 2.2M14 13c-1-1.8 1-3.6 0-5.4S15 4 14 2.2" fill="none" stroke="#C86A1E" stroke-width="1.45" stroke-linecap="round"/></svg>',
		precip: '<svg class="wc-glyph" viewBox="0 0 18 14" aria-hidden="true"><path d="M5 1.5v8.5M13 1.5v8.5" stroke="#1B75BC" stroke-width="1.45" stroke-dasharray="2 1.8" stroke-linecap="round"/><circle cx="9" cy="11.2" r="1.5" fill="#1B75BC"/></svg>',
		flow: '<svg class="wc-glyph" viewBox="0 0 18 14" aria-hidden="true"><path d="M2 4.5c4 0 5 5 10 5h3.5" fill="none" stroke="#154973" stroke-width="1.5" stroke-linecap="round"/><path d="M13 7l3 2.5-3 2.5" fill="none" stroke="#154973" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		recharge: '<svg class="wc-glyph" viewBox="0 0 18 14" aria-hidden="true"><path d="M9 1.5v9.5" stroke="#1B6CA8" stroke-width="1.5" stroke-linecap="round"/><path d="M6.2 8.5L9 11.8l2.8-3.3" fill="none" stroke="#1B6CA8" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		human: '<svg class="wc-glyph" viewBox="0 0 18 14" aria-hidden="true"><path d="M3 11.5V6a2 2 0 0 1 2-2h9.5" fill="none" stroke="#0F766E" stroke-width="1.5" stroke-linecap="round"/><path d="M12.2 1.8L15 4l-2.8 2.2" fill="none" stroke="#0F766E" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
		circ: '<svg class="wc-glyph" viewBox="0 0 18 14" aria-hidden="true"><path d="M3.5 9.5a5 4.2 0 1 1 10.5-2.2" fill="none" stroke="#1D5B79" stroke-width="1.45" stroke-linecap="round"/><path d="M11.8 5.2l2.6 2.5-2.9 1" fill="none" stroke="#1D5B79" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
	};

	/* 58 Authoritative Source-Credited Nodes (Rigidly Anchored to Exact 3D Physical Features — Zero Parallax Drift) */
	const NODES = [
		/* ---- L0 POOLS (15 Canonical USGS Storage Pools) ---- */
		{ id: 'p_ocean_deep', mod: 'm6', sub: 'oc_deep', level: 0, kind: 'pool', sal: 'saline', cluster: 'coastal_ocean', name: 'ocean', qual: 'deep water zone', quant: '1,206,000,000 km³ (range: 1.1B–1.3B km³)', pos: [-22.4, -5.05, 18.08], nostem: true, src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Cold, dense sub-pycnocline ocean reservoir storing roughly 87% of Earth’s total water and exchanging slowly via global thermohaline overturning.' },
		{ id: 'p_ocean_mix', mod: 'm6', sub: 'oc_mixed', level: 0, kind: 'pool', sal: 'saline', cluster: 'coastal_ocean', name: 'ocean', qual: 'mixed zone', quant: '134,000,000 km³ (range: 90M–170M km³)', pos: [-27.0, -0.88, 18.08], nostem: true, src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Sunlit, wind-stirred upper ocean layer that directly drives global marine evaporation, air-sea heat exchange, and coastal currents.' },
		{ id: 'p_glacier', mod: 'm2', sub: 'cr_glacier', level: 0, kind: 'pool', sal: 'fresh', cluster: 'cryosphere', name: 'ice sheets and glaciers', qual: '', quant: '25,800,000 km³ (range: 24.06M–29.2M km³)', pos: [18.5, gnd(18.5, -10.3, 0.34), -10.3], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Largest freshwater reservoir on Earth (~69% of global freshwater), stored in continental ice sheets and high-altitude valley glaciers.' },
		{ id: 'p_gw', mod: 'm5', sub: 'gw_conf', level: 0, kind: 'pool', sal: 'mixed', cluster: 'groundwater', name: 'groundwater', qual: 'fresh & deep saline', quant: '22,600,000 km³ (range: 8.06M–23.4M km³)', pos: [20.6, -4.55, 18.08], nostem: true, src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Liquid water stored beneath the water table in saturated sand, gravel, and fractured bedrock aquifers, sustaining dry-season river baseflow and wells.' },
		{ id: 'p_permafrost', mod: 'm2', sub: 'cr_perma', level: 0, kind: 'pool', sal: 'fresh', cluster: 'cryosphere', name: 'permafrost', qual: '', quant: '207,000 km³ (range: 22,000–300,000 km³)', pos: [27.4, gnd(27.4, -3.2, 0.30), -3.2], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Subsurface ground ice stored in soil and rock remaining below 0 °C for two or more consecutive years across polar and alpine plateaus.' },
		{ id: 'p_lake_fresh', mod: 'm3', sub: 'sf_lakes', level: 0, kind: 'pool', sal: 'fresh', cluster: 'watershed', name: 'lakes', qual: 'fresh', quant: '108,000 km³ (range: 91,000–125,000 km³)', pos: [-1.8, 0.98, -7.2], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Natural surface freshwater lakes with active river outlets, moderating downstream flood waves and supporting aquatic ecosystems and water supply.' },
		{ id: 'p_lake_saline', mod: 'm3', sub: 'sf_closed', level: 0, kind: 'pool', sal: 'saline', cluster: 'watershed', name: 'lakes', qual: 'saline', quant: '94,700 km³ (range: 85,400–104,000 km³)', pos: [-3.6, 1.12, -13.5], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Closed-basin (endorheic) lakes where inflowing river minerals concentrate because water exits primarily by evaporation.' },
		{ id: 'p_soil', mod: 'm5', sub: 'gw_vadose', level: 0, kind: 'pool', sal: 'fresh', cluster: 'groundwater', name: 'soil moisture', qual: '', quant: '54,100 km³ (range: 16,500–122,000 km³)', pos: [-1.8, 0.78, 18.08], nostem: true, src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Unsaturated pore water held by capillary forces in the upper root zone, controlling plant transpiration, agricultural drought, and storm runoff thresholds.' },
		{ id: 'p_wet_fresh', mod: 'm3', sub: 'sf_lakes', level: 0, kind: 'pool', sal: 'fresh', cluster: 'watershed', name: 'wetlands', qual: 'fresh', quant: '14,100 km³ combined wetlands (range: 11,000–17,000 km³)', pos: [3.0, gnd(3.0, -4.2, 0.24), -4.2], src: 'USGS Water Pools & Fluxes Data Tables (2022); Abbott et al. (2019)', desc: 'Freshwater marshes, swamps, peatlands, and floodplains storing shallow surface water, attenuating floods, and filtering nutrients.' },
		{ id: 'p_reservoirs', mod: 'm4', sub: 'hu_res', level: 0, kind: 'pool', sal: 'fresh', human: true, cluster: 'watershed', name: 'reservoirs', qual: '', quant: '10,800 km³ (range: 7,000–15,000 km³)', pos: [RES.x + 1.2, RES.y + 0.18, RES.z - 0.6], src: 'USGS Water Pools & Fluxes Data Tables (2022); Abbott et al. (2019)', desc: 'Artificial lakes impounded behind dams to store seasonal runoff for flood regulation, municipal/irrigation supply, and hydropower generation.' },
		{ id: 'p_atm_ocean', mod: 'm1', sub: 'at_marine', level: 0, kind: 'pool', sal: 'fresh', cluster: 'coastal_ocean', name: 'atmospheric moisture', qual: 'over ocean', quant: '10,000 km³ (range: 8,000–12,000 km³)', pos: [-23.5, 12.2, -2.2], src: 'USGS Water Pools & Fluxes Data Tables (2022); Abbott et al. (2019)', desc: 'Water vapor and cloud droplets suspended in the marine atmosphere, fed continuously by ocean evaporation.' },
		{ id: 'p_wet_brack', mod: 'm6', sub: 'oc_estuary', level: 0, kind: 'pool', sal: 'mixed', cluster: 'coastal_ocean', name: 'wetlands', qual: 'brackish', quant: '14,100 km³ combined wetlands (range: 11,000–17,000 km³)', pos: [-11.8, gnd(-11.8, 12.6, 0.24), 12.6], src: 'USGS Water Pools & Fluxes Data Tables (2022); Abbott et al. (2019)', desc: 'Coastal tidal marshes and estuaries where fresh watershed discharge mixes with saline ocean tides, buffering storm surges.' },
		{ id: 'p_atm_land', mod: 'm1', sub: 'at_land', level: 0, kind: 'pool', sal: 'fresh', cluster: 'watershed', name: 'atmospheric moisture', qual: 'over land', quant: '3,000 km³ (range: 2,700–3,300 km³)', pos: [3.6, 13.3, -11.2], src: 'USGS Water Pools & Fluxes Data Tables (2022); Abbott et al. (2019)', desc: 'Water vapor and cloud water above continents, supplied jointly by ocean-to-land atmospheric transport and terrestrial evapotranspiration.' },
		{ id: 'p_snow', mod: 'm2', sub: 'cr_snow', level: 0, kind: 'pool', sal: 'fresh', cluster: 'cryosphere', name: 'snowpack', qual: '', quant: '2,900 km³ (range: 2,600–3,500 km³)', pos: [25.4, gnd(25.4, -9.2, 0.38), -9.2], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Seasonal snow accumulation in mountain headwaters and high latitudes that stores winter precipitation and releases spring snowmelt.' },
		{ id: 'p_rivers', mod: 'm3', sub: 'sf_fluvial', level: 0, kind: 'pool', sal: 'fresh', cluster: 'watershed', name: 'rivers', qual: '', quant: '1,900 km³ (range: 1,250–2,120 km³)', pos: [0.2, 0.54, 3.1], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Active channel storage in streams and river networks—small in standing volume yet central to continental drainage, ecosystems, and human withdrawals.' },

		/* ---- L0 FLUXES (18 Canonical USGS Movement Pathways & Human Water Uses) ---- */
		{ id: 'f_evap_ocean', mod: 'm1', sub: 'at_marine', expExtraY: 4.8, level: 0, kind: 'flux', glyph: 'evap', vapor: true, sal: 'fresh', cluster: 'coastal_ocean', name: 'ocean evaporation', qual: '', quant: '420,500 km³/yr (range: 350,000–510,000)', pos: [-23.6, 3.6, 8.8], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Largest single flux in the global water cycle: solar energy converts saline surface seawater into fresh atmospheric water vapor.' },
		{ id: 'f_prec_ocean', mod: 'm1', sub: 'at_marine', level: 0, kind: 'flux', glyph: 'precip', sal: 'fresh', cluster: 'coastal_ocean', name: 'precipitation over ocean', qual: '', quant: '380,500 km³/yr (range: 320,000–460,000)', pos: [-18.2, 9.4, 5.2], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Condensation of marine atmospheric moisture returning ~90% of ocean-evaporated water directly back onto the sea surface.' },
		{ id: 'f_prec_land', mod: 'm1', sub: 'at_land', level: 0, kind: 'flux', glyph: 'precip', sal: 'fresh', cluster: 'cryosphere', name: 'precipitation over land', qual: '', quant: '110,600 km³/yr (range: 99,000–120,000)', pos: [13.8, 13.3, -12.6], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Rain, snow, sleet, and hail delivering meteoric water onto terrestrial watersheds, glaciers, forests, and soils.' },
		{ id: 'f_et', mod: 'm1', sub: 'at_land', expExtraY: 3.6, level: 0, kind: 'flux', glyph: 'evap', vapor: true, sal: 'fresh', cluster: 'watershed', name: 'evapotranspiration', qual: '', quant: '68,900 km³/yr (range: 62,000–75,000)', pos: [9.8, 5.8, -9.8], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Combined evaporation from land/water surfaces and stomatal transpiration from forest, rangeland, and crop canopies back to the atmosphere.' },
		{ id: 'f_trans', mod: 'm1', sub: 'at_advect', level: 0, kind: 'flux', glyph: 'circ', sal: 'fresh', cluster: 'coastal_ocean', name: 'transport of moisture from ocean to land', qual: '', quant: '46,000 km³/yr (range: 35,000–50,000)', pos: [-9.8, 12.6, -7.2], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Net atmospheric advection of water vapor from marine air masses onto continents via prevailing winds, monsoons, and atmospheric rivers.' },
		{ id: 'f_stream_ocean', mod: 'm6', sub: 'oc_estuary', level: 0, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'coastal_ocean', name: 'streamflow to ocean', qual: '', quant: '46,000 km³/yr (range: 36,000–56,000)', pos: [-18.4, 0.42, 7.8], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Total continental river discharge delivering fresh surface water, sediment, and solutes across estuaries into the coastal ocean.' },
		{ id: 'f_gw_rech', mod: 'm5', sub: 'gw_unconf', level: 0, kind: 'flux', glyph: 'recharge', sal: 'fresh', cluster: 'groundwater', name: 'groundwater recharge', qual: '', quant: '13,000 km³/yr (range: 12,000–25,000)', pos: [23.8, -0.45, 18.08], nostem: true, src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Downward infiltration and deep percolation of rain, snowmelt, and irrigation water across the water table into underlying aquifers.' },
		{ id: 'f_ag_use', mod: 'm4', sub: 'hu_ag', level: 0, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', name: 'agricultural water use', qual: '', quant: '10,840 km³/yr (range: 7,850–12,000)', pos: [11.6, gnd(11.6, 5.4, 0.36), 5.4], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Human diversion of river, reservoir, and groundwater supplies for irrigated crop production—the largest anthropogenic withdrawal globally.' },
		{ id: 'f_grazing_use', mod: 'm4', sub: 'hu_ranch', level: 0, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', name: 'grazing water use', qual: '', quant: '10,000 km³/yr (range: 8,200–14,000)', pos: [23.2, gnd(23.2, 11.4, 0.42), 11.4], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Rangeland soil-moisture evapotranspiration (green water) and livestock watering supporting managed pasture and grazing lands.' },
		{ id: 'f_gw_dis', mod: 'm6', sub: 'oc_deep', level: 0, kind: 'flux', glyph: 'flow', sal: 'mixed', cluster: 'coastal_ocean', name: 'groundwater discharge to ocean', qual: '', quant: '4,500 km³/yr (range: 100–6,500)', pos: [-14.0, -3.15, 18.08], nostem: true, src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Submarine groundwater discharge (SGD) where coastal aquifers seep fresh and brackish water directly across the seabed into the ocean.' },
		{ id: 'f_ind_use', mod: 'm4', sub: 'hu_ind', level: 0, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', name: 'industrial water use', qual: '', quant: '1,130 km³/yr (range: 840–1,390)', pos: [4.9, gnd(4.9, 7.6, 0.72), 7.6], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Water withdrawn for thermoelectric power cooling towers, manufacturing facilities, refineries, and mineral processing.' },
		{ id: 'f_stream_closed', mod: 'm3', sub: 'sf_closed', level: 0, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'watershed', name: 'streamflow to closed basins', qual: '', quant: '800 km³/yr (range: 600–1,100)', pos: [-11.6, gnd(-11.6, -16.0, 0.42), -16.0], src: 'USGS The Water Cycle (2022); Abbott et al. (2019)', desc: 'Inland river runoff draining into topographically closed basins and saline terminal lakes rather than reaching the ocean.' },
		{ id: 'f_muni_use', mod: 'm4', sub: 'hu_aqua_muni', level: 0, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', name: 'municipal water use', qual: '', quant: '590 km³/yr combined municipal & domestic (range: 380–680)', pos: [-3.4, gnd(-3.4, 13.2, 0.24), 13.2], src: 'USGS Water Pools & Fluxes Data Tables (2022); Abbott et al. (2019)', desc: 'Public water supply treatment, storage, and pressurized distribution serving urban communities, hospitals, schools, and commerce.' },
		{ id: 'f_dom_use', mod: 'm4', sub: 'hu_urban', level: 0, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', name: 'domestic water use', qual: '', quant: '590 km³/yr combined municipal & domestic (range: 380–680)', pos: [-9.0, gnd(-9.0, -2.0, 0.36), -2.0], src: 'USGS Water Pools & Fluxes Data Tables (2022); Abbott et al. (2019)', desc: 'Water used directly by households and rural residences for drinking, sanitation, and outdoor residential needs.' },
		{ id: 'f_runoff', mod: 'm3', sub: 'sf_hillslope', level: 0, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'watershed', name: 'runoff', qual: '', quant: 'Basin hillslope-to-channel flux', pos: [-6.8, gnd(-6.8, -5.8, 0.30), -5.8], src: 'USGS The Water Cycle (2022)', desc: 'Gravity-driven movement of rain and meltwater across land surfaces and shallow soils into creeks, lakes, wetlands, and rivers.' },
		{ id: 'f_snowmelt', mod: 'm2', sub: 'cr_snow', level: 0, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'cryosphere', name: 'snowmelt', qual: '', quant: 'Seasonal headwater pulse', pos: [22.2, gnd(22.2, -6.2, 0.34), -6.2], src: 'USGS The Water Cycle (2022)', desc: 'Surface runoff and infiltration generated by seasonal warming and melting of high-elevation snowpack.' },
		{ id: 'f_urban_runoff', mod: 'm4', sub: 'hu_urban', level: 0, kind: 'flux', glyph: 'flow', human: true, sal: 'fresh', cluster: 'human_use', name: 'urban runoff', qual: '', quant: 'Impervious storm drainage flux', pos: [-8.6, gnd(-8.6, 5.8, 0.36), 5.8], src: 'USGS The Water Cycle (2022)', desc: 'Fast-responding stormwater flowing off paved roads, rooftops, and storm drains into urban rivers and coastal bays, carrying urban pollutants.' },
		{ id: 'f_ocean_circ', mod: 'm6', sub: 'oc_mixed', level: 0, kind: 'flux', glyph: 'circ', sal: 'saline', cluster: 'coastal_ocean', name: 'ocean circulation', qual: '', quant: 'Global wind & thermohaline mixing', pos: [-25.6, 0.45, 12.2], src: 'USGS The Water Cycle (2022)', desc: 'Surface wind-driven currents and deep density-driven thermohaline overturning that mix heat, salt, and water across ocean basins.' },

		/* ---- L1 SUBSYSTEM A: ALPINE CRYOSPHERE ---- */
		{ id: 'l1_glac_accum', mod: 'm2', sub: 'cr_glacier', level: 1, kind: 'pool', sal: 'fresh', cluster: 'cryosphere', parent: 'p_glacier', name: 'glacier accumulation & ablation zones', qual: 'firn & ice tongue', quant: 'Cryospheric mass-balance zones', pos: [20.2, gnd(20.2, -13.4, 0.48), -13.4], src: 'WMO International Glossary of Hydrology (WMO-No. 385, 2012)', desc: 'Upper snow-compaction (firn) accumulation zone and lower net-melt ablation tongue governing glacier mass balance.' },
		{ id: 'l1_active_layer', mod: 'm2', sub: 'cr_perma', level: 1, kind: 'pool', sal: 'fresh', cluster: 'cryosphere', parent: 'p_permafrost', name: 'seasonal active layer', qual: 'supra-permafrost', quant: 'Thaw depth ~0.3–2.5 m', pos: [26.2, gnd(26.2, 1.3, 0.28), 1.3], src: 'WMO-No. 385 (2012) & IPCC SROCC (2019)', desc: 'Topsoil horizon above permafrost that thaws each summer and refreezes each winter, controlling cold-region shallow runoff.' },
		{ id: 'l1_sublimation', mod: 'm2', sub: 'cr_snow', level: 1, kind: 'flux', glyph: 'evap', vapor: true, sal: 'fresh', cluster: 'cryosphere', parent: 'p_snow', name: 'snow & ice sublimation', qual: '', quant: 'Solid-to-vapor phase transfer', pos: [25.2, gnd(25.2, -13.4, 0.85), -13.4], src: 'WMO International Glossary of Hydrology (WMO-No. 385, 2012)', desc: 'Direct phase transition of dry alpine snowpack and glacier ice into atmospheric water vapor without intermediate melting.' },
		{ id: 'l1_glac_melt', mod: 'm2', sub: 'cr_glacier', level: 1, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'cryosphere', parent: 'p_glacier', name: 'glacier meltwater discharge', qual: '', quant: 'Proglacial late-summer runoff', pos: [17.3, gnd(17.3, -8.1, 0.26), -8.1], src: 'WMO-No. 385 (2012) & IPCC SROCC (2019)', desc: 'Cold, sediment-laden meltwater routed through englacial/subglacial conduits to sustain alpine headwater rivers during dry late summers.' },
		{ id: 'l1_mtn_rech', mod: 'm2', sub: 'cr_perma', level: 1, kind: 'flux', glyph: 'recharge', sal: 'fresh', cluster: 'cryosphere', parent: 'f_gw_rech', name: 'mountain-front recharge', qual: '', quant: 'Coarse alluvial fan infiltration', pos: [20.4, gnd(20.4, -1.2, 0.26), -1.2], src: 'USGS Circular 1376 / WSP 2220', desc: 'Focused infiltration of snowmelt streams across coarse piedmont alluvial fans feeding regional unconfined and confined aquifers.' },

		/* ---- L1 SUBSYSTEM B: WATERSHED RUNOFF & FLUVIAL CORRIDOR ---- */
		{ id: 'l1_horton_flow', mod: 'm3', sub: 'sf_hillslope', level: 1, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'watershed', parent: 'f_runoff', name: 'infiltration-excess overland flow', qual: '', quant: 'Hortonian storm runoff', pos: [-11.2, gnd(-11.2, -8.8, 0.28), -8.8], src: 'WMO / UNESCO International Glossary of Hydrology (WMO-No. 385)', desc: 'Sheet and rill overland runoff occurring when intense rainfall or snowmelt exceeds soil infiltration capacity.' },
		{ id: 'l1_dunne_flow', mod: 'm3', sub: 'sf_hillslope', level: 1, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'watershed', parent: 'f_runoff', name: 'saturation-excess overland flow', qual: '', quant: 'Variable source area runoff', pos: [12.5, gnd(12.5, 9.5, 0.28), 9.5], src: 'WMO / UNESCO International Glossary of Hydrology (WMO-No. 385)', desc: 'Direct surface runoff generated where shallow water tables rise to saturate riparian concavities and wetland margins.' },
		{ id: 'l1_interflow', mod: 'm3', sub: 'sf_hillslope', level: 1, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'watershed', parent: 'f_runoff', name: 'subsurface stormflow (interflow)', qual: '', quant: 'Shallow lateral soil routing', pos: [9.8, gnd(9.8, -10.2, 0.35), -10.2], src: 'WMO / UNESCO International Glossary of Hydrology (WMO-No. 385)', desc: 'Rapid lateral movement of infiltrated storm water through macropores and perched soil horizons above low-permeability bedrock.' },
		{ id: 'l1_dam_release', mod: 'm4', sub: 'hu_res', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'watershed', parent: 'p_reservoirs', name: 'regulated dam release & spillway', qual: '', quant: 'Controlled reservoir outflow', pos: [10.8, 3.82, -3.2], src: 'WMO-No. 385 & USGS Reservoir Operations', desc: 'Engineered turbine, outlet, and spillway discharges regulating downstream river hydrographs, hydropower, and environmental flows.' },
		{ id: 'l1_hyporheic', mod: 'm3', sub: 'sf_fluvial', level: 1, kind: 'pool', sal: 'fresh', cluster: 'watershed', parent: 'p_rivers', name: 'floodplain & hyporheic zone', qual: 'streambed exchange', quant: 'Active river-aquifer interface', pos: [5.0, 0.66, 0.6], src: 'USGS Circular 1139 (Winter et al., 1998) & WMO-No. 385', desc: 'Saturated streambed and alluvial bank sediments where river water and shallow groundwater continuously mix.' },

		/* ---- L1 SUBSYSTEM C: HUMAN WATER USE CATEGORIES (USGS Circular 1441) ---- */
		{ id: 'l1_public_sup', mod: 'm4', sub: 'hu_aqua_muni', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', parent: 'f_muni_use', name: 'public supply withdrawal', qual: '', quant: 'USGS C-1441 Category 1', pos: [-6.9, gnd(-6.9, 10.9, 0.38), 10.9], src: 'USGS Circular 1441 (Dieter et al., 2018)', desc: 'Water withdrawn by public and private water utilities, treated at clarification plants, and delivered to residential, commercial, and civic users.' },
		{ id: 'l1_thermo', mod: 'm4', sub: 'hu_ind', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', parent: 'f_ind_use', name: 'thermoelectric power cooling', qual: '', quant: 'USGS C-1441 Category 8', pos: [2.4, gnd(2.4, 12.0, 1.45), 12.0], src: 'USGS Circular 1441 (Dieter et al., 2018)', desc: 'Once-through and recirculating cooling-tower water withdrawals condensing steam turbines at thermal power plants.' },
		{ id: 'l1_self_ind', mod: 'm4', sub: 'hu_ranch', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', parent: 'f_ind_use', name: 'self-supplied industrial & mining', qual: '', quant: 'USGS C-1441 Categories 6 & 7', pos: [21.6, gnd(21.6, 4.5, 0.48), 4.5], src: 'USGS Circular 1441 (Dieter et al., 2018)', desc: 'Facility intakes for manufacturing fabrication, processing, washing, and quarry/mine dewatering.' },
		{ id: 'l1_irrig_div', mod: 'm4', sub: 'hu_ag', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', parent: 'f_ag_use', name: 'crop irrigation delivery', qual: '', quant: 'USGS C-1441 Category 3', pos: [14.4, gnd(14.4, 10.8, 0.34), 10.8], src: 'USGS Circular 1441 (Dieter et al., 2018)', desc: 'Canal, pipeline, flood-furrow, and center-pivot sprinkler water applications sustaining crop growth.' },
		{ id: 'l1_aqua_live', mod: 'm4', sub: 'hu_aqua_muni', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', parent: 'f_ag_use', name: 'aquaculture & livestock water', qual: '', quant: 'USGS C-1441 Categories 4 & 5', pos: [-11.8, gnd(-11.8, 14.0, 0.28), 14.0], src: 'USGS Circular 1441 (Dieter et al., 2018)', desc: 'Managed pond circulation for finfish/shellfish aquaculture together with stock watering and ranch sanitation.' },
		{ id: 'l1_return_flow', mod: 'm4', sub: 'hu_urban', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'human_use', parent: 'f_muni_use', name: 'wastewater & irrigation return flow', qual: '', quant: 'USGS C-1441 Return Pathways', pos: [-4.0, gnd(-4.0, 2.2, 0.42), 2.2], src: 'USGS Circular 1441 & USGS Water Cycle (2022)', desc: 'Non-consumptive fraction of municipal, industrial, and agricultural water returned to rivers or aquifers after treatment or drainage.' },

		/* ---- L1 SUBSYSTEM D: SUBSURFACE HYDROGEOLOGICAL ZONES (USGS WSP 2220) ---- */
		{ id: 'l1_vadose', mod: 'm5', sub: 'gw_vadose', level: 1, kind: 'pool', sal: 'fresh', cluster: 'groundwater', parent: 'p_soil', name: 'unsaturated (vadose) zone', qual: 'air + capillary water', quant: 'Above phreatic water table', pos: [16.8, 1.12, 18.08], nostem: true, src: 'USGS Water-Supply Paper 2220 (Heath, 1983)', desc: 'Subsurface zone between land surface and water table where pore spaces contain both air and water under negative matric pressure.' },
		{ id: 'l1_unconf_aq', mod: 'm5', sub: 'gw_unconf', level: 1, kind: 'pool', sal: 'fresh', cluster: 'groundwater', parent: 'p_gw', name: 'unconfined surficial aquifer', qual: 'water-table aquifer', quant: 'Upper permeable sand & gravel', pos: [1.4, -1.55, 18.08], nostem: true, src: 'USGS Water-Supply Paper 2220 (Heath, 1983)', desc: 'Permeable upper aquifer bounded at its top by the free-surface water table, directly receiving areal infiltration and feeding river baseflow.' },
		{ id: 'l1_aquitard', mod: 'm5', sub: 'gw_aquitard', level: 1, kind: 'pool', sal: 'mixed', cluster: 'groundwater', parent: 'p_gw', name: 'confining bed (aquitard)', qual: 'low-permeability clay', quant: 'Hydraulic confining stratum', pos: [10.2, -2.85, 18.08], nostem: true, src: 'USGS Water-Supply Paper 2220 (Heath, 1983)', desc: 'Low-hydraulic-conductivity clay/siltstone stratum restricting vertical exchange and pressurizing the underlying confined aquifer.' },
		{ id: 'l1_conf_aq', mod: 'm5', sub: 'gw_conf', level: 1, kind: 'pool', sal: 'mixed', cluster: 'groundwater', parent: 'p_gw', name: 'confined bedrock aquifer', qual: 'artesian / pressurized', quant: 'Deep regional flow system', pos: [3.6, -4.85, 18.08], nostem: true, src: 'USGS Water-Supply Paper 2220 (Heath, 1983)', desc: 'Deep permeable formation saturated under hydraulic head exceeding its upper confining contact, recharged along mountain-front windows.' },
		{ id: 'l1_well_cone', mod: 'm5', sub: 'gw_unconf', level: 1, kind: 'flux', glyph: 'human', human: true, sal: 'fresh', cluster: 'groundwater', parent: 'p_gw', name: 'well pumping & cone of depression', qual: '', quant: 'Radial drawdown gradient', pos: [11.9, -0.58, 18.08], nostem: true, src: 'USGS Water-Supply Paper 2220 (Heath, 1983)', desc: 'Groundwater extraction through screened wells lowering local hydraulic head into a cone-shaped water-table depression.' },
		{ id: 'l1_baseflow', mod: 'm5', sub: 'gw_unconf', level: 1, kind: 'flux', glyph: 'flow', sal: 'fresh', cluster: 'groundwater', parent: 'p_gw', name: 'baseflow to river channel', qual: '', quant: 'Groundwater-sustained streamflow', pos: [-8.8, -0.78, 18.08], nostem: true, src: 'USGS WSP 2220 & Circular 1139', desc: 'Natural discharge of shallow unconfined groundwater into gaining river reaches, sustaining streamflow between storms.' },

		/* ---- L1 SUBSYSTEM E: COASTAL, ESTUARINE & MARINE MIXING (USGS / NOAA) ---- */
		{ id: 'l1_estuary', mod: 'm6', sub: 'oc_estuary', level: 1, kind: 'pool', sal: 'mixed', cluster: 'coastal_ocean', parent: 'p_wet_brack', name: 'estuarine brackish mixing zone', qual: 'tidal river mouth', quant: 'Salinity 0.5–30 psu', pos: [-13.0, 0.48, 3.8], src: 'USGS / NOAA Estuarine Classification Framework', desc: 'Semi-enclosed coastal river mouth where buoyant freshwater outflow mixes with tidally driven seawater.' },
		{ id: 'l1_salt_wedge', mod: 'm5', sub: 'gw_conf', level: 1, kind: 'pool', sal: 'saline', cluster: 'coastal_ocean', alsoCluster: 'groundwater', parent: 'p_gw', name: 'coastal saltwater intrusion wedge', qual: 'fresh-saline interface', quant: 'Ghyben-Herzberg density wedge', pos: [-8.6, -4.35, 18.08], nostem: true, src: 'USGS Circular 1262 (Barlow, 2003)', desc: 'Landward-sloping wedge of dense saline groundwater beneath coastal freshwater aquifers, sensitive to coastal pumping and sea-level rise.' },
		{ id: 'l1_pycnocline', mod: 'm6', sub: 'oc_deep', subExtra: [0, -2.35, 0], level: 1, kind: 'flux', glyph: 'circ', sal: 'saline', cluster: 'coastal_ocean', parent: 'f_ocean_circ', name: 'pycnocline upwelling & overturning', qual: '', quant: 'Mixed-to-deep vertical exchange', pos: [-24.0, 0.34, -5.2], src: 'NOAA / IPCC Ocean Glossary', desc: 'Vertical density-gradient exchange across the thermocline/pycnocline coupling upper mixed waters with deep ocean circulation.' }
	];

	NODES.forEach(n => { n.basePos = [...n.pos]; });
	const NODE_BY_ID = Object.fromEntries(NODES.map(n => [n.id, n]));

	const EDGES = [
		['p_ocean_mix', 'f_evap_ocean'], ['f_evap_ocean', 'p_atm_ocean'], ['p_atm_ocean', 'f_prec_ocean'],
		['f_prec_ocean', 'p_ocean_mix'], ['p_atm_ocean', 'f_trans'], ['f_trans', 'p_atm_land'], ['p_atm_land', 'f_prec_land'],
		['f_prec_land', 'p_glacier'], ['f_prec_land', 'p_snow'], ['f_prec_land', 'p_permafrost'],
		['f_prec_land', 'p_soil'], ['f_prec_land', 'f_runoff'], ['f_prec_land', 'f_urban_runoff'], ['f_prec_land', 'p_lake_fresh'],
		['p_snow', 'f_snowmelt'], ['p_glacier', 'f_snowmelt'], ['f_snowmelt', 'p_reservoirs'],
		['f_snowmelt', 'p_rivers'], ['f_snowmelt', 'f_gw_rech'], ['p_permafrost', 'f_gw_rech'],
		['f_runoff', 'p_lake_fresh'], ['f_runoff', 'p_wet_fresh'], ['f_runoff', 'p_rivers'],
		['f_runoff', 'p_reservoirs'], ['f_runoff', 'f_stream_closed'], ['f_stream_closed', 'p_lake_saline'],
		['p_lake_saline', 'f_et'], ['p_lake_fresh', 'p_rivers'], ['p_lake_fresh', 'f_et'],
		['p_wet_fresh', 'p_rivers'], ['p_wet_fresh', 'f_et'], ['p_reservoirs', 'p_rivers'],
		['p_reservoirs', 'f_ag_use'], ['p_reservoirs', 'f_muni_use'],
		['p_soil', 'f_et'], ['p_soil', 'f_gw_rech'], ['p_soil', 'f_grazing_use'],
		['f_et', 'p_atm_land'], ['f_gw_rech', 'p_gw'], ['p_gw', 'p_rivers'],
		['p_gw', 'f_gw_dis'], ['f_gw_dis', 'p_ocean_mix'], ['f_gw_dis', 'p_ocean_deep'],
		['p_rivers', 'f_ag_use'], ['p_gw', 'f_ag_use'], ['f_ag_use', 'p_soil'], ['f_ag_use', 'f_et'],
		['f_grazing_use', 'f_et'], ['p_rivers', 'f_ind_use'], ['p_gw', 'f_ind_use'], ['f_ind_use', 'p_rivers'],
		['f_ind_use', 'f_et'], ['p_rivers', 'f_muni_use'], ['p_gw', 'f_muni_use'], ['f_muni_use', 'p_rivers'],
		['p_lake_fresh', 'f_dom_use'], ['p_gw', 'f_dom_use'], ['f_dom_use', 'p_soil'],
		['f_urban_runoff', 'p_rivers'], ['f_urban_runoff', 'p_wet_brack'],
		['p_rivers', 'f_stream_ocean'], ['p_rivers', 'p_wet_brack'], ['p_wet_brack', 'p_ocean_mix'],
		['f_stream_ocean', 'p_ocean_mix'], ['p_ocean_mix', 'f_ocean_circ'], ['f_ocean_circ', 'p_ocean_deep'], ['p_ocean_deep', 'f_ocean_circ'],
		['f_prec_land', 'l1_glac_accum'], ['l1_glac_accum', 'l1_glac_melt'], ['l1_glac_melt', 'p_reservoirs'],
		['p_snow', 'l1_sublimation'], ['l1_sublimation', 'p_atm_land'], ['p_permafrost', 'l1_active_layer'],
		['l1_active_layer', 'l1_mtn_rech'], ['f_snowmelt', 'l1_mtn_rech'], ['l1_mtn_rech', 'l1_conf_aq'], ['l1_mtn_rech', 'l1_unconf_aq'],
		['f_prec_land', 'l1_horton_flow'], ['p_soil', 'l1_dunne_flow'], ['p_soil', 'l1_interflow'],
		['l1_horton_flow', 'p_rivers'], ['l1_dunne_flow', 'p_wet_fresh'], ['l1_interflow', 'p_rivers'],
		['p_reservoirs', 'l1_dam_release'], ['l1_dam_release', 'p_rivers'], ['p_rivers', 'l1_hyporheic'], ['l1_hyporheic', 'l1_unconf_aq'],
		['p_rivers', 'l1_public_sup'], ['p_reservoirs', 'l1_public_sup'], ['l1_public_sup', 'l1_return_flow'],
		['p_rivers', 'l1_thermo'], ['l1_thermo', 'f_et'], ['l1_thermo', 'l1_return_flow'],
		['p_rivers', 'l1_self_ind'], ['l1_self_ind', 'l1_return_flow'], ['l1_return_flow', 'p_rivers'],
		['p_reservoirs', 'l1_irrig_div'], ['l1_well_cone', 'l1_irrig_div'], ['l1_irrig_div', 'p_soil'],
		['l1_irrig_div', 'f_et'], ['p_rivers', 'l1_aqua_live'], ['l1_aqua_live', 'p_wet_brack'],
		['p_soil', 'l1_vadose'], ['l1_vadose', 'f_gw_rech'], ['f_gw_rech', 'l1_unconf_aq'],
		['l1_unconf_aq', 'l1_aquitard'], ['l1_aquitard', 'l1_conf_aq'], ['l1_unconf_aq', 'l1_well_cone'],
		['l1_conf_aq', 'l1_well_cone'], ['l1_well_cone', 'f_ag_use'], ['l1_well_cone', 'f_muni_use'],
		['l1_unconf_aq', 'l1_baseflow'], ['l1_baseflow', 'p_rivers'],
		['f_stream_ocean', 'l1_estuary'], ['l1_estuary', 'p_wet_brack'], ['l1_estuary', 'p_ocean_mix'],
		['p_ocean_mix', 'l1_salt_wedge'], ['l1_salt_wedge', 'l1_unconf_aq'],
		['p_ocean_mix', 'l1_pycnocline'], ['l1_pycnocline', 'p_ocean_deep'], ['p_ocean_deep', 'l1_pycnocline']
	];

	function neighborsOf(nodeId) {
		const upstream = [], downstream = [];
		for (const [u, v] of EDGES) {
			if (v === nodeId && NODE_BY_ID[u]) upstream.push(u);
			if (u === nodeId && NODE_BY_ID[v]) downstream.push(v);
		}
		const n = NODE_BY_ID[nodeId];
		if (n && n.parent && NODE_BY_ID[n.parent] && !upstream.includes(n.parent) && !downstream.includes(n.parent)) {
			upstream.push(n.parent);
		}
		return { upstream: [...new Set(upstream)], downstream: [...new Set(downstream)] };
	}

	/* ================= 7B. CROSS-REGION USGS FLUX PATHWAY BRIDGES (GPU BEZIER TUBES) ================= */
	const COUPLER_DEFS = [
		{ id: 'c_evap_ocean', from: 'm6', subA: 'oc_mixed', fromNode: 'p_ocean_mix', to: 'm1', subB: 'at_marine', toNode: 'f_evap_ocean', nodeId: 'f_evap_ocean', label: 'Ocean evaporation', quant: '420,500 km³/yr', col: '#D97828', domA: [-23.2, SEA + 0.25, 7.6], domB: [-21.8, 10.2, 1.5], dirA: [0, 1, 0], dirB: [0, -1, 0] },
		{ id: 'c_prec_ocean', from: 'm1', subA: 'at_marine', fromNode: 'f_prec_ocean', to: 'm6', subB: 'oc_mixed', toNode: 'p_ocean_mix', nodeId: 'f_prec_ocean', label: 'Precipitation over ocean', quant: '380,500 km³/yr', col: '#1D78BA', domA: [-17.4, 10.8, 5.8], domB: [-17.4, SEA + 0.25, 5.8], dirA: [0, -1, 0], dirB: [0, 1, 0] },
		{ id: 'c_prec_cryo', from: 'm1', subA: 'at_land', fromNode: 'f_prec_land', to: 'm2', subB: 'cr_snow', toNode: 'p_snow', nodeId: 'f_prec_land', label: 'Precipitation over land (snowfall)', quant: '110,600 km³/yr total', col: '#3898EC', domA: [18.2, 12.6, -11.6], domB: [20.5, gnd(20.5, -11.2, 0.25), -11.2], dirA: [0.2, -1, 0], dirB: [-0.2, 1, 0] },
		{ id: 'c_prec_land', from: 'm1', subA: 'at_land', fromNode: 'f_prec_land', to: 'm3', subB: 'sf_hillslope', toNode: 'f_runoff', nodeId: 'f_prec_land', label: 'Precipitation over land (rainfall)', quant: '110,600 km³/yr total', col: '#1D78BA', domA: [-4.5, 11.0, -8.8], domB: [-3.2, gnd(-3.2, -8.2, 0.2), -8.2], dirA: [0, -1, 0], dirB: [0, 1, 0] },
		{ id: 'c_et_land', from: 'm3', subA: 'sf_hillslope', fromNode: 'p_wet_fresh', to: 'm1', subB: 'at_land', toNode: 'f_et', nodeId: 'f_et', label: 'Evapotranspiration', quant: '68,900 km³/yr', col: '#D97828', domA: [9.6, gnd(9.6, -9.8, 0.35), -9.8], domB: [6.8, 11.4, -10.2], dirA: [0, 1, 0], dirB: [0, -1, 0] },
		{ id: 'c_snowmelt', from: 'm2', subA: 'cr_glacier', fromNode: 'f_snowmelt', to: 'm3', subB: 'sf_fluvial', toNode: 'p_rivers', nodeId: 'f_snowmelt', label: 'Snowmelt & glacier meltwater', quant: 'Headwater runoff', col: '#297BBC', domA: [17.3, gnd(17.3, -8.4, 0.2), -8.4], domB: [16.5, gnd(16.5, -7.5, 0.2), -7.5], dirA: [-0.85, -0.35, 0.25], dirB: [0.85, 0.35, -0.25] },
		{ id: 'c_mtn_rech', from: 'm2', subA: 'cr_perma', fromNode: 'l1_mtn_rech', to: 'm5', subB: 'gw_unconf', toNode: 'f_gw_rech', nodeId: 'l1_mtn_rech', label: 'Mountain-front recharge', quant: 'Alluvial infiltration', col: '#1B6CA8', domA: [22.8, 0.50, -2.2], domB: [22.8, 0.35, -1.6], dirA: [0, -1, 0.2], dirB: [0, 1, -0.2] },
		{ id: 'c_gw_rech', from: 'm3', subA: 'sf_hillslope', fromNode: 'f_runoff', to: 'm5', subB: 'gw_vadose', toNode: 'f_gw_rech', nodeId: 'f_gw_rech', label: 'Groundwater recharge', quant: '13,000 km³/yr', col: '#1B6CA8', domA: [8.5, heightAt(8.5, -2.5) - CRUST_THICK, -2.5], domB: [8.5, heightAt(8.5, -2.5) - CRUST_THICK - 0.05, -2.5], dirA: [0, -1, 0], dirB: [0, 1, 0] },
		{ id: 'c_baseflow', from: 'm5', subA: 'gw_unconf', fromNode: 'l1_baseflow', to: 'm3', subB: 'sf_fluvial', toNode: 'p_rivers', nodeId: 'l1_baseflow', label: 'Baseflow to river channel', quant: 'Gaining river reach', col: '#165B8F', domA: [1.8, heightAt(1.8, 2.2) - CRUST_THICK, 2.2], domB: [1.8, 0.55, 2.2], dirA: [0, 1, 0], dirB: [0, -1, 0] },
		{ id: 'c_withdrawals', from: 'm3', subA: 'sf_fluvial', fromNode: 'p_rivers', to: 'm4', subB: 'hu_ag', toNode: 'f_ag_use', nodeId: 'f_ag_use', label: 'Surface water withdrawals', quant: 'USGS Circular 1441', col: '#0F766E', domA: [6.6, 0.65, 1.2], domB: [8.4, heightAt(8.4, 2.2) + 0.1, 2.2], dirA: [0, 1, 0.2], dirB: [0, -1, -0.2] },
		{ id: 'c_well_pump', from: 'm5', subA: 'gw_unconf', fromNode: 'l1_well_cone', to: 'm4', subB: 'hu_ag', toNode: 'f_ag_use', nodeId: 'l1_well_cone', label: 'Groundwater well pumping', quant: 'USGS WSP 2220 / C-1441', col: '#0F766E', domA: [11.9, -0.6, 17.55], domB: [11.9, heightAt(11.9, 12.8) + 0.05, 12.8], dirA: [0, 1, 0], dirB: [0, -1, 0] },
		{ id: 'c_return_flow', from: 'm4', subA: 'hu_urban', fromNode: 'l1_return_flow', to: 'm3', subB: 'sf_fluvial', toNode: 'p_rivers', nodeId: 'l1_return_flow', label: 'Dam release & return flows', quant: 'USGS Circular 1441', col: '#0D9488', domA: [-3.4, heightAt(-3.4, 5.4) + 0.05, 5.4], domB: [-3.6, 0.52, 4.7], dirA: [0, -1, 0], dirB: [0, 1, 0] },
		{ id: 'c_stream_ocean', from: 'm3', subA: 'sf_fluvial', fromNode: 'p_rivers', to: 'm6', subB: 'oc_estuary', toNode: 'f_stream_ocean', nodeId: 'f_stream_ocean', label: 'Streamflow to ocean', quant: '46,000 km³/yr', col: '#1D78BA', domA: [-11.5, 0.35, 8.1], domB: [-13.4, 0.30, 8.6], dirA: [-1, 0.25, 0.1], dirB: [1, 0.25, -0.1] },
		{ id: 'c_sgd', from: 'm5', subA: 'gw_conf', fromNode: 'l1_salt_wedge', to: 'm6', subB: 'oc_deep', toNode: 'f_gw_dis', nodeId: 'f_gw_dis', label: 'Groundwater discharge to ocean', quant: '4,500 km³/yr', col: '#0D5D6E', domA: [-13.4, -3.2, 15.5], domB: [-14.8, -3.3, 15.5], dirA: [-1, 0.15, 0], dirB: [1, 0.15, 0] }
	];

	const couplerGroup = new THREE.Group();
	couplerGroup.visible = false;
	scene.add(couplerGroup);

	const couplerCylGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 44, true);
	couplerCylGeo.translate(0, 0.5, 0);
	const portSphereGeo = new THREE.SphereGeometry(0.16, 12, 10);

	const couplerItems = COUPLER_DEFS.map(def => {
		const uP0 = { value: new THREE.Vector3(...def.domA) };
		const uP1 = { value: new THREE.Vector3(...def.domA) };
		const uP2 = { value: new THREE.Vector3(...def.domB) };
		const uP3 = { value: new THREE.Vector3(...def.domB) };
		const uRad = { value: 0.085 };
		const uAlpha = { value: 0.0 };
		const uCol = { value: new THREE.Color(def.col) };

		const cMat = new THREE.ShaderMaterial({
			uniforms: { uTime, uP0, uP1, uP2, uP3, uRad, uAlpha, uCol },
			transparent: true, depthWrite: false, side: THREE.DoubleSide,
			vertexShader: `
				uniform vec3 uP0,uP1,uP2,uP3;
				uniform float uRad;
				varying float vU;
				void main(){
					float u=clamp(position.y,0.0,1.0);
					vU=u;
					float iu=1.0-u;
					vec3 C=iu*iu*iu*uP0 + 3.0*iu*iu*u*uP1 + 3.0*iu*u*u*uP2 + u*u*u*uP3;
					vec3 T=normalize(3.0*iu*iu*(uP1-uP0) + 6.0*iu*u*(uP2-uP1) + 3.0*u*u*(uP3-uP2) + vec3(1e-5,0.0,0.0));
					vec3 ref=abs(T.y)>0.92 ? vec3(1.0,0.0,0.0) : vec3(0.0,1.0,0.0);
					vec3 N=normalize(cross(T,ref));
					vec3 B=cross(T,N);
					float r=uRad*(0.68+0.32*sin(u*3.14159265));
					vec3 wp=C+(N*position.x+B*position.z)*r;
					gl_Position=projectionMatrix*viewMatrix*vec4(wp,1.0);
				}`,
			fragmentShader: `
				uniform float uTime,uAlpha;
				uniform vec3 uCol;
				varying float vU;
				void main(){
					float ph=fract(vU*5.2 - uTime*0.90);
					float pkt=smoothstep(0.10,0.34,ph)*(1.0-smoothstep(0.60,0.88,ph));
					vec3 col=mix(uCol, vec3(1.0), pkt*0.46);
					float env=smoothstep(0.0,0.06,vU)*(1.0-smoothstep(0.94,1.0,vU));
					gl_FragColor=vec4(col, (0.30 + 0.68*pkt)*env*uAlpha);
				}`
		});
		const mesh = new THREE.Mesh(couplerCylGeo, cMat);
		mesh.frustumCulled = false;
		mesh.renderOrder = 14;

		const pMat = new THREE.MeshBasicMaterial({ color: def.col, transparent: true, opacity: 0.85, depthWrite: false });
		const dotA = new THREE.Mesh(portSphereGeo, pMat);
		const dotB = new THREE.Mesh(portSphereGeo, pMat);
		couplerGroup.add(mesh, dotA, dotB);

		return { def, mesh, dotA, dotB, uP0, uP1, uP2, uP3, uRad, uAlpha, uCol, pMat, baseCol: new THREE.Color(def.col) };
	});

	/* ================= 8. CSS2D LABELS, 3D VISUAL REGION CALLOUTS & FOCUS ARCS ================= */
	const labelMap = new Map();
	NODES.forEach(n => {
		const el = document.createElement('div');
		const cls = [
			'wc-lb',
			n.kind === 'pool' ? 'is-pool' : 'is-flux',
			n.vapor ? 'is-vapor' : '',
			n.human ? 'is-human' : '',
			n.level === 1 ? 'is-l1' : 'is-l0'
		].filter(Boolean).join(' ');
		el.className = cls;
		el.dataset.nid = n.id;
		el.dataset.sal = n.sal;
		el.tabIndex = 0;
		el.setAttribute('role', 'button');
		el.setAttribute('aria-label', `${n.kind === 'pool' ? 'Pool' : 'Flux'}: ${n.name}${n.qual ? ' — ' + n.qual : ''}`);

		const l1Chip = n.level === 1 ? '<span class="wc-l1-chip">L1</span>' : '';
		const glyph = n.kind === 'flux' ? (GLYPHS[n.glyph] || GLYPHS.flow) : '';
		const qualHtml = n.qual ? `<span class="wc-qual">${n.qual}</span>` : '';

		el.innerHTML =
			`<span class="wc-lb-role"></span>` +
			`<div class="wc-card">${glyph}<span class="wc-tx"><span class="wc-name">${l1Chip}${n.name}</span>${qualHtml}</span></div>` +
			(n.nostem ? '' : '<i class="wc-stem"></i>');

		const obj = new CSS2DObject(el);
		obj.position.set(n.pos[0], n.pos[1], n.pos[2]);
		obj.center.set(0.5, n.nostem ? 0.5 : 1.0);
		scene.add(obj);
		labelMap.set(n.id, { node: n, el, obj });
	});

	const modBadgeMap = new Map();
	MOD_KEYS.forEach(k => {
		const m = MODULES[k];
		const el = document.createElement('div');
		el.className = 'wc-mod-tag is-hidden';
		el.dataset.modTag = k;
		el.tabIndex = 0;
		el.setAttribute('role', 'button');
		el.setAttribute('aria-label', `Focus and deconstruct ${m.short}`);
		el.innerHTML = `<i class="m-dot"></i><span>${m.short}</span><span class="m-cue">&nearr;</span>`;
		const obj = new CSS2DObject(el);
		obj.position.set(...m.badgeDom);
		obj.center.set(0.5, 0.5);
		scene.add(obj);
		modBadgeMap.set(k, { mod: m, el, obj });
	});

	const focusArcGroup = new THREE.Group();
	scene.add(focusArcGroup);

	const focalRing = new THREE.Mesh(
		new THREE.RingGeometry(0.45, 0.68, 36),
		new THREE.MeshBasicMaterial({ color: '#0F766E', side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false })
	);
	focalRing.rotation.x = -Math.PI / 2;
	focalRing.visible = false;
	scene.add(focalRing);

	function clearFocusArcs() {
		while (focusArcGroup.children.length) {
			const c = focusArcGroup.children.pop();
			if (c.geometry) c.geometry.dispose();
			if (c.material) c.material.dispose();
		}
		focalRing.visible = false;
	}

	function buildArcMesh(pStart, pEnd, hexColor) {
		const a = new THREE.Vector3(...pStart);
		const b = new THREE.Vector3(...pEnd);
		const mid = a.clone().add(b).multiplyScalar(0.5);
		const dist = a.distanceTo(b);
		mid.y += Math.min(5.2, Math.max(1.2, dist * 0.22));
		const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
		const geo = new THREE.TubeGeometry(curve, 40, 0.075, 8, false);
		const matArc = new THREE.ShaderMaterial({
			uniforms: { uTime, uCol: { value: new THREE.Color(hexColor) } },
			transparent: true, depthTest: false,
			vertexShader: `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
			fragmentShader: `
				uniform float uTime;
				uniform vec3 uCol;
				varying vec2 vUv;
				void main(){
					float pulse=smoothstep(0.15,0.55,fract(vUv.x*5.0 - uTime*0.95));
					float alpha=0.28 + 0.64*pulse;
					gl_FragColor=vec4(mix(uCol, vec3(1.0), pulse*0.35), alpha);
				}`
		});
		const m = new THREE.Mesh(geo, matArc);
		m.renderOrder = 20;
		return m;
	}

	/* ================= 9. INTERACTIVE STATE, TWO-STAGE EXPLOSION & UI WIRING ================= */
	const state = {
		archMode: 'coupled',     // 'coupled' | 'exploded'
		isolatedMod: 'all',      // 'all' | 'm1'..'m6'
		subExploded: true,       // Option B: automatically deconstruct selected module internally
		filterKind: 'all',
		filterSal: 'all',
		lodMode: 'auto',
		motion: true,
		selectedId: null,
		customLens: null,
		inspectorOpen: false,
		activeCluster: 'overview',
		pinnedCluster: null
	};

	let explodeProgress = 0.0;
	let explodeAnim = null;
	const subProgress = Object.fromEntries(MOD_KEYS.map(k => [k, 0.0]));
	const pushVec = Object.fromEntries(MOD_KEYS.map(k => [k, [0, 0, 0]]));
	let subAnim = null;
	let flight = null;
	let needsRender = true;

	/* Push non-selected modules ~2 spatial body-lengths clear in the open vertical/diagonal corridor
	   so zero ghost pixels overlap behind the focused module while neighbors stay faintly perceptible around it. */
	const MOD_PUSH_MAP = {
		m1: { m1: [0, 0, 0], m2: [4, -6, -2], m3: [0, -10, 2], m4: [0, -8, 2], m5: [0, -10, 2], m6: [-5, -7, 2] },
		m2: { m1: [-7, 9, 0], m2: [0, 0, 0], m3: [-8, -9, 3], m4: [-10, -5, 5], m5: [-7, -7, 2], m6: [-6, -4, 0] },
		m3: { m1: [0, 11, -2], m2: [7, 9, -3], m3: [0, 0, 0], m4: [2, 18, 4], m5: [0, -11, 3], m6: [-6, -3, 2] },
		m4: { m1: [0, 11, -3], m2: [6, 6, -4], m3: [-3, -14, -4], m4: [0, 0, 0], m5: [-2, -12, -3], m6: [-6, -10, -2] },
		m5: { m1: [0, 14, -3], m2: [6, 12, -3], m3: [-2, 14, -3], m4: [2, 16, 2], m5: [0, 0, 0], m6: [-9, 2, 0] },
		m6: { m1: [8, 6, -2], m2: [10, 5, -2], m3: [9, 3, -2], m4: [10, 6, 2], m5: [9, -5, 2], m6: [0, 0, 0] }
	};
	function computePushTargets(activeModKey) {
		const res = {};
		const tbl = (activeModKey && MOD_PUSH_MAP[activeModKey]) ? MOD_PUSH_MAP[activeModKey] : null;
		MOD_KEYS.forEach(k => {
			res[k] = tbl ? [...tbl[k]] : [0, 0, 0];
		});
		return res;
	}

	function predictedNodePos(n, activeModKey) {
		const p = state.archMode === 'exploded' ? 1.0 : explodeProgress;
		const mOff = MODULES[n.mod].offset;
		const tbl = (activeModKey && activeModKey !== 'all' && MOD_PUSH_MAP[activeModKey]) ? MOD_PUSH_MAP[activeModKey] : null;
		const pv = tbl ? tbl[n.mod] : [0, 0, 0];
		const sp = (activeModKey && n.mod === activeModKey && state.subExploded) ? 1.0 : 0.0;
		const sOff = (n.sub && SUB_OFFSETS[n.sub]) ? SUB_OFFSETS[n.sub] : [0, 0, 0];
		const sx = n.subExtra || [0, 0, 0];
		const ey = (n.expExtraY || 0) * p;
		return new THREE.Vector3(
			n.basePos[0] + mOff[0] * p + pv[0] + (sOff[0] + sx[0]) * sp,
			n.basePos[1] + mOff[1] * p + pv[1] + ey + (sOff[1] + sx[1]) * sp,
			n.basePos[2] + mOff[2] * p + pv[2] + (sOff[2] + sx[2]) * sp
		);
	}

	/* Foreground-Occlusion Zero-Alpha Detector:
	   In L3 sub-deconstruction, modules behind or beside the selected module keep their whisper-faint
	   semi-transparency, whereas any module rotating in front of the selected module's view turns 100% transparent. */
	const MOD_LOCAL_BOUNDS = {
		m1: { base: [-27.0, 26.0, 8.0, 14.8, -15.0, 11.0], sub: [-27.0, 29.5, 6.0, 18.6, -17.0, 13.8] },
		m2: { base: [17.0, 30.0, 0.4, 13.2, -18.0, 2.2], sub: [14.8, 32.2, -1.8, 18.4, -19.4, 3.4] },
		m3: { base: [-14.5, 30.0, -0.6, 8.2, -18.0, 18.0], sub: [-17.8, 30.5, -2.2, 11.6, -20.2, 20.6] },
		m4: { base: [-12.5, 26.8, 0.2, 6.4, -7.5, 14.8], sub: [-15.8, 35.6, -0.4, 9.4, -18.0, 20.0] },
		m5: { base: [-14.0, 30.0, -8.0, 4.5, -18.0, 18.0], sub: [-14.0, 30.0, -13.7, 10.2, -18.8, 18.8] },
		m6: { base: [-30.0, -10.8, -8.0, 0.8, -18.0, 18.0], sub: [-31.6, -8.4, -11.2, 4.0, -18.6, 19.0] }
	};
	const modFrontKeep = Object.fromEntries(MOD_KEYS.map(k => [k, 1.0]));
	const _occCorner = new THREE.Vector3();
	const _occRayDir = new THREE.Vector3();

	function getModWorldBox(modKey, out) {
		const spec = MOD_LOCAL_BOUNDS[modKey];
		const src = (subProgress[modKey] || 0) > 0.1 ? spec.sub : spec.base;
		const gp = MOD_GROUPS[modKey].position;
		out[0] = src[0] + gp.x; out[1] = src[1] + gp.x;
		out[2] = src[2] + gp.y; out[3] = src[3] + gp.y;
		out[4] = src[4] + gp.z; out[5] = src[5] + gp.z;
		return out;
	}

	function projectBoxViewNdc(box, invViewMat, halfTan, aspect, outNdc) {
		let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, dMin = Infinity, dMax = -Infinity;
		for (let ix = 0; ix < 2; ix++) {
			const wx = box[ix];
			for (let iy = 2; iy < 4; iy++) {
				const wy = box[iy];
				for (let iz = 4; iz < 6; iz++) {
					_occCorner.set(wx, wy, box[iz]).applyMatrix4(invViewMat);
					const d = -_occCorner.z;
					if (d < dMin) dMin = d;
					if (d > dMax) dMax = d;
					const dc = Math.max(0.8, d);
					const nx = _occCorner.x / (dc * halfTan * aspect);
					const ny = _occCorner.y / (dc * halfTan);
					if (nx < x0) x0 = nx;
					if (nx > x1) x1 = nx;
					if (ny < y0) y0 = ny;
					if (ny > y1) y1 = ny;
				}
			}
		}
		outNdc[0] = x0; outNdc[1] = x1; outNdc[2] = y0; outNdc[3] = y1; outNdc[4] = dMin; outNdc[5] = dMax;
		return outNdc;
	}

	function rayBoxMidDepth(nx, ny, halfTan, aspect, box) {
		const ox = camera.position.x, oy = camera.position.y, oz = camera.position.z;
		_occRayDir.set(nx * aspect * halfTan, ny * halfTan, -1.0).transformDirection(camera.matrixWorld);
		const dx = _occRayDir.x, dy = _occRayDir.y, dz = _occRayDir.z;
		let tMin = 0.0, tMax = 1e6;
		const axes = [[box[0], box[1], ox, dx], [box[2], box[3], oy, dy], [box[4], box[5], oz, dz]];
		let hit = true;
		for (let i = 0; i < 3; i++) {
			const [lo, hi, o, d] = axes[i];
			if (Math.abs(d) < 1e-6) {
				if (o < lo || o > hi) { hit = false; break; }
			} else {
				let t1 = (lo - o) / d, t2 = (hi - o) / d;
				if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
				if (t1 > tMin) tMin = t1;
				if (t2 < tMax) tMax = t2;
				if (tMin > tMax) { hit = false; break; }
			}
		}
		if (hit && tMax > 0) {
			return 0.5 * (Math.max(0, tMin) + tMax);
		}
		const cx = 0.5 * (box[0] + box[1]), cy = 0.5 * (box[2] + box[3]), cz = 0.5 * (box[4] + box[5]);
		const tProj = Math.max(0, (cx - ox) * dx + (cy - oy) * dy + (cz - oz) * dz);
		const qx = THREE.MathUtils.clamp(ox + dx * tProj, box[0], box[1]);
		const qy = THREE.MathUtils.clamp(oy + dy * tProj, box[2], box[3]);
		const qz = THREE.MathUtils.clamp(oz + dz * tProj, box[4], box[5]);
		return Math.hypot(qx - ox, qy - oy, qz - oz);
	}

	const _boxIso = [0, 0, 0, 0, 0, 0];
	const _boxK = [0, 0, 0, 0, 0, 0];
	const _ndcIso = [0, 0, 0, 0, 0, 0];
	const _ndcK = [0, 0, 0, 0, 0, 0];

	function updateModuleFrontKeep(iso) {
		MOD_KEYS.forEach(k => { modFrontKeep[k] = 1.0; });
		if (!iso || iso === 'all' || !MODULES[iso]) return;

		camera.updateMatrixWorld();
		camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
		const invView = camera.matrixWorldInverse;
		const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
		const aspect = camera.aspect || 1.5;

		getModWorldBox(iso, _boxIso);
		projectBoxViewNdc(_boxIso, invView, halfTan, aspect, _ndcIso);

		MOD_KEYS.forEach(k => {
			if (k === iso) return;
			getModWorldBox(k, _boxK);
			projectBoxViewNdc(_boxK, invView, halfTan, aspect, _ndcK);

			const gapX = Math.max(0, _ndcIso[0] - _ndcK[1], _ndcK[0] - _ndcIso[1]);
			const gapY = Math.max(0, _ndcIso[2] - _ndcK[3], _ndcK[2] - _ndcIso[3]);
			const screenGap = Math.hypot(gapX, gapY);
			let latFactor = 1.0 - ss(0.04, 0.18, screenGap);

			if (_ndcK[4] < 6.5 && _ndcK[4] < _ndcIso[4] - 4.0) {
				modFrontKeep[k] = 0.0;
				return;
			}
			if (latFactor <= 0.001) {
				modFrontKeep[k] = 1.0;
				return;
			}

			const midX = 0.5 * (Math.max(_ndcIso[0], _ndcK[0]) + Math.min(_ndcIso[1], _ndcK[1]));
			const midY = 0.5 * (Math.max(_ndcIso[2], _ndcK[2]) + Math.min(_ndcIso[3], _ndcK[3]));
			const clIsoX = THREE.MathUtils.clamp(midX, _ndcIso[0], _ndcIso[1]);
			const clIsoY = THREE.MathUtils.clamp(midY, _ndcIso[2], _ndcIso[3]);
			const clKX = THREE.MathUtils.clamp(midX, _ndcK[0], _ndcK[1]);
			const clKY = THREE.MathUtils.clamp(midY, _ndcK[2], _ndcK[3]);

			let maxLead = rayBoxMidDepth(clIsoX, clIsoY, halfTan, aspect, _boxIso) - rayBoxMidDepth(clKX, clKY, halfTan, aspect, _boxK);

			const ovX0 = Math.max(_ndcIso[0], _ndcK[0]), ovX1 = Math.min(_ndcIso[1], _ndcK[1]);
			const ovY0 = Math.max(_ndcIso[2], _ndcK[2]), ovY1 = Math.min(_ndcIso[3], _ndcK[3]);
			if (ovX1 > ovX0 && ovY1 > ovY0) {
				for (const [u, v] of [[0.5, 0.5], [0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
					const sx = mix(ovX0, ovX1, u), sy = mix(ovY0, ovY1, v);
					const lead = rayBoxMidDepth(sx, sy, halfTan, aspect, _boxIso) - rayBoxMidDepth(sx, sy, halfTan, aspect, _boxK);
					if (lead > maxLead) maxLead = lead;
				}
			}

			const frontFactor = ss(-1.5, 3.5, maxLead);
			const keep = 1.0 - latFactor * frontFactor;
			modFrontKeep[k] = keep < 0.02 ? 0.0 : keep;
		});
	}

	function syncModuleGhostAlphas() {
		if (state.archMode !== 'exploded' || state.isolatedMod === 'all') {
			MOD_KEYS.forEach(k => {
				modFrontKeep[k] = 1.0;
				setModuleVisualAlpha(k, 1.0);
			});
			return;
		}
		const iso = state.isolatedMod;
		updateModuleFrontKeep(iso);
		const connectedMods = new Set();
		if (state.selectedId && NODE_BY_ID[state.selectedId]) {
			const nb = neighborsOf(state.selectedId);
			nb.upstream.forEach(id => { if (NODE_BY_ID[id]) connectedMods.add(NODE_BY_ID[id].mod); });
			nb.downstream.forEach(id => { if (NODE_BY_ID[id]) connectedMods.add(NODE_BY_ID[id].mod); });
		} else {
			COUPLER_DEFS.forEach(c => {
				if (c.from === iso) connectedMods.add(c.to);
				if (c.to === iso) connectedMods.add(c.from);
			});
		}
		MOD_KEYS.forEach(k => {
			if (k === iso) {
				setModuleVisualAlpha(k, 1.0);
			} else {
				const baseGhost = connectedMods.has(k) ? (state.selectedId ? 0.055 : 0.040) : 0.025;
				setModuleVisualAlpha(k, baseGhost * modFrontKeep[k]);
			}
		});
	}

	const archTag = document.getElementById('cyw-wc-arch-tag');
	const subbarEl = document.getElementById('cyw-wc-subbar');
	const modbarEl = document.getElementById('cyw-wc-modbar');
	const scalePill = document.getElementById('cyw-wc-scale-pill');
	const scaleTag = document.getElementById('cyw-wc-scale-tag');
	const scaleSrc = document.getElementById('cyw-wc-scale-src');
	const legToggle = document.getElementById('cyw-wc-legend-toggle');
	const legCollapse = document.getElementById('cyw-wc-legend-collapse');
	const legPanel = document.getElementById('cyw-wc-legend');
	const advToggle = document.getElementById('cyw-wc-adv-toggle');
	const advDrawer = document.getElementById('cyw-wc-adv-drawer');
	const advPanel = document.getElementById('cyw-wc-adv-panel');
	const advDot = document.getElementById('cyw-wc-adv-dot');
	const lockInd = document.getElementById('cyw-wc-lock-ind');
	const scrollCue = document.getElementById('cyw-wc-scroll-cue');
	const refSection = document.getElementById('cyw-wc-reference');
	const inspectorEl = document.getElementById('cyw-wc-inspector');
	const inspBadges = document.getElementById('cyw-wc-insp-badges');
	const inspTitle = document.getElementById('cyw-wc-insp-title');
	const inspQuant = document.getElementById('cyw-wc-insp-quant');
	const inspBody = document.getElementById('cyw-wc-insp-body');
	const searchInput = document.getElementById('cyw-wc-search');
	const searchResults = document.getElementById('cyw-wc-search-results');

	function setInspectorOpen(open) {
		state.inspectorOpen = Boolean(open);
		if (!inspectorEl) return;
		inspectorEl.hidden = false;
		inspectorEl.classList.toggle('is-closed', !state.inspectorOpen);
		inspectorEl.setAttribute('aria-hidden', String(!state.inspectorOpen));
	}

	function syncAdvancedDot() {
		if (!advDot) return;
		const modified = state.filterKind !== 'all' || state.filterSal !== 'all' || state.lodMode !== 'auto' || !state.motion;
		advDot.hidden = !modified;
	}

	const getExpCamPose = () => ({
		pos: EXP_CAM_POS,
		tgt: EXP_CAM_TGT
	});

	function getCanonicalModeCenter() {
		if (state.archMode === 'exploded') {
			if (state.isolatedMod !== 'all' && MODULES[state.isolatedMod]) {
				return MODULES[state.isolatedMod].camTgt;
			}
			return EXP_CAM_TGT;
		}
		return CAM_TGT;
	}

	function restoreCanonicalPivot() {
		flight = null;
		controls.setOrbitPivot(getCanonicalModeCenter(), true);
	}

	function abortFlight() {
		if (!flight) return;
		const endPivot = flight.pivot;
		flight = null;
		if (endPivot && state.selectedId) {
			controls.setOrbitPivot(endPivot);
		}
	}

	function flyCameraTo(targetPos, targetLook, durationMs = 780, finalPivot = null) {
		const curLook = controls.getLookTarget();
		controls.stopDamping();
		controls.clearLookOffset();
		controls.target.copy(curLook);
		flight = {
			t0: performance.now(),
			dur: durationMs,
			p0: camera.position.clone(),
			p1: targetPos.clone(),
			l0: curLook,
			l1: targetLook.clone(),
			pivot: finalPivot ? finalPivot.clone() : null
		};
		needsRender = true;
	}

	const _dirTmpA = new THREE.Vector3();
	const _dirTmpB = new THREE.Vector3();

	function applyAllExplosionTransforms() {
		const p = explodeProgress;
		uExplode.value = p;
		const showInternal = p > 0.003;
		for (let i = 0; i < internalCutMeshes.length; i++) {
			internalCutMeshes[i].visible = showInternal;
		}
		if (m1FrameObj) {
			m1FrameObj.visible = showInternal && (subProgress.m1 < 0.06);
		}

		// Swap M5 & M6 intact shells <-> stratified 3D sub-volumes cleanly
		const m5Split = subProgress.m5 >= 0.006;
		m5IntactGrp.visible = !m5Split;
		m5StratGrp.visible = m5Split;

		const m6Split = subProgress.m6 >= 0.006;
		m6IntactGrp.visible = !m6Split;
		m6StratGrp.visible = m6Split;

		['m1', 'm2', 'm3'].forEach(mk => {
			const vis = subProgress[mk] >= 0.012;
			subOnlyMeshes[mk].forEach(obj => { obj.visible = vis; });
		});

		MOD_KEYS.forEach(k => {
			const off = MODULES[k].offset;
			const pv = pushVec[k];
			MOD_GROUPS[k].position.set(off[0] * p + pv[0], off[1] * p + pv[1], off[2] * p + pv[2]);
			const mb = modBadgeMap.get(k);
			if (mb) {
				mb.obj.position.set(
					MODULES[k].badgeDom[0] + off[0] * p + pv[0],
					MODULES[k].badgeDom[1] + off[1] * p + pv[1],
					MODULES[k].badgeDom[2] + off[2] * p + pv[2]
				);
			}
		});

		Object.entries(SUB_TO_MOD).forEach(([sk, mk]) => {
			const sp = subProgress[mk];
			const so = SUB_OFFSETS[sk];
			SUB_GROUPS[sk].position.set(so[0] * sp, so[1] * sp, so[2] * sp);
		});

		NODES.forEach(n => {
			const mOff = MODULES[n.mod].offset;
			const pv = pushVec[n.mod];
			const sp = subProgress[n.mod] || 0;
			const sOff = (n.sub && SUB_OFFSETS[n.sub]) ? SUB_OFFSETS[n.sub] : [0, 0, 0];
			const sx = n.subExtra || [0, 0, 0];
			const ey = (n.expExtraY || 0) * p;
			n.pos[0] = n.basePos[0] + mOff[0] * p + pv[0] + (sOff[0] + sx[0]) * sp;
			n.pos[1] = n.basePos[1] + mOff[1] * p + pv[1] + ey + (sOff[1] + sx[1]) * sp;
			n.pos[2] = n.basePos[2] + mOff[2] * p + pv[2] + (sOff[2] + sx[2]) * sp;
			const entry = labelMap.get(n.id);
			if (entry) entry.obj.position.set(n.pos[0], n.pos[1], n.pos[2]);
		});

		syncCouplers();
		if (state.selectedId || state.customLens) rebuildFocusArcs();
		renderer.shadowMap.needsUpdate = true;
		needsRender = true;
	}

	function syncCouplers() {
		const p = explodeProgress;
		const showCouplers = (p > 0.02) && (state.filterKind !== 'pool');
		couplerGroup.visible = showCouplers;
		if (!showCouplers) return;

		const iso = state.isolatedMod;
		const fade = ss(0.02, 0.35, p);

		couplerItems.forEach(item => {
			const { def, mesh, dotA, dotB, uP0, uP1, uP2, uP3, uRad, uAlpha, uCol, pMat, baseCol } = item;
			const connected = (iso === 'all') || (def.from === iso) || (def.to === iso);
			mesh.visible = connected;
			dotA.visible = connected;
			dotB.visible = connected;
			if (!connected) return;

			const offA = MODULES[def.from].offset, pvA = pushVec[def.from], spA = subProgress[def.from] || 0, sOffA = SUB_OFFSETS[def.subA] || [0, 0, 0];
			const offB = MODULES[def.to].offset, pvB = pushVec[def.to], spB = subProgress[def.to] || 0, sOffB = SUB_OFFSETS[def.subB] || [0, 0, 0];

			uP0.value.set(
				def.domA[0] + offA[0] * p + pvA[0] + sOffA[0] * spA,
				def.domA[1] + offA[1] * p + pvA[1] + sOffA[1] * spA,
				def.domA[2] + offA[2] * p + pvA[2] + sOffA[2] * spA
			);
			uP3.value.set(
				def.domB[0] + offB[0] * p + pvB[0] + sOffB[0] * spB,
				def.domB[1] + offB[1] * p + pvB[1] + sOffB[1] * spB,
				def.domB[2] + offB[2] * p + pvB[2] + sOffB[2] * spB
			);

			const span = Math.min(13.5, Math.max(1.0, uP0.value.distanceTo(uP3.value) * 0.32));
			_dirTmpA.set(...def.dirA).normalize().multiplyScalar(span);
			_dirTmpB.set(...def.dirB).normalize().multiplyScalar(span);
			uP1.value.copy(uP0.value).add(_dirTmpA);
			uP2.value.copy(uP3.value).add(_dirTmpB);

			dotA.position.copy(uP0.value);
			dotB.position.copy(uP3.value);

			if (iso === 'all') {
				uRad.value = 0.095;
				uAlpha.value = 0.58 * fade;
				uCol.value.copy(baseCol);
				pMat.color.copy(baseCol);
				pMat.opacity = 0.75 * fade;
			} else {
				const fgKeep = Math.min(modFrontKeep[def.from] ?? 1.0, modFrontKeep[def.to] ?? 1.0);
				if (fgKeep <= 0.02) {
					mesh.visible = false;
					dotA.visible = false;
					dotB.visible = false;
					return;
				}
				const subAlpha = (state.selectedId ? 0.07 : 0.18) * fgKeep;
				uRad.value = 0.075;
				uAlpha.value = subAlpha * fade;
				const highlightHex = def.to === iso ? (def.col === '#D97828' ? '#D97828' : '#1D78BA') : '#0F766E';
				uCol.value.set(highlightHex);
				pMat.color.set(highlightHex);
				pMat.opacity = (subAlpha + 0.04 * fgKeep) * fade;
			}
		});
	}

	function syncModuleBadges() {
		const showOverviewBadges = (state.archMode === 'exploded') && (explodeProgress > 0.32) && (state.isolatedMod === 'all');
		MOD_KEYS.forEach(k => {
			const mb = modBadgeMap.get(k);
			if (!mb) return;
			mb.el.classList.toggle('is-hidden', !showOverviewBadges);
		});
	}

	/* Viewport Solid-Angle & Occlusion-Aware Block Surface Raycaster */
	const _rayOrigin = new THREE.Vector3();
	const _rayDir = new THREE.Vector3();
	const _projVec = new THREE.Vector3();
	const SUBSYSTEM_KEYS = ['cryosphere', 'watershed', 'human_use', 'groundwater', 'coastal_ocean'];
	const PROBE_OFFSETS = [];
	for (const gy of [-0.66, -0.34, -0.04, 0.24, 0.50]) {
		for (const gx of [-0.60, -0.30, 0.0, 0.30, 0.60]) {
			PROBE_OFFSETS.push([gx, gy, Math.exp(-(gx * gx * 1.45 + gy * gy * 1.10))]);
		}
	}

	function raycastBlockSurface(ox, oy, oz, dx, dy, dz) {
		let bestWall = null;
		const checkPlaneZ = (zPlane, nz) => {
			if ((oz - zPlane) * dz >= -1e-5) return;
			const t = (zPlane - oz) / dz;
			if (t <= 0) return;
			const x = ox + dx * t, y = oy + dy * t;
			if (x >= X0 && x <= X1) {
				const top = Math.max(heightAt(x, zPlane), SEA) + 0.12;
				if (y >= YB - 0.25 && y <= top && (!bestWall || t < bestWall.t)) {
					bestWall = { t, x, y, z: zPlane, surface: zPlane > 0 ? 'front_wall' : 'back_wall', cosInc: Math.abs(dz * nz) };
				}
			}
		};
		const checkPlaneX = (xPlane, nx) => {
			if ((ox - xPlane) * dx >= -1e-5) return;
			const t = (xPlane - ox) / dx;
			if (t <= 0) return;
			const z = oz + dz * t, y = oy + dy * t;
			if (z >= Z0 && z <= Z1) {
				const top = Math.max(heightAt(xPlane, z), SEA) + 0.12;
				if (y >= YB - 0.25 && y <= top && (!bestWall || t < bestWall.t)) {
					bestWall = { t, x: xPlane, y, z, surface: xPlane < 0 ? 'left_wall' : 'right_wall', cosInc: Math.abs(dx * nx) };
				}
			}
		};

		if (oz > Z1) checkPlaneZ(Z1, 1);
		if (oz < Z0) checkPlaneZ(Z0, -1);
		if (ox < X0) checkPlaneX(X0, -1);
		if (ox > X1) checkPlaneX(X1, 1);
		if (bestWall) return bestWall;

		let tMin = 0.2, tMax = 240;
		const slab = [[X0, X1, ox, dx], [-2.0, 15.5, oy, dy], [Z0, Z1, oz, dz]];
		for (let i = 0; i < 3; i++) {
			const [lo, hi, o, d] = slab[i];
			if (Math.abs(d) < 1e-6) {
				if (o < lo || o > hi) return null;
			} else {
				let t1 = (lo - o) / d, t2 = (hi - o) / d;
				if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
				if (t1 > tMin) tMin = t1;
				if (t2 < tMax) tMax = t2;
				if (tMin > tMax) return null;
			}
		}

		const steps = 28;
		let prevT = tMin;
		for (let i = 1; i <= steps; i++) {
			const t = tMin + (tMax - tMin) * (i / steps);
			const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
			if (x < X0 || x > X1 || z < Z0 || z > Z1) { prevT = t; continue; }
			if (y <= Math.max(heightAt(x, z), SEA)) {
				let a = prevT, b = t;
				for (let k = 0; k < 4; k++) {
					const m = 0.5 * (a + b);
					if (oy + dy * m <= Math.max(heightAt(ox + dx * m, oz + dz * m), SEA)) b = m; else a = m;
				}
				const th = 0.5 * (a + b);
				const hx = ox + dx * th, hy = oy + dy * th, hz = oz + dz * th;
				let nx = 0, ny = 1, nz = 0;
				if (hy > SEA + 0.05) {
					const gx = heightAt(hx + 0.4, hz) - heightAt(hx - 0.4, hz);
					const gz = heightAt(hx, hz + 0.4) - heightAt(hx, hz - 0.4);
					const invL = 1 / Math.hypot(-gx, 0.8, -gz);
					nx = -gx * invL; ny = 0.8 * invL; nz = -gz * invL;
				}
				const cosInc = Math.max(0.05, -(dx * nx + dy * ny + dz * nz));
				return { t: th, x: hx, y: hy, z: hz, surface: 'top_surface', cosInc };
			}
			prevT = t;
		}
		return null;
	}

	function classifySurfaceHit(hit) {
		if (hit.surface === 'front_wall') return hit.x >= -10.5 ? 'groundwater' : 'coastal_ocean';
		if (hit.surface === 'left_wall') return 'coastal_ocean';
		if (hit.surface === 'right_wall') return hit.z > 3.5 ? 'groundwater' : 'cryosphere';
		if (hit.surface === 'back_wall') return hit.x > 8.0 ? 'cryosphere' : 'watershed';

		const cx = coastX(hit.z);
		if (hit.x < cx + 2.2) return 'coastal_ocean';
		if ((hit.x > 13.5 && hit.z < 2.2 && hit.y > 2.9) || hit.y > 5.0) return 'cryosphere';
		if (hit.z > 1.4) return 'human_use';
		return 'watershed';
	}

	function getUnobstructedNdcWindow() {
		const sw = Math.max(320, stageEl.clientWidth || window.innerWidth);
		let leftPx = 0;
		let rightPx = sw;
		if (sw > 900) {
			if (legPanel && !legPanel.classList.contains('is-collapsed')) {
				leftPx = Math.min(sw * 0.42, legPanel.offsetWidth + 24);
			}
			if (inspectorEl && state.inspectorOpen && !inspectorEl.classList.contains('is-closed')) {
				rightPx = Math.max(sw * 0.52, sw - inspectorEl.offsetWidth - 24);
			}
		}
		const cxNdc = ((leftPx + rightPx) / sw) - 1.0;
		const spanScale = Math.max(0.45, (rightPx - leftPx) / sw);
		return { cxNdc, spanScale };
	}

	function computeScaleState() {
		const revealedClusters = new Set();
		let nearestCluster = 'overview';

		if (state.archMode === 'exploded') {
			if (state.lodMode === 'all') {
				SUBSYSTEM_KEYS.forEach(k => revealedClusters.add(k));
				nearestCluster = 'all';
			} else if (state.isolatedMod !== 'all' && state.lodMode !== 'l0') {
				SUBSYSTEM_KEYS.forEach(k => revealedClusters.add(k));
				nearestCluster = 'isolated';
			}
			if (scaleTag) {
				if (state.isolatedMod !== 'all' && MODULES[state.isolatedMod]) {
					scaleTag.textContent = state.lodMode === 'l0' ? 'L0 Only' : 'L0 + L1 Detail';
				} else if (state.lodMode === 'all') {
					scaleTag.textContent = 'L0 + L1 Expanded';
				} else if (state.lodMode === 'l0') {
					scaleTag.textContent = 'Exploded L0';
				} else {
					scaleTag.textContent = 'Region Overview';
				}
			}
			return revealedClusters;
		}

		if (state.lodMode === 'all') {
			SUBSYSTEM_KEYS.forEach(k => revealedClusters.add(k));
			nearestCluster = 'all';
		} else if (state.lodMode === 'auto') {
			camera.updateMatrixWorld();
			_rayOrigin.copy(camera.position);
			const { cxNdc, spanScale } = getUnobstructedNdcWindow();

			const scores = { cryosphere: 0, watershed: 0, human_use: 0, groundwater: 0, coastal_ocean: 0 };
			let weightedDistNum = 0;
			let weightedDistDen = 0;

			for (let i = 0; i < PROBE_OFFSETS.length; i++) {
				const [gx, gy, wScreen] = PROBE_OFFSETS[i];
				const ndcX = THREE.MathUtils.clamp(cxNdc + gx * spanScale, -0.92, 0.92);
				const ndcY = gy;
				_rayDir.set(ndcX, ndcY, 0.5).unproject(camera).sub(_rayOrigin).normalize();

				const hit = raycastBlockSurface(_rayOrigin.x, _rayOrigin.y, _rayOrigin.z, _rayDir.x, _rayDir.y, _rayDir.z);
				if (!hit) continue;

				const clKey = classifySurfaceHit(hit);
				const cutawayDensity = (hit.surface === 'front_wall' || hit.surface === 'left_wall') ? 2.25 : 1.0;
				const distFactor = 36.0 / Math.max(12.0, hit.t);
				const w = wScreen * Math.pow(hit.cosInc, 1.35) * (distFactor * distFactor) * cutawayDensity;

				scores[clKey] += w;
				weightedDistNum += hit.t * w;
				weightedDistDen += w;
			}

			const effDist = weightedDistDen > 0.02 ? (weightedDistNum / weightedDistDen) : 999;
			const wasOverview = (state.activeCluster === 'overview');
			const distThreshold = wasOverview ? 55.0 : 60.5;
			const prevPinned = state.pinnedCluster;

			if (flight && state.pinnedCluster) {
				nearestCluster = state.pinnedCluster;
			} else if (effDist < distThreshold) {
				let bestKey = 'overview';
				let bestVal = 0;
				for (const k of SUBSYSTEM_KEYS) {
					if (scores[k] > bestVal) { bestVal = scores[k]; bestKey = k; }
				}
				const cur = state.pinnedCluster || (state.activeCluster !== 'overview' ? state.activeCluster : null);
				if (cur && scores[cur] > 0) {
					const margin = state.pinnedCluster ? 1.32 : 1.18;
					if (bestKey !== cur && bestVal < scores[cur] * margin) {
						bestKey = cur;
					} else if (bestKey !== cur) {
						state.pinnedCluster = null;
					}
				}
				nearestCluster = bestKey;
			} else {
				state.pinnedCluster = null;
				nearestCluster = 'overview';
			}

			if (prevPinned && !state.pinnedCluster && !flight && !state.selectedId && !state.customLens) {
				controls.setOrbitPivot(CAM_TGT, true);
			}

			if (nearestCluster !== 'overview') revealedClusters.add(nearestCluster);
		}

		if (state.selectedId && NODE_BY_ID[state.selectedId] && NODE_BY_ID[state.selectedId].level === 1) {
			const cKey = NODE_BY_ID[state.selectedId].cluster;
			revealedClusters.add(cKey);
			if (nearestCluster === 'overview') nearestCluster = cKey;
		}

		if (scaleTag) {
			if (nearestCluster === 'all') scaleTag.textContent = 'L0 + L1 Expanded';
			else if (nearestCluster !== 'overview' && CLUSTERS[nearestCluster]) scaleTag.textContent = CLUSTERS[nearestCluster].title;
			else scaleTag.textContent = 'L0 Overview';
		}
		if (scalePill) scalePill.classList.toggle('is-l1', nearestCluster !== 'overview');
		if (scaleSrc) {
			scaleSrc.textContent = (nearestCluster !== 'overview' && CLUSTERS[nearestCluster])
				? CLUSTERS[nearestCluster].source
				: 'USGS Water Science School (2022)';
		}

		const activeBtnKey = (nearestCluster === 'all') ? 'overview' : nearestCluster;
		if (state.activeCluster !== activeBtnKey) {
			state.activeCluster = activeBtnKey;
			document.querySelectorAll('#cyw-wc-subbar .cyw-wc-subbtn').forEach(btn => {
				btn.classList.toggle('is-active', btn.dataset.cluster === activeBtnKey);
			});
		}

		return revealedClusters;
	}

	function isNodeOccluded3D(n, camX, camY, camZ) {
		if ((subProgress[n.mod] || 0) > 0.25) return false;
		if (explodeProgress > 0.05 && (n.mod === 'm1' || n.mod === 'm4')) return false;
		const off = MODULES[n.mod].offset;
		const pv = pushVec[n.mod];
		const lCamX = camX - off[0] * explodeProgress - pv[0];
		const lCamY = camY - off[1] * explodeProgress - pv[1];
		const lCamZ = camZ - off[2] * explodeProgress - pv[2];
		const bPos = n.basePos;

		if (bPos[2] > 17.8) {
			if (lCamZ < 18.35) return true;
			const dz = lCamZ - bPos[2];
			const distWall = Math.hypot(lCamX - bPos[0], lCamY - bPos[1], dz);
			return (dz / Math.max(0.01, distWall)) < 0.08;
		}
		if (bPos[0] < -29.8) {
			if (lCamX > -30.35) return true;
			const dx = bPos[0] - lCamX;
			const distWall = Math.hypot(dx, lCamY - bPos[1], lCamZ - bPos[2]);
			return (dx / Math.max(0.01, distWall)) < 0.08;
		}
		if (bPos[0] > 29.8) {
			if (lCamX < 30.35) return true;
			const dx = lCamX - bPos[0];
			const distWall = Math.hypot(dx, lCamY - bPos[1], lCamZ - bPos[2]);
			return (dx / Math.max(0.01, distWall)) < 0.08;
		}

		const px = bPos[0];
		const py = bPos[1] + (n.nostem ? 0.12 : 0.48);
		const pz = bPos[2];
		const vx = lCamX - px, vy = lCamY - py, vz = lCamZ - pz;
		const dist = Math.hypot(vx, vy, vz);
		if (dist < 1e-3) return false;

		let loX = X0, hiX = X1, loZ = Z0, hiZ = Z1;
		if (explodeProgress > 0.1) {
			if (n.mod === 'm2') { loX = 17.0; loZ = Z0; hiZ = 2.2; }
			else if (n.mod === 'm6') { hiX = -10.5; }
			else if (n.mod === 'm3' || n.mod === 'm5') { loX = -14.5; }
		}

		let u0 = Math.min(0.45, 1.6 / dist);
		let u1 = 0.98;
		const clipAxis = (p, v, lo, hi) => {
			if (Math.abs(v) < 1e-6) return (p >= lo && p <= hi);
			let t1 = (lo - p) / v, t2 = (hi - p) / v;
			if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
			if (t1 > u0) u0 = t1;
			if (t2 < u1) u1 = t2;
			return u0 <= u1;
		};
		if (!clipAxis(px, vx, loX, hiX) || !clipAxis(pz, vz, loZ, hiZ)) return false;

		const steps = 20;
		for (let i = 0; i <= steps; i++) {
			const u = u0 + (u1 - u0) * (i / steps);
			const sx = px + vx * u, sy = py + vy * u, sz = pz + vz * u;
			if (explodeProgress > 0.1 && n.mod === 'm3' && sx >= 17.0 && sz <= 2.2) continue;
			const surfY = Math.max(heightAt(sx, sz), SEA);
			if (sy < surfY - 0.16 && sy > YB) return true;
		}
		return false;
	}

	function syncLabelsAndTopology() {
		camera.updateMatrixWorld();
		camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
		syncModuleGhostAlphas();
		if (state.archMode === 'exploded' && state.isolatedMod !== 'all') {
			syncCouplers();
		}
		const revealedClusters = computeScaleState();
		syncModuleBadges();

		const camX = camera.position.x, camY = camera.position.y, camZ = camera.position.z;
		const isoMod = (state.archMode === 'exploded') ? state.isolatedMod : 'all';

		let focalSet = new Set(), upSet = new Set(), downSet = new Set();
		let hasFocus = false;

		if (state.customLens) {
			hasFocus = true;
			(state.customLens.primaryNodes || []).forEach(id => focalSet.add(id));
			(state.customLens.upstreamNodes || []).forEach(id => upSet.add(id));
			(state.customLens.downstreamNodes || []).forEach(id => downSet.add(id));
		} else if (state.selectedId && NODE_BY_ID[state.selectedId]) {
			hasFocus = true;
			focalSet.add(state.selectedId);
			const nb = neighborsOf(state.selectedId);
			const allowAllExpL1 = (state.archMode === 'exploded' && state.lodMode !== 'l0');
			nb.upstream.forEach(id => {
				const u = NODE_BY_ID[id];
				if (u && (u.level === 0 || allowAllExpL1 || revealedClusters.has(u.cluster) || (u.alsoCluster && revealedClusters.has(u.alsoCluster)))) upSet.add(id);
			});
			nb.downstream.forEach(id => {
				const d = NODE_BY_ID[id];
				if (d && (d.level === 0 || allowAllExpL1 || revealedClusters.has(d.cluster) || (d.alsoCluster && revealedClusters.has(d.alsoCluster)))) downSet.add(id);
			});
		}

		NODES.forEach(n => {
			const { el } = labelMap.get(n.id);
			const isFocal = focalSet.has(n.id);
			const isUp = !isFocal && upSet.has(n.id);
			const isDown = !isFocal && !isUp && downSet.has(n.id);
			const inFocusNeighborhood = isFocal || isUp || isDown;
			const isCrossModuleNb = (isoMod !== 'all') && (n.mod !== isoMod) && (isUp || isDown);
			const fgBlockedCross = isCrossModuleNb && ((modFrontKeep[n.mod] ?? 1.0) < 0.25);

			const inRevealedCluster = revealedClusters.has(n.cluster) || Boolean(n.alsoCluster && revealedClusters.has(n.alsoCluster));
			const inIsolatedModule = (isoMod === 'all') || (n.mod === isoMod);

			_projVec.set(n.pos[0], n.pos[1], n.pos[2]).project(camera);
			const behindCam = _projVec.z > 1.0;

			let scaleVisible;
			if (state.archMode === 'exploded' && isoMod === 'all' && state.lodMode === 'auto') {
				scaleVisible = !behindCam && inFocusNeighborhood;
			} else if (isoMod !== 'all') {
				const levelOk = (state.lodMode === 'l0') ? (n.level === 0) : true;
				scaleVisible = !behindCam && !fgBlockedCross && ((inIsolatedModule && levelOk) || inFocusNeighborhood);
			} else {
				scaleVisible = !behindCam && ((n.level === 0) || inRevealedCluster || inFocusNeighborhood);
			}
			el.classList.toggle('is-hidden-scale', !scaleVisible);

			const occluded = scaleVisible && !isFocal && !isCrossModuleNb && isNodeOccluded3D(n, camX, camY, camZ);
			el.classList.toggle('is-occluded', occluded);

			let filterMatch = true;
			if (state.filterKind === 'pool') filterMatch = (n.kind === 'pool');
			else if (state.filterKind === 'flux') filterMatch = (n.kind === 'flux');
			else if (state.filterKind === 'human') filterMatch = Boolean(n.human);

			if (filterMatch && state.filterSal !== 'all') {
				filterMatch = (n.sal === state.filterSal);
			}
			const filterHidden = !filterMatch && !inFocusNeighborhood;
			el.classList.toggle('is-hidden-filter', filterHidden);

			const inFocusedSubsystem = (state.archMode === 'coupled' && state.activeCluster !== 'overview' && state.lodMode === 'auto')
				? (n.cluster === state.activeCluster || n.alsoCluster === state.activeCluster)
				: true;
			el.classList.toggle('is-focal', isFocal);
			el.classList.toggle('is-upstream', isUp);
			el.classList.toggle('is-downstream', isDown);
			el.classList.toggle('is-cross-nb', isCrossModuleNb);
			el.classList.toggle('is-dim', hasFocus && !inFocusNeighborhood);
			el.classList.toggle('is-peripheral', !hasFocus && !inFocusedSubsystem && !isCrossModuleNb);

			const roleEl = el.querySelector('.wc-lb-role');
			if (roleEl) {
				if (isFocal) roleEl.textContent = n.kind === 'pool' ? 'Focal Pool' : 'Focal Flux';
				else if (isUp) roleEl.textContent = '← Upstream';
				else if (isDown) roleEl.textContent = '→ Downstream';
				else roleEl.textContent = '';
			}
		});

		needsRender = true;
	}

	function rebuildFocusArcs() {
		clearFocusArcs();
		if (state.customLens) {
			const pri = (state.customLens.primaryNodes || []).map(id => NODE_BY_ID[id]).filter(Boolean);
			if (pri[0]) {
				focalRing.position.set(pri[0].pos[0], pri[0].pos[1] + 0.06, pri[0].pos[2]);
				focalRing.visible = true;
				(state.customLens.upstreamNodes || []).forEach(uid => {
					if (NODE_BY_ID[uid]) focusArcGroup.add(buildArcMesh(NODE_BY_ID[uid].pos, pri[0].pos, '#1D78BA'));
				});
				(state.customLens.downstreamNodes || []).forEach(did => {
					if (NODE_BY_ID[did]) focusArcGroup.add(buildArcMesh(pri[0].pos, NODE_BY_ID[did].pos, '#0F766E'));
				});
			}
			return;
		}

		if (!state.selectedId || !NODE_BY_ID[state.selectedId]) return;
		const sel = NODE_BY_ID[state.selectedId];
		focalRing.position.set(sel.pos[0], sel.pos[1] + 0.06, sel.pos[2]);
		focalRing.visible = true;

		const revealed = computeScaleState();
		const allowAllExpL1 = (state.archMode === 'exploded' && state.lodMode !== 'l0');
		const nb = neighborsOf(sel.id);
		nb.upstream.forEach(uid => {
			const u = NODE_BY_ID[uid];
			if (u && (u.level === 0 || allowAllExpL1 || revealed.has(u.cluster) || (u.alsoCluster && revealed.has(u.alsoCluster)) || state.isolatedMod !== 'all')) {
				focusArcGroup.add(buildArcMesh(u.pos, sel.pos, '#1D78BA'));
			}
		});
		nb.downstream.forEach(did => {
			const d = NODE_BY_ID[did];
			if (d && (d.level === 0 || allowAllExpL1 || revealed.has(d.cluster) || (d.alsoCluster && revealed.has(d.alsoCluster)) || state.isolatedMod !== 'all')) {
				focusArcGroup.add(buildArcMesh(sel.pos, d.pos, '#0F766E'));
			}
		});
	}

	/* Authoritative USGS (2022) & Abbott et al. (2019) Quantitative Bar Metadata for Left Inspector */
	const NODE_QUANT = {
		// 15 Canonical Pools (km³, Log10 [3.0 .. 9.25])
		p_ocean_deep: { best: 1206000000, min: 1100000000, max: 1300000000, val: '1,206,000,000 km³', range: '1.1B – 1.3B km³' },
		p_ocean_mix: { best: 134000000, min: 90000000, max: 170000000, val: '134,000,000 km³', range: '90M – 170M km³' },
		p_glacier: { best: 25800000, min: 24060000, max: 29200000, val: '25,800,000 km³', range: '24.06M – 29.2M km³' },
		p_gw: { best: 22600000, min: 8060000, max: 23400000, val: '22,600,000 km³', range: '8.06M – 23.4M km³' },
		p_permafrost: { best: 207000, min: 22000, max: 300000, val: '207,000 km³', range: '22,000 – 300,000 km³' },
		p_lake_fresh: { best: 108000, min: 91000, max: 125000, val: '108,000 km³', range: '91,000 – 125,000 km³' },
		p_lake_saline: { best: 94700, min: 85400, max: 104000, val: '94,700 km³', range: '85,400 – 104,000 km³' },
		p_soil: { best: 54100, min: 16500, max: 122000, val: '54,100 km³', range: '16,500 – 122,000 km³' },
		p_wet_fresh: { best: 14100, min: 11000, max: 17000, val: '14,100 km³*', range: '11,000 – 17,000 (all wetlands)' },
		p_wet_brack: { best: 14100, min: 11000, max: 17000, val: '14,100 km³*', range: '11,000 – 17,000 (all wetlands)' },
		p_reservoirs: { best: 10800, min: 7000, max: 15000, val: '10,800 km³', range: '7,000 – 15,000 km³' },
		p_atm_ocean: { best: 10000, min: 8000, max: 12000, val: '10,000 km³', range: '8,000 – 12,000 km³' },
		p_atm_land: { best: 3000, min: 2700, max: 3300, val: '3,000 km³', range: '2,700 – 3,300 km³' },
		p_snow: { best: 2900, min: 2600, max: 3500, val: '2,900 km³', range: '2,600 – 3,500 km³' },
		p_rivers: { best: 1900, min: 1250, max: 2120, val: '1,900 km³', range: '1,250 – 2,120 km³' },
		// 14 Quantified Fluxes (km³/yr, Log10 [2.0 .. 5.85])
		f_evap_ocean: { best: 420500, min: 350000, max: 510000, val: '420,500 km³/yr', range: '350,000 – 510,000' },
		f_prec_ocean: { best: 380500, min: 320000, max: 460000, val: '380,500 km³/yr', range: '320,000 – 460,000' },
		f_prec_land: { best: 110600, min: 99000, max: 120000, val: '110,600 km³/yr', range: '99,000 – 120,000' },
		f_et: { best: 68900, min: 62000, max: 75000, val: '68,900 km³/yr', range: '62,000 – 75,000' },
		f_trans: { best: 46000, min: 35000, max: 50000, val: '46,000 km³/yr', range: '35,000 – 50,000' },
		f_stream_ocean: { best: 46000, min: 36000, max: 56000, val: '46,000 km³/yr', range: '36,000 – 56,000' },
		f_gw_rech: { best: 13000, min: 12000, max: 25000, val: '13,000 km³/yr', range: '12,000 – 25,000' },
		f_ag_use: { best: 10840, min: 7850, max: 12000, val: '10,840 km³/yr', range: '7,850 – 12,000' },
		f_grazing_use: { best: 10000, min: 8200, max: 14000, val: '10,000 km³/yr', range: '8,200 – 14,000' },
		f_gw_dis: { best: 4500, min: 100, max: 6500, val: '4,500 km³/yr', range: '100 – 6,500' },
		f_ind_use: { best: 1130, min: 840, max: 1390, val: '1,130 km³/yr', range: '840 – 1,390' },
		f_stream_closed: { best: 800, min: 600, max: 1100, val: '800 km³/yr', range: '600 – 1,100' },
		f_muni_use: { best: 590, min: 380, max: 680, val: '590 km³/yr*', range: '380 – 680 (muni. & dom.)' },
		f_dom_use: { best: 590, min: 380, max: 680, val: '590 km³/yr*', range: '380 – 680 (muni. & dom.)' }
	};

	const MOD_QUANT_BARS = {
		m1: {
			val: '~13,000 km³', sub: 'Global Atmospheric Moisture',
			segs: [{ w: 76.9, c: '#1D78BA', t: 'Over Ocean: 10,000 km³' }, { w: 23.1, c: '#67AEE0', t: 'Over Land: 3,000 km³' }],
			foot: 'Ocean 10,000 km³ (77%) · Land 3,000 km³ (23%)'
		},
		m2: {
			val: '~26,009,900 km³', sub: '~69% of Earth’s Freshwater',
			logPct: 70.6, c: '#2B83C6',
			foot: 'Glaciers & Ice 25.8M · Permafrost 207k · Snowpack 2.9k km³'
		},
		m3: {
			val: '~218,700 km³', sub: 'Surface Basin Storage',
			segs: [{ w: 49.4, c: '#1D78BA', t: 'Fresh Lakes: 108,000 km³' }, { w: 43.3, c: '#0D5D6E', t: 'Saline Lakes: 94,700 km³' }, { w: 7.3, c: '#0F766E', t: 'Wetlands & Rivers: 16,000 km³' }],
			foot: 'Fresh Lakes 108k · Saline Lakes 94.7k · Wetlands/Rivers 16k km³'
		},
		m4: {
			val: '~22,560 km³/yr', sub: 'Human Use (+10,800 km³ Reservoirs)',
			segs: [{ w: 48.05, c: '#0F766E', t: 'Irrigation: 10,840 km³/yr' }, { w: 44.33, c: '#369B90', t: 'Grazing: 10,000 km³/yr' }, { w: 5.01, c: '#164E78', t: 'Industrial: 1,130 km³/yr' }, { w: 2.61, c: '#6BAED6', t: 'Municipal/Domestic: 590 km³/yr' }],
			foot: 'Irrigation 10,840 · Grazing 10,000 · Ind 1,130 · Muni/Dom 590'
		},
		m5: {
			val: '~22,654,100 km³', sub: 'Subsurface Storage (+13k km³/yr Rech.)',
			logPct: 69.6, c: '#0F766E',
			foot: 'Aquifers 22,600,000 km³ · Soil Moisture 54,100 km³'
		},
		m6: {
			val: '~1.340 Billion km³', sub: '96.5% of Total Earth Water',
			segs: [{ w: 90.0, c: '#0D5D6E', t: 'Deep Ocean: 1,206M km³' }, { w: 10.0, c: '#3C98B8', t: 'Mixed Zone: 134M km³' }],
			foot: 'Deep Zone 1,206M km³ (90%) · Mixed Zone 134M km³ (10%)'
		}
	};

	const logPct = (v, lo, hi) => Math.max(1.5, Math.min(99.0, ((Math.log10(Math.max(1, v)) - lo) / (hi - lo)) * 100));

	function buildModuleQuantHtml(modKey) {
		const qb = MOD_QUANT_BARS[modKey];
		if (!qb) return `<div class="cyw-wc-qrole">${MODULES[modKey]?.quant || ''}</div>`;
		const barHtml = qb.segs
			? `<div class="cyw-wc-qsegs" aria-hidden="true">${qb.segs.map(s => `<i style="width:${s.w}%;background:${s.c}" title="${s.t}"></i>`).join('')}</div>`
			: `<div class="cyw-wc-qtrack" aria-hidden="true"><span class="cyw-wc-qfill" style="width:${qb.logPct}%;background:${qb.c}"></span><span class="cyw-wc-qdot" style="left:${qb.logPct}%;background:${qb.c}"></span></div>`;
		return `<div class="cyw-wc-qcard">` +
			`<div class="cyw-wc-qtop"><strong class="cyw-wc-qval">${qb.val}</strong><span class="cyw-wc-qsub">${qb.sub}</span></div>` +
			barHtml +
			`<div class="cyw-wc-qfoot">${qb.foot}</div>` +
			`</div>`;
	}

	function buildNodeQuantHtml(n) {
		const q = NODE_QUANT[n.id];
		if (q) {
			const isPool = (n.kind === 'pool');
			const lo = isPool ? 3.0 : 2.0, hi = isPool ? 9.25 : 5.85;
			const bPct = logPct(q.best, lo, hi).toFixed(1);
			const minPct = logPct(q.min, lo, hi).toFixed(1);
			const maxPct = logPct(q.max, lo, hi).toFixed(1);
			const spanW = Math.max(1.2, maxPct - minPct).toFixed(1);
			const col = n.vapor ? '#C86A1E' : (n.human ? '#0F766E' : (n.sal === 'saline' ? '#0D5D6E' : (n.sal === 'mixed' ? '#0F766E' : '#1D78BA')));
			const scaleLabel = isPool ? 'Log₁₀ Global Pool Scale (10³–10⁹ km³)' : 'Log₁₀ Global Flux Scale (10²–10⁶ km³/yr)';
			return `<div class="cyw-wc-qcard">` +
				`<div class="cyw-wc-qtop"><strong class="cyw-wc-qval">${q.val}</strong><span class="cyw-wc-qsub">Range: ${q.range}</span></div>` +
				`<div class="cyw-wc-qtrack" aria-hidden="true">` +
				`<span class="cyw-wc-qfill" style="width:${bPct}%;background:${col}"></span>` +
				`<span class="cyw-wc-qrange" style="left:${minPct}%;width:${spanW}%"></span>` +
				`<span class="cyw-wc-qdot" style="left:${bPct}%;background:${col}"></span>` +
				`</div>` +
				`<div class="cyw-wc-qfoot">${scaleLabel}</div>` +
				`</div>`;
		}
		const pQ = n.parent && NODE_QUANT[n.parent] ? NODE_QUANT[n.parent] : null;
		const pNode = n.parent && NODE_BY_ID[n.parent] ? NODE_BY_ID[n.parent] : null;
		const parentNote = (pQ && pNode) ? `<div class="cyw-wc-qfoot">Parent L0 (${pNode.name}): ${pQ.val}</div>` : '';
		return `<div class="cyw-wc-qcard"><div class="cyw-wc-qrole">${n.quant}</div>${parentNote}</div>`;
	}

	function renderModuleInspector(modKey) {
		const m = MODULES[modKey];
		if (!m || !inspectorEl) return;
		setInspectorOpen(true);

		const modPools = NODES.filter(n => n.mod === modKey && n.kind === 'pool');
		const modFluxes = NODES.filter(n => n.mod === modKey && n.kind === 'flux');
		const inCouplers = COUPLER_DEFS.filter(c => c.to === modKey);
		const outCouplers = COUPLER_DEFS.filter(c => c.from === modKey);

		inspBadges.innerHTML = [
			`<span class="cyw-wc-badge is-mod">Module Focus</span>`,
			`<span class="cyw-wc-badge is-l1">${state.subExploded ? 'Layers Exploded' : 'Layers Assembled'}</span>`
		].join('');
		inspTitle.textContent = m.title;
		inspQuant.innerHTML = buildModuleQuantHtml(modKey);

		const portBtn = (c, isIncoming) => {
			const partner = isIncoming ? MODULES[c.from] : MODULES[c.to];
			const arrow = isIncoming ? `&larr; ${partner.short}` : `&rarr; ${partner.short}`;
			return `<button type="button" class="cyw-wc-port-item" data-isolate-mod="${partner.id}" title="Switch visual focus to ${partner.short}">` +
				`<strong>${c.label}</strong><span>${arrow}</span></button>`;
		};
		const chipHtml = n => {
			const label = n.qual ? `${n.name} (${n.qual})` : n.name;
			return `<button type="button" class="cyw-wc-nchip ${n.kind === 'flux' ? 'is-flux' : ''}" data-select-node="${n.id}">${label}</button>`;
		};

		let html = `<div class="cyw-wc-isec"><h4>Visual Deconstruction</h4><p>${m.desc}</p></div>`;
		html += `<div class="cyw-wc-ctrl-block">` +
			`<span class="cyw-wc-ctrl-label">Module Sub-Layers</span>` +
			`<div class="cyw-wc-seg cols-2" role="group" aria-label="Switch module sub-layers between assembled and exploded">` +
			`<button type="button" class="${!state.subExploded ? 'is-active' : ''}" data-sub-mode="coupled">Layers Assembled</button>` +
			`<button type="button" class="${state.subExploded ? 'is-active' : ''}" data-sub-mode="exploded">Layers Exploded</button>` +
			`</div>` +
			`</div>`;

		if (modPools.length) {
			html += `<div class="cyw-wc-isec"><h4>Pools in Region (${modPools.length})</h4><div class="cyw-wc-chip-list">${modPools.map(chipHtml).join('')}</div></div>`;
		}
		if (modFluxes.length) {
			html += `<div class="cyw-wc-isec"><h4>Fluxes in Region (${modFluxes.length})</h4><div class="cyw-wc-chip-list">${modFluxes.map(chipHtml).join('')}</div></div>`;
		}
		if (inCouplers.length || outCouplers.length) {
			html += `<div class="cyw-wc-isec"><h4>Connected Cross-Region Pathways</h4><div class="cyw-wc-port-list">` +
				inCouplers.map(c => portBtn(c, true)).join('') +
				outCouplers.map(c => portBtn(c, false)).join('') +
				`</div></div>`;
		}
		html += `<div class="cyw-wc-cite"><strong>Authoritative Sources:</strong><br>${m.src}</div>`;

		inspBody.innerHTML = html;
		inspBody.scrollTop = 0;
	}

	function renderInspector() {
		if (!state.inspectorOpen) {
			setInspectorOpen(false);
			return;
		}
		if (!state.selectedId || !NODE_BY_ID[state.selectedId]) {
			if (state.archMode === 'exploded' && state.isolatedMod !== 'all') {
				renderModuleInspector(state.isolatedMod);
			} else {
				setInspectorOpen(false);
			}
			return;
		}
		const n = NODE_BY_ID[state.selectedId];
		setInspectorOpen(true);

		const salNames = { fresh: 'Fresh Water', saline: 'Saline Water', mixed: 'Mixed / Brackish' };
		const m = MODULES[n.mod];
		const badges = [
			`<span class="cyw-wc-badge ${n.vapor ? 'is-vapor' : (n.kind === 'pool' ? 'is-pool' : 'is-flux')}">${n.kind === 'pool' ? 'Pool' : 'Flux'}</span>`,
			`<span class="cyw-wc-badge">${salNames[n.sal] || n.sal}</span>`,
			n.level === 1 ? '<span class="cyw-wc-badge is-l1">Level-1 Detail</span>' : '<span class="cyw-wc-badge">USGS L0</span>'
		];
		inspBadges.innerHTML = badges.join('');

		const fullTitle = n.qual ? `${n.name} — ${n.qual}` : n.name;
		inspTitle.textContent = fullTitle.charAt(0).toUpperCase() + fullTitle.slice(1);
		inspQuant.innerHTML = buildNodeQuantHtml(n);

		const nb = neighborsOf(n.id);
		const chipHtml = id => {
			const t = NODE_BY_ID[id];
			const label = t.qual ? `${t.name} (${t.qual})` : t.name;
			return `<button type="button" class="cyw-wc-nchip ${t.kind === 'flux' ? 'is-flux' : ''}" data-select-node="${t.id}">${label}</button>`;
		};

		const l1Children = NODES.filter(c => c.parent === n.id);
		const cl = CLUSTERS[n.cluster];

		let html = `<div class="cyw-wc-isec"><h4>Hydrological Role</h4><p>${n.desc}</p></div>`;

		if (nb.upstream.length) {
			html += `<div class="cyw-wc-isec"><h4>&larr; Upstream Sources &amp; Inflows (${nb.upstream.length})</h4><div class="cyw-wc-chip-list">${nb.upstream.map(chipHtml).join('')}</div></div>`;
		}
		if (nb.downstream.length) {
			html += `<div class="cyw-wc-isec"><h4>&rarr; Downstream Pathways &amp; Receivers (${nb.downstream.length})</h4><div class="cyw-wc-chip-list">${nb.downstream.map(chipHtml).join('')}</div></div>`;
		}
		if (l1Children.length) {
			html += `<div class="cyw-wc-isec"><h4>Sub-Processes in ${cl ? cl.title : 'Subsystem'}</h4><div class="cyw-wc-chip-list">${l1Children.map(c => chipHtml(c.id)).join('')}</div></div>`;
		}
		if (state.archMode === 'exploded' && m) {
			html += `<button type="button" class="cyw-wc-zoom-btn" data-isolate-mod="${m.id}">Return to ${m.short} Deconstruction</button>`;
		} else if (cl && n.level === 0) {
			html += `<button type="button" class="cyw-wc-zoom-btn" data-zoom-cluster="${cl.id}">Zoom into ${cl.title} Detail</button>`;
		} else if (n.parent && NODE_BY_ID[n.parent]) {
			const p = NODE_BY_ID[n.parent];
			html += `<button type="button" class="cyw-wc-zoom-btn" data-select-node="${p.id}">Return to Parent L0 Node (${p.name})</button>`;
		}
		html += `<div class="cyw-wc-cite"><strong>Authoritative Classification:</strong><br>${n.src}</div>`;

		inspBody.innerHTML = html;
		inspBody.scrollTop = 0;
	}

	function startExplosionTransition(targetP, durationMs = 840) {
		explodeAnim = {
			t0: performance.now(),
			dur: durationMs,
			p0: explodeProgress,
			p1: targetP
		};
		needsRender = true;
	}

	function startSubExplosionTransition(activeModKey, wantSub, durationMs = 780) {
		const p0 = Object.fromEntries(MOD_KEYS.map(k => [k, subProgress[k]]));
		const p1 = Object.fromEntries(MOD_KEYS.map(k => [k, (k === activeModKey && wantSub) ? 1.0 : 0.0]));
		const v0 = Object.fromEntries(MOD_KEYS.map(k => [k, [...pushVec[k]]]));
		const v1 = computePushTargets(activeModKey);
		subAnim = {
			t0: performance.now(),
			dur: durationMs,
			p0,
			p1,
			v0,
			v1
		};
		needsRender = true;
	}

	function setArchitectureMode(mode, { fly = true } = {}) {
		const wantExploded = (mode === 'exploded');
		state.archMode = wantExploded ? 'exploded' : 'coupled';
		state.pinnedCluster = null;

		document.querySelectorAll('#cyw-wc-arch-mode button').forEach(b => {
			b.classList.toggle('is-active', b.dataset.arch === state.archMode);
		});
		if (archTag) archTag.textContent = wantExploded ? 'Exploded' : 'Assembled';
		if (subbarEl) subbarEl.hidden = wantExploded;
		if (modbarEl) modbarEl.hidden = !wantExploded;

		if (!wantExploded) {
			state.isolatedMod = 'all';
			state.subExploded = true;
			if (!state.selectedId) state.inspectorOpen = false;
			MOD_KEYS.forEach(k => setModuleVisualAlpha(k, 1.0));
			document.querySelectorAll('#cyw-wc-modbar .cyw-wc-subbtn').forEach(b => {
				b.classList.toggle('is-active', b.dataset.mod === 'all');
			});
			startSubExplosionTransition(null, false, 680);
			startExplosionTransition(0.0, 820);
			if (fly) flyCameraTo(CAM_POS, CAM_TGT, 820);
			else if (!state.selectedId && !state.customLens) restoreCanonicalPivot();
			renderInspector();
		} else {
			startExplosionTransition(1.0, 860);
			if (state.isolatedMod !== 'all' && MODULES[state.isolatedMod]) {
				isolateModule(state.isolatedMod, { fly });
			} else {
				if (!state.selectedId) state.inspectorOpen = false;
				MOD_KEYS.forEach(k => setModuleVisualAlpha(k, 1.0));
				startSubExplosionTransition(null, false, 680);
				if (fly) {
					const ep = getExpCamPose();
					flyCameraTo(ep.pos, ep.tgt, 880);
				} else if (!state.selectedId && !state.customLens) {
					restoreCanonicalPivot();
				}
				renderInspector();
			}
		}
		syncLabelsAndTopology();
	}

	function isolateModule(modKey, { fly = true } = {}) {
		const validKey = (modKey && MODULES[modKey]) ? modKey : 'all';
		if (state.archMode !== 'exploded') {
			state.isolatedMod = validKey;
			setArchitectureMode('exploded', { fly: false });
		} else {
			state.isolatedMod = validKey;
		}

		state.selectedId = null;
		state.customLens = null;
		state.inspectorOpen = (validKey !== 'all');
		clearFocusArcs();

		document.querySelectorAll('#cyw-wc-modbar .cyw-wc-subbtn').forEach(b => {
			b.classList.toggle('is-active', b.dataset.mod === validKey);
		});

		if (validKey === 'all') {
			state.subExploded = true;
			syncModuleGhostAlphas();
			startSubExplosionTransition(null, false, 720);
			if (archTag) archTag.textContent = 'Exploded';
			if (fly) {
				const ep = getExpCamPose();
				flyCameraTo(ep.pos, ep.tgt, 840);
			} else {
				restoreCanonicalPivot();
			}
		} else {
			/* Option B: Selecting any region automatically expands its internal 3D visual sub-layers */
			state.subExploded = true;
			syncModuleGhostAlphas();
			startSubExplosionTransition(validKey, true, 780);
			if (archTag) archTag.textContent = 'Sub-Expanded';
			if (fly) flyCameraTo(MODULES[validKey].camPos, MODULES[validKey].camTgt, 800);
			else restoreCanonicalPivot();
		}

		syncCouplers();
		renderer.shadowMap.needsUpdate = true;
		renderInspector();
		syncLabelsAndTopology();
	}

	function setSubExplosionMode(wantSub) {
		if (state.archMode !== 'exploded' || state.isolatedMod === 'all') return;
		const next = Boolean(wantSub);
		if (state.subExploded === next) return;
		state.subExploded = next;
		state.inspectorOpen = true;
		startSubExplosionTransition(state.isolatedMod, state.subExploded, 720);
		if (archTag) archTag.textContent = state.subExploded ? 'Layers Exploded' : 'Layers Assembled';
		renderInspector();
	}

	function toggleCurrentSubExplosion() {
		setSubExplosionMode(!state.subExploded);
	}

	function closeInspector() {
		if (state.selectedId || state.customLens) {
			state.selectedId = null;
			state.customLens = null;
			restoreCanonicalPivot();
			clearFocusArcs();
			if (state.archMode === 'exploded' && state.isolatedMod !== 'all') {
				state.inspectorOpen = true;
				renderInspector();
			} else {
				setInspectorOpen(false);
			}
			syncLabelsAndTopology();
			return;
		}
		if (state.archMode === 'exploded' && state.isolatedMod !== 'all') {
			isolateModule('all');
			return;
		}
		setInspectorOpen(false);
		restoreCanonicalPivot();
		clearFocusArcs();
		syncLabelsAndTopology();
	}

	function selectNode(nodeId, { fly = false } = {}) {
		state.customLens = null;
		state.selectedId = nodeId && NODE_BY_ID[nodeId] ? nodeId : null;
		state.inspectorOpen = Boolean(state.selectedId) || (state.archMode === 'exploded' && state.isolatedMod !== 'all');
		if (state.selectedId && state.archMode === 'exploded' && state.isolatedMod !== 'all') {
			const targetMod = NODE_BY_ID[state.selectedId].mod;
			if (targetMod !== state.isolatedMod) {
				state.isolatedMod = targetMod;
				state.subExploded = true;
				startSubExplosionTransition(targetMod, true, 760);
				document.querySelectorAll('#cyw-wc-modbar .cyw-wc-subbtn').forEach(b => {
					b.classList.toggle('is-active', b.dataset.mod === targetMod);
				});
			}
		}
		syncModuleGhostAlphas();
		if (state.selectedId && state.archMode === 'exploded' && state.isolatedMod !== 'all' && !fly) {
			const sel = NODE_BY_ID[state.selectedId];
			const iso = state.isolatedMod;
			const m = MODULES[iso];
			const nb = neighborsOf(sel.id);
			const allNbNodes = [...nb.upstream, ...nb.downstream].map(id => NODE_BY_ID[id]).filter(Boolean);
			const crossPts = allNbNodes.filter(t => t.mod !== iso);
			if (crossPts.length && m) {
				const framePts = [sel, ...allNbNodes].map(t => predictedNodePos(t, iso));
				const wDir = m.camPos.clone().sub(m.camTgt);
				const baseDist = wDir.length();
				wDir.normalize();
				const rHat = new THREE.Vector3(0, 1, 0).cross(wDir).normalize();
				const uHat = wDir.clone().cross(rHat).normalize();

				let rMin = Infinity, rMax = -Infinity, uMin = Infinity, uMax = -Infinity;
				framePts.forEach(pt => {
					const rel = pt.clone().sub(m.camTgt);
					const rv = rel.dot(rHat), uv = rel.dot(uHat);
					if (rv < rMin) rMin = rv;
					if (rv > rMax) rMax = rv;
					if (uv < uMin) uMin = uv;
					if (uv > uMax) uMax = uv;
				});
				const rMid = 0.5 * (rMin + rMax);
				const uMid = 0.5 * (uMin + uMax);
				const spanR = (rMax - rMin) + 12.0;
				const spanU = (uMax - uMin) + 10.0;

				const sw = Math.max(360, stageEl.clientWidth || window.innerWidth);
				const sh = Math.max(420, stageEl.clientHeight || window.innerHeight);
				const aspect = sw / sh;
				const { cxNdc, spanScale } = getUnobstructedNdcWindow();
				const usableWFrac = Math.max(0.28, spanScale - 140 / sw);
				const usableHFrac = 0.62;
				const halfTan = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
				const dReq = Math.min(252, Math.max(
					baseDist * 1.06,
					spanR / (2 * halfTan * aspect * usableWFrac),
					spanU / (2 * halfTan * usableHFrac)
				));
				const fullW = 2 * dReq * halfTan * aspect;
				const corridorShiftR = -cxNdc * 0.5 * fullW;
				const look = m.camTgt.clone()
					.addScaledVector(rHat, rMid + corridorShiftR)
					.addScaledVector(uHat, uMid);
				flyCameraTo(look.clone().addScaledVector(wDir, dReq), look, 680, predictedNodePos(sel, iso));
			} else if (m) {
				flyCameraTo(m.camPos, m.camTgt, 620, predictedNodePos(sel, iso));
			}
		} else if (state.selectedId && !fly) {
			const sel = NODE_BY_ID[state.selectedId];
			flight = null;
			controls.setOrbitPivot(new THREE.Vector3(...sel.pos));
		} else if (!state.selectedId && !fly) {
			restoreCanonicalPivot();
		} else if (!state.selectedId && fly && state.archMode === 'exploded' && state.isolatedMod !== 'all' && MODULES[state.isolatedMod]) {
			flyCameraTo(MODULES[state.isolatedMod].camPos, MODULES[state.isolatedMod].camTgt, 620);
		}
		if (fly && state.selectedId) {
			const n = NODE_BY_ID[state.selectedId];
			const nodePivot = (state.archMode === 'exploded')
				? predictedNodePos(n, state.isolatedMod !== 'all' ? state.isolatedMod : null)
				: new THREE.Vector3(...n.pos);
			if (state.archMode === 'exploded' && MODULES[n.mod]) {
				const tgt = nodePivot.clone();
				const dir = MODULES[n.mod].camPos.clone().sub(MODULES[n.mod].camTgt).multiplyScalar(0.85);
				flyCameraTo(tgt.clone().add(dir), tgt, 780, nodePivot);
			} else if (n.level === 1 && CLUSTERS[n.cluster]) {
				const cl = CLUSTERS[n.cluster];
				flyCameraTo(cl.camPos, nodePivot, 780, nodePivot);
			} else {
				const tgt = new THREE.Vector3(
					THREE.MathUtils.clamp(n.pos[0] * 0.65, -18, 18),
					THREE.MathUtils.clamp(n.pos[1] * 0.45, -3.5, 6.5),
					THREE.MathUtils.clamp(n.pos[2] * 0.55, -8, 13)
				);
				const offset = new THREE.Vector3(-6.5, 22.5, 42.0);
				if (n.pos[2] > 16.5) offset.set(0, 8.5, 34.0);
				flyCameraTo(tgt.clone().add(offset), tgt, 780, nodePivot);
			}
		}
		rebuildFocusArcs();
		syncLabelsAndTopology();
		renderInspector();
	}

	function zoomToCluster(clusterId) {
		if (state.archMode === 'exploded') {
			setArchitectureMode('coupled', { fly: false });
		}
		const cl = CLUSTERS[clusterId] || CLUSTERS.overview;
		state.pinnedCluster = (clusterId !== 'overview') ? clusterId : null;
		if (clusterId !== 'overview' && state.lodMode === 'l0') {
			state.lodMode = 'auto';
			document.querySelectorAll('#cyw-wc-lod-mode button').forEach(b => b.classList.toggle('is-active', b.dataset.lod === 'auto'));
		}
		flyCameraTo(cl.camPos, cl.camTgt, 820);
	}

	/* Event Listeners */
	labelsContainer.addEventListener('click', e => {
		const modBadge = e.target.closest('.wc-mod-tag');
		if (modBadge) {
			e.stopPropagation();
			const mk = modBadge.dataset.modTag;
			isolateModule(state.isolatedMod === mk ? 'all' : mk);
			return;
		}
		const lb = e.target.closest('.wc-lb');
		if (!lb) return;
		e.stopPropagation();
		const id = lb.dataset.nid;
		if (state.selectedId === id) {
			selectNode(id, { fly: true });
		} else {
			selectNode(id, { fly: false });
		}
	});
	labelsContainer.addEventListener('dblclick', e => {
		const lb = e.target.closest('.wc-lb');
		if (!lb) return;
		e.stopPropagation();
		selectNode(lb.dataset.nid, { fly: true });
	});
	labelsContainer.addEventListener('keydown', e => {
		if (e.key === 'Enter' || e.key === ' ') {
			const modBadge = e.target.closest('.wc-mod-tag');
			if (modBadge) {
				e.preventDefault();
				const mk = modBadge.dataset.modTag;
				isolateModule(state.isolatedMod === mk ? 'all' : mk);
				return;
			}
			const lb = e.target.closest('.wc-lb');
			if (lb) { e.preventDefault(); selectNode(lb.dataset.nid, { fly: false }); }
		}
	});

	let downPt = null;
	canvas.addEventListener('pointerdown', e => { downPt = { x: e.clientX, y: e.clientY }; });
	canvas.addEventListener('pointerup', e => {
		if (downPt && Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) < 4) {
			if (state.selectedId || state.customLens) {
				selectNode(null);
			}
		}
		downPt = null;
	});

	document.getElementById('cyw-wc-insp-close')?.addEventListener('click', () => {
		closeInspector();
	});

	inspectorEl?.addEventListener('click', e => {
		const subModeBtn = e.target.closest('[data-sub-mode]');
		if (subModeBtn) { setSubExplosionMode(subModeBtn.dataset.subMode === 'exploded'); return; }
		const subBtn = e.target.closest('[data-toggle-sub]');
		if (subBtn) { toggleCurrentSubExplosion(); return; }
		const isoBtn = e.target.closest('[data-isolate-mod]');
		if (isoBtn) { isolateModule(isoBtn.dataset.isolateMod); return; }
		const selBtn = e.target.closest('[data-select-node]');
		if (selBtn) { selectNode(selBtn.dataset.selectNode, { fly: true }); return; }
		const zoomBtn = e.target.closest('[data-zoom-cluster]');
		if (zoomBtn) { zoomToCluster(zoomBtn.dataset.zoomCluster); }
	});

	document.getElementById('cyw-wc-arch-mode')?.addEventListener('click', e => {
		const btn = e.target.closest('button[data-arch]');
		if (!btn) return;
		setArchitectureMode(btn.dataset.arch);
	});

	modbarEl?.addEventListener('click', e => {
		const btn = e.target.closest('button[data-mod]');
		if (!btn) return;
		isolateModule(btn.dataset.mod);
	});

	document.getElementById('cyw-wc-filter-kind')?.addEventListener('click', e => {
		const btn = e.target.closest('button[data-kind]');
		if (!btn) return;
		state.filterKind = btn.dataset.kind;
		document.querySelectorAll('#cyw-wc-filter-kind button').forEach(b => b.classList.toggle('is-active', b === btn));
		const showF = (state.filterKind !== 'pool');
		fluxVisualMeshes.forEach(m => { m.visible = showF; });
		uShowFlux.value = showF ? 1.0 : 0.25;
		syncAdvancedDot();
		syncCouplers();
		syncLabelsAndTopology();
	});

	document.getElementById('cyw-wc-filter-salinity')?.addEventListener('click', e => {
		const btn = e.target.closest('button[data-sal]');
		if (!btn) return;
		state.filterSal = btn.dataset.sal;
		document.querySelectorAll('#cyw-wc-filter-salinity button').forEach(b => b.classList.toggle('is-active', b === btn));
		syncAdvancedDot();
		syncLabelsAndTopology();
	});

	document.getElementById('cyw-wc-lod-mode')?.addEventListener('click', e => {
		const btn = e.target.closest('button[data-lod]');
		if (!btn) return;
		state.lodMode = btn.dataset.lod;
		document.querySelectorAll('#cyw-wc-lod-mode button').forEach(b => b.classList.toggle('is-active', b === btn));
		syncAdvancedDot();
		rebuildFocusArcs();
		syncLabelsAndTopology();
	});

	subbarEl?.addEventListener('click', e => {
		const btn = e.target.closest('button[data-cluster]');
		if (!btn) return;
		zoomToCluster(btn.dataset.cluster);
	});

	document.getElementById('cyw-wc-toggle-motion')?.addEventListener('click', e => {
		state.motion = !state.motion;
		const btn = e.currentTarget;
		btn.setAttribute('aria-pressed', String(state.motion));
		btn.textContent = state.motion ? 'Flow FX: On' : 'Flow FX: Off';
		syncAdvancedDot();
		needsRender = true;
	});

	document.getElementById('cyw-wc-reset-cam')?.addEventListener('click', () => {
		selectNode(null);
		if (state.archMode === 'exploded') {
			isolateModule('all');
		} else {
			zoomToCluster('overview');
		}
	});

	const fsBtn = document.getElementById('cyw-wc-fullscreen');
	fsBtn?.addEventListener('click', () => {
		if (document.fullscreenElement === stageEl) {
			document.exitFullscreen?.();
		} else if (stageEl.requestFullscreen) {
			stageEl.requestFullscreen().catch(() => stageEl.classList.toggle('is-pseudo-fs'));
		} else {
			stageEl.classList.toggle('is-pseudo-fs');
			onResize();
		}
	});
	document.addEventListener('fullscreenchange', () => {
		if (fsBtn) fsBtn.textContent = document.fullscreenElement === stageEl ? 'Exit Fullscreen' : 'Fullscreen';
		onResize();
	});

	function setAdvancedOpen(open) {
		if (!advToggle) return;
		if (advDrawer) {
			advDrawer.classList.toggle('is-open', open);
			advDrawer.setAttribute('aria-hidden', String(!open));
		} else if (advPanel) {
			advPanel.hidden = !open;
		}
		advToggle.setAttribute('aria-expanded', String(open));
	}
	advToggle?.addEventListener('click', () => {
		const isOpen = advDrawer ? advDrawer.classList.contains('is-open') : Boolean(advPanel && !advPanel.hidden);
		setAdvancedOpen(!isOpen);
	});

	function setLegendOpen(open) {
		if (!legPanel || !legToggle) return;
		legPanel.classList.toggle('is-collapsed', !open);
		legPanel.setAttribute('aria-hidden', String(!open));
		legToggle.hidden = false;
		legToggle.classList.toggle('is-visible', !open);
		legToggle.setAttribute('aria-hidden', String(open));
		legToggle.tabIndex = open ? -1 : 0;
		legToggle.setAttribute('aria-expanded', String(open));
		syncLabelsAndTopology();
	}
	/* Collapse top-left legend panel by default so the 3D basin opens centered and unobstructed */
	setLegendOpen(false);
	legCollapse?.addEventListener('click', () => setLegendOpen(false));
	legToggle?.addEventListener('click', () => setLegendOpen(true));

	/* Top-of-Page 3D Stage Scroll Lock (Unlocks ONLY via Reference & Quantitative Data button) */
	let scrollLocked = false;
	let hasLeftTopAfterUnlock = false;
	let unlockGraceUntil = 0;

	function setScrollLock(locked) {
		scrollLocked = Boolean(locked);
		document.documentElement.classList.toggle('cyw-wc-scroll-locked', scrollLocked);
		if (lockInd) {
			lockInd.classList.toggle('is-locked', scrollLocked);
			lockInd.setAttribute('aria-label', scrollLocked ? 'Page scroll locked to 3D zoom' : 'Page scroll unlocked');
			lockInd.title = scrollLocked
				? 'Page scroll locked to 3D zoom — click Reference & Quantitative Data to unlock'
				: 'Page scroll unlocked — scroll back to top to lock 3D view';
		}
	}

	const initialScrollY = window.scrollY || document.documentElement.scrollTop || 0;
	if (initialScrollY <= 6 && window.location.hash !== '#cyw-wc-reference') {
		setScrollLock(true);
	} else {
		hasLeftTopAfterUnlock = initialScrollY > 18;
		setScrollLock(false);
	}

	scrollCue?.addEventListener('click', e => {
		e.preventDefault();
		hasLeftTopAfterUnlock = false;
		unlockGraceUntil = performance.now() + 1250;
		setScrollLock(false);
		if (refSection) {
			refSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	});

	window.addEventListener('scroll', () => {
		const y = window.scrollY || document.documentElement.scrollTop || 0;
		if (scrollLocked) {
			if (y > 0) window.scrollTo(0, 0);
			return;
		}
		if (y > 18) {
			hasLeftTopAfterUnlock = true;
		} else if (y <= 3 && (hasLeftTopAfterUnlock || performance.now() > unlockGraceUntil)) {
			window.scrollTo(0, 0);
			setScrollLock(true);
		}
	}, { passive: true });

	window.addEventListener('wheel', e => {
		if (!scrollLocked) return;
		if (e.target === canvas) return; // Handled natively by OrbitControls on canvas

		const scroller = e.target.closest?.('.cyw-wc-insp-body, .cyw-wc-legend, .cyw-wc-search-results');
		if (scroller && scroller.scrollHeight > scroller.clientHeight + 2) {
			const atTop = scroller.scrollTop <= 0 && e.deltaY < 0;
			const atBot = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1 && e.deltaY > 0;
			if (atTop || atBot) {
				e.preventDefault();
			}
			return;
		}

		e.preventDefault();
		e.stopPropagation();
		abortFlight();
		const r = canvas.getBoundingClientRect();
		if (r.width > 10 && r.height > 10) {
			const cx = THREE.MathUtils.clamp(e.clientX, r.left + 8, r.right - 8);
			const cy = THREE.MathUtils.clamp(e.clientY, r.top + 8, r.bottom - 8);
			canvas.dispatchEvent(new WheelEvent('wheel', {
				bubbles: false,
				cancelable: true,
				clientX: cx,
				clientY: cy,
				deltaX: e.deltaX,
				deltaY: e.deltaY,
				deltaZ: e.deltaZ,
				deltaMode: e.deltaMode,
				ctrlKey: e.ctrlKey
			}));
		}
	}, { passive: false, capture: true });

	window.addEventListener('touchmove', e => {
		if (!scrollLocked) return;
		if (e.target === canvas) return;
		const scroller = e.target.closest?.('.cyw-wc-insp-body, .cyw-wc-legend, .cyw-wc-search-results');
		if (scroller && scroller.scrollHeight > scroller.clientHeight + 2) return;
		e.preventDefault();
	}, { passive: false });

	/* Quick Search Autocomplete */
	searchInput?.addEventListener('input', () => {
		const q = searchInput.value.trim().toLowerCase();
		if (!q) { searchResults.hidden = true; searchResults.innerHTML = ''; return; }
		const matches = NODES.filter(n =>
			n.name.toLowerCase().includes(q) ||
			(n.qual && n.qual.toLowerCase().includes(q)) ||
			n.desc.toLowerCase().includes(q)
		).slice(0, 10);
		if (!matches.length) {
			searchResults.innerHTML = '<div class="cyw-wc-sitem"><span>No matching pool or flux</span></div>';
			searchResults.hidden = false;
			return;
		}
		searchResults.innerHTML = matches.map(n => {
			const label = n.qual ? `${n.name} — ${n.qual}` : n.name;
			return `<button type="button" class="cyw-wc-sitem" data-snode="${n.id}"><span>${label}</span><small>${n.level === 1 ? 'L1 ' : ''}${n.kind}</small></button>`;
		}).join('');
		searchResults.hidden = false;
	});
	searchResults?.addEventListener('click', e => {
		const item = e.target.closest('[data-snode]');
		if (!item) return;
		searchResults.hidden = true;
		searchInput.value = '';
		selectNode(item.dataset.snode, { fly: true });
	});
	document.addEventListener('click', e => {
		if (searchResults && !e.target.closest('.cyw-wc-search-wrap')) {
			searchResults.hidden = true;
		}
	});

	/* Below-the-Fold Quantitative Inventory Focus & Quick Filter */
	document.querySelectorAll('[data-focus-node]').forEach(row => {
		const trigger = () => {
			const id = row.dataset.focusNode;
			window.scrollTo({ top: 0, behavior: 'smooth' });
			selectNode(id, { fly: true });
		};
		row.addEventListener('click', trigger);
		row.addEventListener('keydown', e => {
			if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trigger(); }
		});
	});

	const invToolbar = document.getElementById('cyw-wc-inv-toolbar');
	invToolbar?.addEventListener('click', e => {
		const btn = e.target.closest('button[data-inv-filter]');
		if (!btn) return;
		const f = btn.dataset.invFilter;
		invToolbar.querySelectorAll('button[data-inv-filter]').forEach(b => b.classList.toggle('is-active', b === btn));

		const poolSec = document.getElementById('cyw-wc-inv-pools');
		const fluxSec = document.getElementById('cyw-wc-inv-fluxes');
		if (poolSec) poolSec.hidden = (f === 'flux');
		if (fluxSec) fluxSec.hidden = (f === 'pool');

		document.querySelectorAll('.cyw-wc-inv-row, .cyw-wc-coupled-card').forEach(el => {
			let show = true;
			if (f === 'fresh') show = (el.dataset.invSal === 'fresh');
			else if (f === 'saline_mixed') show = (el.dataset.invSal === 'saline' || el.dataset.invSal === 'mixed');
			else if (f === 'human') show = (el.dataset.invHuman === '1');
			el.hidden = !show;
		});
	});

	document.addEventListener('keydown', e => {
		if (scrollLocked && !e.target.closest?.('input, textarea, select, [contenteditable="true"]')) {
			if (e.key === 'PageDown' || e.key === 'PageUp' || e.key === 'End' || e.key === 'Home' || e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.key === ' ' && !e.target.closest?.('button, a, [role="button"]'))) {
				e.preventDefault();
			}
		}
		if (e.key === 'Escape') {
			if (searchResults && !searchResults.hidden) { searchResults.hidden = true; return; }
			if (state.inspectorOpen || state.selectedId || state.customLens) { closeInspector(); return; }
			if (state.archMode === 'exploded' && state.isolatedMod !== 'all') { isolateModule('all'); }
		}
	});

	controls.addEventListener('change', () => {
		syncLabelsAndTopology();
		needsRender = true;
	});
	canvas.addEventListener('pointerdown', abortFlight, { passive: true });
	canvas.addEventListener('wheel', abortFlight, { passive: true });

	/* ================= 10. RESIZE & ANIMATION LOOP ================= */
	let resizingGuard = false;
	function onResize() {
		if (!resizingGuard && document.fullscreenElement !== stageEl && !stageEl.classList.contains('is-pseudo-fs')) {
			const sy = window.scrollY || document.documentElement.scrollTop || 0;
			const hdH = Math.max(0, Math.min(180, Math.round(stageEl.getBoundingClientRect().top + sy)));
			const curHd = stageEl.style.getPropertyValue('--cyw-wc-hd-h');
			const nextHd = `${hdH}px`;
			if (curHd !== nextHd) {
				resizingGuard = true;
				stageEl.style.setProperty('--cyw-wc-hd-h', nextHd);
				resizingGuard = false;
			}
		}
		const rect = stageEl.getBoundingClientRect();
		const w = Math.max(300, rect.width);
		const h = Math.max(360, rect.height);
		const aspect = w / h;
		camera.aspect = aspect;
		camera.fov = aspect < 1.15
			? THREE.MathUtils.clamp(30 / Math.pow(aspect / 1.15, 0.72), 30, 52)
			: 30;
		camera.updateProjectionMatrix();
		renderer.setSize(w, h, false);
		labelRenderer.setSize(w, h);
		needsRender = true;
	}
	window.addEventListener('resize', onResize);
	if (typeof ResizeObserver !== 'undefined') {
		new ResizeObserver(onResize).observe(stageEl);
	}
	onResize();
	syncLabelsAndTopology();

	let prevTime = performance.now();
	function animate(now) {
		requestAnimationFrame(animate);
		const dt = Math.min((now - prevTime) / 1000, 0.05);
		prevTime = now;

		let expChanged = false;
		if (explodeAnim) {
			const u = Math.min(1, (now - explodeAnim.t0) / explodeAnim.dur);
			const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
			explodeProgress = mix(explodeAnim.p0, explodeAnim.p1, ease);
			if (u >= 1) explodeAnim = null;
			expChanged = true;
		}
		if (subAnim) {
			const u = Math.min(1, (now - subAnim.t0) / subAnim.dur);
			const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
			MOD_KEYS.forEach(k => {
				subProgress[k] = mix(subAnim.p0[k], subAnim.p1[k], ease);
				pushVec[k][0] = mix(subAnim.v0[k][0], subAnim.v1[k][0], ease);
				pushVec[k][1] = mix(subAnim.v0[k][1], subAnim.v1[k][1], ease);
				pushVec[k][2] = mix(subAnim.v0[k][2], subAnim.v1[k][2], ease);
			});
			if (u >= 1) subAnim = null;
			expChanged = true;
		}
		if (expChanged) {
			applyAllExplosionTransforms();
			rebuildFocusArcs();
			syncLabelsAndTopology();
		}

		if (flight) {
			const u = Math.min(1, (now - flight.t0) / flight.dur);
			const ease = 1 - Math.pow(1 - u, 3);
			camera.position.lerpVectors(flight.p0, flight.p1, ease);
			controls.target.lerpVectors(flight.l0, flight.l1, ease);
			if (u >= 1) {
				const endPivot = flight.pivot;
				flight = null;
				if (endPivot) {
					controls.update();
					controls.setOrbitPivot(endPivot, false);
				} else {
					controls.recenterOnMove = !state.selectedId;
				}
				rebuildFocusArcs();
			}
			syncLabelsAndTopology();
			needsRender = true;
		}

		const moved = controls.update();
		if (moved && !flight) {
			const padX = 32.0 * explodeProgress, padY = 36.0 * explodeProgress, padZ = 22.0 * explodeProgress;
			controls.target.x = THREE.MathUtils.clamp(controls.target.x, -28.5 - padX, 28.5 + padX);
			controls.target.y = THREE.MathUtils.clamp(controls.target.y, -6.8 - padY, 13.5 + padY);
			controls.target.z = THREE.MathUtils.clamp(controls.target.z, -16.5 - padZ, 19.5 + padZ);
		}

		if (state.motion) {
			uTime.value += dt;
			pivotArms.forEach((p, i) => { p.rotation.y += dt * (0.28 + i * 0.07); });
			wtpArms.forEach(a => { a.rotation.y += dt * 0.55; });
			if (focalRing.visible) {
				const s = 1 + 0.14 * Math.sin(uTime.value * 3.2);
				focalRing.scale.set(s, s, 1);
			}
		}

		if (state.motion || moved || needsRender) {
			renderer.render(scene, camera);
			labelRenderer.render(scene, camera);
			needsRender = false;
		}
	}
	requestAnimationFrame(animate);

	/* ================= 11. EXTENSIBLE SEMANTIC NICHE & VISUAL VIEW API ================= */
	window.CYWaterCycle = {
		isScrollLocked: () => scrollLocked,
		getActiveSubsystem: () => state.activeCluster,
		getArchitectureState: () => ({
			archMode: state.archMode,
			isolatedMod: state.isolatedMod,
			subExploded: state.subExploded,
			inspectorOpen: state.inspectorOpen,
			explodeProgress,
			subProgress: { ...subProgress },
			modFrontKeep: { ...modFrontKeep },
			pushVec: Object.fromEntries(MOD_KEYS.map(k => [k, [...pushVec[k]]]))
		}),
		setArchitectureMode: (mode, opts) => setArchitectureMode(mode, opts),
		isolateModule: (modId, opts) => isolateModule(modId, opts),
		toggleSubLayers: () => toggleCurrentSubExplosion(),
		setCameraPose: (pos, tgt) => {
			flight = null;
			state.pinnedCluster = null;
			const prevDamp = controls.enableDamping;
			controls.enableDamping = false;
			controls.stopDamping();
			controls.clearLookOffset();
			camera.position.set(pos[0], pos[1], pos[2]);
			controls.target.set(tgt[0], tgt[1], tgt[2]);
			controls.update();
			controls.enableDamping = prevDamp;
			syncLabelsAndTopology();
			needsRender = true;
		},
		getOrbitCenter: () => [controls.target.x, controls.target.y, controls.target.z],
		getLookTarget: () => {
			const t = controls.getLookTarget();
			return [t.x, t.y, t.z];
		},
		getOntology: () => ({
			nodes: NODES.map(n => ({ ...n })),
			edges: EDGES.map(e => [...e]),
			clusters: Object.keys(CLUSTERS),
			modules: Object.keys(MODULES),
			couplers: COUPLER_DEFS.map(c => ({ ...c }))
		}),
		focusNode: (id, opts = { fly: true }) => selectNode(id, opts),
		zoomToSubsystem: clusterId => zoomToCluster(clusterId),
		applyConceptLens: ({ primaryNodes = [], upstreamNodes = [], downstreamNodes = [] } = {}) => {
			state.selectedId = null;
			setInspectorOpen(false);
			state.customLens = { primaryNodes, upstreamNodes, downstreamNodes };
			rebuildFocusArcs();
			syncLabelsAndTopology();
		},
		clearFocus: () => closeInspector()
	};
}
