import * as THREE from 'three';
import { settings, q, isTouch, QUALITY } from './core/config.js';
import { Input } from './core/input.js';
import { Sound } from './core/audio.js';
import { CameraRig, MODES } from './core/camera.js';
import { World } from './world/world.js';
import { Sky, TIMES } from './world/sky.js';
import { Effects } from './world/effects.js';
import { Vehicle } from './vehicle/physics.js';
import { CARS, DEFAULT_CAR } from './vehicle/cars/index.js';
import { CityMap } from './ui/map.js';

const $ = (i) => document.getElementById(i), qs = new URLSearchParams(location.search);
const store = { get(k, d) { try { return localStorage.getItem('zd.' + k) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('zd.' + k, v); } catch { /* private mode */ } } };
settings.quality = qs.get('q') || store.get('quality', settings.quality); if (!QUALITY[settings.quality]) settings.quality = 'medium';
settings.time = qs.get('time') || store.get('time', settings.time); if (!TIMES[settings.time]) settings.time = 'afternoon';

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: q().aa, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, 1, .3, 9000), sky = new Sky(scene, renderer), rig = new CameraRig(cam), sound = new Sound(), fx = new Effects(scene);
let clear = 0, playing = false, mapOpen = false, spawn = 0, world, car, model, map, last = 0, hudT = 0;

const mod = CARS[qs.get('car')] || CARS[DEFAULT_CAR]; model = { spec: mod.spec, car: mod.build(+store.get('paint', Object.values(mod.spec.paints)[0])) }; model.car.object.rotation.order = 'YXZ'; model.car.body.rotation.order = 'YXZ'; scene.add(model.car.object);
$('carName').textContent = mod.spec.name; $('carTag').textContent = mod.spec.tagline;

function resize() { renderer.setPixelRatio(Math.min(devicePixelRatio, q().pixelRatio)); renderer.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); if (mapOpen) map.drawBig(car); }
addEventListener('resize', resize); resize();
let toastT; const toast = (t) => { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 1600); };
function setTime(t) { settings.time = t; store.set('time', t); sky.set(t); world?.setNight(TIMES[t].night); }

function choices(id, items, cur, on, paint) { const f = $(id), bs = items.map(([v, label]) => { const b = document.createElement('button'); b.type = 'button'; if (paint) { b.style.setProperty('--c', '#' + v.toString(16).padStart(6, '0')); b.title = label; b.setAttribute('aria-label', label); } else b.textContent = label; b.setAttribute('aria-pressed', v === cur); b.onclick = () => { bs.forEach(o => o.setAttribute('aria-pressed', o === b)); on(v); }; f.append(b); return b; }); }

