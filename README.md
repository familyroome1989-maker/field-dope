# Field DOPE

Mobile ballistics card for a 111-firearm library. It solves trajectory, a DOPE table, and 53-species game suitability with a Heun integrator, a G1/G7 drag table, and a Std-Pressure Only filter.

High-pressure loads stay hidden on Std-Pressure Only firearms. `.223` and `5.56` share a caliber family. 5.56 NATO loads are blocked in chambers marked .223 Rem; 5.56 NATO and .223 Wylde chambers accept both. Saved, chrono, and trued speeds are checked against SAAMI nominal velocities (reference data in src/ballistics/standards.ts), and expansion uses per-bullet-line maker figures (src/ballistics/expansion.ts).

**Use My Location & Weather** reads GPS altitude locally and sends coordinates rounded to about 0.02° to Open-Meteo. Temperature, wind, pressure, and altitude stay editable offline.

```bash
npm test
npm run dev
npm run build
npm run preview
```

Add to Home Screen from iPhone Safari. The service worker caches the app shell for airplane mode after the first online open.
