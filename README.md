# Field DOPE

Mobile ballistics card for a 111-firearm library. It solves trajectory, a DOPE table, and 53-species game suitability with a Heun integrator, a G1/G7 drag table, and a Std-Pressure Only filter.

High-pressure loads stay hidden on Std-Pressure Only firearms. `.223` and `5.56` share a caliber family.

**Use My Location & Weather** reads GPS altitude locally and sends coordinates rounded to about 0.02° to Open-Meteo. Temperature, wind, pressure, and altitude stay editable offline.

```bash
npm test
npm run dev
npm run build
npm run preview
```

Add to Home Screen from iPhone Safari. The service worker caches the app shell for airplane mode after the first online open.
