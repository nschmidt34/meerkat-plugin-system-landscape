/* Gebaeude Teil A: Notebook (Claude-Haus), GPU-Turm, Server, Mini-PC, 3D-Drucker, Platine, Router, Globus (Internet).
   Die Modelle liegen in c3a_laptop.js (Claude-Haus) und c3a_devices.js (Rest); gemeinsame Bausteine in c3a_kit.js (Sammler, Materialien), c3a_props.js (Kleinteile), c3a_tex.js (Texturen).
   Vertrag: Funktion (ctx) baut in ctx.g, setzt ctx.w/d/h, meldet Leuchtmaterialien in ctx.lights, Bewegung ueber ctx.anims. */
import { laptop } from './c3a_laptop.js';
import { DEV } from './c3a_devices.js';

export const BUILD_A = Object.assign({ laptop }, DEV);
