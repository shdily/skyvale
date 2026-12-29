interface ArrivalView {
  /** Offset the preferred landing on the station rim, in radians. */
  approachTurn?: number;
  /** Turn in place after validating the normal landing, in radians. */
  turn?: number;
  tilt: number;
  zoom: number;
}

/** Chart arrivals only. Direct approaches, story views and saved headings
 * keep their original camera. The walking controller still owns clearance. */
export function arrivalView(id: string, phone: boolean): ArrivalView | undefined {
  switch (id) {
    case 'glass-hill':
      return { tilt: -.17, zoom: 13 };
    case 'hall-orrery':
      // Clear the bank without losing sight of the bridge.
      return { turn: .18, tilt: .14, zoom: 9.8 };
    case 'west-light':
    case 'sun-hill':
      // The path straight behind the player rises into the boom.
      return { turn: -.3, tilt: -.18, zoom: 22 };
    case 'glacier-beacon':
      return { turn: .35, tilt: -.18, zoom: 22 };
    case 'island-2-4':
      // Start one approach sector over to avoid shooting through the hill.
      return { approachTurn: Math.PI / 6, tilt: .21, zoom: 8.4 };
    case 'island-3-2':
    case 'island-3-7':
      return { approachTurn: Math.PI / 6, tilt: -.045, zoom: 9.8 };
    case 'island-1-1':
      return { tilt: -.08, zoom: 12.5 };
    case 'island-1-4':
      return phone ? { tilt: -.08, zoom: 12.5 } : undefined;
    case 'island-2-1':
    case 'island-2-2':
    case 'island-2-7':
      return phone ? { tilt: -.045, zoom: 9.8 } : undefined;
    case 'island-2-3':
      return { tilt: -.045, zoom: 9.8 };
    case 'island-2-5':
    case 'island-3-9':
      return phone ? { tilt: -.045, zoom: 11 } : undefined;
    case 'island-3-4':
      return { tilt: -.045, zoom: 11 };
    case 'island-3-1':
    case 'island-3-3':
      return { tilt: -.14, zoom: 15.5 };
    case 'island-3-5':
      return { tilt: -.10, zoom: 13 };
    default:
      return undefined;
  }
}
