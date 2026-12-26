import { memo, type ReactNode } from 'react';
import { expandedSpeciesById, speciesChain } from '../rpg/petStats';

// Colour keys follow each family, while the existing species accent supplies
// the lit side. All geometry stays local to the SVG so repeated badges need no IDs.
const ink = '#19283d', cream = '#fff4d7', sun = '#ffc555', teal = '#4bdcc4';
const pigments: Record<string, [string, string, string]> = {
  'fluff-sparrow': ['#3198bd', '#254771', sun],
  'bolt-swallow': ['#6355b3', '#322a6a', '#ffdd50'],
  'sand-gull': ['#da8848', '#793e3b', '#ffbc4c'],
  'mist-fox': ['#7395d1', '#433f82', '#ff9d83'],
  'chime-bud': ['#38a979', '#185468', '#ffb38d'],
  'mist-butterfly': ['#876bc3', '#4f3477', '#ffb08b'],
  'bubble-toad': ['#2bad9d', '#0d546e', '#ffe574'],
  'scale-fry': ['#398cca', '#284f8e', '#ff8858'],
  'jelly-mini': ['#7275d9', '#3f4188', '#f8a4da'],
  'shell-pebble': ['#d38eac', '#734579', '#ffeaa7'],
  'mist-shark': ['#387cab', '#194365', '#61e5ed'],
  'dew-snail': ['#36a69e', '#245777', '#ffb873'],
  'pebble-dumpling': ['#af7954', '#604456', '#6cd9c3'],
  'glint-mouse': ['#dd8a53', '#814351', '#6cf3ef'],
  'ember-loam': ['#c44836', '#58203c', '#ffbd43'],
  'moss-golem': ['#648950', '#2c5353', '#bae25d'],
  'sand-crab': ['#e37b43', '#843343', '#ffd578'],
};

function mirror(motif: ReactNode) {
  return <>{motif}<g transform="translate(120 0) scale(-1 1)">{motif}</g></>;
}

function gem(x: number, y: number, size: number, color: string) {
  return <g transform={'translate(' + x + ' ' + y + ') scale(' + size + ')'} strokeWidth="2">
    <path d="M0-10 7 0 0 10-7 0Z" fill={color}/>
    <path d="M-5 0 0-7 0 2Z" fill="#fffeea" stroke="none"/>
  </g>;
}

function eyes(y: number, gap: number, scale: number, iris: string, fierce = false) {
  return <g stroke="none">
    {[-1, 1].map(side => <g key={side} transform={'translate(' + (60 + side * gap) + ' ' + y + ') scale(' + scale + ')'}>
      <ellipse cy="1" rx="8.3" ry="10.4" fill={cream}/>
      <ellipse rx="7.9" ry="9.5" fill={ink}/>
      <path d="M-6 3Q0 7 6 3Q4 10 0 8Q-5 8-6 3Z" fill={iris}/>
      <circle cx="-2.5" cy="-4" r="3.2" fill="white"/>
      <circle cx="3.4" cy="1.2" r="1.5" fill="white"/>
      {fierce && <path d={side < 0 ? 'M-10-10Q-3-11 7-6' : 'M10-10Q3-11-7-6'}
        stroke={ink} strokeWidth="3.5" fill="none"/>}
    </g>)}
  </g>;
}

function smile(y: number, gap = 22) {
  return <>
    <path d={'M55 ' + y + 'q5 6 10 0'} fill="none" strokeWidth="2.5"/>
    {mirror(<ellipse cx={60-gap} cy={y} rx="5.5" ry="3" stroke="none" fill="#f68779" fillOpacity=".76"/>)}
  </>;
}

