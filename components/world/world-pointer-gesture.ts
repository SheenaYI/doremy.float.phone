import type { PointerEvent } from 'react';

type Point = { x: number; y: number };

export function updatePointerGesture(points: Map<number, Point>, event: PointerEvent<HTMLDivElement | HTMLCanvasElement>) {
    const previous = points.get(event.pointerId);
    if (!previous) return;
    const current = { x: event.clientX, y: event.clientY };
    points.set(event.pointerId, current);
    const other = [...points].find(([id]) => id !== event.pointerId)?.[1];
    if (!other) return { dx: current.x - previous.x, dy: current.y - previous.y, scale: 1, center: current };
    const before = Math.hypot(previous.x - other.x, previous.y - other.y);
    const after = Math.hypot(current.x - other.x, current.y - other.y);
    return {
        dx: (current.x - previous.x) / 2,
        dy: (current.y - previous.y) / 2,
        scale: before >= 1 ? after / before : 1,
        center: { x: (current.x + other.x) / 2, y: (current.y + other.y) / 2 },
    };
}
