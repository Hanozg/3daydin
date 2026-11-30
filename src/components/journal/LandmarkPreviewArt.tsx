import { AncientCityId } from '../../types/game';

interface LandmarkPreviewArtProps {
  id: string;
  discovered?: boolean;
  className?: string;
}

/**
 * Hand-crafted lo-fi Aegean architectural elevations matching the game's
 * cream, travertine beige, terracotta, olive, and Aegean-sky visual language.
 */
export function LandmarkPreviewArt({
  id,
  discovered = true,
  className = '',
}: LandmarkPreviewArtProps) {
  const skyGradId = `sky-${id}`;
  const sunGradId = `sun-${id}`;

  const renderArchitecture = () => {
    switch (id) {
      case 'kentmeydani':
        return (
          <>
            {/* Distant skyline silhouettes */}
            <rect x="8" y="88" width="38" height="32" rx="1.5" fill="#DFCBB0" />
            <rect x="274" y="84" width="38" height="36" rx="1.5" fill="#DFCBB0" />
            {/* Travertine plaza deck */}
            <polygon points="0,122 320,122 320,180 0,180" fill="#E8D8BE" />
            <line x1="0" y1="122" x2="320" y2="122" stroke="#C8B08E" strokeWidth="1" />
            {/* Geometric turquoise reflection pool in front of monument */}
            <polygon points="48,144 272,144 290,170 30,170" fill="#5D9FA3" />
            <polygon points="56,148 264,148 278,166 42,166" fill="#73B5B8" opacity="0.7" />
            <line x1="72" y1="156" x2="128" y2="156" stroke="#E8F4F2" strokeWidth="1.2" opacity="0.65" />
            <line x1="186" y1="160" x2="246" y2="160" stroke="#E8F4F2" strokeWidth="1.2" opacity="0.55" />
            {/* Stepped Efeler & Atatürk Monument plinth */}
            <rect x="122" y="114" width="76" height="12" fill="#D4C2A6" stroke="#9F8769" strokeWidth="1" />
            <rect x="134" y="102" width="52" height="12" fill="#E6D8C0" stroke="#9F8769" strokeWidth="1" />
            <rect x="148" y="76" width="24" height="26" fill="#C9B496" stroke="#8C7355" strokeWidth="1" />
            {/* Bronze Efeler statue silhouette */}
            <path d="M155,76 L157,57 L160,52 L163,57 L165,76 Z" fill="#4E3B2B" />
            <circle cx="160" cy="49" r="3.5" fill="#4E3B2B" />
            <path d="M152,65 L146,58 M168,65 L174,58" stroke="#4E3B2B" strokeWidth="2.2" strokeLinecap="round" />
            {/* Tall Turkish flag beside monument */}
            <line x1="214" y1="34" x2="214" y2="122" stroke="#7A6550" strokeWidth="2" />
            <path d="M214,36 Q228,33 242,38 Q228,45 214,50 Z" fill="#C44536" />
            <circle cx="223" cy="42.5" r="2.1" fill="#FBF6EC" />
            {/* Palms flanking square */}
            <g stroke="#5D7D4E" strokeWidth="1.8" fill="none" strokeLinecap="round">
              <line x1="48" y1="122" x2="48" y2="86" stroke="#8E6F52" strokeWidth="3" />
              <path d="M48,86 Q34,78 26,88 M48,86 Q40,73 48,70 M48,86 Q60,77 68,87 M48,86 Q58,84 65,94" />
              <line x1="272" y1="122" x2="272" y2="88" stroke="#8E6F52" strokeWidth="3" />
              <path d="M272,88 Q258,80 250,90 M272,88 Q266,75 273,72 M272,88 Q285,80 293,89" />
            </g>
          </>
        );

      case 'saribelediye':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#E6D5B8" />
            {/* Wide curved bronze-gold lower municipal base */}
            <path d="M52,130 L52,96 Q160,82 268,96 L268,130 Z" fill="#D5B278" stroke="#8A693E" strokeWidth="1.2" />
            {/* Glass curtain ribs on base */}
            {[76, 102, 128, 154, 180, 206, 232, 250].map((x) => (
              <line key={x} x1={x} y1="92" x2={x} y2="129" stroke="#F6E5BF" strokeWidth="1.2" opacity="0.7" />
            ))}
            {/* Stepped golden-bronze cylindrical glass tower */}
            <path d="M104,94 L104,48 Q160,36 216,48 L216,94 Z" fill="#C99E59" stroke="#7E5D33" strokeWidth="1.2" />
            <path d="M120,46 L120,32 Q160,24 200,32 L200,46 Z" fill="#E0C38A" stroke="#7E5D33" strokeWidth="1.2" />
            {/* Horizontal glass floor bands */}
            <path d="M105,62 Q160,52 215,62" fill="none" stroke="#F8EBD0" strokeWidth="1.4" opacity="0.8" />
            <path d="M105,76 Q160,67 215,76" fill="none" stroke="#F8EBD0" strokeWidth="1.4" opacity="0.8" />
            <path d="M126,94 L126,44 M150,92 L150,41 M174,92 L174,41 M196,94 L196,44" stroke="#8F6A38" strokeWidth="0.9" opacity="0.6" />
            {/* Foreground black granite stepped Atatürk monument */}
            <rect x="132" y="152" width="56" height="8" fill="#3B332D" />
            <rect x="140" y="144" width="40" height="8" fill="#4C423A" />
            <rect x="152" y="126" width="16" height="18" fill="#5B5046" />
            <path d="M157,126 L158,113 L162,113 L163,126 Z" fill="#352B23" />
            <circle cx="160" cy="110" r="2.8" fill="#352B23" />
            {/* Trees */}
            <circle cx="34" cy="116" r="14" fill="#6F8C58" />
            <circle cx="288" cy="114" r="15" fill="#6F8C58" />
          </>
        );

      case 'forumaydin':
        return (
          <>
            <polygon points="0,126 320,126 320,180 0,180" fill="#E9DAC0" />
            {/* Left open-air travertine & terracotta wing */}
            <rect x="18" y="68" width="96" height="62" fill="#F0E2C8" stroke="#9C7F5F" strokeWidth="1.2" />
            <rect x="18" y="68" width="96" height="11" fill="#C45842" />
            <rect x="30" y="88" width="22" height="26" rx="1" fill="#6D8D96" opacity="0.8" />
            <rect x="60" y="88" width="22" height="26" rx="1" fill="#6D8D96" opacity="0.8" />
            <rect x="88" y="88" width="18" height="26" rx="1" fill="#6D8D96" opacity="0.8" />
            {/* Right open-air wing */}
            <rect x="206" y="68" width="96" height="62" fill="#F0E2C8" stroke="#9C7F5F" strokeWidth="1.2" />
            <rect x="206" y="68" width="96" height="11" fill="#C45842" />
            <rect x="216" y="88" width="20" height="26" rx="1" fill="#6D8D96" opacity="0.8" />
            <rect x="244" y="88" width="22" height="26" rx="1" fill="#6D8D96" opacity="0.8" />
            <rect x="274" y="88" width="18" height="26" rx="1" fill="#6D8D96" opacity="0.8" />
            {/* Central soaring glass atrium canopy */}
            <path d="M108,66 Q160,36 212,66 L204,76 Q160,50 116,76 Z" fill="#A9CDD4" stroke="#5A7C84" strokeWidth="1.2" />
            <line x1="160" y1="48" x2="160" y2="128" stroke="#7E9AA0" strokeWidth="1.2" opacity="0.7" />
            <rect x="122" y="76" width="76" height="52" fill="#E3D2B6" stroke="#9C7F5F" strokeWidth="1" />
            <path d="M138,128 L138,94 Q160,82 182,94 L182,128 Z" fill="#6B8E99" opacity="0.75" />
            {/* Central courtyard pool & palms */}
            <ellipse cx="160" cy="152" rx="48" ry="11" fill="#68A8AB" stroke="#CBB694" strokeWidth="2" />
            <line x1="138" y1="152" x2="182" y2="152" stroke="#E9F5F4" strokeWidth="1.2" opacity="0.75" />
            <g stroke="#56794B" strokeWidth="1.7" fill="none" strokeLinecap="round">
              <line x1="98" y1="142" x2="98" y2="104" stroke="#8C6E52" strokeWidth="2.8" />
              <path d="M98,104 Q86,98 80,106 M98,104 Q94,92 100,90 M98,104 Q110,98 115,107" />
              <line x1="224" y1="142" x2="224" y2="104" stroke="#8C6E52" strokeWidth="2.8" />
              <path d="M224,104 Q212,98 206,106 M224,104 Q220,92 226,90 M224,104 Q236,98 242,107" />
            </g>
          </>
        );

      case 'kipaavm':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#DED4C3" />
            {/* Parking courtyard stripes */}
            <line x1="36" y1="158" x2="92" y2="158" stroke="#F8F2E6" strokeWidth="1.5" strokeDasharray="6 6" />
            <line x1="228" y1="158" x2="284" y2="158" stroke="#F8F2E6" strokeWidth="1.5" strokeDasharray="6 6" />
            {/* Wide horizontal hypermarket block */}
            <rect x="24" y="72" width="272" height="58" rx="2" fill="#EFE4D2" stroke="#9B856A" strokeWidth="1.2" />
            {/* Signature architectural blue & terracotta-red fascia bands */}
            <rect x="24" y="72" width="272" height="11" fill="#3B6384" />
            <rect x="24" y="83" width="272" height="4.5" fill="#C44D3A" />
            {/* Glazed central atrium entrance & canopy */}
            <polygon points="108,64 212,64 222,74 98,74" fill="#C44D3A" />
            <rect x="114" y="88" width="92" height="42" fill="#7EA1AE" stroke="#53717D" strokeWidth="1.2" />
            <line x1="144" y1="88" x2="144" y2="130" stroke="#DCE9ED" strokeWidth="1.2" />
            <line x1="176" y1="88" x2="176" y2="130" stroke="#DCE9ED" strokeWidth="1.2" />
            <line x1="114" y1="108" x2="206" y2="108" stroke="#DCE9ED" strokeWidth="1.2" />
            {/* Side storefront windows */}
            <rect x="42" y="98" width="52" height="22" fill="#89A4AF" opacity="0.7" />
            <rect x="226" y="98" width="52" height="22" fill="#89A4AF" opacity="0.7" />
            {/* Boulevard lamp & trees */}
            <circle cx="16" cy="116" r="11" fill="#6B8755" />
            <circle cx="304" cy="116" r="11" fill="#6B8755" />
          </>
        );

      case 'sevgiyolu':
        return (
          <>
            {/* Cobblestone perspective avenue */}
            <polygon points="0,120 320,120 320,180 0,180" fill="#E3D2B7" />
            <polygon points="118,120 202,120 278,180 42,180" fill="#D5C0A0" />
            <line x1="160" y1="120" x2="160" y2="180" stroke="#EFE2CC" strokeWidth="1.4" strokeDasharray="5 5" />
            {/* Side Aegean buildings & shop awnings */}
            <rect x="10" y="54" width="68" height="74" fill="#EFE0C6" stroke="#A68B6B" strokeWidth="1.1" />
            <polygon points="10,96 78,96 84,108 10,108" fill="#C45842" />
            <rect x="242" y="50" width="68" height="78" fill="#E9D8BC" stroke="#A68B6B" strokeWidth="1.1" />
            <polygon points="242,94 310,94 310,106 236,106" fill="#5D7D52" />
            {/* Decorative pedestrian light arches */}
            <path d="M62,134 L62,74 Q160,42 258,74 L258,134" fill="none" stroke="#6E523A" strokeWidth="3" />
            <path d="M98,128 L98,84 Q160,60 222,84 L222,128" fill="none" stroke="#856549" strokeWidth="2.2" />
            {/* Warm glowing string-light bulbs along arch */}
            {[86, 110, 135, 160, 185, 210, 234].map((x, idx) => {
              const y = 65 - Math.sin(((idx + 1) / 8) * Math.PI) * 14;
              return <circle key={x} cx={x} cy={y} r="3.2" fill="#F8D27C" stroke="#C47C2E" strokeWidth="0.9" />;
            })}
            {/* Cozy benches */}
            <rect x="86" y="136" width="26" height="6" rx="1" fill="#8C5D3B" />
            <rect x="208" y="136" width="26" height="6" rx="1" fill="#8C5D3B" />
          </>
        );

      case 'beycamii':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#E6D6BC" />
            {/* Main stone harim */}
            <rect x="96" y="84" width="122" height="46" fill="#EFE2CA" stroke="#9B8264" strokeWidth="1.2" />
            {/* Octagonal drum & lead-covered main dome */}
            <rect x="118" y="70" width="78" height="15" fill="#E2D2B6" stroke="#9B8264" strokeWidth="1" />
            <path d="M114,70 Q157,26 200,70 Z" fill="#8A8E8C" stroke="#5A5F5E" strokeWidth="1.2" />
            <line x1="157" y1="36" x2="157" y2="25" stroke="#B68A42" strokeWidth="1.8" />
            <circle cx="157" cy="24" r="2.2" fill="#B68A42" />
            {/* Three small portico domes */}
            {[114, 157, 200].map((cx) => (
              <g key={cx}>
                <path d={`M${cx - 17},102 Q${cx},84 ${cx + 17},102 Z`} fill="#959A97" stroke="#626866" strokeWidth="1" />
                <path d={`M${cx - 10},130 L${cx - 10},112 Q${cx},104 ${cx + 10},112 L${cx + 10},130`} fill="#C4B094" opacity="0.65" />
              </g>
            ))}
            {/* Single-balcony stone minaret */}
            <rect x="224" y="46" width="13" height="84" fill="#EFE2CA" stroke="#9B8264" strokeWidth="1.1" />
            <rect x="221" y="64" width="19" height="5" fill="#D5C2A4" stroke="#8C7355" strokeWidth="0.9" />
            <polygon points="223,46 230.5,24 238,46" fill="#7D8381" stroke="#555A58" strokeWidth="1" />
            {/* Cypress trees */}
            <ellipse cx="64" cy="100" rx="9" ry="28" fill="#4C6B42" />
            <ellipse cx="264" cy="102" rx="10" ry="26" fill="#547448" />
          </>
        );

      case 'ramazanpasa':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#E5D5BA" />
            {/* Flanking terracotta-roofed bazaar shops */}
            <rect x="18" y="96" width="66" height="34" fill="#F0E3CC" stroke="#9C8263" strokeWidth="1.1" />
            <polygon points="14,96 86,96 80,84 20,84" fill="#C45842" />
            <rect x="236" y="96" width="66" height="34" fill="#F0E3CC" stroke="#9C8263" strokeWidth="1.1" />
            <polygon points="234,96 306,96 300,84 240,84" fill="#C45842" />
            {/* Mosque main cube & single dome */}
            <rect x="104" y="80" width="108" height="50" fill="#F4E8D4" stroke="#9B8264" strokeWidth="1.2" />
            <path d="M114,80 Q158,34 202,80 Z" fill="#8C908D" stroke="#5E6361" strokeWidth="1.2" />
            <line x1="158" y1="45" x2="158" y2="33" stroke="#B68A42" strokeWidth="1.8" />
            {/* Arched courtyard portico */}
            {[120, 146, 172, 198].map((cx) => (
              <path key={cx} d={`M${cx - 9},130 L${cx - 9},108 Q${cx},99 ${cx + 9},108 L${cx + 9},130`} fill="#CBB596" />
            ))}
            {/* Stone minaret */}
            <rect x="86" y="48" width="12" height="82" fill="#EFE1C9" stroke="#9B8264" strokeWidth="1.1" />
            <rect x="83" y="66" width="18" height="4.5" fill="#D4C0A2" />
            <polygon points="85,48 92,28 99,48" fill="#7C817F" />
            {/* Courtyard tree */}
            <circle cx="158" cy="146" r="9" fill="#5D7D4E" opacity="0.85" />
          </>
        );

      case 'cihanoglu':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#E4D4B9" />
            {/* Defensive crenellated Cihanoğlu Stone Tower */}
            <rect x="44" y="42" width="44" height="88" fill="#DFCEB3" stroke="#8C7355" strokeWidth="1.2" />
            {[44, 55, 66, 77].map((x) => (
              <rect key={x} x={x} y="35" width="7" height="7" fill="#DFCEB3" stroke="#8C7355" strokeWidth="1" />
            ))}
            <rect x="61" y="62" width="10" height="18" rx="4" fill="#6B533E" />
            {/* Külliye mosque with wavy Baroque pediment */}
            <rect x="114" y="84" width="108" height="46" fill="#F2E5CF" stroke="#9A8062" strokeWidth="1.2" />
            <path d="M114,84 Q140,70 168,78 Q196,70 222,84" fill="#E6D5B8" stroke="#9A8062" strokeWidth="1.2" />
            <path d="M132,76 Q168,38 204,76 Z" fill="#8B908D" stroke="#5A605E" strokeWidth="1.2" />
            {/* Medrese arched courtyard wing */}
            <rect x="222" y="96" width="76" height="34" fill="#EDE0C8" stroke="#9A8062" strokeWidth="1.1" />
            <polygon points="222,96 300,96 294,86 222,86" fill="#C45842" />
            {[236, 258, 280].map((cx) => (
              <path key={cx} d={`M${cx - 7},130 L${cx - 7},112 Q${cx},104 ${cx + 7},112 L${cx + 7},130`} fill="#C5B092" />
            ))}
            {/* Minaret */}
            <rect x="100" y="54" width="10" height="76" fill="#EFE2CA" stroke="#9A8062" strokeWidth="1" />
            <polygon points="99,54 105,36 111,54" fill="#7D8381" />
          </>
        );

      case 'nasuhpasa':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#E3D2B6" />
            {/* Two-story Zincirli Han alternating stone & terracotta brick bands */}
            <rect x="34" y="64" width="252" height="66" fill="#E9D8BC" stroke="#957A5C" strokeWidth="1.3" />
            {[74, 86, 98, 110, 122].map((y) => (
              <line key={y} x1="35" y1={y} x2="285" y2={y} stroke="#C26A4E" strokeWidth="2.2" opacity="0.55" />
            ))}
            {/* Alaturka tile hipped roof */}
            <polygon points="26,64 294,64 278,46 42,46" fill="#C45842" stroke="#8C3C2A" strokeWidth="1.1" />
            {/* Two tiers of arched courtyard galleries */}
            {[64, 102, 140, 178, 216, 254].map((cx) => (
              <g key={cx}>
                <path d={`M${cx - 12},95 L${cx - 12},78 Q${cx},70 ${cx + 12},78 L${cx + 12},95`} fill="#6A513C" opacity="0.72" />
                <path d={`M${cx - 12},130 L${cx - 12},110 Q${cx},102 ${cx + 12},110 L${cx + 12},130`} fill="#594230" opacity="0.82" />
              </g>
            ))}
            {/* Octagonal courtyard şadırvan */}
            <rect x="142" y="144" width="36" height="14" fill="#DFCEB2" stroke="#8C7355" strokeWidth="1" />
            <polygon points="136,144 184,144 176,132 144,132" fill="#8C908D" />
          </>
        );

      case 'yagcilarici':
        return (
          <>
            <polygon points="0,126 320,126 320,180 0,180" fill="#E2D1B5" />
            <polygon points="114,126 206,126 254,180 66,180" fill="#D4C0A0" />
            {/* Parallel Arasta shop wings with striped awnings */}
            <rect x="14" y="68" width="90" height="62" fill="#F0E2CA" stroke="#9B8264" strokeWidth="1.1" />
            <polygon points="14,68 104,68 98,56 14,56" fill="#C45842" />
            <polygon points="18,100 104,100 110,112 18,112" fill="#C85A3B" />
            <line x1="36" y1="100" x2="38" y2="112" stroke="#FAF2E2" strokeWidth="4" />
            <line x1="62" y1="100" x2="64" y2="112" stroke="#FAF2E2" strokeWidth="4" />
            <line x1="88" y1="100" x2="90" y2="112" stroke="#FAF2E2" strokeWidth="4" />

            <rect x="216" y="68" width="90" height="62" fill="#F0E2CA" stroke="#9B8264" strokeWidth="1.1" />
            <polygon points="216,68 306,68 306,56 222,56" fill="#C45842" />
            <polygon points="216,100 302,100 302,112 210,112" fill="#5D7D52" />
            <line x1="234" y1="100" x2="232" y2="112" stroke="#FAF2E2" strokeWidth="4" />
            <line x1="260" y1="100" x2="258" y2="112" stroke="#FAF2E2" strokeWidth="4" />
            <line x1="286" y1="100" x2="284" y2="112" stroke="#FAF2E2" strokeWidth="4" />

            {/* Stone Arasta entrance archway */}
            <path d="M104,130 L104,62 L216,62 L216,130 L194,130 L194,94 Q160,68 126,94 L126,130 Z" fill="#E3D2B6" stroke="#8C7355" strokeWidth="1.3" />
            {/* Olive oil terracotta amphorae */}
            <ellipse cx="98" cy="144" rx="7" ry="10" fill="#B8563A" />
            <ellipse cx="222" cy="144" rx="7" ry="10" fill="#B8563A" />
          </>
        );

      case 'trengari':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#E1D2BA" />
            {/* Historic railway tracks in foreground */}
            <line x1="0" y1="158" x2="320" y2="158" stroke="#7A6552" strokeWidth="2.4" />
            <line x1="0" y1="168" x2="320" y2="168" stroke="#7A6552" strokeWidth="2.4" />
            {[16, 44, 72, 100, 128, 156, 184, 212, 240, 268, 296].map((x) => (
              <line key={x} x1={x} y1="155" x2={x - 5} y2="171" stroke="#9B8267" strokeWidth="2.5" />
            ))}
            {/* 1882 Station building */}
            <rect x="34" y="76" width="252" height="54" fill="#EFE0C6" stroke="#957B5D" strokeWidth="1.2" />
            <polygon points="28,76 292,76 276,60 44,60" fill="#C45842" />
            {/* Central clock gable */}
            <rect x="126" y="54" width="68" height="76" fill="#F5E9D4" stroke="#957B5D" strokeWidth="1.2" />
            <polygon points="120,56 160,30 200,56" fill="#C45842" stroke="#8A3B2A" strokeWidth="1.1" />
            <circle cx="160" cy="48" r="8" fill="#FAF5EA" stroke="#7A6048" strokeWidth="1.4" />
            <path d="M160,48 L160,43 M160,48 L164,49" stroke="#3A281C" strokeWidth="1.3" strokeLinecap="round" />
            {/* High arched station windows */}
            {[56, 82, 108, 144, 176, 212, 238, 264].map((cx) => (
              <path key={cx} d={`M${cx - 6},114 L${cx - 6},94 Q${cx},87 ${cx + 6},94 L${cx + 6},114 Z`} fill="#6A7D82" />
            ))}
            {/* Cast-iron platform canopy */}
            <line x1="22" y1="118" x2="298" y2="118" stroke="#53463C" strokeWidth="3" />
          </>
        );

      case 'ortamahalle':
        return (
          <>
            {/* Sloped hillside street */}
            <polygon points="0,146 320,104 320,180 0,180" fill="#E3D2B6" />
            {/* Stepped traditional cumbalı Efeler houses */}
            <rect x="28" y="80" width="64" height="62" fill="#F2E5CE" stroke="#9A8062" strokeWidth="1.2" />
            <rect x="24" y="82" width="72" height="24" fill="#EFE0C5" stroke="#9A8062" strokeWidth="1.1" />
            <polygon points="20,82 100,82 92,68 28,68" fill="#C45842" />

            <rect x="112" y="64" width="74" height="68" fill="#EDE0C7" stroke="#9A8062" strokeWidth="1.2" />
            <polygon points="106,64 192,64 184,48 114,48" fill="#BE523B" />

            <rect x="208" y="48" width="78" height="72" fill="#F4E8D4" stroke="#9A8062" strokeWidth="1.2" />
            <polygon points="202,48 292,48 282,32 212,32" fill="#C45842" />
            {/* Arched marble neighborhood fountain */}
            <rect x="134" y="106" width="46" height="40" fill="#E4D7C1" stroke="#8A7257" strokeWidth="1.2" />
            <path d="M144,142 L144,120 Q157,111 170,120 L170,142 Z" fill="#C9B99F" />
            <rect x="148" y="138" width="18" height="6" fill="#68A3A6" />
            {/* Grapevine pergola foliage */}
            <path d="M88,108 Q154,96 218,86" stroke="#567A48" strokeWidth="6" strokeLinecap="round" opacity="0.85" />
          </>
        );

      case 'tralleis':
        return (
          <>
            {/* Hillside terrain */}
            <polygon points="0,132 320,124 320,180 0,180" fill="#D9C39F" />
            {/* Iconic Üç Gözler Roman Travertine Triple Arches */}
            <path
              d="M46,132 L46,48 L274,48 L274,132 L248,132 L248,88 Q230,66 212,88 L212,132 L182,132 L182,84 Q160,58 138,84 L138,132 L108,132 L108,88 Q90,66 72,88 L72,132 Z"
              fill="#DFC69E"
              stroke="#8F714F"
              strokeWidth="1.4"
            />
            {/* Stone courses & frieze texture */}
            <line x1="46" y1="58" x2="274" y2="58" stroke="#A68762" strokeWidth="1.1" />
            <line x1="46" y1="74" x2="274" y2="74" stroke="#B69973" strokeWidth="0.9" opacity="0.7" />
            {/* Fallen travertine blocks */}
            <rect x="76" y="144" width="24" height="11" rx="1" fill="#D1B58C" stroke="#8F714F" strokeWidth="1" />
            <rect x="218" y="146" width="28" height="12" rx="1" fill="#D1B58C" stroke="#8F714F" strokeWidth="1" />
            {/* Mediterranean cypresses */}
            <ellipse cx="26" cy="108" rx="8" ry="26" fill="#4D6C43" />
            <ellipse cx="294" cy="102" rx="9" ry="28" fill="#537448" />
          </>
        );

      case 'magnesia':
        return (
          <>
            <polygon points="0,130 320,130 320,180 0,180" fill="#DECAA8" />
            {/* Three-step marble krepidoma */}
            <rect x="44" y="124" width="232" height="8" fill="#EFE4D2" stroke="#9B866A" strokeWidth="1" />
            <rect x="52" y="117" width="216" height="7" fill="#F4EBDC" stroke="#9B866A" strokeWidth="1" />
            <rect x="60" y="111" width="200" height="6" fill="#F8F2E6" stroke="#9B866A" strokeWidth="1" />
            {/* Six fluted Ionic columns */}
            {[74, 108, 142, 178, 212, 246].map((x) => (
              <g key={x}>
                <rect x={x - 5} y="58" width="10" height="53" fill="#F5EDE0" stroke="#9B866A" strokeWidth="1" />
                <ellipse cx={x - 5} cy="58" rx="3" ry="2.2" fill="#E8DAC4" stroke="#8D775C" strokeWidth="0.8" />
                <ellipse cx={x + 5} cy="58" rx="3" ry="2.2" fill="#E8DAC4" stroke="#8D775C" strokeWidth="0.8" />
              </g>
            ))}
            {/* Triangular Ionic pediment */}
            <polygon points="56,56 160,26 264,56" fill="#F2E6D2" stroke="#8D775C" strokeWidth="1.3" />
            <polygon points="78,52 160,33 242,52" fill="#E3D2B6" />
            {/* Foreground meander mosaic border */}
            <line x1="68" y1="152" x2="252" y2="152" stroke="#B96548" strokeWidth="2.5" strokeDasharray="10 6" />
          </>
        );

      case 'arkeolojimuzesi':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#E5D6BD" />
            {/* Travertine monumental museum wing */}
            <rect x="28" y="64" width="264" height="66" fill="#F1E4CD" stroke="#987F62" strokeWidth="1.2" />
            <rect x="24" y="56" width="272" height="10" fill="#DECBB0" stroke="#987F62" strokeWidth="1.1" />
            {/* Wide glazed exhibition atrium */}
            <rect x="96" y="76" width="128" height="54" fill="#7D9DA8" stroke="#536F78" strokeWidth="1.1" />
            {/* Colonnaded travertine entrance piers */}
            {[50, 74, 118, 160, 202, 246, 270].map((x) => (
              <rect key={x} x={x - 4} y="66" width="8" height="64" fill="#EFE0C6" stroke="#987F62" strokeWidth="0.9" />
            ))}
            {/* Open-air sculpture garden capitals */}
            <rect x="54" y="142" width="14" height="16" fill="#DFCEB3" stroke="#8C7355" strokeWidth="1" />
            <rect x="252" y="142" width="14" height="16" fill="#DFCEB3" stroke="#8C7355" strokeWidth="1" />
            <circle cx="296" cy="112" r="14" fill="#638050" />
          </>
        );

      case 'tekstilpark':
        return (
          <>
            {/* Lush park lawn & pond */}
            <polygon points="0,122 320,122 320,180 0,180" fill="#8FA874" />
            <ellipse cx="222" cy="154" rx="64" ry="14" fill="#6AA5A7" />
            {/* Tall historic Sümerbank red-brick chimney */}
            <polygon points="244,124 256,124 252,32 248,32" fill="#B8533D" stroke="#7E3524" strokeWidth="1" />
            {/* Sawtooth-roofed red-brick weaving hall */}
            <polygon
              points="34,84 74,60 74,84 114,60 114,84 154,60 154,84 194,60 194,84 224,84 224,126 34,126"
              fill="#C45B43"
              stroke="#863A28"
              strokeWidth="1.2"
            />
            {[54, 94, 134, 174].map((x) => (
              <rect key={x} x={x} y="96" width="20" height="18" fill="#E8D7BC" stroke="#863A28" strokeWidth="0.9" />
            ))}
            {/* Park trees */}
            <circle cx="286" cy="112" r="16" fill="#587A48" />
            <circle cx="26" cy="118" r="14" fill="#638451" />
          </>
        );

      case 'nevzatbicerpark':
        return (
          <>
            <polygon points="0,122 320,122 320,180 0,180" fill="#90AA76" />
            {/* Semicircular stone amphitheater tiers */}
            <path d="M56,128 Q160,64 264,128" fill="none" stroke="#DFCEB3" strokeWidth="10" />
            <path d="M74,132 Q160,80 246,132" fill="none" stroke="#EDE0C8" strokeWidth="8" />
            <path d="M94,136 Q160,96 226,136" fill="none" stroke="#F4E9D6" strokeWidth="6" />
            {/* Central tiered ornamental pool */}
            <ellipse cx="160" cy="148" rx="46" ry="12" fill="#6AA8AA" stroke="#DFCEB3" strokeWidth="2.5" />
            {/* Wooden pergola cafe on left */}
            <rect x="20" y="96" width="54" height="6" fill="#8C5E3C" />
            <line x1="28" y1="102" x2="28" y2="128" stroke="#7A5032" strokeWidth="2.5" />
            <line x1="66" y1="102" x2="66" y2="128" stroke="#7A5032" strokeWidth="2.5" />
            {/* Pine & olive canopy */}
            <circle cx="278" cy="100" r="18" fill="#567948" />
            <circle cx="298" cy="112" r="14" fill="#678955" />
            <circle cx="42" cy="84" r="16" fill="#5D7F4D" />
          </>
        );

      case 'pinarbasi':
        return (
          <>
            {/* Aydın Mountains ridges */}
            <polygon points="0,128 84,56 178,108 258,48 320,96 320,180 0,180" fill="#7D9668" />
            <polygon points="0,136 124,96 244,116 320,94 320,180 0,180" fill="#637E52" />
            {/* Pine silhouettes */}
            {[46, 78, 258, 286].map((x) => (
              <polygon key={x} points={`${x},72 ${x - 13},116 ${x + 13},116`} fill="#46633D" />
            ))}
            {/* Wooden panoramic overlook deck & pergola */}
            <rect x="108" y="102" width="104" height="5" fill="#8C5D3B" />
            <polygon points="104,102 160,80 216,102" fill="#B95A3F" />
            <line x1="120" y1="107" x2="120" y2="146" stroke="#7B5032" strokeWidth="3" />
            <line x1="200" y1="107" x2="200" y2="146" stroke="#7B5032" strokeWidth="3" />
            <rect x="92" y="144" width="136" height="8" fill="#A6744E" />
            {/* Stone spring fountain */}
            <rect x="148" y="122" width="24" height="22" fill="#DFCEB3" stroke="#8C7355" strokeWidth="1" />
            <path d="M154,144 L154,132 Q160,126 166,132 L166,144" fill="#67A4A6" />
          </>
        );

      case 'universite':
        return (
          <>
            {/* Aytepe terraced hilltop */}
            <polygon points="0,136 320,118 320,180 0,180" fill="#9BB17E" />
            <polygon points="0,148 320,136 320,180 0,180" fill="#E3D2B6" />
            {/* Colonnaded Rectorate & octagonal-drum library dome */}
            <rect x="52" y="76" width="124" height="52" fill="#F2E4CC" stroke="#957B5E" strokeWidth="1.2" />
            <polygon points="48,76 114,56 180,76" fill="#C45842" />
            {[68, 90, 114, 138, 160].map((x) => (
              <rect key={x} x={x - 3} y="82" width="6" height="46" fill="#E6D5B8" stroke="#957B5E" strokeWidth="0.9" />
            ))}
            {/* Library dome pavilion */}
            <rect x="192" y="84" width="84" height="44" fill="#EFE0C6" stroke="#957B5E" strokeWidth="1.2" />
            <path d="M204,84 Q234,50 264,84 Z" fill="#89928F" stroke="#5A6360" strokeWidth="1.1" />
            {/* ADÜ Stone Entrance Arch in foreground */}
            <path d="M126,160 L126,128 L194,128 L194,160 L182,160 L182,140 Q160,130 138,140 L138,160 Z" fill="#E7D8BE" stroke="#8E7559" strokeWidth="1.2" />
          </>
        );

      case 'nysa':
        return (
          <>
            {/* Olive valley & Roman arched valley bridge */}
            <polygon points="0,126 320,118 320,180 0,180" fill="#8EA274" />
            <path d="M22,138 L22,102 L298,102 L298,138 L244,138 Q224,114 204,138 L178,138 Q160,112 142,138 L116,138 Q96,114 76,138 Z" fill="#DEC8A4" stroke="#8C7152" strokeWidth="1.2" />
            {/* Two-story Nysa Ancient Library facade */}
            <rect x="86" y="48" width="148" height="56" fill="#EFE0C6" stroke="#8F7454" strokeWidth="1.2" />
            {[106, 134, 160, 186, 214].map((cx) => (
              <path key={cx} d={`M${cx - 8},98 L${cx - 8},76 Q${cx},68 ${cx + 8},76 L${cx + 8},98 Z`} fill="#8B7358" opacity="0.65" />
            ))}
            <circle cx="44" cy="96" r="16" fill="#5D7D4E" />
            <circle cx="278" cy="92" r="18" fill="#5D7D4E" />
          </>
        );

      case 'aphrodisias':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#DECAA8" />
            {/* Monumental Tetrapylon Gateway with broken arched pediment */}
            <rect x="64" y="64" width="12" height="66" fill="#F5EDE0" stroke="#968166" strokeWidth="1" />
            <rect x="94" y="64" width="12" height="66" fill="#F5EDE0" stroke="#968166" strokeWidth="1" />
            <rect x="214" y="64" width="12" height="66" fill="#F5EDE0" stroke="#968166" strokeWidth="1" />
            <rect x="244" y="64" width="12" height="66" fill="#F5EDE0" stroke="#968166" strokeWidth="1" />
            <rect x="56" y="54" width="60" height="10" fill="#EFE3CE" stroke="#968166" strokeWidth="1" />
            <rect x="204" y="54" width="60" height="10" fill="#EFE3CE" stroke="#968166" strokeWidth="1" />
            {/* Central arched lintel */}
            <path d="M110,64 Q160,26 210,64 L200,64 Q160,36 120,64 Z" fill="#F2E6D2" stroke="#968166" strokeWidth="1.2" />
            <polygon points="56,54 114,34 114,54" fill="#EFE3CE" stroke="#968166" strokeWidth="1" />
            <polygon points="264,54 206,34 206,54" fill="#EFE3CE" stroke="#968166" strokeWidth="1" />
            <ellipse cx="32" cy="108" rx="9" ry="26" fill="#4E6F44" />
            <ellipse cx="288" cy="108" rx="9" ry="26" fill="#4E6F44" />
          </>
        );

      case 'priene':
        return (
          <>
            {/* Dramatic Mykale cliff backdrop */}
            <polygon points="0,126 54,40 162,54 268,36 320,84 320,180 0,180" fill="#C9B393" />
            <polygon points="0,130 320,130 320,180 0,180" fill="#DEC8A4" />
            {/* Five tall standing Ionic columns of Athena Polias */}
            <rect x="64" y="120" width="192" height="10" fill="#EFE3CE" stroke="#8C7559" strokeWidth="1" />
            {[84, 122, 160, 198, 236].map((x) => (
              <g key={x}>
                <rect x={x - 5} y="50" width="10" height="70" fill="#F5EDE0" stroke="#8C7559" strokeWidth="1" />
                <rect x={x - 8} y="46" width="16" height="4" fill="#EADBC4" stroke="#8C7559" strokeWidth="0.8" />
              </g>
            ))}
            <rect x="74" y="40" width="96" height="6" fill="#EFE3CE" stroke="#8C7559" strokeWidth="1" />
          </>
        );

      case 'milet':
        return (
          <>
            <polygon points="0,128 320,128 320,180 0,180" fill="#DAC6A5" />
            {/* Grand semicircular Miletus Theater tiers */}
            <path d="M36,130 Q160,30 284,130 Z" fill="#E8D8BC" stroke="#8F7557" strokeWidth="1.2" />
            <path d="M58,130 Q160,52 262,130" fill="none" stroke="#B69B78" strokeWidth="2.5" />
            <path d="M78,130 Q160,72 242,130" fill="none" stroke="#B69B78" strokeWidth="2.5" />
            <path d="M98,130 Q160,92 222,130" fill="none" stroke="#B69B78" strokeWidth="2.5" />
            {/* Orchestra floor */}
            <ellipse cx="160" cy="144" rx="54" ry="12" fill="#EFE2CA" stroke="#9C8263" strokeWidth="1.2" />
          </>
        );

      case 'alinda':
        return (
          <>
            {/* Rocky Carian hillside */}
            <polygon points="0,136 120,104 320,118 320,180 0,180" fill="#CBB694" />
            {/* Three-story monumental stone Agora market hall */}
            <rect x="44" y="58" width="232" height="66" fill="#E5D3B5" stroke="#886E50" strokeWidth="1.3" />
            {[68, 98, 128, 158, 188, 218, 248].map((x) => (
              <g key={x}>
                <rect x={x - 7} y="70" width="14" height="16" fill="#7D644B" opacity="0.72" />
                <rect x={x - 7} y="96" width="14" height="22" fill="#6A523B" opacity="0.78" />
              </g>
            ))}
            <line x1="44" y1="90" x2="276" y2="90" stroke="#9B8060" strokeWidth="1.5" />
          </>
        );

      default:
        return (
          <>
            <polygon points="0,130 320,130 320,180 0,180" fill="#E2D1B5" />
            <rect x="82" y="68" width="156" height="62" fill="#F0E2CA" stroke="#967C5F" strokeWidth="1.2" />
            <polygon points="74,68 160,38 246,68" fill="#C45842" />
          </>
        );
    }
  };

  return (
    <div
      className={`relative overflow-hidden bg-[#EDE0C9] ${
        discovered ? '' : 'saturate-[0.58] opacity-90'
      } ${className}`}
    >
      <svg
        viewBox="0 0 320 180"
        className="w-full h-full block"
        role="img"
        aria-hidden="true"
        preserveAspectRatio="xMidYMid slice"
      >
        <defs>
          <linearGradient id={skyGradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#D6E2E3" />
            <stop offset="58%" stopColor="#EFE3CE" />
            <stop offset="100%" stopColor="#F5DEC0" />
          </linearGradient>
          <radialGradient id={sunGradId} cx="0.78" cy="0.24" r="0.34">
            <stop offset="0%" stopColor="#FFF4D6" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#F5D7A4" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Warm Aegean sky backdrop */}
        <rect width="320" height="180" fill={`url(#${skyGradId})`} />
        <rect width="320" height="180" fill={`url(#${sunGradId})`} />

        {/* Soft distant Aegean hill contour */}
        <path
          d="M0,126 Q72,102 152,116 Q234,98 320,118 L320,180 L0,180 Z"
          fill="#DECBA9"
          opacity="0.6"
        />

        {renderArchitecture()}

        {/* Subtle warm paper grain vignette */}
        <rect
          width="320"
          height="180"
          fill="none"
          stroke="#BFA886"
          strokeWidth="2"
          opacity="0.35"
        />
      </svg>
    </div>
  );
}

export function AncientCityPreviewArt({ cityId }: { cityId: AncientCityId }) {
  return <LandmarkPreviewArt id={cityId} discovered className="w-full h-full" />;
}
