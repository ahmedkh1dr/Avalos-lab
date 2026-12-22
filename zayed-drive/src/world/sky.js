// Sky dome, sun, haze and image-based lighting for the chosen time of day.
import * as THREE from 'three';
import { q } from '../core/config.js';
export const TIMES = {
  morning:   { label: 'Morning',   sun: [70, 24],  sunCol: 0xffe3bd, sunI: 3.3, top: 0x3f78b8, hor: 0xe3d9c6, amb: .75, night: 0, exp: .92, fog: 1 },
  afternoon: { label: 'Afternoon', sun: [222, 48], sunCol: 0xfff1da, sunI: 3.7, top: 0x2f6db5, hor: 0xd9dcd8, amb: .8, night: 0, exp: .86, fog: .85 },
  sunset:    { label: 'Sunset',    sun: [262, 7],  sunCol: 0xff9a4d, sunI: 2.7, top: 0x3d5a8f, hor: 0xf2a56a, amb: .6, night: .45, exp: 1.02, fog: 1.1 },
  night:     { label: 'Night',     sun: [140, 42], sunCol: 0x93acd8, sunI: .55, top: 0x0a1226, hor: 0x3a3840, amb: .85, night: 1, exp: 1.25, fog: 1.1 },
};
export class Sky {
  constructor(scene, renderer) {
    this.scene = scene; this.renderer = renderer;
    this.u = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sun: { value: new THREE.Vector3() }, sc: { value: new THREE.Color() }, night: { value: 0 }, env: { value: 0 } };
    this.mat = new THREE.ShaderMaterial({ uniforms: this.u, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 d; void main(){ d=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 d; uniform vec3 top,hor,sun,sc; uniform float night,env;
        float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);} float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
        void main(){ vec3 v=normalize(d); float y=max(v.y,0.); vec3 c=mix(hor,top,pow(1.-exp(-y*4.2),.8)); float s=max(dot(v,sun),0.);
          c+=sc*(pow(s,6.)*.16+pow(s,64.)*.3)*(1.-night*.8); vec2 p=v.xz/(v.y+.12); float cl=n(p*1.1)*.55+n(p*2.6+9.)*.3+n(p*6.+3.)*.15; cl=smoothstep(.56,.95,cl)*smoothstep(.03,.3,v.y); c=mix(c,mix(hor,sc,.35)*(1.05-night*.85),cl*.5);
          if(night>.8&&v.y>0.){ vec2 g=floor(v.xz/(v.y+.4)*190.); c+=step(.9975,h(g))*vec3(.8)*smoothstep(0.,.4,v.y); }
          c+=sc*smoothstep(.99965,.9998,s)*(env>.5?0.:22.);
          if(env>.5&&v.y<0.) c=mix(hor*.5,vec3(.36,.31,.24)*(1.-night*.93),smoothstep(0.,-.15,v.y));
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), this.mat); this.dome.frustumCulled = false; this.dome.renderOrder = -10; scene.add(this.dome);
    this.sun = new THREE.DirectionalLight(); this.sun.castShadow = true; this.sun.shadow.bias = -.00025; this.sun.shadow.normalBias = .045; scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x8a7a60, .35); scene.add(this.hemi);
    this.pm = new THREE.PMREMGenerator(renderer); this.envScene = new THREE.Scene(); this.envScene.add(new THREE.Mesh(this.dome.geometry, this.mat)); this.dir = new THREE.Vector3();
  }
  set(name) {
    const t = this.t = TIMES[name], [az, el] = t.sun.map(v => v * Math.PI / 180); this.dir.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.u.top.value.set(t.top); this.u.hor.value.set(t.hor); this.u.sun.value.copy(this.dir); this.u.sc.value.set(t.sunCol); this.u.night.value = t.night;
    this.sun.color.set(t.sunCol); this.sun.intensity = t.sunI; this.hemi.intensity = t.amb * .45; this.hemi.color.set(t.top).lerp(new THREE.Color(0xffffff), .5);
    const S = q().shadow, R = q().shadowRange; if (this.sun.shadow.mapSize.x !== S) { this.sun.shadow.mapSize.set(S, S); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; } Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 10, far: 700 }); this.sun.shadow.camera.updateProjectionMatrix();
    const tm = this.renderer.toneMapping; this.renderer.toneMapping = THREE.NoToneMapping; this.u.env.value = 1; this.env?.dispose(); this.env = this.pm.fromScene(this.envScene, .02); this.u.env.value = 0; this.renderer.toneMapping = tm;
    this.scene.environment = this.env.texture; this.scene.environmentIntensity = t.amb; this.renderer.toneMappingExposure = t.exp;
    const f = new THREE.Color(t.hor); this.scene.fog = new THREE.FogExp2(f.getHex(), 1.55 / q().view * t.fog);
  }
  follow(p) { // keep the shadow map on the player, snapped to texels so edges do not shimmer
    const R = q().shadowRange, tx = 2 * R / q().shadow * 8, x = Math.round(p.x / tx) * tx, z = Math.round(p.z / tx) * tx; this.sun.target.position.set(x, p.y, z); this.sun.position.copy(this.dir).multiplyScalar(350).add(this.sun.target.position);
  }
}
