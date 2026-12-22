// Global tuning. Quality presets trade draw distance and resolution for speed.
export const QUALITY = {
  low:    { view: 750,  pixelRatio: 1,   shadow: 1024, shadowRange: 55, props: 0.45, tex: 256, aa: false },
  medium: { view: 1250, pixelRatio: 1.5, shadow: 2048, shadowRange: 80, props: 0.8,  tex: 512, aa: true },
  high:   { view: 1900, pixelRatio: 2,   shadow: 4096, shadowRange: 110, props: 1.15, tex: 512, aa: true },
};
export const KERB = 0.15;               // pavement height above the road, metres
export const isTouch = matchMedia('(pointer: coarse)').matches;
export const settings = {
  quality: isTouch ? 'low' : 'medium',
  time: 'afternoon',
  units: 'km/h',
};
export const q = () => QUALITY[settings.quality];
