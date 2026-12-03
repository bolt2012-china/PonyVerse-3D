import { HairLock, HairMass, SCALP_CAP, buildHairMass } from './HairMass';

/** Builds the finished hair surface off the main thread, so the page never stalls on it. */
export interface HairMassRequest {
  id: number;
  locks: HairLock[];
  cell: number;
  /** Add the scalp cap that sits under the mane. */
  scalpCap: boolean;
}

export interface HairMassResponse {
  id: number;
  mass: HairMass | null;
}

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<HairMassRequest>) => void) | null;
  postMessage(message: HairMassResponse, transfer: Transferable[]): void;
};

scope.onmessage = (event) => {
  const { id, locks, cell, scalpCap } = event.data;
  const mass = buildHairMass(locks, cell, scalpCap ? SCALP_CAP : undefined);
  const arrays = mass
    ? [
        mass.positions,
        mass.normals,
        mass.indices,
        mass.lock,
        mass.along,
        mass.band,
        mass.lock2,
        mass.band2,
        mass.mix2,
      ]
    : [];
  scope.postMessage(
    { id, mass },
    arrays.map((a) => a.buffer as ArrayBuffer)
  );
};
