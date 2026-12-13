import { useId } from "react";
export function Bloom({ kind, level = 3 }: { kind: number; level?: number }) {
  const petal = ["#ffae23", "#ff5e98", "#7c83ff"][kind];
  return (
    <svg aria-hidden="true" viewBox="0 0 100 110" className="mg-plant">
      <path
        d="M50 94Q42 64 51 34"
        stroke="#158473"
        strokeWidth="7"
        fill="none"
      />
      <path d="M47 84Q15 86 10 56Q39 53 47 84" fill="#3bbe79" />
      <path d="M49 72Q82 77 88 47Q60 47 49 72" fill="#73d974" />
      {level >= 2 && (
        <g transform={`translate(50 34) scale(${level === 2 ? 0.68 : 1})`}>
          {kind === 1 ? (
            <g>
              <path
                d="M-21 2Q-18 -34 17 -10L23 5"
                stroke="#148a73"
                fill="none"
                strokeWidth="6"
              />
              {[-20, 1, 22].map((x, i) => (
                <g key={x} transform={`translate(${x} ${i === 1 ? -8 : 8})`}>
                  <path
                    d="M-13 7Q-14 -17 0 -17Q14 -17 13 7L0 17Z"
                    fill={i === 1 ? "#e73771" : petal}
                  />
                  <ellipse cx="-4" cy="-6" rx="3" ry="5" fill="#ffcbdf" />
                </g>
              ))}
            </g>
          ) : (
            <g>
              {Array.from({ length: kind === 0 ? 10 : 6 }, (_, i) => (
                <ellipse
                  key={i}
                  rx={kind === 0 ? 9 : 13}
                  ry="19"
                  cy="-17"
                  transform={`rotate(${i * (kind === 0 ? 36 : 60)})`}
                  fill={i % 2 ? petal : kind ? "#ac8dff" : "#ffda47"}
                />
              ))}
              <circle r="15" fill={kind ? "#99f2ff" : "#814729"} />
              <circle r="4" cx="-5" cy="-5" fill="white" opacity=".5" />
            </g>
          )}
        </g>
      )}
      <path d="M23 89Q50 82 77 89L70 106H30Z" fill="#c36347" />
      <rect x="20" y="85" width="60" height="10" rx="5" fill="#f69e58" />
    </svg>
  );
}
export function Rover({
  stride = 2,
  seed = 0,
}: {
  stride?: number;
  seed?: number;
}) {
  const id = useId().replace(/[^A-Za-z0-9]/g, "");
  return (
    <svg className="mg-rover" aria-hidden="true" viewBox="0 0 228 154">
      <defs>
        <linearGradient id={id + "shell"} x2="0" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".63" stopColor="#dff0ff" />
          <stop offset="1" stopColor="#8297ca" />
        </linearGradient>
        <linearGradient id={id + "visor"} x2=".2" y2="1">
          <stop stopColor="#2365a4" />
          <stop offset=".68" stopColor="#0d1d53" />
          <stop offset="1" stopColor="#25376d" />
        </linearGradient>
      </defs>
      <ellipse
        cx="113"
        cy="140"
        rx="108"
        ry="10"
        fill="#21143c"
        opacity=".32"
      />
      <g stroke="#201c46" strokeWidth="4" strokeLinejoin="round">
        <path d="M33 95V33L25 20" stroke="#392d65" strokeWidth="5" />
        <circle cx="25" cy="17" r="8" fill="#ffce42" />
        <rect x="24" y="60" width="74" height="46" rx="13" fill="#586aa6" />
        <path d="M41 62V47A21 21 0 0 1 83 47V62Z" fill="#b6fbff" />
        <rect x="86" y="63" width="88" height="44" rx="14" fill="#fda52f" />
        <rect
          x="83"
          y="17"
          width="103"
          height="71"
          rx="31"
          fill={`url(#${id}shell)`}
        />
        <rect
          x="101"
          y="26"
          width="79"
          height="51"
          rx="23"
          fill={`url(#${id}visor)`}
        />
        <rect x="78" y="37" width="18" height="30" rx="8" fill="#ffc244" />
        <path d="M22 82H176Q192 82 203 97L211 111H16L9 92Z" fill="#fcb633" />
        <path d="M30 113H202L187 126H48Z" fill="#4a467c" />
        <path
          d="M12 117Q18 91 46 93H167Q195 94 201 117Z"
          fill={`url(#${id}shell)`}
        />
      </g>
      <circle
        cx="62"
        cy="48"
        r="11"
        fill={["#ffac1c", "#fb4c85", "#826bff"][seed]}
      />
      <path
        d="M62 41q-7 -11 -14 -7q3 9 14 7q14 0 14 -9q-12 -1 -14 9"
        fill="#13865d"
      />
      <path
        d="M112 43Q122 26 152 33"
        fill="none"
        stroke="#78c9ff"
        strokeWidth="4"
        strokeLinecap="round"
        opacity=".45"
      />
      <g fill="#7cfff6">
        <rect x="121" y="43" width="8" height="17" rx="4" />
        <rect x="157" y="43" width="8" height="17" rx="4" />
      </g>
      <path
        d="M137 60q6 8 12 0"
        stroke="#aaffff"
        strokeWidth="4"
        strokeLinecap="round"
        fill="none"
      />
      <rect x="190" y="92" width="17" height="9" rx="4" fill="#fff8aa" />
      {[47, 110, 173].map(x => (
        <g
          key={x}
          transform={`translate(${x} 119) scale(${0.8 + stride * 0.085})`}
        >
          <circle r="24" fill="#232448" stroke="#151531" strokeWidth="6" />
          <circle r="17" fill="#576399" stroke="#858cc6" strokeWidth="3" />
          <g className="mg-spokes">
            {[0, 60, 120].map(a => (
              <path
                key={a}
                d="M0 -15V15"
                stroke="#dcecff"
                strokeWidth="5"
                transform={`rotate(${a})`}
              />
            ))}
          </g>
          <circle
            r="9"
            fill={["", "#63efc7", "#ffbb2b", "#bc9dff"][stride]}
            stroke="#212248"
            strokeWidth="3"
          />
        </g>
      ))}
    </svg>
  );
}
