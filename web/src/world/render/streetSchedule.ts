/** The slot in each historical district ID is a saved identity. Copy and
 * localisation may change independently of the job, route and stall. */
export type Street = 'bell-market' | 'cloud-crown';
export type Trade = 'porter' | 'scribe' | 'grower' | 'watch' | 'weaver' | 'minstrel';
export type Waypoint = readonly [east:number,south:number];
export interface Errand {
  readonly to:readonly Waypoint[];
  readonly meet?:number;
  readonly familiar?:boolean;
}
export interface Occupation {
  trade:Trade;
  errand?:Errand;
}

const market:Trade[]=[
  'grower','scribe','grower','weaver','grower','porter','porter','weaver','grower','grower',
  'porter','porter','weaver','porter','scribe','porter','scribe','porter','grower','scribe',
  'grower','weaver','porter','porter','grower','grower','watch','scribe','porter','porter',
  'weaver','minstrel','weaver','watch','grower','scribe','grower','minstrel',
];
const palace:Trade[]=[
  'watch','watch','grower','weaver','scribe','scribe','watch','grower','scribe','watch','scribe','porter',
  'watch','scribe','scribe','minstrel','porter','grower','watch','grower','porter','weaver','grower','watch',
];

// Coordinates use each city's existing local frame. Each walk starts at
// the authored post, retraces its lane and stops for work between rounds.
// Paired routes end one conversation apart, never on a race gate.
const errands:Record<Street,Partial<Record<number,Errand>>>={
  'bell-market':{
    13:{to:[[40,-3.3],[54,-3.3],[68,-3.3],[72,-1.1]],meet:33,familiar:true},
    14:{to:[[2.8,-8],[2.8,-3.8],[11,-3.8],[19,-3.8]]},
    16:{to:[[-4,3.7],[-13,3.7],[-22,3.7],[-29,1.1]],meet:17,familiar:true},
    17:{to:[[-16,-3.8],[-28,-3.8],[-29,-1.1]],meet:16},
    24:{to:[[-124,-7],[-123,-3.9],[-137,-3.9],[-142,-4]]},
    27:{to:[[-94,-3.8],[-76,-3.8],[-62,-3.8]],familiar:true},
    29:{to:[[-82,51],[-82,29],[-85,25]]},
    32:{to:[[5,39],[4,35],[-2,38],[-2,50]],meet:37},
    33:{to:[[52,9],[52,3.7],[64,3.7],[72,1.1]],meet:13},
    36:{to:[[-137,26],[-133,29],[-127,29]],familiar:true},
    37:{to:[[24,45],[13,44],[7,48],[.2,50]],meet:32},
  },
  'cloud-crown':{
    0:{to:[[-3.7,65],[-3.7,79],[-3.7,89]]},
    1:{to:[[3.7,65],[3.7,75],[3.7,80]]},
    2:{to:[[-3,24],[-1.2,31]],meet:3},
    3:{to:[[3,24],[1.2,31]],meet:2,familiar:true},
    4:{to:[[-5,-16],[-5,-9],[-1.2,-9]],meet:5},
    5:{to:[[5,-16],[5,-9],[1.2,-9]],meet:4},
    12:{to:[[6,73],[14,71],[23,71],[29,71]]},
    13:{to:[[-56,-68],[-40,-68],[-28,-68]],familiar:true},
    14:{to:[[81,-41],[69,-41],[64,-44]]},
    17:{to:[[-115,16],[-103,16],[-99,16]]},
    19:{to:[[-67,-31],[-64,-24],[-64,-10]],familiar:true},
    21:{to:[[70,65],[67,68],[55,70],[41,70]]},
    22:{to:[[-68,63],[-64,53],[-64,36]],familiar:true},
    23:{to:[[89,-13],[75,-13],[71,-10]]},
  },
};

export function occupation(street:Street,slot:number):Occupation {
  const trade=(street==='bell-market'?market:palace)[slot];
  if(!trade)throw Error('Missing trade for '+street+' / '+slot);
  return {trade,errand:errands[street][slot]};
}