function place(x, z, a) { car.reset(x, z, a); rig.snap(car); clear = 60; }
function toRoad(x, z) { // nearest road, facing with the traffic, right-hand side
  const n = world.roads.nearest(x, z, 400); if (!n) return false; const dx = n.x2 - n.x1, dz = n.z2 - n.z1, l2 = dx * dx + dz * dz || 1, t = Math.max(.02, Math.min(.98, ((x - n.x1) * dx + (z - n.z1) * dz) / l2)); let a = Math.atan2(dx, dz); if (!n.road.oneway && Math.cos(a - car.yaw) < 0) a += Math.PI; const o = n.road.oneway ? 0 : Math.min(1.7, n.road.w / 4); place(n.x1 + dx * t - Math.cos(a) * o, n.z1 + dz * t + Math.sin(a) * o, a); return true;
}
function setPlaying(p) { playing = p; input.enabled = p; $('menu').hidden = p; $('hud').hidden = !p; $('touch').hidden = !(p && isTouch); if (p) { sound.start(); rig.snap(car); document.activeElement?.blur(); } else sound.pause(true); applyCam(); }
function applyCam() { model.car.firstPerson(playing && rig.mode === 1); model.car.object.visible = !(playing && rig.mode === 2) || true; }
function toggleMap(o = !mapOpen) { if (!playing && o) return; mapOpen = o; $('bigmap').hidden = !o; if (o) map.drawBig(car); }
const act = {
  camera() { if (!playing) return; rig.mode = (rig.mode + 1) % MODES.length; applyCam(); toast(MODES[rig.mode]); }, reset() { if (playing) toRoad(car.x, car.z); }, map() { toggleMap(); }, menu() { if (mapOpen) toggleMap(false); else if (world) setPlaying(!playing); },
  time() { const k = Object.keys(TIMES), n = k[(k.indexOf(settings.time) + 1) % k.length]; setTime(n); toast(TIMES[n].label); }, aids() { car.assist = !car.assist; toast(car.assist ? 'Driver aids on' : 'Driver aids off'); }, mute() { sound.mute(!sound.muted); toast(sound.muted ? 'Sound off' : 'Sound on'); },
  up() { car.auto = false; car.shift(1); }, down() { car.auto = false; car.shift(-1); }, auto() { car.auto = true; if (car.gear < 1) car.gear = 1; toast('Automatic gearbox'); },
};
const input = new Input((a) => { if (car) act[a]?.(); }, $('view')); document.querySelectorAll('[data-act]').forEach(b => b.onclick = () => act[b.dataset.act]()); $('mapBtn').onclick = () => toggleMap(true); $('mapClose').onclick = () => toggleMap(false); $('go').onclick = () => setPlaying(true); document.body.classList.toggle('touch', isTouch);
document.addEventListener('visibilitychange', () => { if (playing) sound.pause(document.hidden); });