function illustration(id: string) {
  const species = expandedSpeciesById(id);
  if (!species) return null;
  const line = speciesChain(id);
  const family = line[0];
  const level = line.indexOf(id);
  const elder = level === 2, grown = level >= 1;
  const [coat, deep, jewel] = pigments[family] ?? ['#388eb2', '#294571', sun];
  const light = species.accent;
  const feather = <path d="M56 30Q54 16 34 12L42 24 29 21Q36 37 55 36Z" fill={jewel}/>;
  switch (species.shape) {
    case 'bird': {
      const storm = family === 'bolt-swallow', sand = family === 'sand-gull';
      return <>
        {mirror(<>
          {grown && <path d="M43 55Q19 46 4 21L9 44 4 41 18 63 13 64 36 78Z" fill={deep}/>}
          <path d={grown ? 'M40 61 8 39 20 60 9 56Q16 86 44 85Z' : 'M35 61Q13 63 10 88L24 83 19 91Q39 90 45 72Z'} fill={coat}/>
          <path d={grown ? 'M10 49 32 65 19 62 27 74 17 67Z' : 'M15 81Q22 67 36 66L24 75 24 72Z'} stroke="none" fill={light}/>
          <path d="M48 92Q31 96 34 105L41 103Q42 111 49 102L54 103 54 95Z" fill={sun}/>
        </>)}
        <ellipse cx="60" cy="71" rx="32" ry="30" fill={deep}/>
        <ellipse cx="60" cy="78" rx="25" ry="21" fill={cream} stroke="none"/>
        <path d="M29 60Q23 19 60 22Q97 19 91 60L98 64Q85 86 60 83Q35 86 22 64Z" fill={light}/>
        <path d="M30 47Q49 34 60 46Q77 32 91 47L87 38Q60 9 33 37Z" fill={coat} stroke="none"/>
        <path d="M30 61Q32 36 59 57Q86 36 90 61L84 67 91 67Q60 91 29 67L36 67Z" fill={cream} stroke="none"/>
        {elder && mirror(feather)}
        <path d={storm ? 'M47 33 56 16H49L75 4 65 19H75L55 41 59 28Z' :
          sand ? 'M41 36Q35 16 65 14L60 22 78 17Q77 31 58 38Z' :
          'M45 34Q38 15 48 12L61 23Q61 15 74 10Q77 30 63 37Z'} fill={storm ? jewel : coat}/>
        {!storm && <path d="M50 26Q56 28 60 34L68 23Q63 39 60 40Z" fill={jewel} stroke="none"/>}
        {eyes(60, 16, grown ? .9 : 1.07, coat, grown)}
        <path d="M52 68 60 63 68 68 60 75Z" fill={jewel} strokeWidth="2"/>
        <path d="M53 68H67L60 73Z" fill="#d66d3e" stroke="none"/>
        {mirror(<path d="M34 70 39 68 37 73 43 71" fill="none" stroke={sand ? coat : light} strokeWidth="3"/>)}
        {grown && gem(60, 88, elder ? 1.05 : .7, jewel)}
      </>;
    }
    case 'fox':
      return <>
        {mirror(<>
          {elder && <path d="M56 91Q-1 91 6 32L21 54 20 40Q32 75 57 78Z" fill={coat}/>}
          <path d="M54 100Q14 111 4 70L19 76 16 62Q28 80 48 77Z" fill={light}/>
          <path d="M16 87 29 86 24 81 47 84 49 100Q30 103 16 87Z" fill={coat} stroke="none"/>
          <path d="M26 57Q11 39 16 8Q34 12 53 39Z" fill={deep}/>
          <path d="M29 47Q22 36 22 19L45 42Z" fill={jewel} stroke="none"/>
          <path d="M31 39 30 31 41 41 28 52 26 39Z" fill={cream} stroke="none"/>
        </>)}
        <path d="M35 69 26 95 40 92 34 103 49 100 60 111 71 100 86 103 80 92 94 95 85 69Z" fill={cream}/>
        <path d="M25 58Q27 33 50 31L66 18 65 28Q93 35 95 58L104 61 94 68 101 72Q80 89 60 90Q40 89 19 72L26 68 16 61Z" fill={light}/>
        <path d="M25 57Q40 50 60 72Q80 50 95 57L89 67 96 72Q58 103 24 72L31 67Z" fill={cream} stroke="none"/>
        <path d="M36 41 56 47 48 32 61 42 72 32 65 47 85 41 60 59Z" fill={coat} stroke="none"/>
        {grown && gem(60, 45, elder ? 1 : .65, jewel)}
        {eyes(62, 17, .95, coat, elder)}
        <path d="M55 71Q60 68 65 71L60 76Z" fill={ink}/>
        <path d="M51 77Q57 81 60 76Q63 81 69 77" fill="none" strokeWidth="2"/>
        {mirror(<path d="M28 68 35 70 30 73" fill="none" stroke={jewel}/>)}
      </>;
    case 'sprout':
    case 'wisp':
      return <>
        {mirror(<>
          <path d="M60 46Q24 47 17 14Q55 9 60 46Z" fill={coat}/>
          <path d="M26 21Q46 22 56 39Q33 37 26 21Z" fill={light} stroke="none"/>
          {grown && <path d="M42 92Q10 106 10 70L30 77 21 58Q50 64 42 92Z" fill={light}/>}
          {elder && <path d="M26 70Q-2 56 11 31Q13 47 34 44Z" fill={cream}/>}
        </>)}
        <path d="M45 74Q42 93 31 96Q43 107 52 101Q60 115 68 101Q77 107 89 96Q78 93 75 74Z" fill={coat}/>
        <path d="M31 57Q27 33 60 32Q93 33 89 57L97 71Q87 90 60 90Q33 90 23 71Z" fill={cream}/>
        <path d="M28 57Q16 42 34 34Q34 18 50 21Q60 2 70 21Q88 18 86 34Q102 42 92 57L77 46Q65 57 60 46Q44 52 43 45Z" fill={light}/>
        <path d="M32 40Q30 28 47 30L40 38 53 37Q43 46 32 40ZM66 42Q77 34 74 27Q89 33 82 42Z" fill={coat} stroke="none"/>
        {gem(60, 28, elder ? 1.36 : .88, elder ? sun : jewel)}
        {eyes(64, 15, .92, coat)}
        {smile(74)}
        <circle cx="60" cy="94" r="7" fill={sun}/><path d="M60 97V101" strokeWidth="2"/>
      </>;
    case 'bug':
      return <>
        {mirror(<>
          {elder && <path d="M24 56Q4 76 4 111L38 90 34 72Z" fill={jewel}/>}
          <path d="M58 53Q34 6 5 17Q4 47 20 57L12 59Q17 75 32 74Q7 88 26 105Q47 113 59 81Z" fill={deep}/>
          <path d="M48 59Q35 26 11 24Q12 53 48 59ZM39 72Q11 83 28 99Q47 99 47 79Z" fill={light} stroke="none"/>
          <path d="M43 54 23 33 26 46 43 54ZM21 61 30 62 26 68Z" fill={coat} stroke="none"/>
          <circle cx="31" cy="87" r={grown ? 8 : 5} fill={jewel}/>
          {elder && gem(19, 36, .84, sun)}
          <path d="M54 45Q52 24 41 18" fill="none"/>
          <circle cx="40" cy="17" r="5" fill={jewel}/>
        </>)}
        <ellipse cx="60" cy="82" rx="14" ry="23" fill={coat}/>
        <path d="M50 88Q60 95 70 88" fill="none" stroke={light}/>
        <path d="M33 57Q33 30 60 35Q87 30 87 57Q87 79 60 79Q33 79 33 57Z" fill={cream}/>
        <path d="M35 50Q38 35 60 36Q82 35 85 50L70 45 60 55 50 45Z" fill={light} stroke="none"/>
        {eyes(58, 13, .84, coat)}
        {smile(68, 17)}
        {grown && gem(60, 39, .72, jewel)}
      </>;
    case 'frog':
      return <>
        {mirror(<>
          <path d="M47 104Q15 111 16 90Q15 68 40 77Z" fill={coat}/>
          <path d="M26 44 11 52 20 54 10 63 32 73Z" fill={grown ? jewel : light}/>
        </>)}
        <ellipse cx="60" cy="84" rx="31" ry="23" fill={cream}/>
        <path d="M22 50C11 19 42 10 54 30L66 30C78 10 109 19 98 50Q119 86 60 87Q1 86 22 50Z" fill={light}/>
        <path d="M23 56Q60 74 97 56Q109 85 60 85Q11 85 23 56Z" stroke="none" fill={cream}/>
        {mirror(<>
          <circle cx="37" cy="40" r="14" fill={cream} stroke={coat}/>
          <path d="M34 82Q33 96 27 101L35 100 42 107 50 101 46 86Z" fill={light}/>
          <ellipse cx="32" cy="61" rx="6" ry="3" stroke="none" fill="#ff9e82"/>
        </>)}
        {eyes(41, 23, 1.21, coat, elder)}
        <path d="M43 65Q60 75 77 65Q60 90 43 65Z" fill="#ec7f77" strokeWidth="2"/>
        {grown && gem(60, 46, .84, jewel)}
        {elder && <path d="M45 26 42 11 53 19 60 6 67 19 78 11 75 26Z" fill={sun}/>}
      </>;
    case 'fish':
    case 'shark': {
      const shark = species.shape === 'shark';
      return <>
        <path d="M39 45Q43 22 34 11Q69 17 77 42Z" fill={coat}/>
        <path d="M47 35 42 19Q58 25 63 35Z" fill={jewel} stroke="none"/>
        {mirror(<>
          <path d={shark ? 'M36 61Q11 58 4 90L31 82Z' : 'M43 59Q23 38 5 38L14 59 5 67Q12 84 38 80Z'} fill={coat}/>
          <path d="M24 65 10 77 30 71Z" fill={jewel} stroke="none"/>
          {grown && <path d="M36 93 31 105 52 98Z" fill={coat}/>}
        </>)}
        <path d="M20 63Q21 30 60 32Q99 30 100 63Q100 99 60 99Q20 99 20 63Z" fill={light}/>
        <path d="M23 66Q61 58 97 66Q97 95 60 97Q23 95 23 66Z" fill={cream} stroke="none"/>
        {mirror(<>
          <path d="M25 52 37 40 49 37 37 47 45 45 26 59Z" fill={coat} stroke="none"/>
          {elder && <path d="M46 39Q31 38 24 22L36 26 33 15Q53 20 51 37Z" fill={sun}/>}
        </>)}
        {eyes(62, 21, 1.03, deep, shark && grown)}
        {shark ? <>
          <path d="M41 74Q60 80 79 74Q60 104 41 74Z" fill="#924454"/>
          <path d="M47 78 52 84 55 79 59 84 65 79 69 84 73 78Z" stroke="none" fill="white"/>
        </> : <>
          <ellipse cx="60" cy="76" rx="7" ry="5" fill={jewel}/>
          {grown && mirror(<path d="M49 75Q22 72 19 94Q16 105 9 95" fill="none" stroke={jewel}/>)}
        </>}
        {grown && gem(60, 46, .82, jewel)}
      </>;
    }
    case 'jelly':
      return <>
        {elder && mirror(<path d="M57 19C52 2 22 2 30 16Q35 23 40 15" fill="none" stroke={jewel}/>)}
        {mirror(<>
          <path d="M30 64C10 84 44 90 18 100Q29 110 38 97Q42 92 36 78Q35 76 43 70" fill={coat}/>
          <path d="M44 71Q56 81 44 97Q34 109 50 110Q66 104 56 75" fill={light}/>
          {elder && <path d="M21 64Q12 83 8 74" stroke={jewel} fill="none"/>}
        </>)}
        <path d="M16 49Q21 13 60 14Q99 13 104 49Q117 69 99 73Q92 83 81 76Q70 86 60 79Q50 86 39 76Q28 83 21 73Q3 69 16 49Z" fill={light}/>
        <path d="M17 60Q23 45 37 52Q50 43 60 50Q70 43 83 52Q97 45 103 60Q101 75 87 69Q76 80 60 71Q44 80 33 69Q19 75 17 60Z"
          fill={coat} stroke="none" fillOpacity=".63"/>
        {mirror(<path d="M35 47Q35 29 53 22Q40 38 45 47" fill={cream} stroke="none" opacity=".66"/>)}
        <ellipse cx="28" cy="36" rx="4" ry="7" transform="rotate(28 28 36)" fill="white" stroke="none"/>
        {eyes(55, 17, .93, jewel)}
        {smile(65, 24)}
        {grown && gem(60, 32, elder ? 1.13 : .72, jewel)}
        {elder && mirror(gem(21, 89, .57, sun))}
      </>;
    case 'shell':
      return id === 'bulwark-tortoise' ? <>
        <path d="M14 73Q12 22 58 17Q106 17 106 73Z" fill={deep}/>
        {mirror(<>
          <path d="M60 47 33 36Q39 20 60 19Z" fill={coat}/>
          <path d="M32 39 18 57 26 67 45 45Z" fill={light}/>
          <path d="M34 75Q6 85 15 102Q36 105 49 93Z" fill={jewel}/>
        </>)}
        <path d="M12 74Q60 56 108 74L101 86Q61 100 19 86Z" fill={cream}/>
        <ellipse cx="60" cy="68" rx="31" ry="29" fill="#a3dc8c"/>
        {eyes(66, 14, .92, coat)}
        {smile(79)}
        {gem(60, 47, .7, sun)}
      </> : <>
        <path d="M24 80Q3 65 13 47Q10 29 30 26Q38 12 49 16Q60 5 71 16Q82 12 90 26Q110 29 107 47Q117 65 96 80Z" fill={light}/>
        <path d="M15 58 40 61 19 37 47 54 36 23 55 47 60 17 65 47 84 23 73 54 101 37 80 61 105 58 95 81H25Z" fill={coat} stroke="none"/>
        <ellipse cx="60" cy="65" rx="30" ry="28" fill={cream}/>
        {eyes(61, 14, .97, deep)}
        {smile(73, 19)}
        <path d="M15 73Q60 91 105 73Q96 105 60 105Q24 105 15 73Z" fill={light}/>
        {mirror(<path d="M30 86 48 99 38 86 55 100" fill={coat} stroke="none"/>)}
        {grown && <circle cx="60" cy="35" r={elder ? 11 : 7} fill={jewel}/>}
        {elder && mirror(gem(40, 32, .6, sun))}
      </>;
    case 'snail':
      return <>
        <circle cx="64" cy="48" r="39" fill={coat}/>
        <path d="M93 51C99 6 26 9 39 53S96 48 73 35Q59 29 57 44" fill="none" stroke={jewel} strokeWidth="8"/>
        {mirror(<>
          <path d="M38 70Q18 59 19 34" fill="none" strokeWidth="10"/>
          <circle cx="19" cy="31" r="9" fill={light}/>
          {grown && <path d="M17 24 7 9 24 15 25 21Z" fill={jewel}/>}
        </>)}
        <path d="M33 87Q18 51 60 54Q102 51 87 87Q121 101 92 104H28Q-1 101 33 87Z" fill={light}/>
        <path d="M30 96Q60 77 90 96Q59 105 30 96Z" fill={cream} stroke="none"/>
        {eyes(72, 15, .98, deep)}
        {smile(84, 19)}
        {elder && gem(66, 37, 1.15, teal)}
      </>;
    case 'mouse':
    case 'crystal':
      return <>
        {mirror(<>
          <circle cx="28" cy="39" r="24" fill={light}/>
          <circle cx="28" cy="39" r="16" fill={coat} stroke={deep}/>
          <ellipse cx="20" cy="30" rx="4" ry="6" transform="rotate(35 20 30)" fill={cream} stroke="none"/>
          {grown && gem(26, 36, elder ? 1.25 : .75, jewel)}
        </>)}
        <path d="M25 63Q29 31 60 32Q91 31 95 63Q106 73 94 88Q82 101 60 101Q38 101 26 88Q14 73 25 63Z" fill={light}/>
        <path d="M35 86Q60 53 85 86Q60 111 35 86Z" fill={cream} stroke="none"/>
        {eyes(65,17,1.1,coat)}
        <path d="M55 73Q60 69 65 73L60 78Z" fill={deep}/>
        <path d="M54 80H66L65 88H55Z" fill="white" strokeWidth="2"/>
        {mirror(<>
          <path d="M29 76 10 73M29 81 14 85" fill="none" strokeWidth="2"/>
          {elder && gem(47, 29, 1.24, jewel)}
          {grown && gem(31,79,.74,jewel)}
        </>)}
        {gem(60, grown ? 27 : 38, grown ? 1.9 : .9, jewel)}
      </>;
    case 'golem': {
      const fire = family === 'ember-loam', moss = family === 'moss-golem';
      return <>
        {mirror(<>
          <path d={elder ? 'M32 40 9 52 5 80 11 93 34 90 40 64Z' : 'M29 65 14 71 12 87 25 96 40 85Z'} fill={deep}/>
          <path d="M29 68 18 74 17 84 27 86Z" fill={coat} stroke="none"/>
          {elder && <path d="M7 67 5 46 20 40 30 49 24 62Z" fill={jewel}/>}
          <path d="M38 88 28 102 35 107 51 107 55 92Z" fill={deep}/>
        </>)}
        <path d="M22 55 34 31 56 23 82 27 98 55 92 84 75 96 40 94 25 80Z" fill={light}/>
        <path d="M33 35 56 26 81 30 95 58 83 47 67 52 56 44 36 49 25 56Z" fill={coat} stroke="none"/>
        <path d="M27 64 42 54H78L93 64 84 79 36 79Z" fill={deep} stroke="none"/>
        {fire && <path d="M43 39Q28 30 45 15L49 25Q64 17 58 4Q75 9 72 27L82 17Q95 42 65 43Z" fill={jewel}/>}
        {moss && <>
          <path d="M25 44Q12 28 34 27Q27 12 47 20Q58 4 71 20Q89 13 87 29Q108 31 96 48L78 44 73 54 57 42 44 49Z" fill="#7ebd67"/>
          <path d="M37 29 44 23 42 32 56 25M73 37 81 25 80 34 90 36" fill={jewel} stroke="none"/>
        </>}
        {grown && mirror(<path d="M33 50 14 40 12 23 26 33 41 34Z" fill={coat}/>)}
        {eyes(67, 17, 1.04, jewel, grown)}
        {gem(60,44,elder ? 1.14 : .73,jewel)}
        <path d="M54 84Q60 88 66 84" fill="none"/>
      </>;
    }
    case 'crab':
      return <>
        {mirror(<>
          <path d="M38 76Q19 69 10 91M38 80Q16 87 21 99M49 90Q26 92 32 105" stroke={coat} fill="none" strokeWidth="7"/>
          <path d="M32 72Q-3 66 8 24L19 40 28 18Q48 22 45 48L40 67Z" fill={grown ? deep : coat}/>
          {grown && <path d="M7 22 19 37 27 12 38 23 30 37 16 46 7 38Z" fill={elder ? sun : '#aed2dd'}/>}
          <path d="M13 42Q26 69 39 42L33 55 26 60 15 55Z" fill={light} stroke="none"/>
          {grown && <path d="M13 57 31 64 40 54 39 65 31 70Z" fill={jewel} stroke="none"/>}
        </>)}
        <path d="M26 64Q34 46 60 49Q86 46 94 64L90 85Q60 107 30 85Z" fill={light}/>
        {mirror(<circle cx="43" cy="59" r="15" fill={cream}/>)}
        {eyes(59, 17, 1.22, coat, elder)}
        {smile(80)}
        {elder && <path d="M49 49 41 23 54 32 60 14 66 32 79 23 71 49Z" fill={sun}/>}
        {grown && gem(60,45,.87,jewel)}
      </>;
    default:
      return gem(60,60,4,light);
  }
}

/** Decorative by design. The caller owns the visible / accessible species label. */
export const SpeciesPortrait = memo(function SpeciesPortrait({ speciesId }: { speciesId: string }) {
  return <svg viewBox="0 0 120 120" width="100%" height="100%" className="species-portrait"
    aria-hidden="true" focusable="false" stroke={ink} strokeWidth="3.3" strokeLinejoin="round" strokeLinecap="round">
    {illustration(speciesId)}
  </svg>;
});
