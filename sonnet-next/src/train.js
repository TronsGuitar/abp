// Train layout constants shared by geometry, cameras, audio and HUD. Pure data + helpers.
export const TRAIN = {
  locoLen: 12.2, tenderLen: 7.6, carLen: 19.4, gap: 0.9, cars: 6,
  railGauge: 1.435, bodyW: 2.95, floorY: 1.05, roofY: 4.0,
};
/** Distance behind the loco head (front buffer) to the centre of piece i. i=-2 loco, -1 tender, 0.. cars */
export function pieceCentreOffset(i) {
  if (i === -2) return TRAIN.locoLen / 2;
  if (i === -1) return TRAIN.locoLen + TRAIN.gap + TRAIN.tenderLen / 2;
  return TRAIN.locoLen + TRAIN.gap + TRAIN.tenderLen + TRAIN.gap + TRAIN.carLen / 2 + i * (TRAIN.carLen + TRAIN.gap);
}
export const trainLength = () => pieceCentreOffset(TRAIN.cars - 1) + TRAIN.carLen / 2;
export const KMH = 3.6;
export const RAIL_TOP = 0.4;   // height of the rail head above the track-bed reference level

/** Gentle rolling-stock motion as a pure function of distance travelled, so camera + body stay in sync. */
export function swayAt(s) {
  return {
    roll: 0.0042 * Math.sin(s * 0.71) + 0.0018 * Math.sin(s * 2.3 + 1.7),
    pitch: 0.0022 * Math.sin(s * 0.53 + 0.6),
    bob: 0.012 * Math.sin(s * 1.9) + 0.006 * Math.sin(s * 5.1 + 2.0) + 0.004 * Math.abs(Math.sin(s * Math.PI / 12.5)),
  };
}
