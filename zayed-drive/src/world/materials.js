// Shared materials. Ground and facades use texture arrays so a whole chunk is one draw call each.
import * as THREE from 'three';
import * as T from './textures.js';
import { q } from '../core/config.js';

const NOISE = `
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}`;

export function createMaterials(renderer) {
  const S = q().tex, aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const night = { value: 0 };
  const g = T.groundTextures(S, aniso), f = T.facadeTextures(S, aniso);

  const ground = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 });
  ground.onBeforeCompile = (s) => {
    s.uniforms.uMap = { value: g.map }; s.uniforms.uNrm = { value: g.normal };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float surf; varying float vSurf; varying vec3 vW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf=surf; vW=(modelMatrix*vec4(position,1.)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      precision highp sampler2DArray; uniform sampler2DArray uMap; uniform sampler2D uNrm; varying float vSurf; varying vec3 vW;${NOISE}
      const float SC[11]=float[11](.16,.16,.25,.22,.125,.09,.1,.05,.2,.06,.14);
      const float RG[11]=float[11](.86,.92,.85,1.,.8,1.,1.,.06,.95,1.,.82);`)
      .replace('#include <map_fragment>', `int sid=int(vSurf+.5); vec2 guv=vW.xz*SC[sid];
        vec3 gc=texture(uMap,vec3(guv,float(sid))).rgb; if(sid==3||sid==5||sid==6||sid==0||sid==10) gc=mix(gc,texture(uMap,vec3(mat2(.8,.6,-.6,.8)*guv*.31+.37,float(sid))).rgb,.5);
        float m1=vn(vW.xz*.021),m2=vn(vW.xz*.13+7.);
        if(sid!=7){ gc*=.8+.26*m1+.2*m2; }
        if(sid==0||sid==1||sid==10){ float dust=smoothstep(.52,.95,vn(vW.xz*.06+31.)*.7+m2*.35); gc=mix(gc,vec3(.42,.35,.26),dust*.32); gc*=1.-.16*smoothstep(.62,.66,vn(vW.xz*vec2(.09,.11)+90.)); }
        if(sid==3||sid==9){ gc=mix(gc,gc*vec3(1.28,1.08,.7),smoothstep(.5,.9,m1)*.7); }
        diffuseColor.rgb=gc;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=RG[int(vSurf+.5)];')
      .replace('#include <normal_fragment_maps>', `if(sid!=7){ vec3 dn=texture2D(uNrm,vW.xz*.55).xyz*2.-1.; float fd=1./(1.+length(vViewPosition)*.05); normal=normalize(normal+(viewMatrix*vec4(dn.x,0.,dn.y,0.)).xyz*.34*fd); }
        else { vec2 w=vec2(vn(vW.xz*1.7),vn(vW.xz*1.7+40.))-.5; normal=normalize(normal+(viewMatrix*vec4(w.x,0.,w.y,0.)).xyz*.12); }`);
  };

  const facade = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, vertexColors: true, emissive: 0xffffff });
  facade.onBeforeCompile = (s) => {
    s.uniforms.uMap = { value: f.map }; s.uniforms.uNrm = { value: f.normal }; s.uniforms.uMask = { value: f.mask }; s.uniforms.uNight = night;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 fuv; varying vec3 vF; varying vec3 vW; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvF=fuv; vW=(modelMatrix*vec4(position,1.)).xyz; vWN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      precision highp sampler2DArray; uniform sampler2DArray uMap,uNrm,uMask; uniform float uNight; varying vec3 vF; varying vec3 vW; varying vec3 vWN;${NOISE}`)
      .replace('#include <map_fragment>', `vec3 fu=vec3(vF.xy,floor(vF.z+.5)); vec4 fm=texture(uMask,fu); vec3 fc=texture(uMap,fu).rgb;
        diffuseColor.rgb=mix(fc*diffuseColor.rgb,fc,fm.g);
        diffuseColor.rgb*=.9+.16*vn(vW.xz*.3+vW.y*.4);`)
      .replace('#include <color_fragment>', '#ifdef USE_COLOR\n diffuseColor.rgb*=1.;\n#endif')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=fm.r;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=fm.g*.55;')
      .replace('#include <normal_fragment_maps>', `vec3 up=vec3(0.,1.,0.); vec3 tw=abs(vWN.y)>.9?vec3(1.,0.,0.):normalize(cross(up,vWN)); vec3 bw=cross(vWN,tw);
        vec3 nn=texture(uNrm,fu).xyz*2.-1.; float fd=1./(1.+length(vViewPosition)*.012);
        normal=normalize(normal+(viewMatrix*vec4(tw*nn.x+bw*nn.y,0.)).xyz*.9*fd);`)
      .replace('#include <emissivemap_fragment>', 'float lit=fm.b*step(.35,vn(floor(vF.xy*4.)*1.7+vW.xz*.004)); totalEmissiveRadiance=vec3(1.,.74,.42)*lit*uNight*1.5;');
  };
  // vertex tint must be applied before our map code
  const fob = facade.onBeforeCompile;
  facade.onBeforeCompile = (s, r) => { fob(s, r); s.fragmentShader = s.fragmentShader.replace('vec3 fu=vec3(vF.xy', '#ifdef USE_COLOR\n diffuseColor.rgb*=vColor;\n#endif\n vec3 fu=vec3(vF.xy'); };

  const kerbTex = T.kerbTexture();
  return {
    night, ground, facade,
    kerb: new THREE.MeshStandardMaterial({ map: kerbTex, vertexColors: true, roughness: .9, side: THREE.DoubleSide }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -6 }),
    sign: (map) => { const m = new THREE.MeshStandardMaterial({ map, roughness: .55, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: .12, transparent: false }); m.userData.sign = true; return m; },
  };
}
