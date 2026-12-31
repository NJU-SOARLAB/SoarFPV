import type { Vec } from '../sim/arena'
import type { Locale } from './terrain'

// Entries are x, height above ground/water, z (metres). Keep turns inside the
// actual valley and use the same path for solo ghosts and authoritative races.
// Indoor lines and the open training oval are laid out in course.ts.
export function freestyleLine(id: Locale['id'], long: boolean, small: boolean): Vec[] | undefined {
  if (id === 'islands') {
    // Leave between the hills and the lighthouse. Pass underneath the cable
    // bridge through two separate 56 m spans. The micro stays near the coast.
    const seaward: Vec[] = small
      ? [
          [53, 12, -178],
          [92, 9, -211],
          [153, 7, -171],
        ]
      : [
          [28, 11, -246],
          [28, 14, -338],
          [33, 23, -420],
          ...(long
            ? ([
                [79, 32, -529],
                [196, 39, -567],
                [302, 48, -491],
                [211, 24, -426],
              ] as Vec[])
            : []),
          [126, 21, -418],
          [140, 15, -338],
          [148, 10, -224],
        ]
    return [
      [0, 6, -10],
      [0, 9, -86],
      [14, 12, -152],
      ...seaward,
      [177, 14, -105],
      [118, 19, -64],
      [98, 7, -16],
      [114, 11, 51],
      [76, 18, 94],
      [18, 12, 94],
      [0, 6, 38],
    ]
  }
  if (id === 'metro') {
    // Follow the lit avenues and dive below the flyover before looping
    // around the broadcast mast. Small quads take a shorter rooftops line.
    const turn: Vec[] = small
      ? [
          [9, 13, -99],
          [61, 18, -107],
          [88, 12, -71],
        ]
      : [
          [12, 12, -153],
          [21, 8, -214],
          [21, 7, -264],
          [25, 13, -317],
          ...(long
            ? ([
                [56, 31, -394],
                [150, 69, -426],
                [217, 83, -367],
                [161, 64, -292],
              ] as Vec[])
            : []),
          [91, 24, -311],
          [97, 32, -231],
          [87, 21, -142],
        ]
    return [
      [0, 5, -10],
      [0, 8, -62],
      ...turn,
      [83, 10, -45],
      [60, 9, -28],
      [48, 15, 15],
      [84, 17, 43],
      [91, 8, 95],
      [43, 13, 128],
      [6, 10, 112],
      [0, 5, 32],
    ]
  }
  if (id === 'docks') {
    // Run along the quay, turn outside the gantry rails, then use the
    // cross aisles between the stacked 12 m containers.
    const spur: Vec[] = long
      ? [
          [18, 29, -299],
          [-93, 34, -341],
          [-151, 42, -269],
          [-168, 24, -120],
          [-168, 14, 22],
          [-91, 19, 41],
          [-47, 27, 54],
          [-34, 31, -29],
          [-28, 24, -155],
          [45, 26, -218],
        ]
      : []
    return [
      [0, 5, -10],
      [0, 9, -79],
      [5, 16, -139],
      ...spur,
      [44, 10, -157],
      [52, 6, -114],
      [52, 5, -68],
      [70, 14, -40],
      [89, 9, -62],
      [97, 7, -40],
      [97, 5, 16],
      [78, 12, 56],
      [51, 9, 32],
      [42, 7, 71],
      [15, 13, 99],
      [0, 5, 36],
    ]
  }
  if (id === 'sierra') {
    // Weave down the valley floor, turn onto the granite shoulder, and
    // descend along the tree line. More space for the long range model.
    const valley: Vec[] = long
      ? [
          [0, 38, -349],
          [-39, 41, -530],
          [-141, 49, -602],
          [-270, 36, -537],
          [-322, 29, -389],
          [-285, 41, -238],
          [-219, 49, -132],
        ]
      : [
          [-36, 25, -219],
          [-117, 19, -250],
          [-187, 28, -203],
          [-205, 27, -133],
        ]
    return [
      [0, 6, -10],
      [0, 11, -83],
      [-6, 17, -156],
      ...valley,
      [-174, 28, -61],
      [-136, 22, -13],
      [-99, 18, -44],
      [-62, 14, -6],
      [-78, 21, 62],
      [-28, 13, 96],
      [0, 6, 41],
    ]
  }
  if (id === 'canyon') {
    // Climb the eastern wall, run parallel to the outer ledge, then dive
    // back down to the dry gully. Leave a clear northern departure.
    const rim: Vec[] = long
      ? [
          [35, 32, -374],
          [102, 44, -445],
          [198, 52, -481],
          [270, 57, -422],
          [315, 52, -288],
          [268, 56, -180],
        ]
      : [
          [48, 18, -197],
          [104, 16, -184],
          [153, 25, -134],
        ]
    return [
      [0, 6, -10],
      [0, 9, -71],
      [7, 16, -138],
      ...rim,
      [164, 28, -67],
      [113, 14, -13],
      [147, 22, 27],
      [95, 20, 79],
      [61, 13, 129],
      [14, 11, 111],
      [0, 7, 43],
    ]
  }
}
