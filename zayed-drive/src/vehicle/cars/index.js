// Car registry. To add a car: copy saqr-v12.js, change it, and list it here.
// A car module exports { spec, build(paintHex) } - see saqr-v12.js for the contract.
import * as saqr from './saqr-v12.js';
export const CARS = { 'saqr-v12': saqr };
export const DEFAULT_CAR = 'saqr-v12';
