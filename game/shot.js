/*
  Motion Golf: from a swing to a ball.
  The start line comes mostly from the club face and a little from the path; the curve comes from the gap between the two,
  spread over the spin loft (the D-plane, as Trackman describes it). Everything the swing readers cannot see (strike, and
  the face when a webcam is used) gets a small seeded spread, and is listed in `estimated` so no screen shows it as measured.
*/
import { MPH } from './flight.js';

const DEG = Math.PI / 180;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const num = (v, d) => Number.isFinite(v) ? v : d;

/* Bell-shaped spread from a 0..1 source, never beyond 2.5 */
function bell(rnd) {
  const u = Math.max(1e-6, rnd()), v = rnd();
  return clamp(Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v), -2.5, 2.5);
}

/*
  strike(club, swing, rnd) -> { speed, vla, hla, back, side } for simulate() (m/s, degrees, rpm), plus
  { clubSpeed, ballSpeed (mph), smash, launch, quality 0..1, contact 'pure'|'good'|'thin'|'heavy', path, face, tempo, estimated }.
  swing.hand 'left' (or a fourth argument) mirrors the shot: in to out then goes left, and an open face points left.
*/
export function strike(club, swing = {}, rnd = Math.random, hand = swing.hand) {
  const cam = swing.source === 'cam';
  const power = clamp(num(swing.power, 1), 0, 1.15);
  const path = clamp(num(swing.path, 0), -20, 20);
  const tempo = num(swing.tempo, 3);
  /* always draw the same count, so one seed gives one shot */
  const r = [bell(rnd), bell(rnd), bell(rnd), bell(rnd), bell(rnd)];
  const seen = Number.isFinite(swing.face);
  const face = seen ? clamp(swing.face, -25, 25) : path * .7 + r[0] * (.6 + .6 * power);

  /* The swing itself. Even the smallest one moves the ball: 2 mph is a tap off the tee. */
  const clubSpeed = Math.max(2, club.speed * power);

  /* Strike: a rushed or dragged tempo and swinging past your own full speed both cost contact. + is thin, - is heavy. */
  const rush = clamp(Math.abs(Math.log(clamp(tempo, .5, 10) / 3)) - .18, 0, 1);
  const over = clamp((power - 1) / .15, 0, 1);
  const spread = .13 + .5 * rush + .22 * over;
  const off = clamp(r[1] * spread, -1, 1);
  const thin = Math.max(0, off), heavy = Math.max(0, -off);
  const twist = clamp(Math.abs(face - path) / 20, 0, 1);
  const quality = clamp(1 - .75 * thin - .9 * heavy - .5 * twist, 0, 1);
  const smash = club.smash * (1 - .16 * thin * thin - .05 * thin - .34 * heavy * heavy - .05 * heavy) * Math.cos((face - path) * DEG);
  const ball = clubSpeed * smash;

  /* A shorter swing is held off a touch lower and a face left open sends the ball a little higher. */
  const ease = clamp(power, 0, 1);
  const open = clamp(face - path, -12, 12);
  let launch = club.launch * (.88 + .12 * ease) + r[2] * .5 + open * .12;
  launch *= 1 - .5 * thin;
  launch += heavy * 2.5;
  launch = clamp(launch, 1.5, 55);

  /* Spin follows club speed; slow swings compress the ball less, so it falls away a little faster. */
  const total = club.spin * Math.pow(clubSpeed / club.speed, 1.08) * (1 - .35 * thin - .45 * heavy) * (1 + r[3] * .035) * (1 + open * .012);

  /* D-plane: dynamic loft and attack angle give the spin loft, the face-to-path gap tips the spin axis over it. */
  const attack = clamp(-1 - (club.loft - 10.5) * .11, -4.5, -1), dyn = club.launch / .86;
  const spinLoft = Math.max(8, dyn - attack);
  const tip = Math.atan2(Math.sin((face - path) * DEG), Math.sin(spinLoft * DEG)) + r[4] * .8 * DEG;
  const share = clamp(.86 - (club.loft - 10.5) * .0022, .74, .86);
  const m = hand === 'left' ? -1 : 1;
  const hla = m * (face * share + path * (1 - share));
  const back = total * Math.cos(tip), side = m * total * Math.sin(tip);

  const worst = Math.abs(off);
  return {
    speed: ball * MPH, vla: launch, hla, back, side,
    clubSpeed, ballSpeed: ball, smash, launch, spin: total, quality,
    contact: worst < .12 ? 'pure' : worst < .34 ? 'good' : off > 0 ? 'thin' : 'heavy',
    path, face, tempo, club: club.id,
    estimated: cam ? ['clubSpeed', 'ballSpeed', 'path', 'tempo', 'face', 'smash', 'contact', 'launch', 'back', 'side', 'hla'] : [],
  };
}
