// Pure progress accounting, independent of React and persistence.
export type ListeningSample = { roomId: string; trackId: string; at: number; time: number; playing: boolean; members: string[]; progressEpoch?: number };
export function listeningDelta(before: ListeningSample | null, after: ListeningSample): number {
    if (!before || before.roomId !== after.roomId || before.trackId !== after.trackId || !before.playing || before.progressEpoch !== after.progressEpoch) return 0;
    const wall = after.at - before.at, audio = (after.time - before.time) * 1000;
    // Trust audio progress, not wall time alone; a hidden tab can still play real audio.
    if (wall <= 0 || audio <= 0 || audio > wall + 1000) return 0;
    return Math.min(wall, audio);
}
