/*
  Motion Golf: the bag.
  loft degrees, length inches, speed = club head mph for a full swing by a good club golfer, smash = ball speed / club speed,
  launch degrees, spin rpm, carryYd = what those numbers fly in game/flight.js (still air, level ground; the test checks it).
  The club golfer numbers are our own choice, set so a 7 iron carries about 150 yards. They are not measured data.
  tour = Trackman PGA Tour averages, 2023 season, published 2 May 2024. For checking only, never shown:
  https://www.trackman.com/blog/golf/introducing-updated-tour-averages
  Trackman lists no gap, sand or lob wedge.
*/
const tour = (speed, attack, ball, launch, spin, apexYd, land, carryYd) => ({ speed, attack, ball, launch, spin, apexYd, land, carryYd });

export const CLUBS = [
  { id: 'dr', name: 'Driver', short: 'DR', loft: 10.5, length: 45.5, speed: 101, smash: 1.47, launch: 12.6, spin: 2750, carryYd: 234, tour: tour(115, -.9, 171, 10.4, 2545, 35, 39, 282) },
  { id: '3w', name: '3 Wood', short: '3W', loft: 15, length: 43, speed: 96, smash: 1.45, launch: 11.6, spin: 3600, carryYd: 212, tour: tour(110, -2.3, 162, 9.3, 3663, 32, 44, 249) },
  { id: '5w', name: '5 Wood', short: '5W', loft: 18.5, length: 42.5, speed: 93, smash: 1.44, launch: 12.4, spin: 4100, carryYd: 201, tour: tour(106, -2.5, 156, 9.7, 4322, 33, 48, 236) },
  { id: '4h', name: '4 Hybrid', short: '4H', loft: 22, length: 40, speed: 90, smash: 1.42, launch: 13.2, spin: 4450, carryYd: 189, tour: tour(102, -2.4, 149, 10.2, 4587, 31, 49, 231) },
  { id: '5i', name: '5 Iron', short: '5I', loft: 26, length: 38, speed: 86, smash: 1.385, launch: 14.6, spin: 5100, carryYd: 172, tour: tour(96, -3.4, 135, 11.9, 5280, 33, 50, 199) },
  { id: '6i', name: '6 Iron', short: '6I', loft: 29.5, length: 37.5, speed: 84, smash: 1.365, launch: 16.3, spin: 5800, carryYd: 163, tour: tour(94, -3.7, 130, 14, 6204, 32, 50, 188) },
  { id: '7i', name: '7 Iron', short: '7I', loft: 33, length: 37, speed: 82, smash: 1.33, launch: 18.4, spin: 6500, carryYd: 152, tour: tour(92, -3.9, 123, 16.1, 7124, 34, 51, 176) },
  { id: '8i', name: '8 Iron', short: '8I', loft: 37, length: 36.5, speed: 80, smash: 1.29, launch: 20.6, spin: 7300, carryYd: 140.5, tour: tour(89, -4.2, 118, 17.8, 8078, 33, 51, 164) },
  { id: '9i', name: '9 Iron', short: '9I', loft: 41.5, length: 36, speed: 78, smash: 1.235, launch: 23.4, spin: 8000, carryYd: 127.5, tour: tour(87, -4.3, 112, 20, 8793, 32, 52, 152) },
  { id: 'pw', name: 'Pitching Wedge', short: 'PW', loft: 46, length: 35.75, speed: 76, smash: 1.175, launch: 26.4, spin: 8500, carryYd: 114, tour: tour(84, -4.7, 104, 23.7, 9316, 32, 52, 142) },
  { id: 'gw', name: 'Gap Wedge', short: 'GW', loft: 50, length: 35.5, speed: 74, smash: 1.11, launch: 28.8, spin: 8900, carryYd: 101, tour: null },
  { id: 'sw', name: 'Sand Wedge', short: 'SW', loft: 55, length: 35.25, speed: 72, smash: 1.025, launch: 31.6, spin: 9200, carryYd: 85.5, tour: null },
  { id: 'lw', name: 'Lob Wedge', short: 'LW', loft: 60, length: 35, speed: 70, smash: .925, launch: 34.8, spin: 9300, carryYd: 69.5, tour: null },
];

/* A club by its id. The 7 iron when the id is unknown. */
export const clubById = id => CLUBS.find(c => c.id === id) || CLUBS[6];