const tg = $('tach').getContext('2d');
function hud(dt) {
  hudT -= dt; $('speed').textContent = Math.round(car.kmh); $('gear').textContent = car.gear < 0 ? 'R' : car.kmh < 1 && car.throttle < .05 ? 'N' : car.gear;
  const W = 560, a0 = Math.PI * .75, sw = Math.PI * 1.5, max = 9000, A = (r) => a0 + sw * r / max; tg.clearRect(0, 0, W, W); tg.beginPath(); tg.arc(280, 280, 268, 0, 7); tg.fillStyle = 'rgba(11,26,29,.62)'; tg.fill(); tg.lineWidth = 20; tg.strokeStyle = '#ffffff26'; tg.beginPath(); tg.arc(280, 280, 238, a0, a0 + sw); tg.stroke(); tg.strokeStyle = '#d8402f'; tg.beginPath(); tg.arc(280, 280, 238, A(mod.spec.redline), a0 + sw); tg.stroke(); tg.strokeStyle = car.rpm > mod.spec.redline - 500 ? '#ff5a3c' : '#eef2ee'; tg.beginPath(); tg.arc(280, 280, 238, a0, A(car.rpm)); tg.stroke();
  tg.fillStyle = '#dfe6e3'; tg.font = '600 27px system-ui,Arial'; tg.textAlign = 'center'; tg.textBaseline = 'middle'; for (let k = 0; k <= 9; k++) { const t = A(k * 1000); tg.fillText(k, 280 + Math.cos(t) * 200, 280 + Math.sin(t) * 200); }
  map.drawMini(car); if (hudT > 0) return; hudT = .4; const n = world.roads.nearest(car.x, car.z, 26, true), d = world.roads.district(car.x, car.z); $('street').textContent = n ? n.road.en || n.road.ar : d?.name || 'Sheikh Zayed'; $('streetAr').textContent = n?.road.en ? n.road.ar : ''; $('district').textContent = n && d ? d.name : '';
}
function syncCar() {
  const o = model.car, w = car.w, R = mod.spec.wheelRadius; o.object.position.set(car.x, car.y, car.z); o.object.rotation.y = car.yaw; o.body.rotation.set(car.pitch, 0, car.roll);
  o.wheels.forEach((k, i) => { k.group.position.y = R + THREE.MathUtils.clamp(w[i].y - car.y, -.22, .16); k.steer.rotation.y = i < 2 ? car.steer : 0; k.spin.rotation.x = w[i].rot; }); o.steering.rotation.z = car.steer * -4.2 * -1 * -1; o.gauges(performance.now() / 1000, { rpm: car.rpm, kmh: car.kmh, gear: car.gear < 0 ? 'R' : String(car.gear) }); o.setLights({ night: TIMES[settings.time].night, brake: car.brake > .1 && playing, reverse: car.gear < 0 }); o.object.updateMatrixWorld(true);
}
function tick(now) {
  requestAnimationFrame(tick); if (window.__manual) return; const dt = Math.min(.1, (now - last) / 1000 || .016); last = now; frame(dt);
}
function frame(dt, draw = true) {
  if (!world || mapOpen) { if (mapOpen) return; renderer.render(scene, cam); return; } const v = Math.hypot(car.vx, car.vz), inp = input.read(dt, v), solid = world.ready(car.x, car.z, 30);
  if (solid) { car.update(dt, inp); if (car.impact > .8) { sound.hit(car.impact); rig.shake = Math.min(1.5, rig.shake + car.impact * .1); } } world.update(car.x, car.z, playing ? 6 : 14); if (clear > 0 && solid) { if (clear-- === 60) world.props.clearCars(car.x, car.z, 13, world.colliders); } syncCar(); fx.update(dt, car, mod.spec, .25 + .75 * (1 - TIMES[settings.time].night)); rig.update(dt, car, model, input.look, inp.back, world.terrain, !playing); sky.follow(car); if (playing) { hud(dt); sound.update(car, rig.mode === 1); }
  if (draw) renderer.render(scene, cam);
}
async function boot() {
  setTime(settings.time); choices('paints', Object.entries(mod.spec.paints).map(([n, v]) => [v, n]), +store.get('paint', Object.values(mod.spec.paints)[0]), (v) => { model.car.setPaint(v); store.set('paint', v); }, true);
  choices('times', Object.entries(TIMES).map(([k, t]) => [k, t.label]), settings.time, setTime); choices('quality', Object.keys(QUALITY).map(k => [k, k[0].toUpperCase() + k.slice(1)]), settings.quality, (v) => { store.set('quality', v); settings.quality = v; resize(); sky.set(settings.time); world.props.dirty = true; });
  try { world = await World.load('./data/', scene, renderer, (p) => ($('bar').style.width = p * 100 + '%')); } catch (e) { console.error(e); $('goText').textContent = location.protocol === 'file:' ? 'Start it with "npm start", not by double-clicking the file' : 'The map did not load. Refresh to try again.'; return; }
  world.setNight(TIMES[settings.time].night); rig.sight = (...p) => world.colliders.sight(...p); map = new CityMap(world.data, world.terrain); car = new Vehicle(mod.spec, world); const S = world.data.spawns; choices('spawns', S.map((s, i) => [i, s.name]), 0, (i) => { spawn = i; place(S[i].x, S[i].z, S[i].a); }); spawn = +(qs.get('spawn') || 0); place(S[spawn].x, S[spawn].z, S[spawn].a);
  $('bigmap').querySelector('canvas').onclick = (e) => { const [x, z] = map.pick(e); if (toRoad(x, z)) toggleMap(false); };
  const wait = setInterval(() => { let n = 0, t = 0; for (const c of world.chunks.values()) { t++; if (c.state === 'ready') n++; } $('bar').style.width = 30 + 70 * n / Math.max(t, 1) + '%'; if (world.ready(car.x, car.z, 200)) { clearInterval(wait); $('go').disabled = false; $('goText').textContent = 'Drive'; $('bar').style.width = 0; window.__ready = true; if (qs.has('go')) setPlaying(true); } }, 120);
  Object.assign(window, { ZD: { world, car, rig, input, act, place, toRoad, setPlaying, frame, setTime, renderer, scene, cam, model, settings, THREE } });   // handy in the browser console
}
boot(); requestAnimationFrame(tick);
