/**
 * Global hidden SVG optical lens filters that provide real convex bezel refraction
 * (Apple iOS 26 / Liquid Glass style) for floating navigation capsules, mini players,
 * and glass controls on Chromium / Android WebView. Falls back gracefully to high-saturation
 * backdrop blur on engines without SVG backdrop-filter url() support.
 */
const BAR_DISPLACEMENT_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 64" preserveAspectRatio="none">
    <defs>
      <linearGradient id="rx" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="rgb(255,128,128)"/>
        <stop offset="14%" stop-color="rgb(138,128,128)"/>
        <stop offset="50%" stop-color="rgb(128,128,128)"/>
        <stop offset="86%" stop-color="rgb(118,128,128)"/>
        <stop offset="100%" stop-color="rgb(0,128,128)"/>
      </linearGradient>
      <linearGradient id="ry" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="rgb(128,255,128)"/>
        <stop offset="28%" stop-color="rgb(128,136,128)"/>
        <stop offset="50%" stop-color="rgb(128,128,128)"/>
        <stop offset="72%" stop-color="rgb(128,120,128)"/>
        <stop offset="100%" stop-color="rgb(128,0,128)"/>
      </linearGradient>
    </defs>
    <rect width="256" height="64" fill="rgb(128,128,128)"/>
    <rect width="256" height="64" fill="url(#rx)" style="mix-blend-mode:screen;opacity:0.5"/>
    <rect width="256" height="64" fill="url(#ry)" style="mix-blend-mode:overlay"/>
  </svg>`
);

const LENS_DISPLACEMENT_SVG = encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" preserveAspectRatio="none">
    <defs>
      <radialGradient id="dome" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="rgb(128,128,128)"/>
        <stop offset="68%" stop-color="rgb(128,128,128)"/>
        <stop offset="88%" stop-color="rgb(176,176,128)"/>
        <stop offset="100%" stop-color="rgb(245,245,128)"/>
      </radialGradient>
    </defs>
    <rect width="128" height="128" fill="rgb(128,128,128)"/>
    <circle cx="64" cy="64" r="64" fill="url(#dome)"/>
  </svg>`
);

export function LiquidGlassFilter() {
  return (
    <svg
      aria-hidden="true"
      width="0"
      height="0"
      className="pointer-events-none fixed left-0 top-0 h-0 w-0 overflow-hidden"
      style={{ position: 'fixed', width: 0, height: 0, overflow: 'hidden' }}
    >
      <defs>
        <filter
          id="vesper-liquid-refract-bar"
          x="-6%"
          y="-10%"
          width="112%"
          height="120%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={`data:image/svg+xml;utf8,${BAR_DISPLACEMENT_SVG}`}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="dispMap"
          />
          <feGaussianBlur in="dispMap" stdDeviation="1.6" result="softMap" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="softMap"
            scale="24"
            xChannelSelector="R"
            yChannelSelector="G"
            result="refracted"
          />
          <feColorMatrix
            in="refracted"
            type="saturate"
            values="1.35"
            result="vivid"
          />
        </filter>

        <filter
          id="vesper-liquid-refract-lens"
          x="-8%"
          y="-8%"
          width="116%"
          height="116%"
          colorInterpolationFilters="sRGB"
        >
          <feImage
            href={`data:image/svg+xml;utf8,${LENS_DISPLACEMENT_SVG}`}
            x="0"
            y="0"
            width="100%"
            height="100%"
            preserveAspectRatio="none"
            result="lensMap"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="14"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
      </defs>
    </svg>
  );
}
