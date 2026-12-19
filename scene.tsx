export type SceneProps = {
  foggy?: boolean;
  night?: boolean;
};

export function Scene({ foggy = false, night = false }: SceneProps) {
  const skyTop = night ? "#1b3650" : foggy ? "#adc4d3" : "#9cc5de";
  const skyBottom = night ? "#4a6f8c" : foggy ? "#e8f0f4" : "#eef9ff";
  const mountain1 = night ? "#2b4b66" : foggy ? "#b8cbd6" : "#b2d1e1";
  const mountain2 = night ? "#213f59" : foggy ? "#9eb6c6" : "#91b7cc";
  const mountain3 = night ? "#173247" : foggy ? "#7f9fb3" : "#6591ac";
  const snowField = night ? "#b8cfde" : foggy ? "#e2edf2" : "#e6f3fa";

  return (
    <svg
      className="hero-scene"
      viewBox="0 0 780 240"
      preserveAspectRatio="xMaxYMax slice"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="fogroute-scene-sky" x2="0" y2="1">
          <stop stopColor={skyTop} />
          <stop offset=".75" stopColor={skyBottom} />
        </linearGradient>
        <linearGradient id="fogroute-scene-body" x2="0" y2="1">
          <stop stopColor={night ? "#c4dae8" : "#e7f5fb"} />
          <stop offset=".72" stopColor={night ? "#6b91ae" : "#89afc9"} />
          <stop offset="1" stopColor="#314e66" />
        </linearGradient>
        <path
          id="fogroute-scene-pine"
          d="M0 0l-7 19h4l-9 14h6l-11 18h14v6h6v-6h14L6 33h6L3 19h4Z"
        />
        <pattern
          id="fogroute-scene-windows"
          width="24"
          height="23"
          patternUnits="userSpaceOnUse"
        >
          <rect
            width="20"
            height="19"
            rx="3"
            fill={night ? "#f7de9c" : "#15334c"}
          />
          <path
            d="M2 2h16L2 11"
            fill={night ? "#fff1c7" : "#426782"}
          />
        </pattern>
      </defs>
      <path fill="url(#fogroute-scene-sky)" d="M0 0h780v240H0z" />
      <circle
        cx="444"
        cy="69"
        r={night ? 24 : 38}
        fill={night ? "#e8f2ff" : "#fff5d8"}
        opacity={foggy ? 0.55 : 0.95}
      />
      {[
        "M0 115L180 36 290 107 361 60 441 118 630 14 780 122V240H0",
        "M0 125L230 70 394 139 506 82 569 107 710 36 780 70V240H0",
        "M0 154Q250 95 396 154T780 86V240H0",
      ].map((d, i) => (
        <path
          key={d}
          d={d}
          fill={[mountain1, mountain2, mountain3][i]}
        />
      ))}
      <path
        d="M538 65l92-51 78 56-64-31 11 20-32-25-10 20-6-10z"
        fill={night ? "#9cbdd2" : "#deeff7"}
        opacity={foggy ? 0.65 : 1}
      />
      {[0, 1].map((j) => (
        <g key={j} fill={j ? (night ? "#1d3d54" : "#315b76") : night ? "#2b526b" : "#547f97"}>
          {Array.from({ length: 72 }, (_, i) => (
            <use
              key={i}
              href="#fogroute-scene-pine"
              transform={
                "translate(" +
                i * 11 +
                " " +
                (132 +
                  j * 20 +
                  19 * Math.sin(i * 1.7) -
                  Math.max(0, i - 43) * 3) +
                ") scale(" +
                (0.55 + ((i * 13) % 11) * 0.06 + j * 0.42) +
                ")"
              }
            />
          ))}
        </g>
      ))}
      <path fill={snowField} d="M0 168Q344 150 780 183V240H0" />
      <path
        stroke="#557589"
        strokeWidth="5"
        d="M780 222L265 180 703 240M780 211L265 180"
        fill="none"
      />
      <g stroke="#44637c" fill="none">
        <path
          d="M300 180V104h43M405 183V74h60M727 212V28h-90"
          strokeWidth="3"
        />
        <path d="M0 67Q160 127 343 104L465 74Q530 80 637 28L780 0M405 99l36-25m286-14-42-32" />
      </g>
      <g transform="translate(464 103)">
        <path fill="#172e43" d="M69 61l250-27v70L20 84Z" />
        <path fill="url(#fogroute-scene-body)" d="M63 4L340 -14V94L9 81Z" />
        <path fill="#0d5772" d="M79 22L329 7v40L64 49Z" />
        <path fill="url(#fogroute-scene-windows)" d="M90 22L332 10v35L90 45Z" />
        <path fill="#ec603b" d="M35 58L336 61V71L36 66Z" />
        {[138, 229, 315].map((x) => (
          <g key={x}>
            <path d={"M" + x + " 0v90"} stroke="#33536b" strokeWidth="6" />
            <rect
              x={x + 7}
              y="9"
              width="17"
              height="68"
              rx="2"
              fill="#11768b"
            />
            <rect x={x + 10} y="16" width="11" height="23" fill="#122e45" />
          </g>
        ))}
        <path
          fill="#f6fbff"
          d="M0 66Q12 10 47 4H83Q104 5 94 45L77 82H11Q-4 81 0 66"
        />
        <path fill="#133348" d="M11 49Q27 10 49 11H80Q94 15 78 47L56 52Z" />
        <path d="M20 42L44 15h21L31 43Z" fill="#39617b" />
        <path fill="#e95c36" d="M0 63L57 66 94 42 84 68 61 80H3Z" />
        <path fill="#223e56" d="M2 74h56l24-10-8 19-54 3z" />
        <path stroke="#fff8b9" strokeWidth="5" d="M6 60h10m21 1h13" />
      </g>
      {Array.from({ length: 55 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 97) % 780}
          cy={(i * 43) % 224}
          r={(i % 3) * 0.58 + 0.65}
          fill="white"
          opacity={foggy ? 0.5 : 0.7}
        />
      ))}
      {foggy && (
        <>
          <rect x="0" y="96" width="780" height="58" fill="#eef6fa" opacity="0.34" />
          <rect x="0" y="150" width="780" height="90" fill="#eef6fa" opacity="0.28" />
        </>
      )}
    </svg>
  );
}
